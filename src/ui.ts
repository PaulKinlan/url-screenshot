export interface StudioPageOptions {
  origin: string;
  requiresApiKey: boolean;
}

export function renderStudioHtml({ origin, requiresApiKey }: StudioPageOptions): string {
  const escapedOrigin = origin
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>Screenshot Studio | Cloudflare Browser Rendering</title>
  <script>
    {
      try {
        const saved = localStorage.getItem("screenshot-color-scheme");
        if (saved === "light" || saved === "dark") {
          const meta = document.querySelector('meta[name="color-scheme"]');
          if (meta) meta.setAttribute("content", saved);
          document.documentElement.dataset.theme = saved;
        }
      } catch {}
    }
  </script>
  <style>
    :root {
      --bg-light: #f6f7f9;
      --bg-dark: #0e1117;
      --surface-light: #ffffff;
      --surface-dark: #161b22;
      --surface-alt-light: #eef1f6;
      --surface-alt-dark: #1f2630;
      --text-light: #111827;
      --text-dark: #f0f6fc;
      --muted-light: #4b5563;
      --muted-dark: #9ca3af;
      --border-light: #9ca3af;
      --border-dark: #4b5563;
      --accent-light: #c2410c;
      --accent-dark: #fb923c;
      --accent-text-light: #ffffff;
      --accent-text-dark: #111827;
      --danger-light: #b91c1c;
      --danger-dark: #f87171;
      --success-light: #15803d;
      --success-dark: #4ade80;

      --bg: var(--bg-light);
      --surface: var(--surface-light);
      --surface-alt: var(--surface-alt-light);
      --text: var(--text-light);
      --muted: var(--muted-light);
      --border: var(--border-light);
      --accent: var(--accent-light);
      --accent-text: var(--accent-text-light);
      --danger: var(--danger-light);
      --success: var(--success-light);

      color-scheme: light dark;
      accent-color: var(--accent);
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }

    @media (prefers-color-scheme: dark) {
      :root {
        --bg: var(--bg-dark);
        --surface: var(--surface-dark);
        --surface-alt: var(--surface-alt-dark);
        --text: var(--text-dark);
        --muted: var(--muted-dark);
        --border: var(--border-dark);
        --accent: var(--accent-dark);
        --accent-text: var(--accent-text-dark);
        --danger: var(--danger-dark);
        --success: var(--success-dark);
      }
    }

    @supports (color: light-dark(white, black)) {
      :root {
        --bg: light-dark(var(--bg-light), var(--bg-dark));
        --surface: light-dark(var(--surface-light), var(--surface-dark));
        --surface-alt: light-dark(var(--surface-alt-light), var(--surface-alt-dark));
        --text: light-dark(var(--text-light), var(--text-dark));
        --muted: light-dark(var(--muted-light), var(--muted-dark));
        --border: light-dark(var(--border-light), var(--border-dark));
        --accent: light-dark(var(--accent-light), var(--accent-dark));
        --accent-text: light-dark(var(--accent-text-light), var(--accent-text-dark));
        --danger: light-dark(var(--danger-light), var(--danger-dark));
        --success: light-dark(var(--success-light), var(--success-dark));
      }
    }

    html[data-theme="light"] { color-scheme: light; }
    html[data-theme="dark"] { color-scheme: dark; }

    * { box-sizing: border-box; }

    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
      font-size: 1rem;
      text-align: start;
    }

    .skip-link {
      position: absolute;
      inset-inline-start: -9999px;
      inset-block-start: 0.75rem;
      background: var(--accent);
      color: var(--accent-text);
      padding: 0.625rem 1rem;
      border-radius: 0.5rem;
      font-weight: 600;
      z-index: 100;
      text-decoration: none;
    }

    .skip-link:focus {
      inset-inline-start: 0.75rem;
    }

    :where(a, button, input, select, summary):focus-visible {
      outline: 3px solid var(--accent);
      outline-offset: 2px;
    }

    .container {
      max-width: 72rem;
      margin: 0 auto;
      padding: 1.25rem;
    }

    header.site-header {
      border-bottom: 1px solid var(--border);
      background: var(--surface);
    }

    .header-inner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
    }

    .brand {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    h1 {
      font-size: 1.5rem;
      line-height: 1.2;
      margin: 0;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .subtitle {
      margin: 0;
      color: var(--muted);
      font-size: 0.9375rem;
    }

    h2 {
      font-size: 1.125rem;
      margin: 0 0 1rem 0;
    }

    .grid {
      display: grid;
      grid-template-columns: minmax(0, 24rem) minmax(0, 1fr);
      gap: 1.5rem;
      align-items: start;
      margin-top: 1.5rem;
    }

    @media (max-width: 56rem) {
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
      padding: 1.25rem;
    }

    .field {
      margin-bottom: 1rem;
    }

    .field-row {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.75rem;
      margin-bottom: 1rem;
    }

    label {
      display: block;
      font-weight: 600;
      font-size: 0.9375rem;
      margin-bottom: 0.25rem;
    }

    .hint {
      display: block;
      font-size: 0.8125rem;
      color: var(--muted);
      margin-bottom: 0.375rem;
    }

    input[type="url"],
    input[type="number"],
    input[type="password"],
    select {
      width: 100%;
      padding: 0.5625rem 0.75rem;
      border-radius: 0.5rem;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      font-size: 0.9375rem;
      font-family: inherit;
    }

    .checkbox-group {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      margin-bottom: 1rem;
    }

    .checkbox-item {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .checkbox-item input[type="checkbox"] {
      width: 1.125rem;
      height: 1.125rem;
      margin: 0;
      flex-shrink: 0;
    }

    .checkbox-item label {
      margin: 0;
      font-weight: 500;
    }

    .presets {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 0.5rem;
    }

    button,
    .btn-link {
      font-family: inherit;
      font-size: 0.9375rem;
      font-weight: 600;
      border-radius: 0.5rem;
      padding: 0.5625rem 1rem;
      cursor: pointer;
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--text);
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.375rem;
    }

    button.primary {
      width: 100%;
      background: var(--accent);
      color: var(--accent-text);
      border-color: var(--accent);
      padding: 0.75rem 1rem;
    }

    button.chip {
      font-size: 0.8125rem;
      font-weight: 500;
      padding: 0.25rem 0.625rem;
    }

    button[disabled] {
      opacity: 0.65;
      cursor: not-allowed;
    }

    .status-box {
      border-radius: 0.5rem;
      padding: 0.75rem 1rem;
      margin-bottom: 1rem;
      border: 1px solid var(--border);
      background: var(--surface-alt);
      font-size: 0.9375rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .status-box[data-state="error"] {
      border-color: var(--danger);
      color: var(--danger);
    }

    .status-box[data-state="success"] {
      border-color: var(--success);
    }

    .preview-frame {
      border: 1px solid var(--border);
      border-radius: 0.5rem;
      background: var(--bg);
      min-height: 20rem;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      padding: 0.75rem;
    }

    .preview-frame img {
      max-width: 100%;
      height: auto;
      display: block;
      border-radius: 0.25rem;
    }

    .placeholder-text {
      color: var(--muted);
      text-align: center;
      max-width: 34ch;
      margin: 0;
    }

    .meta-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-top: 1rem;
    }

    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }

    .pill {
      font-size: 0.8125rem;
      padding: 0.25rem 0.625rem;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface-alt);
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }

    .code-block {
      margin-top: 1.25rem;
      border-top: 1px solid var(--border);
      padding-top: 1rem;
    }

    .code-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-bottom: 0.5rem;
    }

    pre {
      margin: 0;
      padding: 0.875rem;
      border-radius: 0.5rem;
      border: 1px solid var(--border);
      background: var(--bg-dark);
      color: var(--text-dark);
      color-scheme: dark;
      overflow-x: auto;
      font-size: 0.875rem;
      line-height: 1.45;
    }

    .spinner {
      width: 1rem;
      height: 1rem;
      border: 2px solid currentColor;
      border-right-color: transparent;
      border-radius: 50%;
      display: inline-block;
      animation: spin 0.75s linear infinite;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    @media (prefers-reduced-motion: reduce) {
      .spinner {
        animation: none;
        opacity: 0.6;
      }
    }

    footer {
      margin-top: 2rem;
      padding: 1.25rem 0 2rem;
      border-top: 1px solid var(--border);
      color: var(--muted);
      font-size: 0.875rem;
    }
  </style>
</head>
<body>
  <a href="#main-content" class="skip-link">Skip to main content</a>

  <header class="site-header">
    <div class="container header-inner">
      <div class="brand">
        <h1>Screenshot Studio</h1>
        <p class="subtitle">Native Cloudflare Browser Rendering screenshot service with Cache API &amp; SSRF protection.</p>
      </div>
      <button type="button" id="theme-toggle" aria-pressed="false">Switch theme</button>
    </div>
  </header>

  <main id="main-content" tabindex="-1" class="container">
    <div class="grid">
      <section class="card" aria-labelledby="settings-heading">
        <h2 id="settings-heading">Capture Settings</h2>
        <form id="capture-form" novalidate>
          <div class="field">
            <label for="target-url">Target URL</label>
            <span id="url-hint" class="hint">Public http:// or https:// webpage. Private IPs and local hostnames are blocked.</span>
            <input
              id="target-url"
              name="url"
              type="url"
              value="https://example.com"
              aria-describedby="url-hint"
              required
            >
            <div class="presets" aria-label="Sample URLs">
              <button type="button" class="chip sample-url" data-url="https://example.com">example.com</button>
              <button type="button" class="chip sample-url" data-url="https://news.ycombinator.com">Hacker News</button>
              <button type="button" class="chip sample-url" data-url="https://developers.cloudflare.com">Cloudflare Docs</button>
            </div>
          </div>

          <div class="field">
            <label for="viewport-preset">Viewport Preset</label>
            <select id="viewport-preset" name="preset">
              <option value="1280x720" selected>Desktop (1280 &times; 720)</option>
              <option value="1440x900">Laptop (1440 &times; 900)</option>
              <option value="390x844">Mobile (390 &times; 844)</option>
              <option value="custom">Custom</option>
            </select>
          </div>

          <div class="field-row">
            <div>
              <label for="width-input">Width (px)</label>
              <input id="width-input" name="width" type="number" min="320" max="1920" value="1280" required>
            </div>
            <div>
              <label for="height-input">Height (px)</label>
              <input id="height-input" name="height" type="number" min="200" max="1200" value="720" required>
            </div>
          </div>

          <div class="field-row">
            <div>
              <label for="format-select">Format</label>
              <select id="format-select" name="format">
                <option value="png" selected>PNG</option>
                <option value="webp">WebP</option>
                <option value="jpeg">JPEG</option>
              </select>
            </div>
            <div>
              <label for="theme-select">Color Scheme</label>
              <select id="theme-select" name="theme">
                <option value="">Default</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
          </div>

          <div class="field">
            <label for="wait-select">Wait Condition</label>
            <select id="wait-select" name="waitUntil">
              <option value="networkidle2" selected>networkidle2 (settled)</option>
              <option value="load">load (faster)</option>
            </select>
          </div>

          <div class="checkbox-group">
            <div class="checkbox-item">
              <input id="full-page" name="fullPage" type="checkbox">
              <label for="full-page">Capture full page</label>
            </div>
            <div class="checkbox-item">
              <input id="nocache-input" name="nocache" type="checkbox">
              <label for="nocache-input">Bypass edge cache (nocache=1)</label>
            </div>
          </div>

          ${
            requiresApiKey
              ? `<div class="field">
            <label for="api-key-input">API Key</label>
            <span id="api-key-hint" class="hint">This instance requires X-API-Key or Bearer authentication.</span>
            <input id="api-key-input" name="apiKey" type="password" autocomplete="off" aria-describedby="api-key-hint">
          </div>`
              : ""
          }

          <button type="submit" id="capture-btn" class="primary">Capture Screenshot</button>
        </form>
      </section>

      <section class="card" aria-labelledby="preview-heading">
        <h2 id="preview-heading">Live Preview</h2>
        <div id="status-box" class="status-box" role="status" aria-live="polite" data-state="idle">
          <span id="status-icon" aria-hidden="true">&#9432;</span>
          <span id="status-text">Ready. Choose a URL and select Capture Screenshot.</span>
        </div>

        <div class="preview-frame" id="preview-frame">
          <p class="placeholder-text" id="preview-placeholder">
            Your captured screenshot will appear here with edge cache status and download controls.
          </p>
          <img id="preview-img" hidden alt="">
        </div>

        <div class="meta-bar">
          <div class="pills" id="meta-pills">
            <span class="pill" id="pill-dimensions">1280 &times; 720</span>
            <span class="pill" id="pill-format">PNG</span>
            <span class="pill" id="pill-cache">Cache: &mdash;</span>
            <span class="pill" id="pill-timing">Time: &mdash;</span>
          </div>
          <div class="actions">
            <a id="download-link" class="btn-link" href="#" download="screenshot.png" hidden>Download</a>
            <a id="open-raw-link" class="btn-link" href="/?url=https%3A%2F%2Fexample.com" target="_blank" rel="noopener noreferrer">Open Raw Image</a>
          </div>
        </div>

        <div class="code-block">
          <div class="code-header">
            <h2 id="curl-heading" style="margin:0;">API &amp; cURL</h2>
            <button type="button" id="copy-curl-btn" class="chip">Copy cURL</button>
          </div>
          <pre><code id="curl-snippet">curl "${escapedOrigin}/?url=https%3A%2F%2Fexample.com" -o screenshot.png</code></pre>
        </div>
      </section>
    </div>
  </main>

  <footer class="container">
    <p>Backward-compatible API: <code>GET /?url=&lt;target&gt;</code> returns <code>image/png</code> at <code>1280&times;720</code> by default. Supports <code>width</code>, <code>height</code>, <code>fullPage</code>, <code>format</code>, <code>theme</code>, <code>waitUntil</code>, and <code>nocache</code>.</p>
  </footer>

  <script>
    (() => {
      const form = document.getElementById("capture-form");
      const urlInput = document.getElementById("target-url");
      const presetSelect = document.getElementById("viewport-preset");
      const widthInput = document.getElementById("width-input");
      const heightInput = document.getElementById("height-input");
      const formatSelect = document.getElementById("format-select");
      const themeSelect = document.getElementById("theme-select");
      const waitSelect = document.getElementById("wait-select");
      const fullPageInput = document.getElementById("full-page");
      const nocacheInput = document.getElementById("nocache-input");
      const apiKeyInput = document.getElementById("api-key-input");
      const captureBtn = document.getElementById("capture-btn");

      const statusBox = document.getElementById("status-box");
      const statusIcon = document.getElementById("status-icon");
      const statusText = document.getElementById("status-text");
      const previewImg = document.getElementById("preview-img");
      const previewPlaceholder = document.getElementById("preview-placeholder");
      const downloadLink = document.getElementById("download-link");
      const openRawLink = document.getElementById("open-raw-link");
      const pillDimensions = document.getElementById("pill-dimensions");
      const pillFormat = document.getElementById("pill-format");
      const pillCache = document.getElementById("pill-cache");
      const pillTiming = document.getElementById("pill-timing");
      const curlSnippet = document.getElementById("curl-snippet");
      const copyCurlBtn = document.getElementById("copy-curl-btn");
      const themeToggle = document.getElementById("theme-toggle");

      let currentBlobUrl = null;

      // Two-state theme toggle (system vs opposite pinned scheme)
      const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      function updateThemeButton() {
        const saved = document.documentElement.dataset.theme || "";
        const systemDark = mediaQuery.matches;
        const effectiveDark = saved ? saved === "dark" : systemDark;
        themeToggle.setAttribute("aria-pressed", String(Boolean(saved)));
        themeToggle.textContent = saved
          ? "Use system theme"
          : (effectiveDark ? "Switch to light" : "Switch to dark");
      }

      themeToggle.addEventListener("click", () => {
        const saved = document.documentElement.dataset.theme || "";
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (saved) {
          delete document.documentElement.dataset.theme;
          if (meta) meta.setAttribute("content", "light dark");
          try { localStorage.removeItem("screenshot-color-scheme"); } catch {}
        } else {
          const next = mediaQuery.matches ? "light" : "dark";
          document.documentElement.dataset.theme = next;
          if (meta) meta.setAttribute("content", next);
          try { localStorage.setItem("screenshot-color-scheme", next); } catch {}
        }
        updateThemeButton();
      });
      mediaQuery.addEventListener("change", updateThemeButton);
      updateThemeButton();

      function buildQueryUrl() {
        const params = new URLSearchParams();
        params.set("url", urlInput.value.trim());
        params.set("width", widthInput.value || "1280");
        params.set("height", heightInput.value || "720");
        if (fullPageInput.checked) params.set("fullPage", "true");
        if (formatSelect.value !== "png") params.set("format", formatSelect.value);
        if (themeSelect.value) params.set("theme", themeSelect.value);
        if (waitSelect.value !== "networkidle2") params.set("waitUntil", waitSelect.value);
        if (nocacheInput.checked) params.set("nocache", "1");
        return "/?" + params.toString();
      }

      function syncOutputs() {
        const relative = buildQueryUrl();
        const full = window.location.origin + relative;
        const ext = formatSelect.value || "png";
        pillDimensions.textContent = (widthInput.value || "1280") + " × " + (heightInput.value || "720");
        pillFormat.textContent = ext.toUpperCase();
        openRawLink.href = relative;
        const keyFlag = apiKeyInput && apiKeyInput.value ? ' -H "X-API-Key: $SCREENSHOT_API_KEY"' : "";
        curlSnippet.textContent = 'curl "' + full + '"' + keyFlag + ' -o screenshot.' + ext;
      }

      presetSelect.addEventListener("change", () => {
        if (presetSelect.value === "custom") return;
        const [w, h] = presetSelect.value.split("x");
        widthInput.value = w;
        heightInput.value = h;
        syncOutputs();
      });

      [widthInput, heightInput].forEach((el) => {
        el.addEventListener("input", () => {
          const candidate = widthInput.value + "x" + heightInput.value;
          const matching = Array.from(presetSelect.options).some((o) => o.value === candidate);
          presetSelect.value = matching ? candidate : "custom";
          syncOutputs();
        });
      });

      [urlInput, formatSelect, themeSelect, waitSelect, fullPageInput, nocacheInput].forEach((el) => {
        el.addEventListener("input", syncOutputs);
        el.addEventListener("change", syncOutputs);
      });
      if (apiKeyInput) {
        apiKeyInput.addEventListener("input", syncOutputs);
      }

      document.querySelectorAll(".sample-url").forEach((btn) => {
        btn.addEventListener("click", () => {
          urlInput.value = btn.dataset.url || "https://example.com";
          syncOutputs();
        });
      });

      copyCurlBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(curlSnippet.textContent || "");
          copyCurlBtn.textContent = "Copied";
          setTimeout(() => { copyCurlBtn.textContent = "Copy cURL"; }, 1500);
        } catch {
          copyCurlBtn.textContent = "Copy failed";
        }
      });

      function setStatus(state, message) {
        statusBox.dataset.state = state;
        if (state === "loading") {
          statusIcon.innerHTML = '<span class="spinner"></span>';
        } else if (state === "error") {
          statusIcon.textContent = "✕";
        } else if (state === "success") {
          statusIcon.textContent = "✓";
        } else {
          statusIcon.textContent = "ℹ";
        }
        statusText.textContent = message;
      }

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!urlInput.value.trim()) {
          setStatus("error", "Please enter a target URL.");
          urlInput.focus();
          return;
        }

        syncOutputs();
        captureBtn.disabled = true;
        captureBtn.textContent = "Capturing...";
        setStatus("loading", "Rendering page in Cloudflare Browser Rendering...");

        const start = performance.now();
        try {
          const headers = {};
          if (apiKeyInput && apiKeyInput.value.trim()) {
            headers["X-API-Key"] = apiKeyInput.value.trim();
          }
          const response = await fetch(buildQueryUrl(), { headers });
          const elapsed = Math.round(performance.now() - start);
          const cacheHeader = response.headers.get("X-Cache") || "MISS";

          if (!response.ok) {
            const errText = await response.text();
            throw new Error(errText || "Request failed with HTTP " + response.status);
          }

          const blob = await response.blob();
          if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl);
          currentBlobUrl = URL.createObjectURL(blob);

          const ext = formatSelect.value || "png";
          previewImg.src = currentBlobUrl;
          previewImg.alt = "Screenshot of " + urlInput.value.trim();
          previewImg.hidden = false;
          previewPlaceholder.hidden = true;

          downloadLink.href = currentBlobUrl;
          downloadLink.download = "screenshot." + ext;
          downloadLink.hidden = false;

          pillCache.textContent = "Cache: " + cacheHeader;
          pillTiming.textContent = "Time: " + elapsed + " ms";
          setStatus("success", "Captured " + urlInput.value.trim() + " (" + Math.round(blob.size / 1024) + " KB, Cache " + cacheHeader + ").");
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setStatus("error", msg);
        } finally {
          captureBtn.disabled = false;
          captureBtn.textContent = "Capture Screenshot";
        }
      });

      syncOutputs();
    })();
  </script>
</body>
</html>`;
}
