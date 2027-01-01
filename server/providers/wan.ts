import {
  getDimensionsFor,
  type GenerateVideoRequest,
  type JobStatus,
  type ProviderId,
  type ProviderSummary,
  type VideoJobRecord,
} from '../../shared/types.ts';
import { sanitizeErrorMessage, validateOutboundUrl } from '../security.ts';

export interface ProviderSubmissionResult {
  provider: ProviderId;
  model: string;
  requestId: string;
  statusUrl?: string;
  responseUrl?: string;
  status: JobStatus;
  progress: number | null;
  statusMessage: string;
  videoUrl: string | null;
}

export interface ProviderPollResult {
  status: JobStatus;
  progress: number | null;
  statusMessage: string;
  videoUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

interface ProviderDefinition {
  id: ProviderId;
  label: string;
  description: string;
  requiredEnv: string[];
  optionalEnv: string[];
  docsUrl: string;
  notes: string;
}

const PROVIDER_DEFINITIONS: ProviderDefinition[] = [
  {
    id: 'fal',
    label: 'fal.ai (Wan 2.2 A14B)',
    description: 'Managed serverless GPU queue hosting Wan 2.2 text-to-video and image-to-video endpoints.',
    requiredEnv: ['FAL_KEY'],
    optionalEnv: ['FAL_WAN_T2V_MODEL', 'FAL_WAN_I2V_MODEL'],
    docsUrl: 'https://fal.ai/models/fal-ai/wan/v2.2-a14b/text-to-video/api',
    notes: 'Fastest managed Wan 2.2 onboarding. Pay-per-generation GPU billing.',
  },
  {
    id: 'dashscope',
    label: 'Alibaba Cloud DashScope (Model Studio)',
    description: 'Official Alibaba Cloud Model Studio API for Wan 2.2 video generation.',
    requiredEnv: ['DASHSCOPE_API_KEY'],
    optionalEnv: ['DASHSCOPE_BASE_URL', 'DASHSCOPE_WAN_T2V_MODEL', 'DASHSCOPE_WAN_I2V_MODEL'],
    docsUrl: 'https://www.alibabacloud.com/help/en/model-studio/',
    notes: 'Supports native Wan 2.2 models with region-selectable DashScope endpoints.',
  },
  {
    id: 'replicate',
    label: 'Replicate',
    description: 'Run Wan 2.2 community or official model versions via Replicate HTTP predictions API.',
    requiredEnv: ['REPLICATE_API_TOKEN', 'REPLICATE_WAN_T2V_MODEL'],
    optionalEnv: ['REPLICATE_WAN_I2V_MODEL'],
    docsUrl: 'https://replicate.com/docs/reference/http',
    notes: 'Set model slugs (e.g. wan-video/wan-2.2-t2v-a14b) in server env vars.',
  },
  {
    id: 'runpod',
    label: 'RunPod Serverless GPU',
    description: 'Deploy your own Wan 2.2 Docker worker on RunPod Serverless GPUs for full cost control.',
    requiredEnv: ['RUNPOD_API_KEY', 'RUNPOD_ENDPOINT_ID'],
    optionalEnv: [],
    docsUrl: 'https://docs.runpod.io/serverless/overview',
    notes: 'Ideal when scaling or running custom LoRAs on dedicated H100/A100/4090 workers.',
  },
  {
    id: 'custom',
    label: 'Custom REST / Self-Hosted GPU',
    description: 'Connect any private Wan 2.2 FastAPI, ComfyUI wrapper, or GPU microservice.',
    requiredEnv: ['WAN_CUSTOM_BASE_URL'],
    optionalEnv: ['WAN_CUSTOM_API_KEY', 'WAN_CUSTOM_MODEL', 'ALLOW_PRIVATE_CUSTOM_URL'],
    docsUrl: '#api-docs',
    notes: 'POST /generate and GET /jobs/:id JSON contract documented in API & Docs.',
  },
];

function getMissingEnv(keys: string[]): string[] {
  return keys.filter((key) => !process.env[key]?.trim());
}

export function getProviderSummaries(): ProviderSummary[] {
  const configuredPreferred = process.env.WAN_PROVIDER?.trim().toLowerCase() as ProviderId | undefined;
  const active = resolveActiveProvider();

  return PROVIDER_DEFINITIONS.map((def) => {
    const missingEnv = getMissingEnv(def.requiredEnv);
    const configured = missingEnv.length === 0;
    return {
      id: def.id,
      label: def.label,
      description: def.description,
      configured,
      active: active === def.id || (!active && configuredPreferred === def.id),
      requiredEnv: def.requiredEnv,
      missingEnv,
      optionalEnv: def.optionalEnv,
      supportsModes: ['text-to-video', 'image-to-video'],
      docsUrl: def.docsUrl,
      notes: def.notes,
    };
  });
}

export function resolveActiveProvider(override?: ProviderId): ProviderId | null {
  const explicit = override || (process.env.WAN_PROVIDER?.trim().toLowerCase() as ProviderId | undefined);
  if (explicit) {
    const def = PROVIDER_DEFINITIONS.find((item) => item.id === explicit);
    if (def && getMissingEnv(def.requiredEnv).length === 0) {
      return def.id;
    }
    return null;
  }

  for (const def of PROVIDER_DEFINITIONS) {
    if (getMissingEnv(def.requiredEnv).length === 0) {
      return def.id;
    }
  }
  return null;
}

export function getPreferredModelName(provider: ProviderId, mode: 'text-to-video' | 'image-to-video'): string {
  switch (provider) {
    case 'fal':
      return mode === 'image-to-video'
        ? process.env.FAL_WAN_I2V_MODEL?.trim() || 'fal-ai/wan/v2.2-a14b/image-to-video'
        : process.env.FAL_WAN_T2V_MODEL?.trim() || 'fal-ai/wan/v2.2-a14b/text-to-video';
    case 'dashscope':
      return mode === 'image-to-video'
        ? process.env.DASHSCOPE_WAN_I2V_MODEL?.trim() || 'wan2.2-i2v-plus'
        : process.env.DASHSCOPE_WAN_T2V_MODEL?.trim() || 'wan2.2-t2v-plus';
    case 'replicate':
      return mode === 'image-to-video'
        ? process.env.REPLICATE_WAN_I2V_MODEL?.trim() || process.env.REPLICATE_WAN_T2V_MODEL?.trim() || 'wan-video/wan-2.2-i2v-a14b'
        : process.env.REPLICATE_WAN_T2V_MODEL?.trim() || 'wan-video/wan-2.2-t2v-a14b';
    case 'runpod':
      return `runpod:${process.env.RUNPOD_ENDPOINT_ID?.trim() || 'unconfigured'}`;
    case 'custom':
      return process.env.WAN_CUSTOM_MODEL?.trim() || 'wan-2.2-custom';
  }
}

export function getMissingEnvForProvider(provider?: ProviderId | null): string[] {
  const targetId = provider || (process.env.WAN_PROVIDER?.trim().toLowerCase() as ProviderId | undefined) || 'fal';
  const def = PROVIDER_DEFINITIONS.find((item) => item.id === targetId);
  return def ? getMissingEnv(def.requiredEnv) : ['FAL_KEY'];
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 30_000
): Promise<{ status: number; ok: boolean; data: Record<string, unknown> }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let data: Record<string, unknown> = {};
    if (text) {
      try {
        data = JSON.parse(text) as Record<string, unknown>;
      } catch {
        data = { raw: text.slice(0, 500) };
      }
    }
    return { status: response.status, ok: response.ok, data };
  } finally {
    clearTimeout(timer);
  }
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function readProviderError(data: Record<string, unknown>, fallback: string): string {
  const candidates = [
    data.error,
    data.message,
    data.detail,
    typeof data.raw === 'string' ? data.raw : null,
  ];
  for (const item of candidates) {
    if (typeof item === 'string' && item.trim()) {
      return sanitizeErrorMessage(item.trim());
    }
    if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).message === 'string') {
      return sanitizeErrorMessage(String((item as Record<string, unknown>).message));
    }
  }
  return sanitizeErrorMessage(fallback);
}

function mapFalResolution(resolution: GenerateVideoRequest['resolution']): string {
  if (resolution === '1080p') return '720p';
  return resolution;
}

export async function submitToWanProvider(
  provider: ProviderId,
  request: GenerateVideoRequest
): Promise<ProviderSubmissionResult> {
  const model = getPreferredModelName(provider, request.mode);
  const dims = getDimensionsFor(request.resolution, request.aspectRatio);

  if (provider === 'fal') {
    const apiKey = process.env.FAL_KEY?.trim();
    if (!apiKey) throw new Error('FAL_KEY is not configured on the server.');

    const payload: Record<string, unknown> = {
      prompt: request.prompt,
      aspect_ratio: request.aspectRatio,
      resolution: mapFalResolution(request.resolution),
      num_frames: request.duration === 10 ? 121 : request.duration === 8 ? 97 : 81,
      guidance_scale: request.guidanceScale ?? 3.5,
      enable_prompt_expansion: true,
    };
    if (request.negativePrompt?.trim()) {
      payload.negative_prompt = request.negativePrompt.trim();
    }
    if (typeof request.seed === 'number' && Number.isFinite(request.seed)) {
      payload.seed = Math.floor(request.seed);
    }
    if (request.mode === 'image-to-video') {
      if (!request.sourceImageDataUrl) {
        throw new Error('A source image is required for image-to-video generation.');
      }
      payload.image_url = request.sourceImageDataUrl;
    }

    const endpoint = `https://queue.fal.run/${model}`;
    validateOutboundUrl(endpoint, { allowedHosts: ['queue.fal.run'] });

    const res = await fetchJsonWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Key ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      throw new Error(readProviderError(res.data, `fal.ai returned HTTP ${res.status}.`));
    }

    const requestId = readString(res.data.request_id);
    if (!requestId) {
      throw new Error('fal.ai did not return a request_id for this generation job.');
    }

    return {
      provider: 'fal',
      model,
      requestId,
      statusUrl: readString(res.data.status_url) ?? `https://queue.fal.run/${model}/requests/${requestId}/status`,
      responseUrl: readString(res.data.response_url) ?? `https://queue.fal.run/${model}/requests/${requestId}`,
      status: 'queued',
      progress: 5,
      statusMessage: 'Submitted to fal.ai Wan 2.2 queue.',
      videoUrl: null,
    };
  }

  if (provider === 'dashscope') {
    const apiKey = process.env.DASHSCOPE_API_KEY?.trim();
    if (!apiKey) throw new Error('DASHSCOPE_API_KEY is not configured on the server.');

    const baseUrl = (process.env.DASHSCOPE_BASE_URL?.trim() || 'https://dashscope-intl.aliyuncs.com').replace(
      /\/+$/,
      ''
    );
    const endpoint = `${baseUrl}/api/v1/services/aigc/video-generation/video-synthesis`;
    validateOutboundUrl(endpoint);

    const input: Record<string, unknown> = { prompt: request.prompt };
    if (request.negativePrompt?.trim()) input.negative_prompt = request.negativePrompt.trim();
    if (request.mode === 'image-to-video') {
      if (!request.sourceImageDataUrl) {
        throw new Error('A source image is required for image-to-video generation.');
      }
      input.img_url = request.sourceImageDataUrl;
    }

    const parameters: Record<string, unknown> = {
      size: `${dims.width}*${dims.height}`,
      duration: request.duration,
      prompt_extend: true,
    };
    if (typeof request.seed === 'number' && Number.isFinite(request.seed)) {
      parameters.seed = Math.floor(request.seed);
    }

    const res = await fetchJsonWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'X-DashScope-Async': 'enable',
      },
      body: JSON.stringify({ model, input, parameters }),
    });

    if (!res.ok) {
      throw new Error(readProviderError(res.data, `DashScope returned HTTP ${res.status}.`));
    }

    const output = (res.data.output as Record<string, unknown> | undefined) ?? {};
    const taskId = readString(output.task_id);
    if (!taskId) {
      throw new Error('DashScope did not return a task_id for this video request.');
    }

    return {
      provider: 'dashscope',
      model,
      requestId: taskId,
      statusUrl: `${baseUrl}/api/v1/tasks/${encodeURIComponent(taskId)}`,
      status: 'queued',
      progress: 5,
      statusMessage: 'Submitted to DashScope Wan 2.2 queue.',
      videoUrl: null,
    };
  }

  if (provider === 'replicate') {
    const token = process.env.REPLICATE_API_TOKEN?.trim();
    if (!token) throw new Error('REPLICATE_API_TOKEN is not configured on the server.');

    const endpoint = `https://api.replicate.com/v1/models/${model}/predictions`;
    validateOutboundUrl(endpoint, { allowedHosts: ['api.replicate.com'] });

    const input: Record<string, unknown> = {
      prompt: request.prompt,
      aspect_ratio: request.aspectRatio,
      resolution: request.resolution,
      num_frames: request.duration === 10 ? 121 : request.duration === 8 ? 97 : 81,
    };
    if (request.negativePrompt?.trim()) input.negative_prompt = request.negativePrompt.trim();
    if (typeof request.seed === 'number' && Number.isFinite(request.seed)) input.seed = Math.floor(request.seed);
    if (request.mode === 'image-to-video') {
      if (!request.sourceImageDataUrl) {
        throw new Error('A source image is required for image-to-video generation.');
      }
      input.image = request.sourceImageDataUrl;
    }

    const res = await fetchJsonWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ input }),
    });

    if (!res.ok) {
      throw new Error(readProviderError(res.data, `Replicate returned HTTP ${res.status}.`));
    }

    const predictionId = readString(res.data.id);
    if (!predictionId) {
      throw new Error('Replicate did not return a prediction id.');
    }

    const urls = (res.data.urls as Record<string, unknown> | undefined) ?? {};
    return {
      provider: 'replicate',
      model,
      requestId: predictionId,
      statusUrl: readString(urls.get) ?? `https://api.replicate.com/v1/predictions/${encodeURIComponent(predictionId)}`,
      status: 'queued',
      progress: 5,
      statusMessage: 'Submitted to Replicate prediction queue.',
      videoUrl: null,
    };
  }

  if (provider === 'runpod') {
    const apiKey = process.env.RUNPOD_API_KEY?.trim();
    const endpointId = process.env.RUNPOD_ENDPOINT_ID?.trim();
    if (!apiKey || !endpointId) {
      throw new Error('RUNPOD_API_KEY and RUNPOD_ENDPOINT_ID must both be configured.');
    }

    const endpoint = `https://api.runpod.ai/v2/${encodeURIComponent(endpointId)}/run`;
    validateOutboundUrl(endpoint, { allowedHosts: ['api.runpod.ai'] });

    const res = await fetchJsonWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        input: {
          mode: request.mode,
          prompt: request.prompt,
          negative_prompt: request.negativePrompt || '',
          width: dims.width,
          height: dims.height,
          aspect_ratio: request.aspectRatio,
          resolution: request.resolution,
          duration: request.duration,
          guidance_scale: request.guidanceScale ?? 3.5,
          seed: request.seed ?? null,
          image_data_url: request.sourceImageDataUrl || null,
        },
      }),
    });

    if (!res.ok) {
      throw new Error(readProviderError(res.data, `RunPod returned HTTP ${res.status}.`));
    }

    const jobId = readString(res.data.id);
    if (!jobId) {
      throw new Error('RunPod did not return a job id.');
    }

    return {
      provider: 'runpod',
      model,
      requestId: jobId,
      statusUrl: `https://api.runpod.ai/v2/${encodeURIComponent(endpointId)}/status/${encodeURIComponent(jobId)}`,
      status: 'queued',
      progress: 5,
      statusMessage: 'Queued on RunPod Serverless GPU.',
      videoUrl: null,
    };
  }

  // Custom self-hosted REST GPU worker
  const baseUrl = process.env.WAN_CUSTOM_BASE_URL?.trim();
  if (!baseUrl) throw new Error('WAN_CUSTOM_BASE_URL is not configured on the server.');

  const allowPrivate = process.env.ALLOW_PRIVATE_CUSTOM_URL === 'true';
  const targetUrl = `${baseUrl.replace(/\/+$/, '')}/generate`;
  validateOutboundUrl(targetUrl, { allowHttp: allowPrivate, allowPrivate });

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const apiKey = process.env.WAN_CUSTOM_API_KEY?.trim();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetchJsonWithTimeout(targetUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      mode: request.mode,
      model,
      prompt: request.prompt,
      negative_prompt: request.negativePrompt || '',
      resolution: request.resolution,
      duration: request.duration,
      aspect_ratio: request.aspectRatio,
      width: dims.width,
      height: dims.height,
      guidance_scale: request.guidanceScale ?? 3.5,
      seed: request.seed ?? null,
      image: request.sourceImageDataUrl || null,
    }),
  });

  if (!res.ok) {
    throw new Error(readProviderError(res.data, `Custom Wan 2.2 worker returned HTTP ${res.status}.`));
  }

  const requestId = readString(res.data.id) || readString(res.data.job_id);
  const directVideoUrl = readString(res.data.video_url);
  if (!requestId) {
    throw new Error('Custom Wan 2.2 endpoint must return a JSON object with an "id" or "job_id" field.');
  }

  return {
    provider: 'custom',
    model,
    requestId,
    statusUrl: readString(res.data.status_url) ?? `${baseUrl.replace(/\/+$/, '')}/jobs/${encodeURIComponent(requestId)}`,
    status: directVideoUrl ? 'completed' : 'queued',
    progress: directVideoUrl ? 100 : 5,
    statusMessage: directVideoUrl ? 'Video completed.' : 'Submitted to custom Wan 2.2 worker.',
    videoUrl: directVideoUrl,
  };
}

export async function pollWanProviderJob(job: VideoJobRecord): Promise<ProviderPollResult> {
  if (job.status === 'completed' || job.status === 'failed') {
    return {
      status: job.status,
      progress: job.progress,
      statusMessage: job.statusMessage,
      videoUrl: job.videoUrl,
      errorCode: job.errorCode,
      errorMessage: job.errorMessage,
    };
  }

  if (job.provider === 'fal') {
    const apiKey = process.env.FAL_KEY?.trim();
    if (!apiKey) {
      return {
        status: 'failed',
        progress: null,
        statusMessage: 'Provider credentials missing.',
        videoUrl: null,
        errorCode: 'PROVIDER_NOT_CONFIGURED',
        errorMessage: 'FAL_KEY is no longer configured on the server.',
      };
    }

    const statusUrl =
      job.providerStatusUrl || `https://queue.fal.run/${job.providerModel}/requests/${job.providerRequestId}/status`;
    validateOutboundUrl(statusUrl, { allowedHosts: ['queue.fal.run'] });

    const statusRes = await fetchJsonWithTimeout(statusUrl, {
      method: 'GET',
      headers: { Authorization: `Key ${apiKey}` },
    });

    if (!statusRes.ok) {
      return {
        status: 'processing',
        progress: job.progress,
        statusMessage: readProviderError(statusRes.data, `Waiting on fal.ai (HTTP ${statusRes.status}).`),
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }

    const rawStatus = String(statusRes.data.status || '').toUpperCase();
    if (rawStatus === 'IN_QUEUE') {
      return {
        status: 'queued',
        progress: 12,
        statusMessage: 'Queued on fal.ai GPU cluster.',
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (rawStatus === 'IN_PROGRESS') {
      return {
        status: 'processing',
        progress: 55,
        statusMessage: 'Rendering Wan 2.2 video frames on fal.ai.',
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (rawStatus === 'COMPLETED') {
      const responseUrl =
        job.providerResponseUrl || `https://queue.fal.run/${job.providerModel}/requests/${job.providerRequestId}`;
      validateOutboundUrl(responseUrl, { allowedHosts: ['queue.fal.run'] });

      const finalRes = await fetchJsonWithTimeout(responseUrl, {
        method: 'GET',
        headers: { Authorization: `Key ${apiKey}` },
      });

      if (!finalRes.ok) {
        return {
          status: 'failed',
          progress: null,
          statusMessage: 'Failed to retrieve completed output.',
          videoUrl: null,
          errorCode: 'PROVIDER_RESULT_ERROR',
          errorMessage: readProviderError(finalRes.data, `fal.ai result fetch failed (HTTP ${finalRes.status}).`),
        };
      }

      const videoObj = (finalRes.data.video as Record<string, unknown> | undefined) ?? {};
      const videoUrl = readString(videoObj.url) || readString(finalRes.data.video_url);
      if (!videoUrl) {
        return {
          status: 'failed',
          progress: null,
          statusMessage: 'No MP4 output returned.',
          videoUrl: null,
          errorCode: 'EMPTY_OUTPUT',
          errorMessage: 'fal.ai completed the job without returning a video URL.',
        };
      }

      return {
        status: 'completed',
        progress: 100,
        statusMessage: 'Video generation complete.',
        videoUrl,
        errorCode: null,
        errorMessage: null,
      };
    }

    if (rawStatus === 'FAILED' || rawStatus === 'CANCELLED') {
      return {
        status: 'failed',
        progress: null,
        statusMessage: 'Generation failed on fal.ai.',
        videoUrl: null,
        errorCode: 'PROVIDER_JOB_FAILED',
        errorMessage: readProviderError(statusRes.data, 'fal.ai reported job failure.'),
      };
    }

    return {
      status: 'processing',
      progress: 30,
      statusMessage: `Status: ${rawStatus || 'processing'}.`,
      videoUrl: null,
      errorCode: null,
      errorMessage: null,
    };
  }

  if (job.provider === 'dashscope') {
    const apiKey = process.env.DASHSCOPE_API_KEY?.trim();
    if (!apiKey) {
      return {
        status: 'failed',
        progress: null,
        statusMessage: 'Provider credentials missing.',
        videoUrl: null,
        errorCode: 'PROVIDER_NOT_CONFIGURED',
        errorMessage: 'DASHSCOPE_API_KEY is not configured on the server.',
      };
    }

    const baseUrl = (process.env.DASHSCOPE_BASE_URL?.trim() || 'https://dashscope-intl.aliyuncs.com').replace(
      /\/+$/,
      ''
    );
    const statusUrl = job.providerStatusUrl || `${baseUrl}/api/v1/tasks/${encodeURIComponent(job.providerRequestId)}`;
    validateOutboundUrl(statusUrl);

    const res = await fetchJsonWithTimeout(statusUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
    });

    if (!res.ok) {
      return {
        status: 'processing',
        progress: job.progress,
        statusMessage: readProviderError(res.data, `Waiting on DashScope (HTTP ${res.status}).`),
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }

    const output = (res.data.output as Record<string, unknown> | undefined) ?? {};
    const taskStatus = String(output.task_status || '').toUpperCase();

    if (taskStatus === 'PENDING') {
      return {
        status: 'queued',
        progress: 12,
        statusMessage: 'Queued on Alibaba Cloud DashScope.',
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (taskStatus === 'RUNNING') {
      return {
        status: 'processing',
        progress: 55,
        statusMessage: 'Generating Wan 2.2 video on DashScope.',
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (taskStatus === 'SUCCEEDED') {
      const videoUrl = readString(output.video_url);
      if (!videoUrl) {
        return {
          status: 'failed',
          progress: null,
          statusMessage: 'No MP4 output returned.',
          videoUrl: null,
          errorCode: 'EMPTY_OUTPUT',
          errorMessage: 'DashScope completed without returning a video_url.',
        };
      }
      return {
        status: 'completed',
        progress: 100,
        statusMessage: 'Video generation complete.',
        videoUrl,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (taskStatus === 'FAILED' || taskStatus === 'CANCELED') {
      return {
        status: 'failed',
        progress: null,
        statusMessage: 'Generation failed on DashScope.',
        videoUrl: null,
        errorCode: 'PROVIDER_JOB_FAILED',
        errorMessage: readProviderError(output, 'DashScope task failed.'),
      };
    }

    return {
      status: 'processing',
      progress: 35,
      statusMessage: `Status: ${taskStatus || 'processing'}.`,
      videoUrl: null,
      errorCode: null,
      errorMessage: null,
    };
  }

  if (job.provider === 'replicate') {
    const token = process.env.REPLICATE_API_TOKEN?.trim();
    if (!token) {
      return {
        status: 'failed',
        progress: null,
        statusMessage: 'Provider credentials missing.',
        videoUrl: null,
        errorCode: 'PROVIDER_NOT_CONFIGURED',
        errorMessage: 'REPLICATE_API_TOKEN is not configured on the server.',
      };
    }

    const statusUrl =
      job.providerStatusUrl || `https://api.replicate.com/v1/predictions/${encodeURIComponent(job.providerRequestId)}`;
    validateOutboundUrl(statusUrl, { allowedHosts: ['api.replicate.com'] });

    const res = await fetchJsonWithTimeout(statusUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!res.ok) {
      return {
        status: 'processing',
        progress: job.progress,
        statusMessage: readProviderError(res.data, `Waiting on Replicate (HTTP ${res.status}).`),
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }

    const state = String(res.data.status || '').toLowerCase();
    if (state === 'starting') {
      return {
        status: 'queued',
        progress: 15,
        statusMessage: 'Warming Replicate GPU worker.',
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (state === 'processing') {
      return {
        status: 'processing',
        progress: 60,
        statusMessage: 'Rendering Wan 2.2 frames on Replicate.',
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (state === 'succeeded') {
      const output = res.data.output;
      const videoUrl =
        readString(output) || (Array.isArray(output) ? readString(output[0]) : null);
      if (!videoUrl) {
        return {
          status: 'failed',
          progress: null,
          statusMessage: 'No MP4 output returned.',
          videoUrl: null,
          errorCode: 'EMPTY_OUTPUT',
          errorMessage: 'Replicate succeeded without returning a video URL.',
        };
      }
      return {
        status: 'completed',
        progress: 100,
        statusMessage: 'Video generation complete.',
        videoUrl,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (state === 'failed' || state === 'canceled') {
      return {
        status: 'failed',
        progress: null,
        statusMessage: 'Generation failed on Replicate.',
        videoUrl: null,
        errorCode: 'PROVIDER_JOB_FAILED',
        errorMessage: readProviderError(res.data, 'Replicate prediction failed.'),
      };
    }

    return {
      status: 'processing',
      progress: 30,
      statusMessage: `Status: ${state || 'processing'}.`,
      videoUrl: null,
      errorCode: null,
      errorMessage: null,
    };
  }

  if (job.provider === 'runpod') {
    const apiKey = process.env.RUNPOD_API_KEY?.trim();
    const endpointId = process.env.RUNPOD_ENDPOINT_ID?.trim();
    if (!apiKey || !endpointId) {
      return {
        status: 'failed',
        progress: null,
        statusMessage: 'Provider credentials missing.',
        videoUrl: null,
        errorCode: 'PROVIDER_NOT_CONFIGURED',
        errorMessage: 'RUNPOD_API_KEY and RUNPOD_ENDPOINT_ID must be configured.',
      };
    }

    const statusUrl =
      job.providerStatusUrl ||
      `https://api.runpod.ai/v2/${encodeURIComponent(endpointId)}/status/${encodeURIComponent(job.providerRequestId)}`;
    validateOutboundUrl(statusUrl, { allowedHosts: ['api.runpod.ai'] });

    const res = await fetchJsonWithTimeout(statusUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
    });

    if (!res.ok) {
      return {
        status: 'processing',
        progress: job.progress,
        statusMessage: readProviderError(res.data, `Waiting on RunPod (HTTP ${res.status}).`),
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }

    const state = String(res.data.status || '').toUpperCase();
    if (state === 'IN_QUEUE') {
      return {
        status: 'queued',
        progress: 10,
        statusMessage: 'Queued on RunPod Serverless.',
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (state === 'IN_PROGRESS') {
      return {
        status: 'processing',
        progress: 55,
        statusMessage: 'Rendering on RunPod GPU worker.',
        videoUrl: null,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (state === 'COMPLETED') {
      const output = (res.data.output as Record<string, unknown> | undefined) ?? {};
      const videoUrl = readString(output.video_url) || readString(output.url);
      if (!videoUrl) {
        return {
          status: 'failed',
          progress: null,
          statusMessage: 'No MP4 output returned.',
          videoUrl: null,
          errorCode: 'EMPTY_OUTPUT',
          errorMessage: 'RunPod completed without returning output.video_url.',
        };
      }
      return {
        status: 'completed',
        progress: 100,
        statusMessage: 'Video generation complete.',
        videoUrl,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (state === 'FAILED' || state === 'CANCELLED' || state === 'TIMED_OUT') {
      return {
        status: 'failed',
        progress: null,
        statusMessage: 'Generation failed on RunPod.',
        videoUrl: null,
        errorCode: 'PROVIDER_JOB_FAILED',
        errorMessage: readProviderError(res.data, `RunPod job ended with status ${state}.`),
      };
    }

    return {
      status: 'processing',
      progress: 35,
      statusMessage: `Status: ${state || 'processing'}.`,
      videoUrl: null,
      errorCode: null,
      errorMessage: null,
    };
  }

  // Custom self-hosted REST GPU worker
  const allowPrivate = process.env.ALLOW_PRIVATE_CUSTOM_URL === 'true';
  const baseUrl = process.env.WAN_CUSTOM_BASE_URL?.trim();
  const statusUrl =
    job.providerStatusUrl ||
    (baseUrl ? `${baseUrl.replace(/\/+$/, '')}/jobs/${encodeURIComponent(job.providerRequestId)}` : '');
  if (!statusUrl) {
    return {
      status: 'failed',
      progress: null,
      statusMessage: 'Custom worker URL missing.',
      videoUrl: null,
      errorCode: 'PROVIDER_NOT_CONFIGURED',
      errorMessage: 'WAN_CUSTOM_BASE_URL is not configured.',
    };
  }

  validateOutboundUrl(statusUrl, { allowHttp: allowPrivate, allowPrivate });
  const headers: Record<string, string> = {};
  const apiKey = process.env.WAN_CUSTOM_API_KEY?.trim();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetchJsonWithTimeout(statusUrl, { method: 'GET', headers });
  if (!res.ok) {
    return {
      status: 'processing',
      progress: job.progress,
      statusMessage: readProviderError(res.data, `Waiting on custom worker (HTTP ${res.status}).`),
      videoUrl: null,
      errorCode: null,
      errorMessage: null,
    };
  }

  const state = String(res.data.status || '').toLowerCase();
  if (state === 'completed' || state === 'succeeded') {
    const videoUrl = readString(res.data.video_url) || readString(res.data.url);
    if (!videoUrl) {
      return {
        status: 'failed',
        progress: null,
        statusMessage: 'No MP4 output returned.',
        videoUrl: null,
        errorCode: 'EMPTY_OUTPUT',
        errorMessage: 'Custom worker completed without returning video_url.',
      };
    }
    return {
      status: 'completed',
      progress: 100,
      statusMessage: 'Video generation complete.',
      videoUrl,
      errorCode: null,
      errorMessage: null,
    };
  }
  if (state === 'failed' || state === 'error') {
    return {
      status: 'failed',
      progress: null,
      statusMessage: 'Custom worker reported failure.',
      videoUrl: null,
      errorCode: 'PROVIDER_JOB_FAILED',
      errorMessage: readProviderError(res.data, 'Custom Wan 2.2 worker failed.'),
    };
  }

  const progress = typeof res.data.progress === 'number' ? Math.max(0, Math.min(100, res.data.progress)) : 45;
  return {
    status: state === 'queued' ? 'queued' : 'processing',
    progress,
    statusMessage: readString(res.data.message) || 'Rendering on custom Wan 2.2 GPU worker.',
    videoUrl: null,
    errorCode: null,
    errorMessage: null,
  };
}
