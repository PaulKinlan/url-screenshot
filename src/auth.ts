interface WorkersSubtleCrypto extends SubtleCrypto {
  timingSafeEqual?(
    a: ArrayBuffer | ArrayBufferView,
    b: ArrayBuffer | ArrayBufferView,
  ): boolean;
}

/**
 * Constant-time token comparison using SHA-256 digests to prevent length/timing leaks.
 */
export async function timingSafeTokenEqual(
  provided: string,
  expected: string,
): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);

  const subtle = crypto.subtle as WorkersSubtleCrypto;
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(providedDigest, expectedDigest);
  }

  // Fallback for Node test runtime where crypto.subtle.timingSafeEqual is absent
  const a = new Uint8Array(providedDigest);
  const b = new Uint8Array(expectedDigest);
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function extractApiKey(request: Request): string | null {
  const apiKeyHeader = request.headers.get("X-API-Key")?.trim();
  if (apiKeyHeader) return apiKeyHeader;

  const authHeader = request.headers.get("Authorization")?.trim();
  if (authHeader && /^bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^bearer\s+/i, "").trim() || null;
  }

  return null;
}

/**
 * Checks whether an incoming request is authorized when `SCREENSHOT_API_KEY` is configured.
 * If `expectedKey` is unset, all requests are allowed (public demo mode).
 * Same-account Service Binding calls bypass the public edge and can call via RPC or internal binding.
 */
export async function isAuthorizedRequest(
  request: Request,
  expectedKey?: string,
  isServiceBinding = false,
): Promise<boolean> {
  if (!expectedKey) return true;
  if (isServiceBinding) return true;

  const provided = extractApiKey(request);
  if (!provided) return false;

  return timingSafeTokenEqual(provided, expectedKey);
}
