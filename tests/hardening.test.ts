import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CACHE_CONTROL_HEADER,
  CACHE_SWR_SECONDS,
  CACHE_TTL_SECONDS,
  computeEtag,
  getCacheEntryFreshness,
  matchesIfNoneMatch,
} from "../src/cache.ts";
import {
  isBlockedHostname,
  isBlockedIpv4,
  isBlockedIpv6,
  validateTargetUrl,
} from "../src/validation.ts";

type MockRequest = {
  url(): string;
  isNavigationRequest(): boolean;
  continue(): void;
  abort(reason: string): void;
};
let interceptedRequest: MockRequest | undefined;
let launchCount = 0;
let mockScreenshotBytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
let launchDelayMs = 0;

vi.mock("@cloudflare/puppeteer", () => {
  return {
    default: {
      launch: vi.fn(async () => {
        launchCount += 1;
        if (launchDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, launchDelayMs));
        }
        let interceptionEnabled = false;
        let onRequest: ((request: MockRequest) => void) | undefined;
        return {
          newPage: async () => ({
            setViewport: async () => {},
            emulateMediaFeatures: async () => {},
            setRequestInterception: async (enabled: boolean) => {
              interceptionEnabled = enabled;
            },
            on(event: string, listener: (request: MockRequest) => void) {
              if (event === "request") onRequest = listener;
            },
            async goto() {
              if (interceptionEnabled && interceptedRequest) onRequest?.(interceptedRequest);
            },
            url: () => "https://example.com/",
            screenshot: async () => mockScreenshotBytes.slice(),
          }),
          close: async () => {},
        };
      }),
    },
  };
});

import worker, { type AppEnv } from "../src/index.ts";

function createInMemoryCache() {
  const store = new Map<string, Response>();
  const putCalls: Array<{ key: string; response: Response }> = [];

  const toKey = (req: RequestInfo | URL) =>
    typeof req === "string" ? req : req instanceof URL ? req.toString() : req.url;

  const cache: Cache = {
    async match(req: RequestInfo | URL) {
      const found = store.get(toKey(req));
      return found ? found.clone() : undefined;
    },
    async put(req: RequestInfo | URL, res: Response) {
      const key = toKey(req);
      putCalls.push({ key, response: res.clone() });
      store.set(key, res.clone());
    },
    async delete(req: RequestInfo | URL) {
      return store.delete(toKey(req));
    },
    async add() {},
    async addAll() {},
    async keys() {
      return Array.from(store.keys()).map((url) => new Request(url));
    },
    async matchAll() {
      return Array.from(store.values()).map((r) => r.clone());
    },
  };

  return { cache, store, putCalls };
}

function createMockCtx() {
  const tasks: Promise<unknown>[] = [];
  const ctx: ExecutionContext = {
    waitUntil(promise: Promise<unknown>) {
      tasks.push(promise);
    },
    passThroughOnException() {},
    mapVirtualHost: vi.fn(),
    tracing: {} as ExecutionContext["tracing"],
    abort: vi.fn(),
    props: {},
  };
  return {
    ctx,
    flush: async () => {
      await Promise.all(tasks);
    },
  };
}

const mockEnv: AppEnv = {
  BROWSER: {} as BrowserRun,
};

describe("Hardened SSRF validation", () => {
  it("blocks ip6-localhost, ip6-loopback, home.arpa, and internal domain suffixes", () => {
    const blockedHosts = [
      "ip6-localhost",
      "ip6-loopback",
      "home.arpa",
      "printer.corp",
      "nas.lan",
      "router.home",
      "service.internal",
      "dev.localdomain",
      "host.home.arpa",
      "sub.metadata.goog",
      "sub.metadata.google.internal",
      "instance-data",
    ];
    for (const host of blockedHosts) {
      expect(isBlockedHostname(host), `expected ${host} to be blocked`).toBe(true);
      const res = validateTargetUrl(`http://${host}/`);
      expect(res.ok, `expected http://${host}/ to be blocked`).toBe(false);
    }
  });

  it("blocks octal, hex, and shorthand IPv4 literals passed directly to isBlockedHostname and isBlockedIpv4", () => {
    const blockedLiterals = [
      "0177.0.0.1",
      "0177.1",
      "017700000001",
      "127.1",
      "127.0.1",
      "10.1",
      "192.168.1",
      "172.16.1",
      "169.254.1",
      "0x7f.0.0.1",
      "0x7f.1",
      "0x7f.0x0.0x0.0x1",
      "0xa9fea9fe",
      "0",
      "0.0.0.0",
      "0xffffffff",
    ];
    for (const literal of blockedLiterals) {
      expect(isBlockedIpv4(literal), `isBlockedIpv4(${literal})`).toBe(true);
      expect(isBlockedHostname(literal), `isBlockedHostname(${literal})`).toBe(true);
    }

    expect(isBlockedHostname("1.1.1.1")).toBe(false);
    expect(isBlockedHostname("8.8.4.4")).toBe(false);
  });

  it("blocks IPv6 zone IDs and special-purpose IPv6 ranges", () => {
    expect(isBlockedIpv6("fe80::1%eth0")).toBe(true);
    expect(isBlockedIpv6("2606:4700:4700::1111%eth0")).toBe(true);
    expect(isBlockedHostname("2606:4700:4700::1111%eth0")).toBe(true);
    expect(isBlockedHostname("example.com%eth0")).toBe(true);

    expect(isBlockedIpv6("100::1")).toBe(true);
    expect(isBlockedIpv6("2001:db8::1")).toBe(true);
    expect(isBlockedIpv6("2001:2::1")).toBe(true);
    expect(isBlockedIpv6("2002:7f00:0001::1")).toBe(true);
    expect(isBlockedIpv6("2002:0101:0101::1")).toBe(false);
  });
});

describe("ETag, If-None-Match, and cache freshness helpers", () => {
  it("computes deterministic quoted SHA-256 ETag and matches If-None-Match per HTTP semantics", async () => {
    const etag = await computeEtag(new Uint8Array([1, 2, 3, 4]));
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    expect(await computeEtag(new Uint8Array([1, 2, 3, 4]))).toBe(etag);
    expect(await computeEtag(new Uint8Array([1, 2, 3, 5]))).not.toBe(etag);

    expect(matchesIfNoneMatch("*", etag)).toBe(true);
    expect(matchesIfNoneMatch(etag, etag)).toBe(true);
    expect(matchesIfNoneMatch(`W/${etag}`, etag)).toBe(true);
    expect(matchesIfNoneMatch(`"other", W/${etag}, "another"`, etag)).toBe(true);
    expect(matchesIfNoneMatch(`"deadbeef"`, etag)).toBe(false);
    expect(matchesIfNoneMatch(null, etag)).toBe(false);
    expect(matchesIfNoneMatch("   ", etag)).toBe(false);
  });

  it("classifies fresh, stale, and expired cache entries accurately", () => {
    const now = 1_700_000_000_000;
    const freshRes = new Response("ok", {
      headers: { "X-Cached-At": String(now - 60_000) },
    });
    const staleRes = new Response("ok", {
      headers: { "X-Cached-At": String(now - (CACHE_TTL_SECONDS + 10) * 1000) },
    });
    const expiredRes = new Response("ok", {
      headers: {
        "X-Cached-At": String(
          now - (CACHE_TTL_SECONDS + CACHE_SWR_SECONDS + 10) * 1000,
        ),
      },
    });
    const legacyRes = new Response("ok");

    expect(getCacheEntryFreshness(freshRes, now)).toBe("fresh");
    expect(getCacheEntryFreshness(staleRes, now)).toBe("stale");
    expect(getCacheEntryFreshness(expiredRes, now)).toBe("expired");
    expect(getCacheEntryFreshness(legacyRes, now)).toBe("fresh");
  });
});

describe("Edge Cache SWR, ETag 304, In-Flight Coalescing & /llms.txt", () => {
  const originalCaches = (globalThis as { caches?: unknown }).caches;

  beforeEach(() => {
    launchCount = 0;
    launchDelayMs = 0;
    mockScreenshotBytes = new Uint8Array([137, 80, 78, 71, 10, 20, 30, 40]);
  });

  afterEach(() => {
    interceptedRequest = undefined;
    if (originalCaches === undefined) {
      delete (globalThis as { caches?: unknown }).caches;
    } else {
      (globalThis as { caches?: unknown }).caches = originalCaches;
    }
  });

  it.each([
    ["https://example.com/image.png", false, true, 200],
    ["http://127.0.0.1/image.png", false, false, 200],
    ["http://127.0.0.1/", true, false, 403],
    ["data:text/plain,hello", true, false, 403],
    ["data:image/png;base64,AAAA", false, true, 200],
  ] as const)("intercepts %s (navigation: %s)", async (url, navigation, allowed, status) => {
    const abort = vi.fn();
    const proceed = vi.fn();
    interceptedRequest = {
      url: () => url,
      isNavigationRequest: () => navigation,
      continue: proceed,
      abort,
    };

    const response = await worker.fetch(
      new Request("https://worker.example/?url=https://example.com/&nocache=1"),
      mockEnv,
      createMockCtx().ctx,
    );

    expect(response.status).toBe(status);
    expect(proceed).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(abort).toHaveBeenCalledTimes(allowed ? 0 : 1);
    if (!allowed) expect(abort).toHaveBeenCalledWith("accessdenied");
  });

  it("serves GET and HEAD /llms.txt publicly with full parameter and caching docs", async () => {
    const req = new Request("https://screenshot.kinlan-test.workers.dev/llms.txt");
    const { ctx } = createMockCtx();
    const res = await worker.fetch(
      req,
      { ...mockEnv, SCREENSHOT_API_KEY: "secret-xyz" },
      ctx,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    const text = await res.text();

    for (const token of [
      "url",
      "width",
      "height",
      "fullPage",
      "format",
      "theme",
      "waitUntil",
      "nocache",
      "ETag",
      "If-None-Match",
      "304",
      "stale-while-revalidate",
      "X-API-Key",
      "/health",
      "/llms.txt",
    ]) {
      expect(text).toContain(token);
    }

    const headRes = await worker.fetch(
      new Request("https://screenshot.kinlan-test.workers.dev/llms.txt", {
        method: "HEAD",
      }),
      mockEnv,
      ctx,
    );
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe("");
  });

  it("sets SWR Cache-Control + ETag on MISS, returns 304 on If-None-Match for both HIT and MISS", async () => {
    const { cache } = createInMemoryCache();
    (globalThis as { caches?: unknown }).caches = { default: cache };

    const target = "https://screenshot.kinlan-test.workers.dev/?url=https://example.com/swr-etag";
    const ctx1 = createMockCtx();
    const res1 = await worker.fetch(new Request(target), mockEnv, ctx1.ctx);
    await ctx1.flush();

    expect(res1.status).toBe(200);
    expect(res1.headers.get("X-Cache")).toBe("MISS");
    expect(res1.headers.get("Cache-Control")).toBe(CACHE_CONTROL_HEADER);
    const etag = res1.headers.get("ETag");
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    expect(new Uint8Array(await res1.arrayBuffer())).toEqual(mockScreenshotBytes);
    expect(launchCount).toBe(1);

    // Cache HIT without If-None-Match
    const ctx2 = createMockCtx();
    const res2 = await worker.fetch(new Request(target), mockEnv, ctx2.ctx);
    expect(res2.status).toBe(200);
    expect(res2.headers.get("X-Cache")).toBe("HIT");
    expect(res2.headers.get("ETag")).toBe(etag);
    expect(new Uint8Array(await res2.arrayBuffer())).toEqual(mockScreenshotBytes);
    expect(launchCount).toBe(1);

    // Cache HIT with matching If-None-Match (weak prefix in list) -> 304
    const ctx3 = createMockCtx();
    const res3 = await worker.fetch(
      new Request(target, {
        headers: { "If-None-Match": `"other", W/${etag}` },
      }),
      mockEnv,
      ctx3.ctx,
    );
    expect(res3.status).toBe(304);
    expect(res3.headers.get("ETag")).toBe(etag);
    expect(res3.headers.get("X-Cache")).toBe("HIT");
    expect(res3.headers.get("Cache-Control")).toBe(CACHE_CONTROL_HEADER);
    expect((await res3.arrayBuffer()).byteLength).toBe(0);

    // Fresh render (nocache=1) with matching If-None-Match -> 304
    const ctx4 = createMockCtx();
    const res4 = await worker.fetch(
      new Request(`${target}&nocache=1`, {
        headers: { "If-None-Match": etag! },
      }),
      mockEnv,
      ctx4.ctx,
    );
    await ctx4.flush();
    expect(res4.status).toBe(304);
    expect(res4.headers.get("X-Cache")).toBe("MISS");
    expect(res4.headers.get("ETag")).toBe(etag);
    expect(launchCount).toBe(2);
  });

  it("serves STALE within SWR window and revalidates asynchronously in background", async () => {
    const { cache, store, putCalls } = createInMemoryCache();
    (globalThis as { caches?: unknown }).caches = { default: cache };

    const target = "https://screenshot.kinlan-test.workers.dev/?url=https://example.com/stale-test";
    const ctx1 = createMockCtx();
    const first = await worker.fetch(new Request(target), mockEnv, ctx1.ctx);
    await ctx1.flush();
    expect(first.status).toBe(200);
    const oldEtag = first.headers.get("ETag")!;

    // Backdate stored cache entry into the SWR stale window (> 3600s, < 90000s)
    const [[cacheKeyUrl, storedRes]] = Array.from(store.entries());
    const staleHeaders = new Headers(storedRes.headers);
    staleHeaders.set(
      "X-Cached-At",
      String(Date.now() - (CACHE_TTL_SECONDS + 120) * 1000),
    );
    store.set(
      cacheKeyUrl,
      new Response(await storedRes.arrayBuffer(), {
        status: 200,
        headers: staleHeaders,
      }),
    );

    const updatedBytes = new Uint8Array([9, 8, 7, 6, 5, 4]);
    mockScreenshotBytes = updatedBytes;

    const ctx2 = createMockCtx();
    const staleResponse = await worker.fetch(new Request(target), mockEnv, ctx2.ctx);
    expect(staleResponse.status).toBe(200);
    expect(staleResponse.headers.get("X-Cache")).toBe("STALE");
    expect(staleResponse.headers.get("ETag")).toBe(oldEtag);
    // Immediate response still has original stale bytes
    expect(new Uint8Array(await staleResponse.arrayBuffer())).toEqual(
      new Uint8Array([137, 80, 78, 71, 10, 20, 30, 40]),
    );

    // Wait for background SWR revalidation
    await ctx2.flush();
    expect(launchCount).toBe(2);
    expect(putCalls.length).toBe(2);

    // Next request sees fresh revalidated entry
    const ctx3 = createMockCtx();
    const freshAfterSwr = await worker.fetch(new Request(target), mockEnv, ctx3.ctx);
    expect(freshAfterSwr.status).toBe(200);
    expect(freshAfterSwr.headers.get("X-Cache")).toBe("HIT");
    expect(new Uint8Array(await freshAfterSwr.arrayBuffer())).toEqual(updatedBytes);
    expect(launchCount).toBe(2);
  });

  it("coalesces concurrent identical requests in-flight without sharing mutable streams", async () => {
    const { cache, putCalls } = createInMemoryCache();
    (globalThis as { caches?: unknown }).caches = { default: cache };
    launchDelayMs = 25;

    const target = "https://screenshot.kinlan-test.workers.dev/?url=https://example.com/coalesce";
    const ctx = createMockCtx();

    const [resA, resB, resHead] = await Promise.all([
      worker.fetch(new Request(target), mockEnv, ctx.ctx),
      worker.fetch(new Request(target), mockEnv, ctx.ctx),
      worker.fetch(new Request(target, { method: "HEAD" }), mockEnv, ctx.ctx),
    ]);
    await ctx.flush();

    expect(launchCount).toBe(1);
    expect(putCalls.length).toBe(1);

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    expect(resHead.status).toBe(200);

    const bytesA = new Uint8Array(await resA.arrayBuffer());
    const bytesB = new Uint8Array(await resB.arrayBuffer());
    const bytesHead = new Uint8Array(await resHead.arrayBuffer());

    expect(bytesA).toEqual(mockScreenshotBytes);
    expect(bytesB).toEqual(mockScreenshotBytes);
    expect(bytesHead.byteLength).toBe(0);
    expect(resA.headers.get("ETag")).toBe(resB.headers.get("ETag"));
  });

  it("coalesces concurrent stale SWR hits and handles expired/legacy cache entries and If-None-Match: *", async () => {
    const { cache, store, putCalls } = createInMemoryCache();
    (globalThis as { caches?: unknown }).caches = { default: cache };
    launchDelayMs = 20;

    const target = "https://screenshot.kinlan-test.workers.dev/?url=https://example.com/swr-coalesce";
    const ctx1 = createMockCtx();
    await worker.fetch(new Request(target), mockEnv, ctx1.ctx);
    await ctx1.flush();
    expect(launchCount).toBe(1);

    // Backdate into stale window
    const [[cacheKeyUrl, storedRes]] = Array.from(store.entries());
    const staleHeaders = new Headers(storedRes.headers);
    staleHeaders.set("X-Cached-At", String(Date.now() - (CACHE_TTL_SECONDS + 60) * 1000));
    store.set(
      cacheKeyUrl,
      new Response(await storedRes.arrayBuffer(), { status: 200, headers: staleHeaders }),
    );

    const ctx2 = createMockCtx();
    const [stale1, stale2] = await Promise.all([
      worker.fetch(new Request(target), mockEnv, ctx2.ctx),
      worker.fetch(new Request(target, { headers: { "If-None-Match": "*" } }), mockEnv, ctx2.ctx),
    ]);
    expect(stale1.status).toBe(200);
    expect(stale1.headers.get("X-Cache")).toBe("STALE");
    expect(stale2.status).toBe(304);
    expect(stale2.headers.get("X-Cache")).toBe("STALE");
    await ctx2.flush();
    // Background revalidation ran only once across both concurrent stale hits
    expect(launchCount).toBe(2);
    expect(putCalls.length).toBe(2);

    // Expired entry (> max-age + swr) forces synchronous MISS
    const [[, revalidatedRes]] = Array.from(store.entries());
    const expiredHeaders = new Headers(revalidatedRes.headers);
    expiredHeaders.set(
      "X-Cached-At",
      String(Date.now() - (CACHE_TTL_SECONDS + CACHE_SWR_SECONDS + 60) * 1000),
    );
    store.set(
      cacheKeyUrl,
      new Response(await revalidatedRes.arrayBuffer(), { status: 200, headers: expiredHeaders }),
    );

    const ctx3 = createMockCtx();
    const expiredRes = await worker.fetch(
      new Request(target, { headers: { "If-None-Match": '"non-matching"' } }),
      mockEnv,
      ctx3.ctx,
    );
    await ctx3.flush();
    expect(expiredRes.status).toBe(200);
    expect(expiredRes.headers.get("X-Cache")).toBe("MISS");
    expect(launchCount).toBe(3);

    // Legacy cache entry without ETag or X-Cached-At computes ETag on the fly
    const legacyBytes = new Uint8Array([1, 3, 5, 7]);
    const legacyEtag = await computeEtag(legacyBytes);
    store.set(cacheKeyUrl, new Response(legacyBytes, { status: 200 }));

    const ctx4 = createMockCtx();
    const legacy304 = await worker.fetch(
      new Request(target, { headers: { "If-None-Match": legacyEtag } }),
      mockEnv,
      ctx4.ctx,
    );
    expect(legacy304.status).toBe(304);
    expect(legacy304.headers.get("ETag")).toBe(legacyEtag);
    expect(legacy304.headers.get("X-Cache")).toBe("HIT");
  });
});
