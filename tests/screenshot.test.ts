import { describe, it, expect } from "vitest";
import {
  isBlockedHostname,
  isBlockedIpv4,
  isBlockedIpv6,
  parseScreenshotParams,
  validateTargetUrl,
} from "../src/validation.ts";
import { buildCacheKeyRequest } from "../src/cache.ts";
import { extractApiKey, isAuthorizedRequest } from "../src/auth.ts";
import { renderStudioHtml } from "../src/ui.ts";
import worker from "../src/index.ts";

describe("SSRF URL & host validation", () => {
  it("allows valid public http and https URLs", () => {
    expect(validateTargetUrl("https://example.com")).toEqual({
      ok: true,
      value: "https://example.com/",
    });
    expect(
      validateTargetUrl("http://news.ycombinator.com/item?id=12345"),
    ).toEqual({
      ok: true,
      value: "http://news.ycombinator.com/item?id=12345",
    });
  });

  it("blocks non-http(s) schemes and embedded credentials", () => {
    expect(validateTargetUrl("file:///etc/passwd").ok).toBe(false);
    expect(validateTargetUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateTargetUrl("data:text/html,<h1>hi</h1>").ok).toBe(false);
    expect(validateTargetUrl("ftp://example.com/file").ok).toBe(false);
    expect(validateTargetUrl("https://user:pass@example.com").ok).toBe(false);
    expect(validateTargetUrl("http://example.com@127.0.0.1/").ok).toBe(false);
  });

  it("blocks cloud metadata, loopback, private, CGNAT, and internal hostnames", () => {
    const blockedUrls = [
      "http://169.254.169.254/latest/meta-data/",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://localhost:8787/",
      "http://api.localhost/",
      "http://printer.local/",
      "http://db.internal/",
      "http://redis:6379/",
      "http://127.0.0.1/",
      "http://127.10.20.30/",
      "http://10.0.0.1/",
      "http://172.16.0.1/",
      "http://172.31.255.255/",
      "http://192.168.1.1/",
      "http://100.64.0.1/",
      "http://100.127.255.254/",
      "http://0.0.0.0/",
      "http://2130706433/",
      "http://0x7f000001/",
      "http://[::1]/",
      "http://[::]/",
      "http://[fe80::1]/",
      "http://[fc00::1]/",
      "http://[fd12:3456:789a::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:169.254.169.254]/",
      "http://[64:ff9b::10.0.0.1]/",
    ];

    for (const u of blockedUrls) {
      const res = validateTargetUrl(u);
      expect(res.ok, `expected ${u} to be blocked`).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(403);
      }
    }
  });

  it("allows public IPv4 and IPv6 addresses adjacent to private ranges", () => {
    expect(isBlockedIpv4("172.15.255.255")).toBe(false);
    expect(isBlockedIpv4("172.32.0.1")).toBe(false);
    expect(isBlockedIpv4("100.128.0.1")).toBe(false);
    expect(isBlockedIpv4("192.169.0.1")).toBe(false);
    expect(isBlockedIpv4("1.1.1.1")).toBe(false);
    expect(isBlockedIpv6("2606:4700:4700::1111")).toBe(false);
    expect(isBlockedHostname("example.com")).toBe(false);
  });

  it("rejects overly long URLs", () => {
    const longUrl = "https://example.com/" + "a".repeat(2050);
    const res = validateTargetUrl(longUrl);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(400);
  });
});

describe("Query parameter parsing and clamping", () => {
  it("applies default dimensions and options", () => {
    const res = parseScreenshotParams(
      new URLSearchParams("url=https://example.com"),
    );
    expect(res).toEqual({
      ok: true,
      value: {
        targetUrl: "https://example.com/",
        width: 1280,
        height: 720,
        fullPage: false,
        format: "png",
        theme: null,
        waitUntil: "networkidle2",
        nocache: false,
      },
    });
  });

  it("clamps width (320..1920) and height (200..1200)", () => {
    const low = parseScreenshotParams(
      new URLSearchParams("url=https://example.com&width=100&height=50"),
    );
    expect(low.ok).toBe(true);
    if (low.ok) {
      expect(low.value.width).toBe(320);
      expect(low.value.height).toBe(200);
    }

    const high = parseScreenshotParams(
      new URLSearchParams("url=https://example.com&width=4000&height=3000"),
    );
    expect(high.ok).toBe(true);
    if (high.ok) {
      expect(high.value.width).toBe(1920);
      expect(high.value.height).toBe(1200);
    }
  });

  it("parses format, theme, fullPage, waitUntil, and nocache", () => {
    const res = parseScreenshotParams(
      new URLSearchParams(
        "url=https://example.com&width=390&height=844&fullPage=true&format=webp&theme=dark&waitUntil=load&nocache=1",
      ),
    );
    expect(res).toEqual({
      ok: true,
      value: {
        targetUrl: "https://example.com/",
        width: 390,
        height: 844,
        fullPage: true,
        format: "webp",
        theme: "dark",
        waitUntil: "load",
        nocache: true,
      },
    });
  });

  it("rejects invalid format, theme, waitUntil, or numeric dimensions", () => {
    expect(
      parseScreenshotParams(
        new URLSearchParams("url=https://example.com&format=gif"),
      ).ok,
    ).toBe(false);
    expect(
      parseScreenshotParams(
        new URLSearchParams("url=https://example.com&theme=sepia"),
      ).ok,
    ).toBe(false);
    expect(
      parseScreenshotParams(
        new URLSearchParams("url=https://example.com&waitUntil=domcontentloaded"),
      ).ok,
    ).toBe(false);
    expect(
      parseScreenshotParams(
        new URLSearchParams("url=https://example.com&width=abc"),
      ).ok,
    ).toBe(false);
  });
});

describe("Cache key construction", () => {
  it("normalizes cache key and ignores nocache", () => {
    const reqA = buildCacheKeyRequest("https://screenshot.example.com/?url=https://example.com", {
      targetUrl: "https://example.com/",
      width: 1280,
      height: 720,
      fullPage: false,
      format: "png",
      theme: null,
      waitUntil: "networkidle2",
    });
    const reqB = buildCacheKeyRequest("https://screenshot.example.com/?nocache=1&url=https://example.com", {
      targetUrl: "https://example.com/",
      width: 1280,
      height: 720,
      fullPage: false,
      format: "png",
      theme: null,
      waitUntil: "networkidle2",
    });
    expect(reqA.url).toBe(reqB.url);

    const reqDark = buildCacheKeyRequest("https://screenshot.example.com/", {
      targetUrl: "https://example.com/",
      width: 1280,
      height: 720,
      fullPage: false,
      format: "png",
      theme: "dark",
      waitUntil: "networkidle2",
    });
    expect(reqDark.url).not.toBe(reqA.url);
  });
});

describe("API key authentication", () => {
  it("allows public requests when no SCREENSHOT_API_KEY is set", async () => {
    const req = new Request("https://screenshot.example.com/?url=https://example.com");
    expect(await isAuthorizedRequest(req, undefined)).toBe(true);
  });

  it("enforces X-API-Key or Bearer token when configured, with Service Binding bypass", async () => {
    const noKeyReq = new Request("https://screenshot.example.com/?url=https://example.com");
    expect(await isAuthorizedRequest(noKeyReq, "secret-123")).toBe(false);
    expect(await isAuthorizedRequest(noKeyReq, "secret-123", true)).toBe(true);

    const xApiKeyReq = new Request("https://screenshot.example.com/?url=https://example.com", {
      headers: { "X-API-Key": "secret-123" },
    });
    expect(extractApiKey(xApiKeyReq)).toBe("secret-123");
    expect(await isAuthorizedRequest(xApiKeyReq, "secret-123")).toBe(true);

    const bearerReq = new Request("https://screenshot.example.com/?url=https://example.com", {
      headers: { Authorization: "Bearer secret-123" },
    });
    expect(extractApiKey(bearerReq)).toBe("secret-123");
    expect(await isAuthorizedRequest(bearerReq, "secret-123")).toBe(true);

    const wrongReq = new Request("https://screenshot.example.com/?url=https://example.com", {
      headers: { Authorization: "Bearer wrong" },
    });
    expect(await isAuthorizedRequest(wrongReq, "secret-123")).toBe(false);
  });
});

describe("UI route and Worker fetch routing", () => {
  it("renders accessible Studio HTML with light-dark() and WCAG landmarks", () => {
    const html = renderStudioHtml({
      origin: "https://screenshot.kinlan-test.workers.dev",
      requiresApiKey: false,
    });
    expect(html).toContain('<html lang="en">');
    expect(html).toContain("light-dark(");
    expect(html).toContain('<label for="target-url">');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(":focus-visible");
    expect(html).toContain("<main");
  });

  it("serves Studio UI when GET / has no url query param", async () => {
    const req = new Request("https://screenshot.kinlan-test.workers.dev/");
    const res = await worker.fetch(req, {} as Env, {} as ExecutionContext);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    const body = await res.text();
    expect(body).toContain("Screenshot Studio");
  });

  it("serves /health endpoint", async () => {
    const req = new Request("https://screenshot.kinlan-test.workers.dev/health");
    const res = await worker.fetch(req, {} as Env, {} as ExecutionContext);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; service: string };
    expect(json.ok).toBe(true);
    expect(json.service).toBe("screenshot");
  });

  it("blocks SSRF target URLs before launching browser", async () => {
    const req = new Request(
      "https://screenshot.kinlan-test.workers.dev/?url=http://169.254.169.254/latest/meta-data/",
    );
    const res = await worker.fetch(req, {} as Env, {} as ExecutionContext);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("SSRF");
  });

  it("rejects non-GET/HEAD methods with 405", async () => {
    const req = new Request("https://screenshot.kinlan-test.workers.dev/", {
      method: "POST",
    });
    const res = await worker.fetch(req, {} as Env, {} as ExecutionContext);
    expect(res.status).toBe(405);
  });
});
