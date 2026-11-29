export function renderLlmsTxt(origin: string): string {
  return `# URL Screenshot Service

> Fast, SSRF-hardened webpage screenshot API, RPC service, and interactive studio powered by Cloudflare Workers and Cloudflare Browser Rendering.

Base URL: ${origin}

## Endpoints

- \`GET /\` or \`HEAD /\` (without \`?url=\`): Interactive Screenshot Studio HTML UI.
- \`GET /?url=<encoded-url>\` or \`HEAD /?url=<encoded-url>\`: Capture and return a webpage screenshot (\`image/png\`, \`image/jpeg\`, or \`image/webp\`).
- \`GET /health\` or \`HEAD /health\`: JSON health check (\`{ "ok": true, "service": "screenshot", "timestamp": "..." }\`).
- \`GET /llms.txt\` or \`HEAD /llms.txt\`: This machine-readable service documentation.

## Query Parameters (\`GET /?url=...\`)

- \`url\` (required): Public \`http:\` or \`https:\` URL to capture (max 2048 characters; validated against SSRF policy).
- \`width\` (optional, default \`1280\`): Viewport width in pixels, clamped to \`320..1920\`.
- \`height\` (optional, default \`720\`): Viewport height in pixels, clamped to \`200..1200\`.
- \`fullPage\` (optional, default \`false\`, alias \`fullscreen\`): Capture full scrollable page (\`true\` | \`false\` | \`1\` | \`0\`).
- \`format\` (optional, default \`png\`): Output image format (\`png\` | \`jpeg\` | \`webp\`).
- \`theme\` (optional, default browser default): Emulate \`prefers-color-scheme\` (\`light\` | \`dark\`).
- \`waitUntil\` (optional, default \`networkidle2\`): Puppeteer navigation wait condition (\`networkidle2\` | \`load\`).
- \`nocache\` (optional, default \`0\`): Set to \`1\` or \`true\` to bypass Edge Cache reads and in-flight coalescing, forcing a fresh capture and cache refresh.

## Authentication

- **Public Demo Mode:** When \`SCREENSHOT_API_KEY\` is not configured, screenshot endpoints are publicly accessible.
- **API Key Mode:** When \`SCREENSHOT_API_KEY\` is configured, include either \`X-API-Key: <key>\` or \`Authorization: Bearer <key>\` on capture requests (\`/\` UI, \`/health\`, and \`/llms.txt\` remain public).
- **Same-Account Service Binding:** Other Cloudflare Workers can bind to \`ScreenshotService\` (\`fetch\` or \`.capture(options)\` RPC) and bypass API key checks while retaining full SSRF and parameter validation.

## Caching, ETag & Conditional Requests

- **Edge Cache (SWR):** Responses are cached in Cloudflare \`caches.default\` keyed by normalized render options (excluding \`nocache\` and auth headers) with \`Cache-Control: public, max-age=3600, stale-while-revalidate=86400\`.
- **\`X-Cache\` Header:**
  - \`HIT\`: Served from fresh edge cache (<= 3600s).
  - \`STALE\`: Served immediately from stale cache (3600s..90000s) while revalidating asynchronously in the background via \`ctx.waitUntil()\`.
  - \`MISS\`: Captured synchronously from Browser Rendering (or when \`nocache=1\`).
- **\`ETag\` & \`If-None-Match\`:** Every screenshot response includes a deterministic strong SHA-256 \`ETag\`. Sending \`If-None-Match\` (supporting \`*\`, comma-separated lists, and weak \`W/\` prefixes) returns \`304 Not Modified\` with empty body on both cache hits and fresh captures when matched.
- **In-Flight Coalescing:** Concurrent identical requests within the same isolate share a single browser capture and receive isolated copies of the rendered bytes.

## SSRF Policy

- Only \`http:\` and \`https:\` schemes without embedded credentials are permitted (\`400\` otherwise).
- Blocks loopback (\`127.0.0.0/8\`, \`::1\`, \`ip6-localhost\`, \`ip6-loopback\`), unspecified (\`0.0.0.0/8\`, \`::\`), RFC 1918 private networks, CGNAT (\`100.64.0.0/10\`), link-local & cloud metadata (\`169.254.0.0/16\`, \`fe80::/10\`, \`metadata\`, \`metadata.goog\`, \`metadata.google.internal\`, \`instance-data\`), multicast/reserved/benchmarking/discard/NAT64/IPv4-mapped/IPv4-compatible ranges, IPv6 zone IDs (\`%\`), single-label hosts, internal suffixes (\`.localhost\`, \`.local\`, \`.internal\`, \`.localdomain\`, \`.home.arpa\`, \`.arpa\`, \`.corp\`, \`.lan\`, \`.home\`), and non-canonical IPv4 literals (octal/hex/shorthand).
- Navigation redirects and browser subrequests are intercepted and validated against the same policy (\`403\` on block).

## Examples

\`\`\`bash
# Capture 1280x720 PNG
curl "${origin}/?url=https%3A%2F%2Fexample.com" -o screenshot.png

# Mobile dark-mode WebP capture
curl "${origin}/?url=https%3A%2F%2Fexample.com&width=390&height=844&format=webp&theme=dark&fullPage=true" -o mobile.webp

# Conditional request with ETag
curl -i -H 'If-None-Match: "<etag>"' "${origin}/?url=https%3A%2F%2Fexample.com"
\`\`\`
`;
}
