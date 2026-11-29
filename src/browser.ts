import puppeteer, { type BrowserWorker } from "@cloudflare/puppeteer";
import {
  validateTargetUrl,
  type ScreenshotOptions,
} from "./validation.ts";

export const NAVIGATION_TIMEOUT_MS = 20_000;
export const CAPTURE_TIMEOUT_MS = 28_000;

export class SsrfBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfBlockedError";
  }
}

export class BrowserRenderError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "BrowserRenderError";
    this.status = status;
  }
}

export async function captureScreenshot(
  browserBinding: BrowserWorker,
  options: Omit<ScreenshotOptions, "nocache">,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!browserBinding) {
    throw new BrowserRenderError("BROWSER binding is not configured", 500);
  }

  let browser: Awaited<ReturnType<typeof puppeteer.launch>>;
  try {
    browser = await puppeteer.launch(browserBinding);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const status = msg.includes("429") || msg.toLowerCase().includes("limit") ? 429 : 503;
    throw new BrowserRenderError(
      `Failed to launch browser session: ${msg}`,
      status,
    );
  }

  let blockedRedirectError: SsrfBlockedError | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    const page = await browser.newPage();

    await page.setViewport({
      width: options.width,
      height: options.height,
      deviceScaleFactor: 1,
    });

    if (options.theme) {
      await page.emulateMediaFeatures([
        { name: "prefers-color-scheme", value: options.theme },
      ]);
    }

    await page.setRequestInterception(true);
    page.on("request", (req) => {
      const reqUrl = req.url();
      const lowerUrl = reqUrl.toLowerCase();
      if (lowerUrl === "about:blank") {
        void req.continue();
        return;
      }

      if (lowerUrl.startsWith("http://") || lowerUrl.startsWith("https://")) {
        const check = validateTargetUrl(reqUrl);
        if (!check.ok) {
          if (req.isNavigationRequest()) {
            blockedRedirectError = new SsrfBlockedError(check.error);
          }
          void req.abort("accessdenied");
          return;
        }
        void req.continue();
        return;
      }

      if (req.isNavigationRequest()) {
        blockedRedirectError = new SsrfBlockedError(
          `Blocked navigation to disallowed scheme: ${reqUrl.split(":")[0]}:`,
        );
        void req.abort("accessdenied");
        return;
      }

      if (lowerUrl.startsWith("data:") || lowerUrl.startsWith("blob:")) {
        void req.continue();
        return;
      }

      void req.abort("accessdenied");
    });

    const capturePromise = (async () => {
      await page.goto(options.targetUrl, {
        waitUntil: options.waitUntil,
        timeout: NAVIGATION_TIMEOUT_MS,
      });

      if (blockedRedirectError) {
        throw blockedRedirectError;
      }

      const finalUrlCheck = validateTargetUrl(page.url());
      if (!finalUrlCheck.ok) {
        throw new SsrfBlockedError(finalUrlCheck.error);
      }

      const buffer = await page.screenshot({
        type: options.format,
        ...(options.format === "png" ? {} : { quality: 85 }),
        fullPage: options.fullPage,
        captureBeyondViewport: options.fullPage,
      });

      return new Uint8Array(buffer);
    })();

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new BrowserRenderError("Screenshot capture timed out", 504));
      }, CAPTURE_TIMEOUT_MS);
    });

    return await Promise.race([capturePromise, timeoutPromise]);
  } catch (error) {
    if (blockedRedirectError) {
      throw blockedRedirectError;
    }
    if (error instanceof SsrfBlockedError || error instanceof BrowserRenderError) {
      throw error;
    }
    const msg = error instanceof Error ? error.message : String(error);
    throw new BrowserRenderError(`Screenshot failed: ${msg}`, 502);
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
    await browser.close().catch((closeErr) => {
      console.error(
        JSON.stringify({
          message: "browser close error",
          error: closeErr instanceof Error ? closeErr.message : String(closeErr),
        }),
      );
    });
  }
}
