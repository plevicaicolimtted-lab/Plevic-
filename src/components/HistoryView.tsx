import { useMemo, useState } from 'react';
import { Download, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { JobStatus, VideoJobRecord } from '../../shared/types.ts';
import { formatDateTime } from '../lib/api.ts';
import { StatusText } from './StatusText.tsx';

interface HistoryViewProps {
  jobs: VideoJobRecord[];
  onRefreshAll: () => Promise<void>;
  onRefreshJob: (id: string) => Promise<void>;
  onPreview: (job: VideoJobRecord) => void;
  onDownload: (job: VideoJobRecord) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const STATUS_FILTERS: Array<{ value: 'all' | JobStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'queued', label: 'Queued' },
  { value: 'processing', label: 'Processing' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
];

export function HistoryView({
  jobs,
  onRefreshAll,
  onRefreshJob,
  onPreview,
  onDownload,
  onDelete,
}: HistoryViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | JobStatus>('all');
  const [search, setSearch] = useState('');
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((job) => {
      if (statusFilter !== 'all' && job.status !== statusFilter) return false;
      if (
        q &&
        !job.prompt.toLowerCase().includes(q) &&
        !job.id.toLowerCase().includes(q) &&
        !job.provider.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [jobs, statusFilter, search]);

  const counts = useMemo(
    () => ({
      total: jobs.length,
      completed: jobs.filter((j) => j.status === 'completed').length,
      active: jobs.filter((j) => j.status === 'queued' || j.status === 'processing').length,
      failed: jobs.filter((j) => j.status === 'failed').length,
    }),
    [jobs]
  );

  const handleRefreshAll = async () => {
    setActionError(null);
    setRefreshingAll(true);
    try {
      await onRefreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to refresh generation history.');
    } finally {
      setRefreshingAll(false);
    }
  };

  const handleAction = async (id: string, fn: () => Promise<void>) => {
    setActionError(null);
    setBusyId(id);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#262A34]">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F4F5F7]">Generation History</h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#9CA3AF] tabular-nums">
            <span>{counts.total} total</span>
            <span aria-hidden="true">·</span>
            <span>{counts.completed} completed</span>
            <span aria-hidden="true">·</span>
            <span>{counts.active} active</span>
            <span aria-hidden="true">·</span>
            <span>{counts.failed} failed</span>
          </div>
        </div>
        <button
          type="button"
          onClick={handleRefreshAll}
          disabled={refreshingAll}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-[#262A34] bg-[#121418] text-[#F4F5F7] hover:bg-[#1A1D24] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshingAll ? 'animate-spin' : ''}`} />
          Sync from server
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
            placeholder="Filter by prompt, provider, or ID…"
            className="w-full min-h-[44px] rounded-lg bg-[#121418] border border-[#262A34] pl-9 pr-3 text-sm text-[#F4F5F7] placeholder:text-[#6B7280] focus:border-[#E8A317] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#121418] border border-[#262A34] rounded-lg overflow-x-auto">
          {STATUS_FILTERS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setStatusFilter(opt.value)}
              className={`min-h-[38px] px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === opt.value
                  ? 'bg-[#1A1D24] text-[#F4F5F7]'
                  : 'text-[#9CA3AF] hover:text-[#F4F5F7]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {actionError && (
        <p className="text-xs text-red-400 bg-red-950/30 border border-red-900/50 rounded-lg px-3.5 py-2.5">
          {actionError}
        </p>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#262A34] bg-[#121418] px-6 py-14 text-center">
          <p className="text-sm font-medium text-[#F4F5F7]">No generation jobs recorded yet</p>
          <p className="text-xs text-[#9CA3AF] mt-1.5 max-w-md mx-auto">
            Every submitted Wan 2.2 request — including queued, completed, and failed provider errors — is logged here with full metadata.
          </p>
        </div>
      ) : (
        <div className="bg-[#121418] border border-[#262A34] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#262A34] text-xs font-medium text-[#9CA3AF]">
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 min-w-[220px]">Prompt</th>
                  <th className="px-4 py-3">Spec</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262A34] text-sm">
                {filtered.map((job) => (
                  <tr key={job.id} className="hover:bg-[#1A1D24]/60 transition-colors">
                    <td className="px-4 py-3 align-top">
                      <StatusText status={job.status} />
                    </td>
                    <td className="px-4 py-3 align-top">
                      <button
                        type="button"
                        onClick={() => onPreview(job)}
                        className="text-left text-xs text-[#F4F5F7] hover:text-[#E8A317] transition-colors line-clamp-2"
                      >
                        {job.prompt}
                      </button>
                      {job.errorMessage && (
                        <p className="text-xs text-red-400 mt-1 line-clamp-2">{job.errorMessage}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-[#9CA3AF] font-mono tabular-nums whitespace-nowrap">
                      {job.resolution} · {job.duration}s · {job.aspectRatio}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-[#9CA3AF] whitespace-nowrap">
                      {job.provider}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-[#9CA3AF] tabular-nums whitespace-nowrap">
                      {formatDateTime(job.createdAt)}
                    </td>
                    <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {(job.status === 'queued' || job.status === 'processing') && (
                          <button
                            type="button"
                            onClick={() => handleAction(job.id, () => onRefreshJob(job.id))}
                            disabled={busyId === job.id}
                            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#F4F5F7] hover:bg-[#262A34] transition-colors"
                            aria-label={`Refresh status for ${job.id}`}
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${busyId === job.id ? 'animate-spin' : ''}`} />
                          </button>
                        )}
                        {job.status === 'completed' && job.videoUrl && (
                          <button
                            type="button"
                            onClick={() => handleAction(job.id, () => onDownload(job))}
                            disabled={busyId === job.id}
                            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#E8A317] hover:bg-[#262A34] transition-colors"
                            aria-label={`Download MP4 for ${job.id}`}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleAction(job.id, () => onDelete(job.id))}
                          disabled={busyId === job.id}
                          className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-red-400 hover:bg-[#262A34] transition-colors"
                          aria-label={`Delete job ${job.id}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
