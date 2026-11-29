import type { ScreenshotOptions } from "./validation.ts";

export const CACHE_TTL_SECONDS = 3600;
export const CACHE_SWR_SECONDS = 86400;

export const CACHE_CONTROL_HEADER = `public, max-age=${CACHE_TTL_SECONDS}, stale-while-revalidate=${CACHE_SWR_SECONDS}`;
export const CACHE_STORAGE_CONTROL_HEADER = `public, max-age=${CACHE_TTL_SECONDS + CACHE_SWR_SECONDS}`;

export type CacheFreshness = "fresh" | "stale" | "expired";

/**
 * Builds a canonical Cache API Request keyed strictly by the normalized render options
 * (excluding volatile parameters like `nocache` or auth headers).
 */
export function buildCacheKeyRequest(
  requestUrl: string,
  options: Omit<ScreenshotOptions, "nocache">,
): Request {
  const origin = new URL(requestUrl).origin;
  const cacheUrl = new URL("/__cache/v1/screenshot", origin);
  cacheUrl.searchParams.set("url", options.targetUrl);
  cacheUrl.searchParams.set("width", String(options.width));
  cacheUrl.searchParams.set("height", String(options.height));
  cacheUrl.searchParams.set("fullPage", String(options.fullPage));
  cacheUrl.searchParams.set("format", options.format);
  cacheUrl.searchParams.set("theme", options.theme ?? "default");
  cacheUrl.searchParams.set("waitUntil", options.waitUntil);
  return new Request(cacheUrl.toString(), { method: "GET" });
}

/**
 * Computes a deterministic strong quoted SHA-256 ETag from screenshot bytes.
 */
export async function computeEtag(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hashArray = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < hashArray.length; i++) {
    hex += hashArray[i].toString(16).padStart(2, "0");
  }
  return `"${hex}"`;
}

function stripWeakPrefix(tag: string): string {
  return tag.startsWith("W/") ? tag.slice(2).trim() : tag;
}

function splitIfNoneMatchTags(headerValue: string): string[] {
  const tags: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < headerValue.length; i++) {
    const ch = headerValue[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === "," && !inQuotes) {
      const trimmed = current.trim();
      if (trimmed) tags.push(trimmed);
      current = "";
    } else {
      current += ch;
    }
  }

  const tail = current.trim();
  if (tail) tags.push(tail);
  return tags;
}

/**
 * Evaluates HTTP If-None-Match header against an ETag using RFC 9110 weak comparison.
 */
export function matchesIfNoneMatch(
  headerValue: string | null,
  currentEtag: string,
): boolean {
  if (!headerValue) return false;
  const trimmed = headerValue.trim();
  if (!trimmed) return false;
  if (trimmed === "*") return true;

  const targetOpaque = stripWeakPrefix(currentEtag.trim());
  const candidates = splitIfNoneMatchTags(trimmed);

  for (const candidate of candidates) {
    if (candidate === "*") return true;
    if (stripWeakPrefix(candidate) === targetOpaque) {
      return true;
    }
  }

  return false;
}

/**
 * Determines whether a cached response is fresh, stale (eligible for SWR), or expired.
 */
export function getCacheEntryFreshness(
  cached: Response,
  nowMs = Date.now(),
): CacheFreshness {
  const cachedAtRaw = cached.headers.get("X-Cached-At");
  let cachedAtMs = cachedAtRaw !== null ? Number(cachedAtRaw) : Number.NaN;

  if (!Number.isFinite(cachedAtMs)) {
    const dateRaw = cached.headers.get("Date");
    if (dateRaw) {
      cachedAtMs = Date.parse(dateRaw);
    }
  }

  if (!Number.isFinite(cachedAtMs)) {
    return "fresh";
  }

  const ageSeconds = Math.max(0, (nowMs - cachedAtMs) / 1000);
  if (ageSeconds <= CACHE_TTL_SECONDS) {
    return "fresh";
  }
  if (ageSeconds <= CACHE_TTL_SECONDS + CACHE_SWR_SECONDS) {
    return "stale";
  }
  return "expired";
}
