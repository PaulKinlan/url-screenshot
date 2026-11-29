import { type BrowserWorker } from "@cloudflare/puppeteer";
import { WorkerEntrypoint } from "cloudflare:workers";
import { isAuthorizedRequest } from "./auth.ts";
import {
  BrowserRenderError,
  captureScreenshot,
  SsrfBlockedError,
} from "./browser.ts";
import {
  buildCacheKeyRequest,
  CACHE_CONTROL_HEADER,
  CACHE_STORAGE_CONTROL_HEADER,
  computeEtag,
  getCacheEntryFreshness,
  matchesIfNoneMatch,
} from "./cache.ts";
import { renderLlmsTxt } from "./llms.ts";
import { renderStudioHtml } from "./ui.ts";
import {
  CONTENT_TYPES,
  MAX_HEIGHT,
  MAX_WIDTH,
  MIN_HEIGHT,
  MIN_WIDTH,
  parseScreenshotParams,
  validateTargetUrl,
  type ScreenshotOptions,
} from "./validation.ts";

export interface AppEnv extends Env {
  SCREENSHOT_API_KEY?: string;
}

type CacheStatus = "HIT" | "STALE" | "MISS";

interface CapturedScreenshot {
  bytes: Uint8Array<ArrayBuffer>;
  etag: string;
}

interface InFlightCapture {
  promise: Promise<CapturedScreenshot>;
  cacheWritten: boolean;
}

const inFlightCaptures = new Map<string, InFlightCapture>();

function getDefaultCache(): Cache | null {
  if (typeof caches === "undefined") return null;
  const candidate = caches as unknown as { default?: Cache };
  return candidate.default ?? null;
}

function textError(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function buildImageResponse(
  body: BodyInit | null,
  options: Omit<ScreenshotOptions, "nocache">,
  cacheStatus: CacheStatus,
  etag: string,
): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": CONTENT_TYPES[options.format],
      "Content-Disposition": `inline; filename="screenshot.${options.format}"`,
      "Cache-Control": CACHE_CONTROL_HEADER,
      ETag: etag,
      "X-Cache": cacheStatus,
      "X-Screenshot-Dimensions": `${options.width}x${options.height}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function buildNotModifiedResponse(
  options: Omit<ScreenshotOptions, "nocache">,
  etag: string,
  cacheStatus: CacheStatus,
): Response {
  return new Response(null, {
    status: 304,
    headers: {
      "Cache-Control": CACHE_CONTROL_HEADER,
      ETag: etag,
      "X-Cache": cacheStatus,
      "X-Screenshot-Dimensions": `${options.width}x${options.height}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function buildCacheStorageResponse(
  bytes: Uint8Array<ArrayBuffer>,
  options: Omit<ScreenshotOptions, "nocache">,
  etag: string,
  cachedAtMs: number,
): Response {
  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": CONTENT_TYPES[options.format],
      "Content-Disposition": `inline; filename="screenshot.${options.format}"`,
      "Cache-Control": CACHE_STORAGE_CONTROL_HEADER,
      ETag: etag,
      "X-Cached-At": String(cachedAtMs),
      Date: new Date(cachedAtMs).toUTCString(),
      "X-Screenshot-Dimensions": `${options.width}x${options.height}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function captureAndHash(
  browserBinding: BrowserWorker,
  renderOptions: Omit<ScreenshotOptions, "nocache">,
): Promise<CapturedScreenshot> {
  const startMs = Date.now();
  const bytes = await captureScreenshot(browserBinding, renderOptions);
  const etag = await computeEtag(bytes);
  const durationMs = Date.now() - startMs;

  console.log(
    JSON.stringify({
      message: "screenshot captured",
      targetUrl: renderOptions.targetUrl,
      format: renderOptions.format,
      width: renderOptions.width,
      height: renderOptions.height,
      fullPage: renderOptions.fullPage,
      theme: renderOptions.theme,
      bytes: bytes.byteLength,
      durationMs,
    }),
  );

  return { bytes, etag };
}

function startCoalescedCapture(
  key: string,
  browserBinding: BrowserWorker,
  renderOptions: Omit<ScreenshotOptions, "nocache">,
): InFlightCapture {
  const existing = inFlightCaptures.get(key);
  if (existing) {
    return existing;
  }

  const promise = captureAndHash(browserBinding, renderOptions);
  const entry: InFlightCapture = { promise, cacheWritten: false };
  inFlightCaptures.set(key, entry);

  // Clean up on settle without creating an unhandled rejection branch
  const cleanup = () => {
    if (inFlightCaptures.get(key) === entry) {
      inFlightCaptures.delete(key);
    }
  };
  promise.then(cleanup, cleanup);

  return entry;
}

function scheduleCachePut(
  cache: Cache | null,
  cacheKey: Request,
  ctx: ExecutionContext,
  captured: CapturedScreenshot,
  renderOptions: Omit<ScreenshotOptions, "nocache">,
): void {
  if (!cache || typeof ctx?.waitUntil !== "function") return;
  const responseToCache = buildCacheStorageResponse(
    captured.bytes.slice(),
    renderOptions,
    captured.etag,
    Date.now(),
  );
  ctx.waitUntil(
    cache.put(cacheKey, responseToCache).catch((err) => {
      console.error(
        JSON.stringify({
          message: "cache put failed",
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    }),
  );
}

export async function handleRequest(
  request: Request,
  env: AppEnv,
  ctx: ExecutionContext,
  opts: { isServiceBinding?: boolean } = {},
): Promise<Response> {
  const url = new URL(request.url);

  if (request.method !== "GET" && request.method !== "HEAD") {
    return textError("Method not allowed", 405);
  }

  if (url.pathname === "/health") {
    return Response.json(
      {
        ok: true,
        service: "screenshot",
        timestamp: new Date().toISOString(),
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }

  if (url.pathname === "/llms.txt") {
    const body = renderLlmsTxt(url.origin);
    return new Response(request.method === "HEAD" ? null : body, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (url.pathname !== "/") {
    return textError("Not found", 404);
  }

  // Interactive Screenshot Studio UI when visited without ?url=
  if (!url.searchParams.has("url")) {
    const html = renderStudioHtml({
      origin: url.origin,
      requiresApiKey: Boolean(env.SCREENSHOT_API_KEY),
    });
    return new Response(request.method === "HEAD" ? null : html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
      },
    });
  }

  const authorized = await isAuthorizedRequest(
    request,
    env.SCREENSHOT_API_KEY,
    Boolean(opts.isServiceBinding),
  );
  if (!authorized) {
    return textError("Unauthorized: missing or invalid API key", 401);
  }

  const parsed = parseScreenshotParams(url.searchParams);
  if (!parsed.ok) {
    return textError(parsed.error, parsed.status);
  }

  const options = parsed.value;
  const { nocache, ...renderOptions } = options;
  const cache = getDefaultCache();
  const cacheKey = buildCacheKeyRequest(request.url, renderOptions);
  const ifNoneMatch = request.headers.get("If-None-Match");

  if (cache && !nocache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const freshness = getCacheEntryFreshness(cached);
      if (freshness !== "expired") {
        const cacheStatus: CacheStatus =
          freshness === "stale" ? "STALE" : "HIT";

        console.log(
          JSON.stringify({
            message:
              freshness === "stale"
                ? "screenshot cache stale hit"
                : "screenshot cache hit",
            targetUrl: renderOptions.targetUrl,
            format: renderOptions.format,
            width: renderOptions.width,
            height: renderOptions.height,
          }),
        );

        if (freshness === "stale" && typeof ctx?.waitUntil === "function") {
          const entry = startCoalescedCapture(
            cacheKey.url,
            env.BROWSER,
            renderOptions,
          );
          if (!entry.cacheWritten) {
            entry.cacheWritten = true;
            ctx.waitUntil(
              entry.promise
                .then((captured) => {
                  const responseToCache = buildCacheStorageResponse(
                    captured.bytes.slice(),
                    renderOptions,
                    captured.etag,
                    Date.now(),
                  );
                  return cache.put(cacheKey, responseToCache);
                })
                .catch((err) => {
                  console.error(
                    JSON.stringify({
                      message: "swr revalidation failed",
                      targetUrl: renderOptions.targetUrl,
                      error: err instanceof Error ? err.message : String(err),
                    }),
                  );
                }),
            );
          }
        }

        let etag = cached.headers.get("ETag");
        if (etag) {
          if (matchesIfNoneMatch(ifNoneMatch, etag)) {
            void cached.body?.cancel();
            return buildNotModifiedResponse(renderOptions, etag, cacheStatus);
          }
          if (request.method === "HEAD") {
            void cached.body?.cancel();
            return buildImageResponse(null, renderOptions, cacheStatus, etag);
          }
          return buildImageResponse(
            cached.body,
            renderOptions,
            cacheStatus,
            etag,
          );
        }

        const cachedBytes = new Uint8Array(await cached.arrayBuffer());
        etag = await computeEtag(cachedBytes);
        if (matchesIfNoneMatch(ifNoneMatch, etag)) {
          return buildNotModifiedResponse(renderOptions, etag, cacheStatus);
        }
        return buildImageResponse(
          request.method === "HEAD" ? null : cachedBytes,
          renderOptions,
          cacheStatus,
          etag,
        );
      }

      void cached.body?.cancel();
    }
  }

  try {
    let captured: CapturedScreenshot;
    if (nocache) {
      captured = await captureAndHash(env.BROWSER, renderOptions);
      if (request.method === "GET") {
        scheduleCachePut(cache, cacheKey, ctx, captured, renderOptions);
      }
    } else {
      const entry = startCoalescedCapture(
        cacheKey.url,
        env.BROWSER,
        renderOptions,
      );
      captured = await entry.promise;
      if (request.method === "GET" && !entry.cacheWritten) {
        entry.cacheWritten = true;
        scheduleCachePut(cache, cacheKey, ctx, captured, renderOptions);
      }
    }

    if (matchesIfNoneMatch(ifNoneMatch, captured.etag)) {
      return buildNotModifiedResponse(renderOptions, captured.etag, "MISS");
    }

    return buildImageResponse(
      request.method === "HEAD" ? null : captured.bytes.slice(),
      renderOptions,
      "MISS",
      captured.etag,
    );
  } catch (error) {
    if (error instanceof SsrfBlockedError) {
      return textError(error.message, 403);
    }
    if (error instanceof BrowserRenderError) {
      console.error(
        JSON.stringify({
          message: "screenshot render error",
          status: error.status,
          error: error.message,
          targetUrl: renderOptions.targetUrl,
        }),
      );
      return textError(error.message, error.status);
    }
    const message = error instanceof Error ? error.message : String(error);
    console.error(
      JSON.stringify({
        message: "unexpected screenshot error",
        error: message,
        targetUrl: renderOptions.targetUrl,
      }),
    );
    return textError(`Error taking screenshot: ${message}`, 500);
  }
}

/**
 * Named WorkerEntrypoint for zero-cost same-account Service Bindings (e.g. from veo-feed).
 * Calls via this entrypoint bypass public API key checks while preserving SSRF & parameter checks.
 */
export class ScreenshotService extends WorkerEntrypoint<AppEnv> {
  async fetch(request: Request): Promise<Response> {
    return handleRequest(request, this.env, this.ctx, {
      isServiceBinding: true,
    });
  }

  async capture(
    options: Omit<ScreenshotOptions, "nocache"> & { nocache?: boolean },
  ): Promise<Uint8Array> {
    const urlCheck = validateTargetUrl(options.targetUrl);
    if (!urlCheck.ok) {
      throw new SsrfBlockedError(urlCheck.error);
    }
    return captureScreenshot(this.env.BROWSER, {
      ...options,
      targetUrl: urlCheck.value,
      width: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(options.width))),
      height: Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(options.height))),
    });
  }
}

export default {
  async fetch(
    request: Request,
    env: AppEnv,
    ctx: ExecutionContext,
  ): Promise<Response> {
    return handleRequest(request, env, ctx);
  },
} satisfies ExportedHandler<AppEnv>;
