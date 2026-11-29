# URL Screenshot Service (`url-screenshot`)

A fast, SSRF-hardened webpage screenshot API, RPC service, and interactive studio built on **Cloudflare Workers** and native **Cloudflare Browser Rendering** (`@cloudflare/puppeteer`). Capture PNG, JPEG, or WebP screenshots of any public URL at custom viewport dimensions, color schemes, and full-page scroll heights — over public HTTP or zero-latency Worker Service Bindings.

**Live:** [https://screenshot.kinlan-test.workers.dev](https://screenshot.kinlan-test.workers.dev)

## Features

- **Native Cloudflare Browser Rendering:** Runs headless Chromium directly inside Cloudflare's network via `@cloudflare/puppeteer` and the `BROWSER` binding with zero third-party browser proxies.
- **Flexible Viewport & Output Controls:** Supports custom `width` (`320–1920`), `height` (`200–1200`), `fullPage` (alias `fullscreen`), output `format` (`png`, `jpeg`, `webp`), `prefers-color-scheme` emulation (`theme=light|dark`), and navigation wait conditions (`waitUntil=networkidle2|load`).
- **Strict SSRF Protection:** Validates schemes (`http:`/`https:` only), blocks embedded credentials, rejects `localhost`, `ip6-localhost`, `ip6-loopback`, `.local`/`.internal`/`.arpa`/`.corp`/`.lan`/`.home`, single-label hosts, private/loopback/link-local/CGNAT/metadata IPv4 & IPv6 ranges (including IPv4-mapped, IPv4-compatible, NAT64, zone IDs, and octal/hex/shorthand IPv4 literals), and intercepts Puppeteer subrequests and redirects.
- **Edge Caching with SWR, ETag & Request Coalescing:** Uses Cloudflare `caches.default` (`max-age=3600, stale-while-revalidate=86400`), deterministic SHA-256 `ETag` (`If-None-Match` -> `304 Not Modified`), per-isolate in-flight request coalescing for concurrent identical requests, `X-Cache: HIT | STALE | MISS`, `X-Screenshot-Dimensions`, `HEAD` support, and `nocache=1` bypass.
- **Machine-Readable Docs (`GET /llms.txt`):** Exposes `/llms.txt` documenting endpoints, query parameters, authentication, caching/ETag behavior, and SSRF policy.
- **Interactive Screenshot Studio (`GET /`):** Serves an accessible interactive studio UI when visited without `?url=`, complete with preset viewports, dark/light theme toggles, and live preview.
- **Optional API Key & Named RPC Service Binding:** Supports public demo mode or constant-time `SCREENSHOT_API_KEY` gating (`X-API-Key` / `Authorization: Bearer`), while exporting a named `ScreenshotService` `WorkerEntrypoint` for direct `.fetch()` and `.capture()` calls from same-account Workers.

## Architecture & Cloudflare Bindings

A lightweight, zero-framework TypeScript Worker (`src/index.ts`) exporting both the default `fetch` handler and the `ScreenshotService` `WorkerEntrypoint`.

| Resource | Binding | Configuration | Purpose |
| --- | --- | --- | --- |
| **Browser Rendering** | `BROWSER` | `browser.binding` | Headless Chromium sessions via `@cloudflare/puppeteer` |
| **Cache API** | `caches.default` | 3600s TTL | Caches rendered screenshots at the edge |
| **Worker Entrypoint** | `ScreenshotService` | Exported class | Same-account Service Binding supporting `.fetch()` and direct `.capture()` RPC |
| **Observability** | — | `observability.logs` | Structured JSON capture timing, cache-hit, and error logs |

### Project Structure

```text
├── src/
│   ├── index.ts          # Default fetch handler + ScreenshotService WorkerEntrypoint
│   ├── browser.ts        # @cloudflare/puppeteer capture logic & request interception
│   ├── validation.ts     # Query parser & comprehensive IPv4/IPv6/hostname SSRF validator
│   ├── auth.ts           # Constant-time SHA-256 SCREENSHOT_API_KEY verification
│   ├── cache.ts          # Normalized Cache API key builder, ETag, If-None-Match & SWR helpers
│   ├── llms.ts           # Machine-readable GET /llms.txt documentation generator
│   └── ui.ts             # Server-rendered interactive Screenshot Studio UI
└── tests/                # Vitest unit & route tests
```

## API Reference

### Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` / `HEAD` | `/` | Serves the interactive Screenshot Studio UI (when `?url=` is omitted) |
| `GET` / `HEAD` | `/?url=<encoded-url>` | Captures and returns the screenshot image (`image/png`, `image/jpeg`, or `image/webp`) |
| `GET` / `HEAD` | `/health` | Health check JSON (`{ ok: true, service: "screenshot", timestamp }`) |
| `GET` / `HEAD` | `/llms.txt` | Machine-readable API, parameter, auth, and caching documentation |

### Query Parameters (`GET /?url=...`)

| Parameter | Default | Description |
| --- | --- | --- |
| `url` | *(required for capture)* | Public `http:` or `https:` URL to capture (max 2048 chars) |
| `width` | `1280` | Viewport width in pixels (clamped `320..1920`) |
| `height` | `720` | Viewport height in pixels (clamped `200..1200`) |
| `fullPage` | `false` | Capture full scrollable page (`true` \| `false` \| `1` \| `0`; alias `fullscreen`) |
| `format` | `png` | Output image format (`png` \| `jpeg` \| `webp`) |
| `theme` | *(browser default)* | Emulate `prefers-color-scheme` (`light` \| `dark`) |
| `waitUntil` | `networkidle2` | Puppeteer navigation condition (`networkidle2` \| `load`) |
| `nocache` | `0` | Bypass Cache API read when set to `1` or `true` |

### Examples

```bash
# Health check
curl https://screenshot.kinlan-test.workers.dev/health

# Default 1280x720 PNG capture
curl "https://screenshot.kinlan-test.workers.dev/?url=https%3A%2F%2Fexample.com" -o screenshot.png

# Mobile dark-mode full-page WebP capture
curl "https://screenshot.kinlan-test.workers.dev/?url=https%3A%2F%2Fexample.com&width=390&height=844&format=webp&theme=dark&fullPage=true" -o mobile.webp

# Authenticated capture (when SCREENSHOT_API_KEY is configured)
curl -H "X-API-Key: $SCREENSHOT_API_KEY" \
  "https://screenshot.kinlan-test.workers.dev/?url=https%3A%2F%2Fexample.com" -o screenshot.png
```

### Calling via Cloudflare Service Binding

Other Workers in the same Cloudflare account can bind directly to `ScreenshotService` with zero public-internet hops (bypassing `SCREENSHOT_API_KEY` while preserving full SSRF and dimension validation):

```jsonc
// Consumer wrangler.jsonc
{
  "services": [
    {
      "binding": "SCREENSHOT",
      "service": "screenshot",
      "entrypoint": "ScreenshotService"
    }
  ]
}
```

```ts
// HTTP-style fetch over Service Binding:
const res = await env.SCREENSHOT.fetch(
  `https://screenshot/?url=${encodeURIComponent(targetUrl)}`,
);

// Or direct Worker RPC:
const pngBytes = await env.SCREENSHOT.capture({
  targetUrl,
  width: 1280,
  height: 720,
  fullPage: false,
  format: "png",
  theme: null,
  waitUntil: "networkidle2",
});
```

## Configuration

### Worker Secrets (Optional)

By default, captures are open in public demo mode. To require authentication on public HTTP capture requests, set `SCREENSHOT_API_KEY`:

| Secret | Required | Purpose |
| --- | --- | --- |
| `SCREENSHOT_API_KEY` | Optional | Shared secret checked via constant-time SHA-256 comparison against `X-API-Key` or `Authorization: Bearer` |

```bash
npx wrangler secret put SCREENSHOT_API_KEY
```

## Local Development, Testing & Deployment

```bash
npm install

# Local Wrangler dev server
npm run dev

# Verification
npm run typecheck    # TypeScript check (tsc --noEmit)
npm test             # Run Vitest unit & route tests
npm run cf-typegen   # Regenerate worker-configuration.d.ts
npm run build        # Dry-run Wrangler bundle into dist/
```

### Deployment

```bash
npm run deploy
```
