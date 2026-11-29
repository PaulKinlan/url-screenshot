import type { ScreenshotOptions } from "./validation.ts";

export const CACHE_TTL_SECONDS = 3600;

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
