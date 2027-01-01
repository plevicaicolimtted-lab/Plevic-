import { useEffect, useState } from 'react';
import { Copy, Check, Download, Trash2, X, ExternalLink } from 'lucide-react';
import { getDimensionsFor, type VideoJobRecord } from '../../shared/types.ts';
import { formatDateTime, validateSafeMediaUrl } from '../lib/api.ts';
import { StatusText } from './StatusText.tsx';

interface VideoPreviewModalProps {
  job: VideoJobRecord | null;
  onClose: () => void;
  onDownload: (job: VideoJobRecord) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function VideoPreviewModal({ job, onClose, onDownload, onDelete }: VideoPreviewModalProps) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setConfirmDelete(false);
    setActionError(null);
    setCopied(false);
  }, [job?.id]);

  useEffect(() => {
    if (!job) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [job, onClose]);

  if (!job) return null;

  const safeUrl = validateSafeMediaUrl(job.videoUrl);
  const dims = getDimensionsFor(job.resolution, job.aspectRatio);

  const handleCopyUrl = async () => {
    if (!safeUrl) return;
    try {
      await navigator.clipboard.writeText(safeUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setActionError('Unable to copy URL in this browser context.');
    }
  };

  const handleDownloadClick = async () => {
    setActionError(null);
    setDownloading(true);
    try {
      await onDownload(job);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const handleDeleteConfirm = async () => {
    setActionError(null);
    try {
      await onDelete(job.id);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/80 backdrop-blur-sm p-0 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Video preview"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-[#121418] border border-[#262A34] rounded-t-2xl md:rounded-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="md:hidden w-10 h-1 bg-[#363C4A] rounded-full mx-auto mt-3" aria-hidden="true" />
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#262A34]">
          <div className="min-w-0">
            <div className="flex items-center gap-3 text-xs text-[#9CA3AF]">
              <StatusText status={job.status} />
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{job.id}</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="hidden sm:inline">{formatDateTime(job.createdAt)}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#9CA3AF] hover:text-[#F4F5F7] rounded-lg hover:bg-[#1A1D24] transition-colors shrink-0"
            aria-label="Close video preview"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {safeUrl ? (
            <div className="bg-black rounded-lg overflow-hidden border border-[#262A34] flex items-center justify-center">
              <video
                src={safeUrl}
                controls
                playsInline
                preload="metadata"
                className="w-full max-h-[55vh] object-contain"
              />
            </div>
          ) : (
            <div className="py-12 text-center border border-[#262A34] rounded-lg bg-[#0A0B0D]">
              <p className="text-sm text-[#9CA3AF]">No playable MP4 file is available for this job.</p>
              {job.errorMessage && (
                <p className="text-xs text-red-400 mt-2 max-w-lg mx-auto">{job.errorMessage}</p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <p className="text-sm text-[#F4F5F7] leading-relaxed">{job.prompt}</p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#9CA3AF] tabular-nums">
              <span>{job.mode === 'image-to-video' ? 'Image to Video' : 'Text to Video'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">
                {dims.width}×{dims.height}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{job.duration}s</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{job.aspectRatio}</span>
              <span aria-hidden="true">·</span>
              <span>{job.providerModel}</span>
              {job.storageMode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{job.storageMode === 's3-compatible' ? 'Cloud storage' : 'Temporary provider URL'}</span>
                </>
              )}
            </div>
          </div>

          {actionError && (
            <p className="text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded-lg px-3 py-2">
              {actionError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#262A34]">
            <div className="flex flex-wrap items-center gap-2">
              {safeUrl && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadClick}
                    disabled={downloading}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-[#E8A317] text-[#0A0B0D] hover:bg-[#F5B731] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    {downloading ? 'Downloading…' : 'Download MP4'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-[#262A34] text-[#F4F5F7] hover:bg-[#1A1D24] transition-colors whitespace-nowrap shrink-0"
                  >
                    {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    {copied ? 'Copied URL' : 'Copy link'}
                  </button>
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-[#262A34] text-[#9CA3AF] hover:text-[#F4F5F7] hover:bg-[#1A1D24] transition-colors whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Open
                  </a>
                </>
              )}
            </div>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[44px] inline-flex items-center gap-2 px-3 py-2 text-sm text-[#9CA3AF] hover:text-red-400 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-4 h-4" />
                Delete
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#9CA3AF]">Remove record?</span>
                <button
                  type="button"
                  onClick={handleDeleteConfirm}
                  className="min-h-[44px] px-3 py-2 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-500 whitespace-nowrap"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[44px] px-3 py-2 text-xs text-[#9CA3AF] hover:text-[#F4F5F7] whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
