import { declaredBodyTooLarge } from './security/sanitize.mjs'
import { applyRateLimitHeaders, applySecurityHeaders } from './security/headers.mjs'

export async function readJson(req, maxBytes = 4096) {
  if (declaredBodyTooLarge(req, maxBytes)) {
    throw Object.assign(new Error('Request is too large.'), { status: 413, publicMessage: 'Request is too large.' })
  }
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > maxBytes) {
      throw Object.assign(new Error('Request is too large.'), { status: 413, publicMessage: 'Request is too large.' })
    }
    chunks.push(buffer)
  }
  if (!chunks.length) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw Object.assign(new Error('Request body must be JSON.'), { status: 400, publicMessage: 'Request body must be JSON.' })
  }
}

export function sendJson(res, status, payload, cookie) {
  applySecurityHeaders(res)
  if (res.rateLimit) applyRateLimitHeaders(res, res.rateLimit)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  if (cookie) res.setHeader('Set-Cookie', cookie)
  res.end(JSON.stringify(payload))
}
