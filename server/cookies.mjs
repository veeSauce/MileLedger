import { envValue } from './env.mjs'

function headerValue(req, name) {
  const headers = req?.headers
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  return headers[name] || headers[name.toLowerCase()] || ''
}

export function requestIsHttps(req) {
  const forwarded = String(headerValue(req, 'x-forwarded-proto') || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
  if (forwarded === 'https') return true
  if (forwarded === 'http') return false
  const origin = String(headerValue(req, 'origin') || headerValue(req, 'referer') || '')
  return origin.startsWith('https://')
}

export function cookieSecureSuffix(req) {
  if (String(process.env.VERCEL || '').trim()) return '; Secure'
  if (envValue('TORAMILE_COOKIE_SECURE', 'MILELEDGER_COOKIE_SECURE') === '1') return '; Secure'
  if (req && requestIsHttps(req)) return '; Secure'
  return ''
}
