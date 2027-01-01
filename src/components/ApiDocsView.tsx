import { useState } from 'react';
import { Check, CheckCircle2, Copy, ExternalLink, Lock, RefreshCw, Server, XCircle } from 'lucide-react';
import type { ServerConfigStatus } from '../../shared/types.ts';
import { sanitizeApiBaseUrl } from '../lib/api.ts';

interface ApiDocsViewProps {
  apiBaseUrl: string;
  accessToken: string;
  authRequired: boolean;
  backendReachable: boolean;
  config: ServerConfigStatus | null;
  configError: string | null;
  onUpdateConnection: (newBaseUrl: string, newToken: string) => Promise<void>;
}

const ENV_TEMPLATE = `WAN_PROVIDER="fal"
FAL_KEY="your_server_side_fal_api_key"

# Or switch providers anytime:
# WAN_PROVIDER="dashscope" | "replicate" | "runpod" | "custom"

# Optional S3-compatible Cloud Storage (Cloudflare R2 / AWS S3 / B2)
STORAGE_BUCKET="plevic-videos"
STORAGE_REGION="auto"
STORAGE_ENDPOINT="https://<account-id>.r2.cloudflarestorage.com"
STORAGE_ACCESS_KEY_ID="your_access_key"
STORAGE_SECRET_ACCESS_KEY="your_secret_key"
STORAGE_PUBLIC_BASE_URL="https://cdn.yourdomain.com"

# Frontend origin allowlist (for GitHub Pages)
CORS_ORIGINS="https://your-username.github.io"`;

const CUSTOM_WORKER_SPEC = `POST {WAN_CUSTOM_BASE_URL}/generate
Authorization: Bearer {WAN_CUSTOM_API_KEY}
Content-Type: application/json

{
  "mode": "text-to-video",
  "model": "wan-2.2-custom",
  "prompt": "Slow dolly shot over rain-slicked basalt stone at dusk",
  "resolution": "720p",
  "duration": 5,
  "aspect_ratio": "16:9",
  "width": 1280,
  "height": 720,
  "guidance_scale": 3.5,
  "seed": null,
  "image": null
}

// Required response (200 or 202):
{ "id": "job_abc123", "status": "queued" }

GET {WAN_CUSTOM_BASE_URL}/jobs/job_abc123
// Required response:
{
  "status": "completed",
  "progress": 100,
  "video_url": "https://storage.yourdomain.com/job_abc123.mp4"
}`;

export function ApiDocsView({
  apiBaseUrl,
  accessToken,
  authRequired,
  backendReachable,
  config,
  configError,
  onUpdateConnection,
}: ApiDocsViewProps) {
  const [draftUrl, setDraftUrl] = useState(apiBaseUrl);
  const [draftToken, setDraftToken] = useState(accessToken);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleSaveConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSaveMessage(null);
    let cleanedUrl = '';
    try {
      cleanedUrl = sanitizeApiBaseUrl(draftUrl);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Invalid backend URL.');
      return;
    }

    setSaving(true);
    try {
      await onUpdateConnection(cleanedUrl, draftToken.trim());
      setDraftUrl(cleanedUrl);
      setSaveMessage('Connection refreshed.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to connect to backend.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className="space-y-8 max-w-5xl">
      <div className="space-y-1.5 pb-5 border-b border-[#262A34]">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F4F5F7]">
          API Settings & Documentation
        </h1>
        <p className="text-xs text-[#9CA3AF] leading-relaxed max-w-2xl">
          All secret Wan 2.2 API keys and cloud storage credentials stay exclusively on your backend server — never in browser code.
        </p>
      </div>

      {/* Section 1: Backend Connection */}
      <section className="bg-[#121418] border border-[#262A34] rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Server className="w-4 h-4 text-[#E8A317]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[#F4F5F7]">Backend Server Connection</h2>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
              backendReachable ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {backendReachable ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                Reachable
              </>
            ) : (
              <>
                <XCircle className="w-3.5 h-3.5" />
                Unreachable
              </>
            )}
          </span>
        </div>

        <form onSubmit={handleSaveConnection} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="api-base-url" className="block text-xs font-medium text-[#F4F5F7]">
                Backend API Base URL
              </label>
              <input
                id="api-base-url"
                type="url"
                value={draftUrl}
                onChange={(e) => setDraftUrl(e.target.value)}
                placeholder="Leave blank for same-origin server"
                className="w-full min-h-[44px] rounded-lg bg-[#0A0B0D] border border-[#262A34] px-3 text-sm font-mono text-[#F4F5F7] placeholder:text-[#6B7280] focus:border-[#E8A317] focus:outline-none"
              />
              <p className="text-xs text-[#9CA3AF]">
                Required when deploying this frontend separately on GitHub Pages.
              </p>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="api-access-token" className="flex items-center gap-1.5 text-xs font-medium text-[#F4F5F7]">
                <Lock className="w-3 h-3 text-[#9CA3AF]" aria-hidden="true" />
                Server Access Token {authRequired ? '(Required)' : '(Optional)'}
              </label>
              <input
                id="api-access-token"
                type="password"
                value={draftToken}
                onChange={(e) => setDraftToken(e.target.value)}
                placeholder="Matches PLEVIC_ACCESS_TOKEN on server"
                autoComplete="off"
                className="w-full min-h-[44px] rounded-lg bg-[#0A0B0D] border border-[#262A34] px-3 text-sm font-mono text-[#F4F5F7] placeholder:text-[#6B7280] focus:border-[#E8A317] focus:outline-none"
              />
              <p className="text-xs text-[#9CA3AF]">
                Held only in memory for this session; never saved to localStorage.
              </p>
            </div>
          </div>

          {saveError && <p className="text-xs text-red-400">{saveError}</p>}
          {configError && !saveError && <p className="text-xs text-red-400">{configError}</p>}
          {saveMessage && <p className="text-xs text-emerald-400">{saveMessage}</p>}

          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold rounded-lg bg-[#E8A317] text-[#0A0B0D] hover:bg-[#F5B731] disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${saving ? 'animate-spin' : ''}`} />
            {saving ? 'Checking…' : 'Save & test connection'}
          </button>
        </form>
      </section>

      {/* Section 2: Wan 2.2 Providers */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-[#F4F5F7]">Pluggable Wan 2.2 GPU Providers</h2>
          <p className="text-xs text-[#9CA3AF]">
            Switch GPU backends anytime by updating <span className="font-mono text-[#F4F5F7]">WAN_PROVIDER</span> and credentials on your server. Managed providers charge per generation according to their GPU pricing — no unlimited free generation is claimed.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(config?.providers || []).map((provider) => (
            <div
              key={provider.id}
              className={`bg-[#121418] border rounded-xl p-5 flex flex-col gap-3 ${
                provider.active ? 'border-[#E8A317]/60' : 'border-[#262A34]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#F4F5F7]">{provider.label}</h3>
                  <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">{provider.description}</p>
                </div>
                <span
                  className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                    provider.configured ? 'text-emerald-400' : 'text-[#9CA3AF]'
                  }`}
                >
                  {provider.active ? 'Active' : provider.configured ? 'Ready' : 'Not set'}
                </span>
              </div>

              <div className="text-xs space-y-1 pt-2 border-t border-[#262A34]">
                <p className="text-[#9CA3AF]">
                  Required env:{' '}
                  <span className="font-mono text-[#F4F5F7]">{provider.requiredEnv.join(', ')}</span>
                </p>
                {provider.missingEnv.length > 0 && (
                  <p className="text-amber-300/90">
                    Missing: <span className="font-mono">{provider.missingEnv.join(', ')}</span>
                  </p>
                )}
              </div>

              <div className="mt-auto flex items-center justify-between gap-2 text-xs">
                <span className="text-[#9CA3AF]">{provider.notes}</span>
                {provider.docsUrl.startsWith('https://') && (
                  <a
                    href={provider.docsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#E8A317] hover:underline whitespace-nowrap shrink-0"
                  >
                    Docs <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>

        {!config && (
          <div className="bg-[#121418] border border-[#262A34] rounded-xl p-5 text-xs text-[#9CA3AF]">
            Connect to your backend server above to inspect live provider and cloud storage configuration status.
          </div>
        )}
      </section>

      {/* Section 3: Cloud Storage Status */}
      <section className="bg-[#121418] border border-[#262A34] rounded-xl p-5 sm:p-6 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[#F4F5F7]">Cloud Video Storage (S3-Compatible)</h2>
          <span
            className={`text-xs font-medium ${
              config?.storage.configured ? 'text-emerald-400' : 'text-[#E8A317]'
            }`}
          >
            {config?.storage.configured ? 'Connected' : 'Not configured'}
          </span>
        </div>
        <p className="text-xs text-[#9CA3AF] leading-relaxed">
          Works with Cloudflare R2 (zero egress fees), AWS S3, Backblaze B2, MinIO, and Google Cloud Storage S3-interoperability. When configured, finished MP4 clips are automatically downloaded from the GPU provider and archived permanently in your bucket. When not configured, playback relies on temporary provider URLs that may expire.
        </p>
        <div className="text-xs text-[#D1D5DB] font-mono bg-[#0A0B0D] border border-[#262A34] rounded-lg px-3.5 py-2.5">
          Required: STORAGE_BUCKET · STORAGE_ACCESS_KEY_ID · STORAGE_SECRET_ACCESS_KEY
          {config?.storage.bucket ? `  |  Active bucket: ${config.storage.bucket}` : ''}
        </div>
      </section>

      {/* Section 4: Environment Template */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-[#F4F5F7]">Backend Environment Template (.env)</h2>
          <button
            type="button"
            onClick={() => handleCopy('env', ENV_TEMPLATE)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-[#262A34] bg-[#121418] text-[#F4F5F7] hover:bg-[#1A1D24] transition-colors whitespace-nowrap"
          >
            {copiedKey === 'env' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKey === 'env' ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="bg-[#0A0B0D] border border-[#262A34] rounded-xl p-4 text-xs font-mono text-[#D1D5DB] overflow-x-auto leading-relaxed">
          {ENV_TEMPLATE}
        </pre>
      </section>

      {/* Section 5: REST Endpoints & Custom GPU Worker Contract */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-[#F4F5F7]">Custom GPU Worker Contract</h2>
          <button
            type="button"
            onClick={() => handleCopy('worker', CUSTOM_WORKER_SPEC)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-[#262A34] bg-[#121418] text-[#F4F5F7] hover:bg-[#1A1D24] transition-colors whitespace-nowrap"
          >
            {copiedKey === 'worker' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKey === 'worker' ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="bg-[#0A0B0D] border border-[#262A34] rounded-xl p-4 text-xs font-mono text-[#D1D5DB] overflow-x-auto leading-relaxed">
          {CUSTOM_WORKER_SPEC}
        </pre>

        <div className="bg-[#121418] border border-[#262A34] rounded-xl overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#262A34] text-[#9CA3AF]">
                <th className="px-4 py-2.5">Method</th>
                <th className="px-4 py-2.5">Endpoint</th>
                <th className="px-4 py-2.5">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262A34] font-mono">
              <tr>
                <td className="px-4 py-2.5 text-emerald-400">GET</td>
                <td className="px-4 py-2.5 text-[#F4F5F7]">/api/health</td>
                <td className="px-4 py-2.5 font-sans text-[#9CA3AF]">Public uptime and configuration probe</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-emerald-400">GET</td>
                <td className="px-4 py-2.5 text-[#F4F5F7]">/api/config/status</td>
                <td className="px-4 py-2.5 font-sans text-[#9CA3AF]">Provider readiness and storage mode (no secrets exposed)</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-[#E8A317]">POST</td>
                <td className="px-4 py-2.5 text-[#F4F5F7]">/api/generate</td>
                <td className="px-4 py-2.5 font-sans text-[#9CA3AF]">Submit text-to-video or image-to-video job (returns 503 if unconfigured)</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-emerald-400">GET</td>
                <td className="px-4 py-2.5 text-[#F4F5F7]">/api/jobs</td>
                <td className="px-4 py-2.5 font-sans text-[#9CA3AF]">List generation history with optional status filter</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-emerald-400">GET</td>
                <td className="px-4 py-2.5 text-[#F4F5F7]">/api/jobs/:id</td>
                <td className="px-4 py-2.5 font-sans text-[#9CA3AF]">Poll active Wan 2.2 job and archive finished MP4</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-emerald-400">GET</td>
                <td className="px-4 py-2.5 text-[#F4F5F7]">/api/videos/:id/download</td>
                <td className="px-4 py-2.5 font-sans text-[#9CA3AF]">Stream MP4 attachment safely for Android Chrome downloads</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 6: Ownership & Deployment */}
      <section className="bg-[#121418] border border-[#262A34] rounded-xl p-5 sm:p-6 space-y-3">
        <h2 className="text-base font-semibold text-[#F4F5F7]">Independent Deployment Guide</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-[#9CA3AF] leading-relaxed">
          <div className="space-y-1.5">
            <p className="font-semibold text-[#F4F5F7]">Frontend on GitHub Pages</p>
            <p>
              Set the <span className="font-mono text-[#F4F5F7]">VITE_API_BASE_URL</span> repository variable to your deployed backend HTTPS URL. The included <span className="font-mono text-[#F4F5F7]">.github/workflows/deploy-pages.yml</span> builds and publishes static assets automatically.
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-[#F4F5F7]">Backend on Render / Railway / Cloud Run / Fly.io</p>
            <p>
              Deploy the repository using the included <span className="font-mono text-[#F4F5F7]">Dockerfile</span> or <span className="font-mono text-[#F4F5F7]">npm start</span>. Set provider API keys, optional S3 storage credentials, and <span className="font-mono text-[#F4F5F7]">CORS_ORIGINS</span> strictly in server environment variables.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
