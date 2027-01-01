export type GenerationMode = 'text-to-video' | 'image-to-video';

export type ProviderId = 'fal' | 'dashscope' | 'replicate' | 'runpod' | 'custom';

export type VideoResolution = '480p' | '720p' | '1080p';

export type VideoDuration = 5 | 8 | 10;

export type VideoAspectRatio = '16:9' | '9:16' | '1:1' | '4:3' | '3:4';

export type JobStatus = 'queued' | 'processing' | 'completed' | 'failed';

export type StorageMode = 's3-compatible' | 'provider-temporary';

export interface ResolutionDimensions {
  width: number;
  height: number;
}

export interface VideoJobRecord {
  id: string;
  mode: GenerationMode;
  prompt: string;
  negativePrompt: string;
  resolution: VideoResolution;
  duration: VideoDuration;
  aspectRatio: VideoAspectRatio;
  seed: number | null;
  guidanceScale: number;
  provider: ProviderId;
  providerModel: string;
  providerRequestId: string;
  providerStatusUrl?: string;
  providerResponseUrl?: string;
  status: JobStatus;
  progress: number | null;
  statusMessage: string;
  errorCode: string | null;
  errorMessage: string | null;
  videoUrl: string | null;
  storageMode: StorageMode | null;
  storageKey: string | null;
  hasSourceImage: boolean;
  sourceImageName: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface ProviderSummary {
  id: ProviderId;
  label: string;
  description: string;
  configured: boolean;
  active: boolean;
  requiredEnv: string[];
  missingEnv: string[];
  optionalEnv: string[];
  supportsModes: GenerationMode[];
  docsUrl: string;
  notes: string;
}

export interface StorageSummary {
  configured: boolean;
  mode: StorageMode;
  bucket: string | null;
  region: string | null;
  endpointHost: string | null;
  publicBaseUrlConfigured: boolean;
  requiredEnv: string[];
  missingEnv: string[];
}

export interface ServerConfigStatus {
  ok: boolean;
  appName: string;
  timestamp: string;
  authRequired: boolean;
  activeProvider: ProviderId | null;
  providerConfigured: boolean;
  providerModel: string | null;
  providers: ProviderSummary[];
  storage: StorageSummary;
  limits: {
    maxPromptLength: number;
    maxImageBytes: number;
    supportedResolutions: VideoResolution[];
    supportedDurations: VideoDuration[];
    supportedAspectRatios: VideoAspectRatio[];
  };
  envExampleHint: string;
}

export interface GenerateVideoRequest {
  mode: GenerationMode;
  prompt: string;
  negativePrompt?: string;
  resolution: VideoResolution;
  duration: VideoDuration;
  aspectRatio: VideoAspectRatio;
  seed?: number | null;
  guidanceScale?: number;
  sourceImageDataUrl?: string;
  sourceImageName?: string;
  providerOverride?: ProviderId;
}

export interface ApiErrorPayload {
  error: string;
  code: string;
  details?: string;
  missingEnv?: string[];
  provider?: ProviderId | null;
  setupHint?: string;
}

export const SUPPORTED_RESOLUTIONS: VideoResolution[] = ['480p', '720p', '1080p'];
export const SUPPORTED_DURATIONS: VideoDuration[] = [5, 8, 10];
export const SUPPORTED_ASPECT_RATIOS: VideoAspectRatio[] = ['16:9', '9:16', '1:1', '4:3', '3:4'];
export const MAX_PROMPT_LENGTH = 1800;
export const MAX_NEGATIVE_PROMPT_LENGTH = 800;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function getDimensionsFor(
  resolution: VideoResolution,
  aspectRatio: VideoAspectRatio
): ResolutionDimensions {
  const shortEdge = resolution === '480p' ? 480 : resolution === '720p' ? 720 : 1080;
  const round16 = (val: number) => Math.max(256, Math.round(val / 16) * 16);

  switch (aspectRatio) {
    case '16:9':
      return { width: round16((shortEdge * 16) / 9), height: round16(shortEdge) };
    case '9:16':
      return { width: round16(shortEdge), height: round16((shortEdge * 16) / 9) };
    case '1:1':
      return { width: round16(shortEdge), height: round16(shortEdge) };
    case '4:3':
      return { width: round16((shortEdge * 4) / 3), height: round16(shortEdge) };
    case '3:4':
      return { width: round16(shortEdge), height: round16((shortEdge * 4) / 3) };
  }
}
