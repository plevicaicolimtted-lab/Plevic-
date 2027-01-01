import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import {
  MAX_IMAGE_BYTES,
  MAX_NEGATIVE_PROMPT_LENGTH,
  MAX_PROMPT_LENGTH,
  SUPPORTED_ASPECT_RATIOS,
  SUPPORTED_DURATIONS,
  SUPPORTED_RESOLUTIONS,
  type JobStatus,
  type ProviderId,
  type ServerConfigStatus,
  type VideoJobRecord,
} from './shared/types.ts';
import {
  getMissingEnvForProvider,
  getPreferredModelName,
  getProviderSummaries,
  pollWanProviderJob,
  resolveActiveProvider,
  submitToWanProvider,
} from './server/providers/wan.ts';
import {
  createRateLimiter,
  isAccessTokenConfigured,
  requireAccessToken,
  safeDownloadFilename,
  sanitizeErrorMessage,
  validateOutboundUrl,
} from './server/security.ts';
import { getStorageSummary, persistVideoToCloudStorage } from './server/storage.ts';
import { jobStore } from './server/store.ts';

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      // Allow same-host localhost origins during local development
      if (!IS_PROD && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        callback(null, true);
        return;
      }
      // Allow AI Studio preview origin when APP_URL matches
      if (process.env.APP_URL && origin === process.env.APP_URL.replace(/\/+$/, '')) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Plevic-Access-Token'],
    maxAge: 86400,
  })
);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '12mb' }));

const generateSchema = z.object({
  mode: z.enum(['text-to-video', 'image-to-video']),
  prompt: z.string().trim().min(3, 'Prompt must be at least 3 characters.').max(MAX_PROMPT_LENGTH),
  negativePrompt: z.string().trim().max(MAX_NEGATIVE_PROMPT_LENGTH).optional().default(''),
  resolution: z.enum(['480p', '720p', '1080p']),
  duration: z.union([z.literal(5), z.literal(8), z.literal(10)]),
  aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:3', '3:4']),
  seed: z.number().int().min(0).max(2147483647).nullable().optional(),
  guidanceScale: z.number().min(1).max(15).optional().default(3.5),
  sourceImageDataUrl: z.string().optional(),
  sourceImageName: z.string().max(120).optional(),
  providerOverride: z.enum(['fal', 'dashscope', 'replicate', 'runpod', 'custom']).optional(),
});

const generateRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: Number.parseInt(process.env.RATE_LIMIT_PER_MIN || '15', 10),
});

function validateImageDataUrl(dataUrl: string): void {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new Error('Source image must be a valid PNG, JPEG, or WebP data URL.');
  }
  const base64Payload = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.floor((base64Payload.length * 3) / 4);
  if (estimatedBytes > MAX_IMAGE_BYTES) {
    throw new Error('Source image exceeds the 8 MB limit. Please resize or compress it.');
  }
}

function buildConfigStatus(): ServerConfigStatus {
  const activeProvider = resolveActiveProvider();
  const providers = getProviderSummaries();
  const storage = getStorageSummary();

  return {
    ok: true,
    appName: 'PLEVIC AI VIDEO',
    timestamp: new Date().toISOString(),
    authRequired: isAccessTokenConfigured(),
    activeProvider,
    providerConfigured: Boolean(activeProvider),
    providerModel: activeProvider ? getPreferredModelName(activeProvider, 'text-to-video') : null,
    providers,
    storage,
    limits: {
      maxPromptLength: MAX_PROMPT_LENGTH,
      maxImageBytes: MAX_IMAGE_BYTES,
      supportedResolutions: SUPPORTED_RESOLUTIONS,
      supportedDurations: SUPPORTED_DURATIONS,
      supportedAspectRatios: SUPPORTED_ASPECT_RATIOS,
    },
    envExampleHint:
      'Set WAN_PROVIDER and provider credentials (e.g. FAL_KEY, DASHSCOPE_API_KEY, REPLICATE_API_TOKEN, or RUNPOD_API_KEY + RUNPOD_ENDPOINT_ID) in server environment variables.',
  };
}

async function syncJobWithProvider(job: VideoJobRecord): Promise<VideoJobRecord> {
  if (job.status === 'completed' || job.status === 'failed') {
    return job;
  }

  try {
    const result = await pollWanProviderJob(job);
    let finalVideoUrl = result.videoUrl;
    let storageMode = job.storageMode;
    let storageKey = job.storageKey;
    let statusMessage = result.statusMessage;

    if (result.status === 'completed' && result.videoUrl) {
      try {
        const stored = await persistVideoToCloudStorage(job.id, result.videoUrl);
        if (stored) {
          finalVideoUrl = stored.videoUrl;
          storageKey = stored.storageKey;
          storageMode = stored.storageMode;
          statusMessage = 'Video generated and archived to cloud storage.';
        } else {
          storageMode = 'provider-temporary';
          statusMessage =
            'Video generated. Cloud storage is not configured, so playback uses the temporary provider URL.';
        }
      } catch (storageError) {
        const reason = storageError instanceof Error ? storageError.message : 'Cloud storage error.';
        storageMode = 'provider-temporary';
        statusMessage = `Video ready from provider, but cloud archiving failed: ${sanitizeErrorMessage(reason)}`;
      }
    }

    const updated = jobStore.update(job.id, {
      status: result.status,
      progress: result.progress,
      statusMessage,
      errorCode: result.errorCode,
      errorMessage: result.errorMessage,
      videoUrl: finalVideoUrl,
      storageMode,
      storageKey,
      completedAt: result.status === 'completed' ? new Date().toISOString() : job.completedAt,
    });

    return updated ?? job;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to reach Wan 2.2 provider.';
    return (
      jobStore.update(job.id, {
        statusMessage: `Polling warning: ${sanitizeErrorMessage(message)}`,
      }) ?? job
    );
  }
}

app.get('/api/health', (_req: Request, res: Response) => {
  const activeProvider = resolveActiveProvider();
  res.json({
    ok: true,
    service: 'plevic-ai-video-api',
    authRequired: isAccessTokenConfigured(),
    providerConfigured: Boolean(activeProvider),
    activeProvider,
    storageConfigured: getStorageSummary().configured,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/config/status', requireAccessToken, (_req: Request, res: Response) => {
  res.json(buildConfigStatus());
});

app.get('/api/jobs', requireAccessToken, (req: Request, res: Response) => {
  const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
  const validStatuses: JobStatus[] = ['queued', 'processing', 'completed', 'failed'];
  const status = validStatuses.includes(rawStatus as JobStatus) ? (rawStatus as JobStatus) : undefined;
  const limit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 100;

  const jobs = jobStore.list({ status, limit: Number.isNaN(limit) ? 100 : limit });
  res.json({ jobs, total: jobs.length });
});

app.get('/api/jobs/:id', requireAccessToken, async (req: Request, res: Response) => {
  const id = String(req.params.id || '').trim();
  const job = jobStore.getById(id);
  if (!job) {
    res.status(404).json({ error: 'Generation job not found.', code: 'JOB_NOT_FOUND' });
    return;
  }

  const synced = await syncJobWithProvider(job);
  res.json({ job: synced });
});

app.post('/api/jobs/:id/refresh', requireAccessToken, async (req: Request, res: Response) => {
  const id = String(req.params.id || '').trim();
  const job = jobStore.getById(id);
  if (!job) {
    res.status(404).json({ error: 'Generation job not found.', code: 'JOB_NOT_FOUND' });
    return;
  }
  const synced = await syncJobWithProvider(job);
  res.json({ job: synced });
});

app.delete('/api/jobs/:id', requireAccessToken, (req: Request, res: Response) => {
  const id = String(req.params.id || '').trim();
  const removed = jobStore.delete(id);
  if (!removed) {
    res.status(404).json({ error: 'Generation job not found.', code: 'JOB_NOT_FOUND' });
    return;
  }
  res.json({ ok: true, id });
});

app.post('/api/generate', requireAccessToken, generateRateLimiter, async (req: Request, res: Response) => {
  const parsed = generateSchema.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    res.status(400).json({
      error: firstIssue?.message || 'Invalid video generation request.',
      code: 'VALIDATION_ERROR',
      details: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    });
    return;
  }

  const input = parsed.data;
  if (input.mode === 'image-to-video') {
    if (!input.sourceImageDataUrl) {
      res.status(400).json({
        error: 'Image-to-video mode requires a source image (PNG, JPEG, or WebP).',
        code: 'MISSING_SOURCE_IMAGE',
      });
      return;
    }
    try {
      validateImageDataUrl(input.sourceImageDataUrl);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid source image.',
        code: 'INVALID_SOURCE_IMAGE',
      });
      return;
    }
  }

  const provider: ProviderId | null = resolveActiveProvider(input.providerOverride);
  if (!provider) {
    const requested =
      input.providerOverride ||
      ((process.env.WAN_PROVIDER?.trim().toLowerCase() as ProviderId | undefined) || null);
    const missingEnv = getMissingEnvForProvider(requested);
    res.status(503).json({
      error:
        'No Wan 2.2 video-generation API provider is currently connected on the backend server. No video was generated.',
      code: 'PROVIDER_NOT_CONFIGURED',
      provider: requested,
      missingEnv,
      setupHint: `Configure ${missingEnv.join(', ')} in your backend environment variables (see API & Docs for provider setup instructions).`,
    });
    return;
  }

  try {
    const submission = await submitToWanProvider(provider, input);
    const now = new Date().toISOString();
    const id = `vid_${crypto.randomBytes(6).toString('hex')}`;

    let finalVideoUrl = submission.videoUrl;
    let storageMode: VideoJobRecord['storageMode'] = null;
    let storageKey: string | null = null;
    let statusMessage = submission.statusMessage;

    if (submission.status === 'completed' && submission.videoUrl) {
      const stored = await persistVideoToCloudStorage(id, submission.videoUrl).catch(() => null);
      if (stored) {
        finalVideoUrl = stored.videoUrl;
        storageKey = stored.storageKey;
        storageMode = stored.storageMode;
        statusMessage = 'Video generated and archived to cloud storage.';
      } else {
        storageMode = 'provider-temporary';
      }
    }

    const record: VideoJobRecord = {
      id,
      mode: input.mode,
      prompt: input.prompt,
      negativePrompt: input.negativePrompt || '',
      resolution: input.resolution,
      duration: input.duration,
      aspectRatio: input.aspectRatio,
      seed: input.seed ?? null,
      guidanceScale: input.guidanceScale ?? 3.5,
      provider: submission.provider,
      providerModel: submission.model,
      providerRequestId: submission.requestId,
      providerStatusUrl: submission.statusUrl,
      providerResponseUrl: submission.responseUrl,
      status: submission.status,
      progress: submission.progress,
      statusMessage,
      errorCode: null,
      errorMessage: null,
      videoUrl: finalVideoUrl,
      storageMode,
      storageKey,
      hasSourceImage: Boolean(input.sourceImageDataUrl),
      sourceImageName: input.sourceImageName || null,
      createdAt: now,
      updatedAt: now,
      completedAt: submission.status === 'completed' ? now : null,
    };

    jobStore.create(record);
    res.status(202).json({ job: record });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected provider error.';
    res.status(502).json({
      error: `Wan 2.2 provider request failed: ${sanitizeErrorMessage(message)}`,
      code: 'PROVIDER_REQUEST_FAILED',
      provider,
      setupHint: 'Verify your provider API key, GPU quota/billing balance, and model endpoint slug.',
    });
  }
});

app.get('/api/videos/:id/download', requireAccessToken, async (req: Request, res: Response) => {
  const id = String(req.params.id || '').trim();
  const job = jobStore.getById(id);
  if (!job || !job.videoUrl) {
    res.status(404).json({
      error: 'Completed video file not found for this job.',
      code: 'VIDEO_NOT_FOUND',
    });
    return;
  }

  try {
    const allowPrivate = job.provider === 'custom' && process.env.ALLOW_PRIVATE_CUSTOM_URL === 'true';
    const validatedUrl = validateOutboundUrl(job.videoUrl, {
      allowHttp: allowPrivate,
      allowPrivate,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    const upstream = await fetch(validatedUrl.toString(), { signal: controller.signal });
    clearTimeout(timer);

    if (!upstream.ok || !upstream.body) {
      res.status(502).json({
        error: `Upstream video host returned HTTP ${upstream.status}. The temporary provider link may have expired.`,
        code: 'UPSTREAM_MEDIA_ERROR',
      });
      return;
    }

    const filename = safeDownloadFilename(job.id);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }

    const nodeStream = Readable.fromWeb(upstream.body as never);
    nodeStream.on('error', () => {
      if (!res.headersSent) {
        res.status(502).end();
      } else {
        res.end();
      }
    });
    nodeStream.pipe(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to stream video download.';
    res.status(400).json({
      error: sanitizeErrorMessage(message),
      code: 'DOWNLOAD_FAILED',
    });
  }
});

// Unknown /api routes return structured JSON 404
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
});

async function start(): Promise<void> {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    const active = resolveActiveProvider();
    console.log(
      `[PLEVIC AI VIDEO] Server listening on port ${PORT} | Provider: ${active || 'not configured'} | Storage: ${getStorageSummary().mode}`
    );
  });
}

start().catch((err) => {
  console.error('[PLEVIC AI VIDEO] Fatal startup error:', err);
  process.exit(1);
});
