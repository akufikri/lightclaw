// ─── Whitelisted external URLs (prefix match) ─────────────────────────────────
export const WHITELISTED_URLS: readonly string[] = Object.freeze([
  'https://api.github.com',
  'https://jsonplaceholder.typicode.com',
  'https://httpbin.org',
  'https://api.openweathermap.org',
]);

// ─── Allowed read-only file path prefixes ─────────────────────────────────────
export const WHITELISTED_READ_PATHS: readonly string[] = Object.freeze([
  './data/',
  './docs/',
]);

// ─── Guards ───────────────────────────────────────────────────────────────────

/**
 * Validates a URL against the whitelist and blocks internal network access
 * to prevent SSRF attacks.
 */
export function isUrlAllowed(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  // Enforce HTTPS only
  if (parsed.protocol !== 'https:') return false;

  const hostname = parsed.hostname;

  // Block internal / private network ranges (SSRF prevention)
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname.endsWith('.local') ||
    hostname.startsWith('192.168.') ||
    hostname.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname) ||
    hostname === '169.254.169.254' // AWS/GCP metadata service
  ) {
    return false;
  }

  return WHITELISTED_URLS.some((allowed) => rawUrl.startsWith(allowed));
}

/**
 * Validates a file path against the allowed read-only prefixes.
 * Rejects any path that contains traversal sequences.
 */
export function isPathAllowed(filePath: string): boolean {
  // Block path traversal attempts
  if (filePath.includes('..') || filePath.includes('\0')) return false;

  return WHITELISTED_READ_PATHS.some((allowed) => filePath.startsWith(allowed));
}
