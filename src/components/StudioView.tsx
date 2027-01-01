import { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  Download,
  Film,
  ImagePlus,
  Loader2,
  RefreshCw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import {
  getDimensionsFor,
  MAX_IMAGE_BYTES,
  MAX_PROMPT_LENGTH,
  SUPPORTED_ASPECT_RATIOS,
  SUPPORTED_DURATIONS,
  SUPPORTED_RESOLUTIONS,
  type GenerateVideoRequest,
  type GenerationMode,
  type ServerConfigStatus,
  type VideoAspectRatio,
  type VideoDuration,
  type VideoJobRecord,
  type VideoResolution,
} from '../../shared/types.ts';
import { ApiClientError, formatRelativeTime, validateSafeMediaUrl } from '../lib/api.ts';
import { HERO_STUDIO_BACKDROP, PROMPT_REFERENCE_PRESETS, type PromptReferencePreset } from '../lib/presets.ts';
import { StatusText } from './StatusText.tsx';

interface StudioViewProps {
  config: ServerConfigStatus | null;
  backendReachable: boolean;
  configError: string | null;
  activeJob: VideoJobRecord | null;
  onSelectActiveJob: (job: VideoJobRecord | null) => void;
  onSubmitGeneration: (payload: GenerateVideoRequest) => Promise<VideoJobRecord>;
  onRefreshJob: (id: string) => Promise<void>;
  onDownload: (job: VideoJobRecord) => Promise<void>;
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  recentJobs: VideoJobRecord[];
}

export function StudioView({
  config,
  backendReachable,
  configError,
  activeJob,
  onSelectActiveJob,
  onSubmitGeneration,
  onRefreshJob,
  onDownload,
  onOpenSettings,
  onOpenLibrary,
  recentJobs,
}: StudioViewProps) {
  const [mode, setMode] = useState<GenerationMode>('text-to-video');
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [resolution, setResolution] = useState<VideoResolution>('720p');
  const [duration, setDuration] = useState<VideoDuration>(5);
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [guidanceScale, setGuidanceScale] = useState(3.5);
  const [seedInput, setSeedInput] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [sourceImageDataUrl, setSourceImageDataUrl] = useState<string | null>(null);
  const [sourceImageName, setSourceImageName] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<{
    message: string;
    code?: string;
    missingEnv?: string[];
    setupHint?: string;
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dims = getDimensionsFor(resolution, aspectRatio);
  const providerReady = Boolean(backendReachable && config?.providerConfigured);

  const handleFileChange = (file: File | undefined) => {
    setImageError(null);
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setImageError('Choose a PNG, JPEG, or WebP image file.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setImageError('Image exceeds the 8 MB limit. Please compress or resize it before uploading.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSourceImageDataUrl(reader.result);
        setSourceImageName(file.name);
      }
    };
    reader.onerror = () => {
      setImageError('Could not read the selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleApplyPreset = (preset: PromptReferencePreset, loadAsImage: boolean) => {
    setSubmitError(null);
    setPrompt(preset.prompt);
    setNegativePrompt(preset.negativePrompt);
    setAspectRatio(preset.aspectRatio);
    setResolution(preset.resolution);
    setDuration(preset.duration);

    if (loadAsImage) {
      setMode('image-to-video');
      setImageError(null);
      fetch(preset.imageUrl)
        .then((res) => res.blob())
        .then((blob) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              setSourceImageDataUrl(reader.result);
              setSourceImageName(`${preset.id}.jpg`);
            }
          };
          reader.readAsDataURL(blob);
        })
        .catch(() => {
          setImageError('Unable to load reference image into the uploader.');
        });
    } else {
      setMode('text-to-video');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (prompt.trim().length < 3) {
      setSubmitError({ message: 'Enter a descriptive video prompt (at least 3 characters).' });
      return;
    }
    if (mode === 'image-to-video' && !sourceImageDataUrl) {
      setSubmitError({ message: 'Upload a starting image for image-to-video generation.' });
      return;
    }

    let parsedSeed: number | null = null;
    if (seedInput.trim()) {
      const n = Number.parseInt(seedInput.trim(), 10);
      if (Number.isNaN(n) || n < 0 || n > 2147483647) {
        setSubmitError({ message: 'Seed must be a whole number between 0 and 2,147,483,647.' });
        return;
      }
      parsedSeed = n;
    }

    setSubmitting(true);
    try {
      const job = await onSubmitGeneration({
        mode,
        prompt: prompt.trim(),
        negativePrompt: negativePrompt.trim(),
        resolution,
        duration,
        aspectRatio,
        seed: parsedSeed,
        guidanceScale,
        sourceImageDataUrl: mode === 'image-to-video' ? sourceImageDataUrl ?? undefined : undefined,
        sourceImageName: mode === 'image-to-video' ? sourceImageName ?? undefined : undefined,
      });
      onSelectActiveJob(job);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setSubmitError({
          message: err.message,
          code: err.code,
          missingEnv: err.missingEnv,
          setupHint: err.setupHint,
        });
      } else {
        setSubmitError({
          message: err instanceof Error ? err.message : 'Unable to submit video generation request.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshActive = async () => {
    if (!activeJob) return;
    setRefreshing(true);
    try {
      await onRefreshJob(activeJob.id);
    } finally {
      setRefreshing(false);
    }
  };

  const handleDownloadActive = async () => {
    if (!activeJob) return;
    setDownloading(true);
    try {
      await onDownload(activeJob);
    } catch (err) {
      setSubmitError({
        message: err instanceof Error ? err.message : 'MP4 download failed.',
      });
    } finally {
      setDownloading(false);
    }
  };

  const activeVideoUrl = validateSafeMediaUrl(activeJob?.videoUrl ?? null);

  return (
    <div className="space-y-8">
      {/* Studio Heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#262A34]">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F4F5F7]">
            Wan 2.2 Video Studio
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#9CA3AF]">
            <span>
              {providerReady
                ? `Connected to ${config?.activeProvider}`
                : backendReachable
                  ? 'No GPU provider configured'
                  : 'Backend disconnected'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {config?.storage.configured
                ? `Cloud storage (${config.storage.bucket})`
                : 'Temporary provider storage'}
            </span>
            {config?.providerModel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{config.providerModel}</span>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-[#262A34] bg-[#121418] text-[#F4F5F7] hover:bg-[#1A1D24] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Settings className="w-3.5 h-3.5" aria-hidden="true" />
          API Settings
        </button>
      </div>

      {/* Honest Provider / Backend Notice Banner */}
      {(!backendReachable || !providerReady) && (
        <div
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-[#E8A317]/35 bg-[#E8A317]/8"
          role="status"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#E8A317] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 text-sm">
              <p className="font-medium text-[#F4F5F7]">
                {!backendReachable
                  ? 'Backend server is not reachable'
                  : 'Wan 2.2 API provider not configured yet'}
              </p>
              <p className="text-xs text-[#D1D5DB] leading-relaxed max-w-2xl">
                {!backendReachable
                  ? configError ||
                    'Set your deployed backend URL in API Settings if hosting the frontend separately on GitHub Pages.'
                  : 'PLEVIC AI VIDEO never simulates video generation. Connect a real Wan 2.2 provider (fal.ai, DashScope, Replicate, RunPod, or your own GPU worker) in server environment variables to render MP4 videos.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#E8A317] text-[#0A0B0D] hover:bg-[#F5B731] transition-colors whitespace-nowrap shrink-0"
          >
            Configure provider
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Primary Two-Column Studio Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Composer Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-[#121418] border border-[#262A34] rounded-xl p-5 sm:p-6 flex flex-col gap-5"
        >
          {/* Mode Segmented Control */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#0A0B0D] border border-[#262A34] rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('text-to-video');
                setSubmitError(null);
              }}
              className={`min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                mode === 'text-to-video'
                  ? 'bg-[#1A1D24] text-[#F4F5F7]'
                  : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
              }`}
            >
              <Film className="w-4 h-4 shrink-0" aria-hidden="true" />
              Text to Video
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('image-to-video');
                setSubmitError(null);
              }}
              className={`min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                mode === 'image-to-video'
                  ? 'bg-[#1A1D24] text-[#F4F5F7]'
                  : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
              }`}
            >
              <ImagePlus className="w-4 h-4 shrink-0" aria-hidden="true" />
              Image to Video
            </button>
          </div>

          {/* Image Uploader (Image-to-Video) */}
          {mode === 'image-to-video' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label className="font-medium text-[#F4F5F7]">Starting frame</label>
                <span className="text-[#9CA3AF]">PNG, JPEG, or WebP · Max 8 MB</span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => handleFileChange(e.target.files?.[0])}
              />
              {sourceImageDataUrl ? (
                <div className="relative rounded-lg overflow-hidden border border-[#262A34] bg-[#0A0B0D]">
                  <img
                    src={sourceImageDataUrl}
                    alt="Selected starting frame for image-to-video generation"
                    className="w-full max-h-56 object-contain"
                  />
                  <div className="flex items-center justify-between gap-3 px-3 py-2 border-t border-[#262A34] bg-[#0A0B0D]/90">
                    <span className="text-xs text-[#9CA3AF] truncate">{sourceImageName || 'source-image'}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[40px] px-2.5 text-xs text-[#F4F5F7] hover:text-[#E8A317] transition-colors whitespace-nowrap"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSourceImageDataUrl(null);
                          setSourceImageName(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#9CA3AF] hover:text-red-400 transition-colors"
                        aria-label="Remove starting frame"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[120px] rounded-lg border border-dashed border-[#363C4A] bg-[#0A0B0D] hover:border-[#E8A317] transition-colors flex flex-col items-center justify-center gap-2 p-4 text-center"
                >
                  <ImagePlus className="w-6 h-6 text-[#9CA3AF]" aria-hidden="true" />
                  <span className="text-sm font-medium text-[#F4F5F7]">Tap to upload starting frame</span>
                  <span className="text-xs text-[#9CA3AF]">Works directly with Android Chrome camera or gallery</span>
                </button>
              )}
              {imageError && <p className="text-xs text-red-400">{imageError}</p>}
            </div>
          )}

          {/* Prompt Input */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="plevic-prompt" className="font-medium text-[#F4F5F7]">
                {mode === 'image-to-video' ? 'Motion & camera prompt' : 'Scene prompt'}
              </label>
              <span className="font-mono tabular-nums text-[#9CA3AF]">
                {prompt.length}/{MAX_PROMPT_LENGTH}
              </span>
            </div>
            <textarea
              id="plevic-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value.slice(0, MAX_PROMPT_LENGTH))}
              rows={4}
              placeholder={
                mode === 'image-to-video'
                  ? 'Describe camera motion, subject movement, lighting shifts, and pacing…'
                  : 'Describe the subject, environment, lighting, camera movement, and visual style…'
              }
              className="w-full rounded-lg bg-[#0A0B0D] border border-[#262A34] px-3.5 py-3 text-sm text-[#F4F5F7] placeholder:text-[#6B7280] focus:border-[#E8A317] focus:outline-none resize-y leading-relaxed"
            />
          </div>

          {/* Adjustable Video Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Resolution */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#F4F5F7]">Resolution</span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#0A0B0D] border border-[#262A34] rounded-lg">
                {SUPPORTED_RESOLUTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setResolution(opt)}
                    className={`min-h-[40px] px-2 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap ${
                      resolution === opt
                        ? 'bg-[#1A1D24] text-[#F4F5F7] font-semibold'
                        : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>

            {/* Duration */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#F4F5F7]">Duration</span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#0A0B0D] border border-[#262A34] rounded-lg">
                {SUPPORTED_DURATIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setDuration(opt)}
                    className={`min-h-[40px] px-2 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap ${
                      duration === opt
                        ? 'bg-[#1A1D24] text-[#F4F5F7] font-semibold'
                        : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
                    }`}
                  >
                    {opt}s
                  </button>
                ))}
              </div>
            </div>

            {/* Aspect Ratio */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="plevic-aspect" className="font-medium text-[#F4F5F7]">
                  Aspect ratio
                </label>
                <span className="font-mono tabular-nums text-[#9CA3AF]">
                  {dims.width}×{dims.height}
                </span>
              </div>
              <select
                id="plevic-aspect"
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as VideoAspectRatio)}
                className="w-full min-h-[48px] rounded-lg bg-[#0A0B0D] border border-[#262A34] px-3 text-sm font-mono tabular-nums text-[#F4F5F7] focus:border-[#E8A317] focus:outline-none"
              >
                {SUPPORTED_ASPECT_RATIOS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt} {opt === '16:9' ? '(Landscape)' : opt === '9:16' ? '(Vertical)' : opt === '1:1' ? '(Square)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Collapsible Advanced Options */}
          <div className="border-t border-[#262A34] pt-4">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="min-h-[40px] inline-flex items-center gap-2 text-xs font-medium text-[#9CA3AF] hover:text-[#F4F5F7] transition-colors"
              aria-expanded={showAdvanced}
            >
              <ChevronDown
                className={`w-4 h-4 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
              Advanced parameters (negative prompt, seed, guidance)
            </button>

            {showAdvanced && (
              <div className="mt-4 space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="plevic-negative" className="block text-xs font-medium text-[#F4F5F7]">
                    Negative prompt
                  </label>
                  <input
                    id="plevic-negative"
                    type="text"
                    value={negativePrompt}
                    onChange={(e) => setNegativePrompt(e.target.value)}
                    placeholder="blur, flicker, warped faces, watermark, text"
                    className="w-full min-h-[44px] rounded-lg bg-[#0A0B0D] border border-[#262A34] px-3 text-sm text-[#F4F5F7] placeholder:text-[#6B7280] focus:border-[#E8A317] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="plevic-seed" className="block text-xs font-medium text-[#F4F5F7]">
                      Seed (optional)
                    </label>
                    <input
                      id="plevic-seed"
                      type="number"
                      min={0}
                      max={2147483647}
                      value={seedInput}
                      onChange={(e) => setSeedInput(e.target.value)}
                      placeholder="Random"
                      className="w-full min-h-[44px] rounded-lg bg-[#0A0B0D] border border-[#262A34] px-3 text-sm font-mono tabular-nums text-[#F4F5F7] placeholder:text-[#6B7280] focus:border-[#E8A317] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="plevic-guidance" className="font-medium text-[#F4F5F7]">
                        Guidance scale
                      </label>
                      <span className="font-mono tabular-nums text-[#9CA3AF]">{guidanceScale.toFixed(1)}</span>
                    </div>
                    <input
                      id="plevic-guidance"
                      type="range"
                      min={1}
                      max={10}
                      step={0.5}
                      value={guidanceScale}
                      onChange={(e) => setGuidanceScale(Number.parseFloat(e.target.value))}
                      className="w-full h-11 accent-[#E8A317] cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Inline Honest Error Box */}
          {submitError && (
            <div
              className="rounded-lg border border-red-900/60 bg-red-950/30 p-3.5 text-xs space-y-2"
              role="alert"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium text-red-300 leading-relaxed">{submitError.message}</p>
                <button
                  type="button"
                  onClick={() => setSubmitError(null)}
                  className="text-red-400 hover:text-red-200 p-1 shrink-0"
                  aria-label="Dismiss error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {submitError.missingEnv && submitError.missingEnv.length > 0 && (
                <p className="text-[#D1D5DB]">
                  Missing server environment variables:{' '}
                  <span className="font-mono text-[#F4F5F7]">{submitError.missingEnv.join(', ')}</span>
                </p>
              )}
              {submitError.setupHint && <p className="text-[#9CA3AF]">{submitError.setupHint}</p>}
            </div>
          )}

          {/* Submit CTA */}
          <div className="mt-auto pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs text-[#9CA3AF] tabular-nums">
              Output: {dims.width}×{dims.height} · {duration}s · {aspectRatio} · MP4
            </span>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[48px] w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-[#E8A317] text-[#0A0B0D] hover:bg-[#F5B731] disabled:opacity-60 active:scale-[0.99] transition-all whitespace-nowrap shrink-0"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Sending to Wan 2.2…
                </>
              ) : (
                <>
                  Generate Video
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </form>

        {/* Right: Output Monitor & Active Job Inspector */}
        <div className="lg:col-span-5 bg-[#121418] border border-[#262A34] rounded-xl p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[#F4F5F7]">Output Monitor</h2>
            {activeJob && <StatusText status={activeJob.status} />}
          </div>

          {activeJob ? (
            <div className="flex flex-col flex-1 gap-4">
              {activeVideoUrl ? (
                <div className="bg-black rounded-lg overflow-hidden border border-[#262A34]">
                  <video
                    src={activeVideoUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full aspect-video object-contain"
                  />
                </div>
              ) : activeJob.status === 'failed' ? (
                <div className="rounded-lg border border-red-900/60 bg-red-950/25 p-6 flex-1 flex flex-col items-center justify-center text-center gap-3 min-h-[240px]">
                  <AlertTriangle className="w-8 h-8 text-red-400" aria-hidden="true" />
                  <div className="space-y-1.5 max-w-sm">
                    <p className="text-sm font-semibold text-red-200">Generation failed</p>
                    <p className="text-xs text-red-300/90 leading-relaxed">
                      {activeJob.errorMessage || activeJob.statusMessage}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-[#262A34] bg-[#0A0B0D] p-6 flex-1 flex flex-col items-center justify-center text-center gap-4 min-h-[240px]">
                  <Loader2 className="w-7 h-7 text-[#E8A317] animate-spin" aria-hidden="true" />
                  <div className="space-y-1.5 max-w-xs">
                    <p className="text-sm font-medium text-[#F4F5F7]">{activeJob.statusMessage}</p>
                    <p className="text-xs text-[#9CA3AF] font-mono tabular-nums">
                      Provider job: {activeJob.providerRequestId}
                    </p>
                  </div>
                  {typeof activeJob.progress === 'number' && (
                    <div className="w-full max-w-xs space-y-1.5">
                      <div className="h-1.5 w-full bg-[#1A1D24] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#E8A317] transition-all duration-300"
                          style={{ width: `${Math.max(5, Math.min(100, activeJob.progress))}%` }}
                        />
                      </div>
                      <p className="text-xs font-mono tabular-nums text-[#9CA3AF]">{activeJob.progress}%</p>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5 text-xs">
                <p className="text-[#F4F5F7] line-clamp-2 leading-relaxed">{activeJob.prompt}</p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#9CA3AF] tabular-nums">
                  <span>{activeJob.provider}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{activeJob.resolution}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{activeJob.duration}s</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{activeJob.aspectRatio}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatRelativeTime(activeJob.updatedAt)}</span>
                </div>
              </div>

              <div className="mt-auto flex flex-wrap items-center gap-2 pt-3 border-t border-[#262A34]">
                {activeVideoUrl ? (
                  <button
                    type="button"
                    onClick={handleDownloadActive}
                    disabled={downloading}
                    className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#E8A317] text-[#0A0B0D] hover:bg-[#F5B731] disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    {downloading ? 'Downloading…' : 'Download MP4'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleRefreshActive}
                    disabled={refreshing || activeJob.status === 'failed'}
                    className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-[#262A34] text-[#F4F5F7] hover:bg-[#1A1D24] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    Check status
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenLibrary}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium rounded-lg border border-[#262A34] text-[#9CA3AF] hover:text-[#F4F5F7] hover:bg-[#1A1D24] transition-colors whitespace-nowrap"
                >
                  Open library
                </button>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col gap-4">
              <div className="relative rounded-lg overflow-hidden border border-[#262A34] bg-[#0A0B0D] flex-1 min-h-[240px]">
                <img
                  src={HERO_STUDIO_BACKDROP}
                  alt="Cinema lighting reference frame"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-45"
                />
                <div className="relative h-full bg-gradient-to-t from-[#0A0B0D] via-[#0A0B0D]/70 to-[#0A0B0D]/30 p-5 flex flex-col justify-end gap-2">
                  <p className="text-xs font-medium text-[#E8A317]">Reference monitor idle</p>
                  <p className="text-sm font-semibold text-[#F4F5F7]">
                    Ready to render real Wan 2.2 MP4 clips
                  </p>
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    Background image is a static cinema reference still. Submitted videos appear here with inline playback and direct MP4 download.
                  </p>
                </div>
              </div>

              {recentJobs.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[#262A34]">
                  <p className="text-xs font-medium text-[#9CA3AF]">Latest activity</p>
                  <div className="space-y-1">
                    {recentJobs.slice(0, 3).map((job) => (
                      <button
                        key={job.id}
                        type="button"
                        onClick={() => onSelectActiveJob(job)}
                        className="w-full min-h-[44px] flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg hover:bg-[#1A1D24] transition-colors text-left"
                      >
                        <span className="text-xs text-[#F4F5F7] truncate">{job.prompt}</span>
                        <StatusText status={job.status} className="shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Prompt Reference Stills Row (Clearly labeled as reference stills, never fake videos) */}
      <section className="space-y-4 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#F4F5F7]">Prompt Reference Stills</h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Static cinema frames to load tested Wan 2.2 prompts or start an image-to-video job.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {PROMPT_REFERENCE_PRESETS.map((preset) => (
            <article
              key={preset.id}
              className="bg-[#121418] border border-[#262A34] rounded-xl overflow-hidden flex flex-col"
            >
              <div className="aspect-[16/10] bg-[#0A0B0D] overflow-hidden">
                <img
                  src={preset.imageUrl}
                  alt={preset.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover hover:scale-[1.03] transition-transform duration-300"
                />
              </div>
              <div className="p-4 flex flex-col flex-1 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF] tabular-nums">
                    <span>{preset.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{preset.aspectRatio}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{preset.duration}s</span>
                  </div>
                  <h3 className="text-sm font-semibold text-[#F4F5F7]">{preset.title}</h3>
                </div>
                <div className="mt-auto grid grid-cols-2 gap-2 pt-2 border-t border-[#262A34]">
                  <button
                    type="button"
                    onClick={() => handleApplyPreset(preset, false)}
                    className="min-h-[40px] px-2.5 text-xs font-medium rounded-lg border border-[#262A34] text-[#F4F5F7] hover:bg-[#1A1D24] transition-colors whitespace-nowrap"
                  >
                    Use prompt
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPreset(preset, true)}
                    className="min-h-[40px] px-2.5 text-xs font-medium rounded-lg bg-[#1A1D24] text-[#E8A317] hover:bg-[#242832] transition-colors whitespace-nowrap"
                  >
                    Animate frame
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
