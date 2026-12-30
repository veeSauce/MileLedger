export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self' https://checkout.stripe.com https://accounts.google.com",
  "script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net",
  "worker-src 'self' blob: https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://*.openstreetmap.org",
  "font-src 'self' data:",
  "connect-src 'self' https://nominatim.openstreetmap.org https://photon.komoot.io https://valhalla1.openstreetmap.de https://cdn.jsdelivr.net https://accounts.google.com https://oauth2.googleapis.com https://*.stripe.com",
  "media-src 'self' blob:",
  "frame-src https://accounts.google.com https://checkout.stripe.com https://js.stripe.com",
].join('; ')

export const DEVELOPMENT_CONTENT_SECURITY_POLICY = CONTENT_SECURITY_POLICY.replace(
  "script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net",
).replace("connect-src 'self'", "connect-src 'self' ws: wss:")

export const SECURITY_HEADERS = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-DNS-Prefetch-Control': 'off',
}

export function applySecurityHeaders(res, { development = false } = {}) {
  if (!res || typeof res.setHeader !== 'function') return
  const headers = development
    ? { ...SECURITY_HEADERS, 'Content-Security-Policy': DEVELOPMENT_CONTENT_SECURITY_POLICY }
    : SECURITY_HEADERS
  for (const [name, value] of Object.entries(headers)) {
    if (typeof res.getHeader === 'function' && res.getHeader(name)) continue
    res.setHeader(name, value)
  }
}

export function applyRateLimitHeaders(res, info) {
  if (!res || !info || typeof res.setHeader !== 'function') return
  if (info.limit != null) res.setHeader('X-RateLimit-Limit', String(info.limit))
  if (info.remaining != null) res.setHeader('X-RateLimit-Remaining', String(Math.max(0, info.remaining)))
  if (info.reset != null) res.setHeader('X-RateLimit-Reset', String(info.reset))
  if (info.retryAfter) res.setHeader('Retry-After', String(info.retryAfter))
}

export function securityHeaderList() {
  return Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value }))
}
