import crypto from 'node:crypto';
import net from 'node:net';
import type { NextFunction, Request, Response } from 'express';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('fe80:')) return true;
  if (normalized.startsWith('::ffff:')) {
    const mappedV4 = normalized.slice('::ffff:'.length);
    if (net.isIPv4(mappedV4)) return isPrivateOrReservedIpv4(mappedV4);
  }
  return false;
}

export function validateOutboundUrl(
  rawUrl: string,
  options: { allowHttp?: boolean; allowPrivate?: boolean; allowedHosts?: string[] } = {}
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL syntax.');
  }

  const allowHttp = options.allowHttp ?? false;
  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    throw new Error('Only HTTPS URLs are permitted for external API and media requests.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not permitted.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!options.allowPrivate) {
    if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
      throw new Error('Refusing outbound request to a local or internal hostname.');
    }

    const ipVersion = net.isIP(hostname);
    if (ipVersion === 4 && isPrivateOrReservedIpv4(hostname)) {
      throw new Error('Refusing outbound request to a private or reserved IPv4 address.');
    }
    if (ipVersion === 6 && isPrivateOrReservedIpv6(hostname)) {
      throw new Error('Refusing outbound request to a private or reserved IPv6 address.');
    }
  }

  if (options.allowedHosts && options.allowedHosts.length > 0) {
    const allowed = options.allowedHosts.some((entry) => {
      const target = entry.toLowerCase();
      return hostname === target || hostname.endsWith(`.${target}`);
    });
    if (!allowed) {
      throw new Error(`Host "${hostname}" is not in the permitted provider allowlist.`);
    }
  }

  return parsed;
}

export function sanitizeErrorMessage(message: string): string {
  const secretKeys = [
    process.env.FAL_KEY,
    process.env.DASHSCOPE_API_KEY,
    process.env.REPLICATE_API_TOKEN,
    process.env.RUNPOD_API_KEY,
    process.env.WAN_CUSTOM_API_KEY,
    process.env.STORAGE_SECRET_ACCESS_KEY,
    process.env.STORAGE_ACCESS_KEY_ID,
    process.env.PLEVIC_ACCESS_TOKEN,
  ].filter((value): value is string => typeof value === 'string' && value.length >= 6);

  let cleaned = message;
  for (const secret of secretKeys) {
    cleaned = cleaned.split(secret).join('[REDACTED]');
  }
  if (cleaned.length > 600) {
    cleaned = `${cleaned.slice(0, 600)}…`;
  }
  return cleaned;
}

export function timingSafeTokenEqual(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function isAccessTokenConfigured(): boolean {
  return Boolean(process.env.PLEVIC_ACCESS_TOKEN && process.env.PLEVIC_ACCESS_TOKEN.trim().length > 0);
}

export function requireAccessToken(req: Request, res: Response, next: NextFunction): void {
  const expected = process.env.PLEVIC_ACCESS_TOKEN?.trim();
  if (!expected) {
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  const bearer =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';
  const xToken =
    typeof req.headers['x-plevic-access-token'] === 'string'
      ? req.headers['x-plevic-access-token'].trim()
      : '';

  const provided = bearer || xToken;
  if (!provided || !timingSafeTokenEqual(provided, expected)) {
    res.status(401).json({
      error: 'Valid server access token required.',
      code: 'UNAUTHORIZED',
      setupHint: 'Enter your PLEVIC_ACCESS_TOKEN in API Settings to authenticate requests.',
    });
    return;
  }

  next();
}

export function safeDownloadFilename(id: string): string {
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'video';
  return `plevic-ai-video-${safeId}.mp4`;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
    const existing = buckets.get(clientKey);

    if (!existing || now >= existing.resetAt) {
      buckets.set(clientKey, { count: 1, resetAt: now + options.windowMs });
      if (buckets.size > 5000) {
        for (const [key, bucket] of buckets.entries()) {
          if (now >= bucket.resetAt) buckets.delete(key);
        }
      }
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Rate limit reached. Please retry in ${retryAfterSec} seconds.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    existing.count += 1;
    next();
  };
}
