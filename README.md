# Screenshot Service (Cloudflare Workers)

Modernized migration of `paulkinlan/screenshot` from Val Town + Browserless.io to **Cloudflare Workers + native Cloudflare Browser Rendering** (`@cloudflare/puppeteer` + `BROWSER` binding).

- **Staging URL:** `https://screenshot.kinlan-test.workers.dev`
- **Health Check:** `GET /health`
- **Studio UI:** `GET /` (without `?url=`)

## What Changed from Val Town

- Replaced external Browserless.io WebSocket (`wss://production-sfo.browserless.io` + `browserless` secret) with native Cloudflare Browser Rendering (`env.BROWSER` via `@cloudflare/puppeteer`).
- Preserved backward-compatible `GET /?url=<target>` returning `image/png` (`1280×720`) so callers like `veo-feed` work without changes.
- Added viewport & render controls (`width`, `height`, `fullPage`, `format`, `theme`, `waitUntil`, `nocache`).
- Added strict SSRF protection (scheme allowlist, private/loopback/link-local/CGNAT/metadata IPv4 & IPv6 blocking, `.local`/`.internal` hostname blocking, and Puppeteer request interception on redirects).
- Added 1-hour edge caching via Cloudflare Cache API (`caches.default`) with `X-Cache: HIT|MISS` and `Cache-Control` headers.
- Added an accessible interactive **Screenshot Studio** UI at `GET /` when no `url` query parameter is passed.
- Added optional `SCREENSHOT_API_KEY` protection (`X-API-Key` or `Authorization: Bearer`) and a named `ScreenshotService` `WorkerEntrypoint` for zero-cost same-account Service Bindings.

## API Usage

### Capture a Screenshot

```bash
# Default 1280x720 PNG
curl "https://screenshot.kinlan-test.workers.dev/?url=https%3A%2F%2Fexample.com" -o screenshot.png

# Mobile WebP in dark mode, full page
curl "https://screenshot.kinlan-test.workers.dev/?url=https%3A%2F%2Fexample.com&width=390&height=844&format=webp&theme=dark&fullPage=true" -o mobile.webp
```

### Query Parameters

| Parameter | Default | Description |
|---|---|---|
| `url` | *(required for capture)* | Public `http:` or `https:` URL to capture (max 2048 chars). |
| `width` | `1280` | Viewport width in pixels (clamped `320..1920`). |
| `height` | `720` | Viewport height in pixels (clamped `200..1200`). |
| `fullPage` | `false` | Capture full scrollable page (`true` \| `false`). |
| `format` | `png` | Output image format (`png` \| `jpeg` \| `webp`). |
| `theme` | *(browser default)* | Emulate `prefers-color-scheme` (`light` \| `dark`). |
| `waitUntil` | `networkidle2` | Navigation wait condition (`networkidle2` \| `load`). |
| `nocache` | `0` | Bypass Cache API read when set to `1` or `true`. |

### Optional API Key

Public demo mode works without an API key. To gate public capture requests, set a Wrangler secret:

```bash
npx wrangler secret put SCREENSHOT_API_KEY
```

Send requests with either `X-API-Key: <key>` or `Authorization: Bearer <key>`.

## Service Binding Notes (`veo-feed`)

`veo-feed` can bind directly to this Worker over Cloudflare's internal network with zero public-internet latency and automatic bypass of `SCREENSHOT_API_KEY` when targeting `ScreenshotService`:

In `veo-feed`'s `wrangler.jsonc`:

```jsonc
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

Then in `veo-feed`:

```ts
// Drop-in fetch replacement for https://screenshot.val.run/?url=...
const res = await env.SCREENSHOT.fetch(
  `https://screenshot/?url=${encodeURIComponent(targetUrl)}`
);

// Or call RPC directly:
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

## Development & Verification

```bash
npm run typecheck
npm test
npm run build
npx --no-install wrangler deploy
```
