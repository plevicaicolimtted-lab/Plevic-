/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Clock, Film, FolderOpen } from 'lucide-react';
import type { GenerateVideoRequest, ServerConfigStatus, VideoJobRecord } from '../shared/types.ts';
import { ApiDocsView } from './components/ApiDocsView.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { LibraryView } from './components/LibraryView.tsx';
import { StudioView } from './components/StudioView.tsx';
import { VideoPreviewModal } from './components/VideoPreviewModal.tsx';
import {
  ApiClientError,
  deleteJob,
  downloadVideoMp4,
  fetchConfigStatus,
  fetchHealth,
  fetchJob,
  fetchJobs,
  loadCachedJobs,
  loadStoredApiBaseUrl,
  refreshJob,
  saveCachedJobs,
  saveStoredApiBaseUrl,
  submitGeneration,
} from './lib/api.ts';

type NavTab = 'studio' | 'library' | 'history' | 'docs';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Film }> = [
  { id: 'studio', label: 'Studio', icon: Film },
  { id: 'library', label: 'Library', icon: FolderOpen },
  { id: 'history', label: 'History', icon: Clock },
  { id: 'docs', label: 'API & Docs', icon: BookOpen },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('studio');
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() => loadStoredApiBaseUrl());
  // Access token is intentionally held strictly in React memory (never persisted to localStorage)
  const [accessToken, setAccessToken] = useState<string>('');
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [backendReachable, setBackendReachable] = useState<boolean>(true);
  const [config, setConfig] = useState<ServerConfigStatus | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  const [jobs, setJobs] = useState<VideoJobRecord[]>(() => loadCachedJobs());
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [previewJobId, setPreviewJobId] = useState<string | null>(null);

  const apiOptions = useMemo(
    () => ({ baseUrl: apiBaseUrl, accessToken }),
    [apiBaseUrl, accessToken]
  );

  const activeJob = useMemo(
    () => (activeJobId ? jobs.find((j) => j.id === activeJobId) ?? null : null),
    [jobs, activeJobId]
  );

  const previewJob = useMemo(
    () => (previewJobId ? jobs.find((j) => j.id === previewJobId) ?? null : null),
    [jobs, previewJobId]
  );

  const syncJobsState = useCallback((nextJobs: VideoJobRecord[]) => {
    setJobs(nextJobs);
    saveCachedJobs(nextJobs);
  }, []);

  const loadBackendState = useCallback(
    async (baseUrlOverride?: string, tokenOverride?: string) => {
      const targetBase = baseUrlOverride !== undefined ? baseUrlOverride : apiBaseUrl;
      const targetToken = tokenOverride !== undefined ? tokenOverride : accessToken;
      const opts = { baseUrl: targetBase, accessToken: targetToken };

      try {
        const health = await fetchHealth(targetBase);
        setBackendReachable(true);
        setAuthRequired(health.authRequired);

        try {
          const [cfg, list] = await Promise.all([fetchConfigStatus(opts), fetchJobs(opts)]);
          setConfig(cfg);
          setConfigError(null);
          syncJobsState(list.jobs);
        } catch (err) {
          if (err instanceof ApiClientError && err.status === 401) {
            setConfig(null);
            setConfigError(
              'This backend requires an access token. Enter PLEVIC_ACCESS_TOKEN in API & Docs to connect.'
            );
          } else {
            setConfigError(err instanceof Error ? err.message : 'Unable to fetch server configuration.');
          }
          throw err;
        }
      } catch (err) {
        if (!(err instanceof ApiClientError && err.status === 401)) {
          setBackendReachable(false);
          setConfig(null);
          setConfigError(err instanceof Error ? err.message : 'Cannot reach backend server.');
        }
      }
    },
    [apiBaseUrl, accessToken, syncJobsState]
  );

  useEffect(() => {
    void loadBackendState();
  }, [loadBackendState]);

  // Poll any queued/processing jobs while tab is visible
  const pollingRef = useRef(false);
  useEffect(() => {
    const activeIds = jobs
      .filter((j) => j.status === 'queued' || j.status === 'processing')
      .map((j) => j.id);
    if (activeIds.length === 0 || !backendReachable) return;

    const timer = window.setInterval(async () => {
      if (pollingRef.current || document.hidden) return;
      pollingRef.current = true;
      try {
        const updates = await Promise.all(
          activeIds.slice(0, 5).map((id) => fetchJob(apiOptions, id).then((r) => r.job).catch(() => null))
        );
        const validUpdates = updates.filter((u): u is VideoJobRecord => u !== null);
        if (validUpdates.length > 0) {
          setJobs((prev) => {
            const byId = new Map(validUpdates.map((item) => [item.id, item]));
            const next = prev.map((existing) => byId.get(existing.id) ?? existing);
            saveCachedJobs(next);
            return next;
          });
        }
      } finally {
        pollingRef.current = false;
      }
    }, 5000);

    return () => window.clearInterval(timer);
  }, [jobs, backendReachable, apiOptions]);

  const handleSubmitGeneration = useCallback(
    async (payload: GenerateVideoRequest): Promise<VideoJobRecord> => {
      const { job } = await submitGeneration(apiOptions, payload);
      setJobs((prev) => {
        const next = [job, ...prev.filter((item) => item.id !== job.id)];
        saveCachedJobs(next);
        return next;
      });
      return job;
    },
    [apiOptions]
  );

  const handleRefreshJob = useCallback(
    async (id: string) => {
      const { job } = await refreshJob(apiOptions, id);
      setJobs((prev) => {
        const next = prev.map((item) => (item.id === id ? job : item));
        saveCachedJobs(next);
        return next;
      });
    },
    [apiOptions]
  );

  const handleRefreshAll = useCallback(async () => {
    const { jobs: remoteJobs } = await fetchJobs(apiOptions);
    syncJobsState(remoteJobs);
  }, [apiOptions, syncJobsState]);

  const handleDeleteJob = useCallback(
    async (id: string) => {
      if (backendReachable) {
        await deleteJob(apiOptions, id).catch((err) => {
          if (!(err instanceof ApiClientError && err.status === 404)) throw err;
        });
      }
      setJobs((prev) => {
        const next = prev.filter((item) => item.id !== id);
        saveCachedJobs(next);
        return next;
      });
      if (activeJobId === id) setActiveJobId(null);
      if (previewJobId === id) setPreviewJobId(null);
    },
    [apiOptions, backendReachable, activeJobId, previewJobId]
  );

  const handleDownload = useCallback(
    async (job: VideoJobRecord) => {
      await downloadVideoMp4(apiOptions, job);
    },
    [apiOptions]
  );

  const handleUpdateConnection = useCallback(
    async (newBaseUrl: string, newToken: string) => {
      const savedBase = saveStoredApiBaseUrl(newBaseUrl);
      setApiBaseUrl(savedBase);
      setAccessToken(newToken);
      const opts = { baseUrl: savedBase, accessToken: newToken };
      const health = await fetchHealth(savedBase);
      setBackendReachable(true);
      setAuthRequired(health.authRequired);
      const [cfg, list] = await Promise.all([fetchConfigStatus(opts), fetchJobs(opts)]);
      setConfig(cfg);
      setConfigError(null);
      syncJobsState(list.jobs);
    },
    [syncJobsState]
  );

  const completedCount = useMemo(
    () => jobs.filter((j) => j.status === 'completed' && Boolean(j.videoUrl)).length,
    [jobs]
  );

  return (
    <div className="min-h-screen bg-[#0A0B0D] text-[#F4F5F7] flex flex-col md:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex md:w-60 md:flex-col md:fixed md:inset-y-0 border-r border-[#262A34] bg-[#0E1014]">
        <div className="h-16 px-6 flex items-center border-b border-[#262A34]">
          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className="font-display text-sm font-bold tracking-wider text-[#F4F5F7] whitespace-nowrap shrink-0"
          >
            PLEVIC AI VIDEO
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[44px] flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#1A1D24] text-[#F4F5F7]'
                    : 'text-[#9CA3AF] hover:text-[#F4F5F7] hover:bg-[#14171D]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#E8A317]' : 'text-[#9CA3AF]'}`}
                    aria-hidden="true"
                  />
                  {item.label}
                </span>
                {item.id === 'library' && completedCount > 0 && (
                  <span className="text-xs font-mono tabular-nums text-[#9CA3AF]">{completedCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-5 border-t border-[#262A34] space-y-1.5 text-xs">
          <p className="text-[#9CA3AF]">Provider</p>
          <p className="font-medium text-[#F4F5F7] truncate">
            {config?.activeProvider
              ? config.activeProvider
              : backendReachable
                ? 'Not configured'
                : 'Backend offline'}
          </p>
          <p className="text-[#6B7280] pt-1">
            {config?.storage.configured ? 'Cloud storage ready' : 'Provider temp URLs'}
          </p>
        </div>
      </aside>

      {/* Mobile Compact Top Bar (48px) */}
      <header className="md:hidden sticky top-0 z-30 h-12 px-4 flex items-center justify-between border-b border-[#262A34] bg-[#0A0B0D]/95 backdrop-blur-md">
        <button
          type="button"
          onClick={() => setActiveTab('studio')}
          className="font-display text-sm font-bold tracking-wider text-[#F4F5F7] whitespace-nowrap shrink-0"
        >
          PLEVIC AI VIDEO
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('docs')}
          className="min-h-[44px] px-2 text-xs font-medium text-[#9CA3AF] hover:text-[#F4F5F7] whitespace-nowrap shrink-0"
        >
          {config?.providerConfigured ? config.activeProvider : 'Setup API'}
        </button>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 md:pl-60 pb-20 md:pb-10">
        <div className="w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
          {activeTab === 'studio' && (
            <StudioView
              config={config}
              backendReachable={backendReachable}
              configError={configError}
              activeJob={activeJob}
              onSelectActiveJob={(job) => setActiveJobId(job ? job.id : null)}
              onSubmitGeneration={handleSubmitGeneration}
              onRefreshJob={handleRefreshJob}
              onDownload={handleDownload}
              onOpenSettings={() => setActiveTab('docs')}
              onOpenLibrary={() => setActiveTab('library')}
              recentJobs={jobs}
            />
          )}

          {activeTab === 'library' && (
            <LibraryView
              jobs={jobs}
              onPreview={(job) => setPreviewJobId(job.id)}
              onDownload={handleDownload}
              onGoToStudio={() => setActiveTab('studio')}
            />
          )}

          {activeTab === 'history' && (
            <HistoryView
              jobs={jobs}
              onRefreshAll={handleRefreshAll}
              onRefreshJob={handleRefreshJob}
              onPreview={(job) => setPreviewJobId(job.id)}
              onDownload={handleDownload}
              onDelete={handleDeleteJob}
            />
          )}

          {activeTab === 'docs' && (
            <ApiDocsView
              apiBaseUrl={apiBaseUrl}
              accessToken={accessToken}
              authRequired={authRequired}
              backendReachable={backendReachable}
              config={config}
              configError={configError}
              onUpdateConnection={handleUpdateConnection}
            />
          )}
        </div>
      </main>

      {/* Mobile Compact Bottom Tab Bar (56px; top+bottom = 104px < 15% of mobile viewport) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0E1014]/95 backdrop-blur-md border-t border-[#262A34] pb-safe"
      >
        <div className="grid grid-cols-4 h-14">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                  isActive ? 'text-[#E8A317]' : 'text-[#9CA3AF]'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="text-[11px] font-medium leading-none whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Fullscreen / Sheet Video Preview Modal */}
      <VideoPreviewModal
        job={previewJob}
        onClose={() => setPreviewJobId(null)}
        onDownload={handleDownload}
        onDelete={handleDeleteJob}
      />
    </div>
  );
}
