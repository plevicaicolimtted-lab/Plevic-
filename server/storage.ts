import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { StorageSummary } from '../shared/types.ts';
import { sanitizeErrorMessage, validateOutboundUrl } from './security.ts';

const REQUIRED_STORAGE_ENV = [
  'STORAGE_BUCKET',
  'STORAGE_ACCESS_KEY_ID',
  'STORAGE_SECRET_ACCESS_KEY',
];

const MAX_VIDEO_UPLOAD_BYTES = 150 * 1024 * 1024;

interface ResolvedStorageConfig {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl?: string;
  prefix: string;
}

function getStorageConfig(): ResolvedStorageConfig | null {
  const bucket = process.env.STORAGE_BUCKET?.trim();
  const accessKeyId = process.env.STORAGE_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.STORAGE_SECRET_ACCESS_KEY?.trim();

  if (!bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }

  const endpoint = process.env.STORAGE_ENDPOINT?.trim() || undefined;
  if (endpoint) {
    validateOutboundUrl(endpoint, { allowHttp: false, allowPrivate: false });
  }

  const publicBaseUrl = process.env.STORAGE_PUBLIC_BASE_URL?.trim() || undefined;
  if (publicBaseUrl) {
    validateOutboundUrl(publicBaseUrl, { allowHttp: false, allowPrivate: false });
  }

  return {
    bucket,
    region: process.env.STORAGE_REGION?.trim() || 'auto',
    endpoint,
    accessKeyId,
    secretAccessKey,
    publicBaseUrl,
    prefix: (process.env.STORAGE_KEY_PREFIX?.trim() || 'videos').replace(/^\/+|\/+$/g, ''),
  };
}

export function getStorageSummary(): StorageSummary {
  const missingEnv = REQUIRED_STORAGE_ENV.filter((key) => !process.env[key]?.trim());
  const configured = missingEnv.length === 0;
  let endpointHost: string | null = null;
  if (process.env.STORAGE_ENDPOINT?.trim()) {
    try {
      endpointHost = new URL(process.env.STORAGE_ENDPOINT.trim()).host;
    } catch {
      endpointHost = null;
    }
  }

  return {
    configured,
    mode: configured ? 's3-compatible' : 'provider-temporary',
    bucket: configured ? process.env.STORAGE_BUCKET?.trim() || null : null,
    region: process.env.STORAGE_REGION?.trim() || (configured ? 'auto' : null),
    endpointHost,
    publicBaseUrlConfigured: Boolean(process.env.STORAGE_PUBLIC_BASE_URL?.trim()),
    requiredEnv: REQUIRED_STORAGE_ENV,
    missingEnv,
  };
}

export async function persistVideoToCloudStorage(
  jobId: string,
  sourceUrl: string
): Promise<{ videoUrl: string; storageKey: string; storageMode: 's3-compatible' } | null> {
  const config = getStorageConfig();
  if (!config) {
    return null;
  }

  const validatedSource = validateOutboundUrl(sourceUrl, {
    allowHttp: false,
    allowPrivate: false,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);

  let videoBuffer: Buffer;
  try {
    const response = await fetch(validatedSource.toString(), {
      method: 'GET',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch provider video (${response.status}).`);
    }
    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
      const length = Number.parseInt(contentLengthHeader, 10);
      if (!Number.isNaN(length) && length > MAX_VIDEO_UPLOAD_BYTES) {
        throw new Error('Generated video exceeds the 150 MB cloud storage upload limit.');
      }
    }
    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_VIDEO_UPLOAD_BYTES) {
      throw new Error('Generated video exceeds the 150 MB cloud storage upload limit.');
    }
    videoBuffer = Buffer.from(arrayBuffer);
  } finally {
    clearTimeout(timeout);
  }

  const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, '');
  const storageKey = `${config.prefix}/${safeId}.mp4`;

  const client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    forcePathStyle: process.env.STORAGE_FORCE_PATH_STYLE === 'true',
  });

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: storageKey,
        Body: videoBuffer,
        ContentType: 'video/mp4',
        CacheControl: 'public, max-age=31536000, immutable',
      })
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Cloud storage upload failed.';
    throw new Error(`Cloud storage upload failed: ${sanitizeErrorMessage(message)}`);
  }

  const publicUrl = config.publicBaseUrl
    ? `${config.publicBaseUrl.replace(/\/+$/, '')}/${storageKey}`
    : config.endpoint
      ? `${config.endpoint.replace(/\/+$/, '')}/${config.bucket}/${storageKey}`
      : `https://${config.bucket}.s3.${config.region}.amazonaws.com/${storageKey}`;

  return {
    videoUrl: publicUrl,
    storageKey,
    storageMode: 's3-compatible',
  };
}
