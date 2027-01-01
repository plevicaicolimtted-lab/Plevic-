import type {
  ApiErrorPayload,
  GenerateVideoRequest,
  JobStatus,
  ServerConfigStatus,
  VideoJobRecord,
} from '../../shared/types.ts';

const API_BASE_STORAGE_KEY = 'plevic_api_base_url';
const LOCAL_HISTORY_KEY = 'plevic_local_job_cache_v1';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly missingEnv?: string[];
  readonly setupHint?: string;
  readonly provider?: string | null;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.error || `Request failed with HTTP ${status}.`);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = payload.code || 'REQUEST_FAILED';
    this.missingEnv = payload.missingEnv;
    this.setupHint = payload.setupHint;
    this.provider = payload.provider;
  }
}

export function getDefaultApiBaseUrl(): string {
  const envBase = import.meta.env.VITE_API_BASE_URL;
  return typeof envBase === 'string' ? envBase.trim().replace(/\/+$/, '') : '';
}

export function sanitizeApiBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid URL starting with https:// (for example https://api.yourdomain.com).');
  }
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
    throw new Error('Backend URL must use https:// (http:// is allowed only for localhost).');
  }
  return trimmed;
}

export function loadStoredApiBaseUrl(): string {
  try {
    const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY);
    if (!saved) return getDefaultApiBaseUrl();
    return sanitizeApiBaseUrl(saved);
  } catch {
    return getDefaultApiBaseUrl();
  }
}

export function saveStoredApiBaseUrl(url: string): string {
  const cleaned = sanitizeApiBaseUrl(url);
  if (cleaned) {
    window.localStorage.setItem(API_BASE_STORAGE_KEY, cleaned);
  } else {
    window.localStorage.removeItem(API_BASE_STORAGE_KEY);
  }
  return cleaned;
}

export function loadCachedJobs(): VideoJobRecord[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCachedJobs(jobs: VideoJobRecord[]): void {
  try {
    window.localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(jobs.slice(0, 100)));
  } catch {
    // Ignore storage quota errors
  }
}

export interface ApiRequestOptions {
  baseUrl: string;
  accessToken: string;
}

function buildHeaders(accessToken: string, hasJsonBody: boolean): Record<string, string> {
  const headers: Record<string, string> = {};
  if (hasJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  if (accessToken.trim()) {
    headers.Authorization = `Bearer ${accessToken.trim()}`;
  }
  return headers;
}

async function requestJson<T>(
  path: string,
  options: ApiRequestOptions,
  init: RequestInit = {}
): Promise<T> {
  const url = `${options.baseUrl}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...buildHeaders(options.accessToken, Boolean(init.body)),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
  } catch {
    throw new ApiClientError(0, {
      error: options.baseUrl
        ? `Cannot reach backend server at ${options.baseUrl}. Check that the server is running and CORS_ORIGINS includes this site.`
        : 'Cannot reach the PLEVIC AI VIDEO backend server.',
      code: 'NETWORK_UNREACHABLE',
      setupHint:
        'If this frontend is hosted on GitHub Pages, set your deployed backend URL in API & Settings.',
    });
  }

  const contentType = response.headers.get('content-type') || '';
  let data: Record<string, unknown> = {};
  if (contentType.includes('application/json')) {
    data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  } else {
    const text = await response.text().catch(() => '');
    data = {
      error:
        text.slice(0, 200) ||
        'Backend returned a non-JSON response. Make sure the API server is running separately from GitHub Pages.',
      code: 'INVALID_RESPONSE',
    };
  }

  if (!response.ok) {
    throw new ApiClientError(response.status, {
      error: typeof data.error === 'string' ? data.error : `Request failed (HTTP ${response.status}).`,
      code: typeof data.code === 'string' ? data.code : 'REQUEST_FAILED',
      details: typeof data.details === 'string' ? data.details : undefined,
      missingEnv: Array.isArray(data.missingEnv)
        ? data.missingEnv.filter((item): item is string => typeof item === 'string')
        : undefined,
      provider: typeof data.provider === 'string' ? (data.provider as ApiErrorPayload['provider']) : null,
      setupHint: typeof data.setupHint === 'string' ? data.setupHint : undefined,
    });
  }

  return data as T;
}

export async function fetchHealth(baseUrl: string): Promise<{
  ok: boolean;
  authRequired: boolean;
  providerConfigured: boolean;
  activeProvider: string | null;
  storageConfigured: boolean;
}> {
  return requestJson('/api/health', { baseUrl, accessToken: '' });
}

export async function fetchConfigStatus(options: ApiRequestOptions): Promise<ServerConfigStatus> {
  return requestJson('/api/config/status', options);
}

export async function fetchJobs(
  options: ApiRequestOptions,
  status?: JobStatus
): Promise<{ jobs: VideoJobRecord[]; total: number }> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return requestJson(`/api/jobs${qs}`, options);
}

export async function fetchJob(options: ApiRequestOptions, id: string): Promise<{ job: VideoJobRecord }> {
  return requestJson(`/api/jobs/${encodeURIComponent(id)}`, options);
}

export async function refreshJob(options: ApiRequestOptions, id: string): Promise<{ job: VideoJobRecord }> {
  return requestJson(`/api/jobs/${encodeURIComponent(id)}/refresh`, options, { method: 'POST' });
}

export async function deleteJob(options: ApiRequestOptions, id: string): Promise<{ ok: boolean; id: string }> {
  return requestJson(`/api/jobs/${encodeURIComponent(id)}`, options, { method: 'DELETE' });
}

export async function submitGeneration(
  options: ApiRequestOptions,
  payload: GenerateVideoRequest
): Promise<{ job: VideoJobRecord }> {
  return requestJson('/api/generate', options, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function downloadVideoMp4(options: ApiRequestOptions, job: VideoJobRecord): Promise<void> {
  const url = `${options.baseUrl}/api/videos/${encodeURIComponent(job.id)}/download`;
  const response = await fetch(url, {
    method: 'GET',
    headers: buildHeaders(options.accessToken, false),
  });

  if (!response.ok) {
    const errPayload = (await response.json().catch(() => ({}))) as ApiErrorPayload;
    throw new ApiClientError(response.status, {
      error: errPayload.error || `Download failed (HTTP ${response.status}).`,
      code: errPayload.code || 'DOWNLOAD_FAILED',
    });
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = `plevic-ai-video-${job.id.replace(/[^a-zA-Z0-9_-]/g, '')}.mp4`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}

export function formatRelativeTime(iso: string): string {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function validateSafeMediaUrl(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
