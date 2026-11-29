export type ImageFormat = "png" | "jpeg" | "webp";
export type ColorTheme = "light" | "dark";
export type WaitUntilOption = "networkidle2" | "load";

export interface ScreenshotOptions {
  targetUrl: string;
  width: number;
  height: number;
  fullPage: boolean;
  format: ImageFormat;
  theme: ColorTheme | null;
  waitUntil: WaitUntilOption;
  nocache: boolean;
}

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: 400 | 403; error: string };

export const DEFAULT_WIDTH = 1280;
export const MIN_WIDTH = 320;
export const MAX_WIDTH = 1920;

export const DEFAULT_HEIGHT = 720;
export const MIN_HEIGHT = 200;
export const MAX_HEIGHT = 1200;

export const MAX_URL_LENGTH = 2048;

export const CONTENT_TYPES: Record<ImageFormat, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const BLOCKED_EXACT_HOSTNAMES = new Set([
  "localhost",
  "ip6-localhost",
  "ip6-loopback",
  "local",
  "internal",
  "localdomain",
  "home.arpa",
  "metadata",
  "metadata.goog",
  "metadata.google.internal",
  "instance-data",
]);

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".localdomain",
  ".home.arpa",
  ".arpa",
  ".corp",
  ".lan",
  ".home",
  ".metadata.goog",
  ".metadata.google.internal",
];

function parseIpv4Part(part: string): number | null {
  if (/^0x[0-9a-f]+$/i.test(part)) {
    const n = Number.parseInt(part, 16);
    return Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff ? n : null;
  }
  if (/^0[0-7]+$/.test(part)) {
    const n = Number.parseInt(part, 8);
    return Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff ? n : null;
  }
  if (/^(?:0|[1-9]\d*)$/.test(part)) {
    const n = Number(part);
    return Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff ? n : null;
  }
  return null;
}

function parseIpv4ToOctets(ip: string): [number, number, number, number] | null {
  if (!ip) return null;
  const parts = ip.split(".");
  if (parts.length < 1 || parts.length > 4) return null;

  const nums: number[] = [];
  for (const part of parts) {
    if (!part) return null;
    const n = parseIpv4Part(part);
    if (n === null) return null;
    nums.push(n);
  }

  if (nums.length === 1) {
    const [a] = nums;
    return [(a >>> 24) & 0xff, (a >>> 16) & 0xff, (a >>> 8) & 0xff, a & 0xff];
  }
  if (nums.length === 2) {
    const [a, b] = nums;
    if (a > 0xff || b > 0xffffff) return null;
    return [a, (b >>> 16) & 0xff, (b >>> 8) & 0xff, b & 0xff];
  }
  if (nums.length === 3) {
    const [a, b, c] = nums;
    if (a > 0xff || b > 0xff || c > 0xffff) return null;
    return [a, b, (c >>> 8) & 0xff, c & 0xff];
  }
  const [a, b, c, d] = nums;
  if (a > 0xff || b > 0xff || c > 0xff || d > 0xff) return null;
  return [a, b, c, d];
}

export function isBlockedIpv4(ip: string): boolean {
  const octets = parseIpv4ToOctets(ip);
  if (!octets) return false;

  const [a, b, c] = octets;

  // 0.0.0.0/8 ("this network")
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC 1918)
  if (a === 10) return true;
  // 100.64.0.0/10 (RFC 6598 CGNAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (Link-local & cloud IMDS 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC 1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments) & 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  // 192.168.0.0/16 (RFC 1918)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (Benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (Multicast) & 240.0.0.0/4 (Reserved / Broadcast)
  if (a >= 224) return true;

  return false;
}

function parseIpv6Groups(rawIp: string): number[] | null {
  if (rawIp.includes("%")) return null;
  const normalized = rawIp.toLowerCase();
  if (!normalized.includes(":")) return null;

  // Handle embedded trailing IPv4 (e.g. ::ffff:127.0.0.1)
  let ip = normalized;
  const lastColon = ip.lastIndexOf(":");
  const tail = ip.slice(lastColon + 1);
  if (tail.includes(".")) {
    const octets = parseIpv4ToOctets(tail);
    if (!octets) return null;
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = ip.split("::");
  if (halves.length > 2) return null;

  const parsePart = (part: string): number[] | null => {
    if (part === "") return [];
    const tokens = part.split(":");
    const nums: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      nums.push(parseInt(token, 16));
    }
    return nums;
  };

  const left = parsePart(halves[0]);
  if (!left) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parsePart(halves[1]);
  if (!right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function isBlockedIpv6(rawIp: string): boolean {
  // Always reject zone IDs (e.g. fe80::1%eth0)
  if (rawIp.includes("%")) return true;

  const groups = parseIpv6Groups(rawIp);
  if (!groups) return false;

  const isAllZeroExceptLast = groups.slice(0, 7).every((g) => g === 0);

  // :: (unspecified) and ::1 (loopback)
  if (isAllZeroExceptLast && (groups[7] === 0 || groups[7] === 1)) {
    return true;
  }

  // IPv4-mapped (::ffff:0:0/96) or IPv4-compatible (::/96)
  const isIpv4Mapped =
    groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  const isIpv4Compatible = groups.slice(0, 6).every((g) => g === 0);
  if (isIpv4Mapped || isIpv4Compatible) {
    const embeddedIpv4 = `${groups[6] >>> 8}.${groups[6] & 0xff}.${groups[7] >>> 8}.${groups[7] & 0xff}`;
    return isBlockedIpv4(embeddedIpv4);
  }

  // NAT64 well-known (64:ff9b::/96) & local-use (64:ff9b:1::/48)
  if (groups[0] === 0x0064 && groups[1] === 0xff9b) {
    if (groups[2] === 0x0001) return true;
    if (groups.slice(2, 6).every((g) => g === 0)) {
      const embeddedIpv4 = `${groups[6] >>> 8}.${groups[6] & 0xff}.${groups[7] >>> 8}.${groups[7] & 0xff}`;
      return isBlockedIpv4(embeddedIpv4);
    }
  }

  // 6to4 (2002::/16) carrying embedded IPv4
  if (groups[0] === 0x2002) {
    const embeddedIpv4 = `${groups[1] >>> 8}.${groups[1] & 0xff}.${groups[2] >>> 8}.${groups[2] & 0xff}`;
    if (isBlockedIpv4(embeddedIpv4)) return true;
  }

  // Discard prefix 100::/64
  if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) {
    return true;
  }

  // Benchmarking (2001:2::/48) & Documentation (2001:db8::/32)
  if (groups[0] === 0x2001 && ((groups[1] === 0x0002 && groups[2] === 0) || groups[1] === 0x0db8)) {
    return true;
  }

  // ULA fc00::/7
  if ((groups[0] & 0xfe00) === 0xfc00) return true;

  // Link-local fe80::/10
  if ((groups[0] & 0xffc0) === 0xfe80) return true;

  // Deprecated site-local fec0::/10
  if ((groups[0] & 0xffc0) === 0xfec0) return true;

  // Multicast ff00::/8
  if ((groups[0] & 0xff00) === 0xff00) return true;

  return false;
}

export function isBlockedHostname(rawHostname: string): boolean {
  const host = rawHostname
    .trim()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "")
    .toLowerCase();

  if (!host) return true;
  if (host.includes("%")) return true;

  if (BLOCKED_EXACT_HOSTNAMES.has(host)) return true;
  if (BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;

  if (parseIpv4ToOctets(host)) {
    return isBlockedIpv4(host);
  }

  if (host.includes(":")) {
    return isBlockedIpv6(host) || parseIpv6Groups(host) === null;
  }

  // Reject single-label hostnames (e.g. internal service names like http://redis)
  if (!host.includes(".")) return true;

  return false;
}

export function validateTargetUrl(rawUrl: string): ParseResult<string> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: 'Missing "url" parameter' };
  }
  if (trimmed.length > MAX_URL_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `URL exceeds maximum length of ${MAX_URL_LENGTH} characters`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, status: 400, error: "Invalid URL format" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      status: 400,
      error: "Only http: and https: URLs are allowed",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      status: 400,
      error: "URLs with embedded credentials are not allowed",
    };
  }

  if (isBlockedHostname(parsed.hostname)) {
    return {
      ok: false,
      status: 403,
      error: `Target host "${parsed.hostname}" is blocked by SSRF policy`,
    };
  }

  return { ok: true, value: parsed.toString() };
}

function parseDimension(
  raw: string | null,
  fallback: number,
  min: number,
  max: number,
  name: string,
): ParseResult<number> {
  if (raw === null || raw.trim() === "") {
    return { ok: true, value: fallback };
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    return { ok: false, status: 400, error: `Invalid "${name}" parameter` };
  }
  const clamped = Math.min(max, Math.max(min, Math.round(num)));
  return { ok: true, value: clamped };
}

function parseBooleanFlag(
  raw: string | null,
  fallback: boolean,
  name: string,
): ParseResult<boolean> {
  if (raw === null || raw.trim() === "") {
    return { ok: true, value: fallback };
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") {
    return { ok: true, value: true };
  }
  if (normalized === "false" || normalized === "0") {
    return { ok: true, value: false };
  }
  return { ok: false, status: 400, error: `Invalid "${name}" parameter` };
}

export function parseScreenshotParams(
  searchParams: URLSearchParams,
): ParseResult<ScreenshotOptions> {
  const rawUrl = searchParams.get("url");
  if (!rawUrl) {
    return { ok: false, status: 400, error: 'Missing "url" parameter' };
  }

  const urlResult = validateTargetUrl(rawUrl);
  if (!urlResult.ok) return urlResult;

  const widthResult = parseDimension(
    searchParams.get("width"),
    DEFAULT_WIDTH,
    MIN_WIDTH,
    MAX_WIDTH,
    "width",
  );
  if (!widthResult.ok) return widthResult;

  const heightResult = parseDimension(
    searchParams.get("height"),
    DEFAULT_HEIGHT,
    MIN_HEIGHT,
    MAX_HEIGHT,
    "height",
  );
  if (!heightResult.ok) return heightResult;

  const fullPageRaw =
    searchParams.get("fullPage") ?? searchParams.get("fullscreen");
  const fullPageResult = parseBooleanFlag(fullPageRaw, false, "fullPage");
  if (!fullPageResult.ok) return fullPageResult;

  const nocacheResult = parseBooleanFlag(
    searchParams.get("nocache"),
    false,
    "nocache",
  );
  if (!nocacheResult.ok) return nocacheResult;

  const formatRaw = (searchParams.get("format") ?? "png").trim().toLowerCase();
  if (formatRaw !== "png" && formatRaw !== "jpeg" && formatRaw !== "webp") {
    return {
      ok: false,
      status: 400,
      error: 'Invalid "format" parameter (expected png, jpeg, or webp)',
    };
  }

  const themeRaw = searchParams.get("theme")?.trim().toLowerCase() ?? "";
  let theme: ColorTheme | null = null;
  if (themeRaw !== "") {
    if (themeRaw !== "light" && themeRaw !== "dark") {
      return {
        ok: false,
        status: 400,
        error: 'Invalid "theme" parameter (expected light or dark)',
      };
    }
    theme = themeRaw;
  }

  const waitUntilRaw = (searchParams.get("waitUntil") ?? "networkidle2")
    .trim()
    .toLowerCase();
  if (waitUntilRaw !== "networkidle2" && waitUntilRaw !== "load") {
    return {
      ok: false,
      status: 400,
      error: 'Invalid "waitUntil" parameter (expected networkidle2 or load)',
    };
  }

  return {
    ok: true,
    value: {
      targetUrl: urlResult.value,
      width: widthResult.value,
      height: heightResult.value,
      fullPage: fullPageResult.value,
      format: formatRaw,
      theme,
      waitUntil: waitUntilRaw,
      nocache: nocacheResult.value,
    },
  };
}
