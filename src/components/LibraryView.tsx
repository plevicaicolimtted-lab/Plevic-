import { useMemo, useState } from 'react';
import { Download, Film, Play, Search } from 'lucide-react';
import { SUPPORTED_ASPECT_RATIOS, type VideoAspectRatio, type VideoJobRecord } from '../../shared/types.ts';
import { formatRelativeTime, validateSafeMediaUrl } from '../lib/api.ts';

interface LibraryViewProps {
  jobs: VideoJobRecord[];
  onPreview: (job: VideoJobRecord) => void;
  onDownload: (job: VideoJobRecord) => Promise<void>;
  onGoToStudio: () => void;
}

export function LibraryView({ jobs, onPreview, onDownload, onGoToStudio }: LibraryViewProps) {
  const [search, setSearch] = useState('');
  const [ratioFilter, setRatioFilter] = useState<'all' | VideoAspectRatio>('all');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const completedVideos = useMemo(
    () => jobs.filter((job) => job.status === 'completed' && Boolean(validateSafeMediaUrl(job.videoUrl))),
    [jobs]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return completedVideos.filter((job) => {
      if (ratioFilter !== 'all' && job.aspectRatio !== ratioFilter) return false;
      if (query && !job.prompt.toLowerCase().includes(query) && !job.id.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  }, [completedVideos, search, ratioFilter]);

  const handleDownload = async (job: VideoJobRecord) => {
    setErrorMsg(null);
    setDownloadingId(job.id);
    try {
      await onDownload(job);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to download MP4 file.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#262A34]">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F4F5F7]">Video Library</h1>
          <p className="text-xs text-[#9CA3AF] tabular-nums">
            {completedVideos.length} generated {completedVideos.length === 1 ? 'clip' : 'clips'} available for preview and MP4 download
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToStudio}
          className="min-h-[44px] inline-flex items-center justify-center px-4 py-2 text-xs font-semibold rounded-lg bg-[#E8A317] text-[#0A0B0D] hover:bg-[#F5B731] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          New generation
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search prompts or job IDs…"
            className="w-full min-h-[44px] rounded-lg bg-[#121418] border border-[#262A34] pl-9 pr-3 text-sm text-[#F4F5F7] placeholder:text-[#6B7280] focus:border-[#E8A317] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#121418] border border-[#262A34] rounded-lg overflow-x-auto">
          <button
            type="button"
            onClick={() => setRatioFilter('all')}
            className={`min-h-[38px] px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              ratioFilter === 'all' ? 'bg-[#1A1D24] text-[#F4F5F7]' : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
            }`}
          >
            All
          </button>
          {SUPPORTED_ASPECT_RATIOS.map((ratio) => (
            <button
              key={ratio}
              type="button"
              onClick={() => setRatioFilter(ratio)}
              className={`min-h-[38px] px-3 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 ${
                ratioFilter === ratio ? 'bg-[#1A1D24] text-[#F4F5F7]' : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
              }`}
            >
              {ratio}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <p className="text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded-lg px-3.5 py-2.5">
          {errorMsg}
        </p>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#262A34] bg-[#121418] px-6 py-16 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#1A1D24] flex items-center justify-center mx-auto">
            <Film className="w-6 h-6 text-[#9CA3AF]" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-base font-semibold text-[#F4F5F7]">
              {completedVideos.length === 0 ? 'No generated videos yet' : 'No matching videos'}
            </h2>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              {completedVideos.length === 0
                ? 'Only real MP4 videos returned by a connected Wan 2.2 API provider appear here. Connect a provider in API Settings and submit a prompt in the studio.'
                : 'Try clearing your search or switching aspect ratio filters.'}
            </p>
          </div>
          {completedVideos.length === 0 && (
            <button
              type="button"
              onClick={onGoToStudio}
              className="min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#E8A317] text-[#0A0B0D] hover:bg-[#F5B731] transition-colors"
            >
              Open studio
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((job) => {
            const safeUrl = validateSafeMediaUrl(job.videoUrl);
            return (
              <article
                key={job.id}
                className="bg-[#121418] border border-[#262A34] rounded-xl overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => onPreview(job)}
                  className="relative aspect-video bg-black overflow-hidden group text-left"
                  aria-label={`Preview video: ${job.prompt.slice(0, 60)}`}
                >
                  {safeUrl && (
                    <video
                      src={safeUrl}
                      muted
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-black/35 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                    <div className="w-12 h-12 rounded-full bg-[#0A0B0D]/80 border border-white/20 flex items-center justify-center text-[#F4F5F7]">
                      <Play className="w-5 h-5 ml-0.5" aria-hidden="true" />
                    </div>
                  </div>
                </button>
                <div className="p-4 flex flex-col flex-1 gap-3">
                  <p className="text-sm text-[#F4F5F7] line-clamp-2 leading-relaxed">{job.prompt}</p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#9CA3AF] tabular-nums">
                    <span className="font-mono">{job.resolution}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{job.duration}s</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{job.aspectRatio}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatRelativeTime(job.createdAt)}</span>
                  </div>
                  <div className="mt-auto flex items-center gap-2 pt-2 border-t border-[#262A34]">
                    <button
                      type="button"
                      onClick={() => onPreview(job)}
                      className="min-h-[40px] flex-1 px-3 text-xs font-medium rounded-lg border border-[#262A34] text-[#F4F5F7] hover:bg-[#1A1D24] transition-colors whitespace-nowrap"
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload(job)}
                      disabled={downloadingId === job.id}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold rounded-lg bg-[#1A1D24] text-[#E8A317] hover:bg-[#242832] disabled:opacity-60 transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {downloadingId === job.id ? 'Saving…' : 'MP4'}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
