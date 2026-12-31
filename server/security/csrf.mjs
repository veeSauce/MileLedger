import { envTrimmed } from '../env.mjs'

function headerValue(req, name) {
  const headers = req?.headers
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  const raw = headers[name] ?? headers[name.toLowerCase()]
  if (Array.isArray(raw)) return String(raw[0] || '')
  return raw == null ? '' : String(raw)
}

function firstHop(value) {
  return String(value || '')
    .split(',')[0]
    .trim()
}

function requestHosts(req) {
  const hosts = new Set()
  const host = firstHop(headerValue(req, 'host')).toLowerCase()
  if (host) hosts.add(host)
  const forwarded = firstHop(headerValue(req, 'x-forwarded-host')).toLowerCase()
  if (forwarded) hosts.add(forwarded)
  const configured = envTrimmed('TORAMILE_PUBLIC_ORIGIN', 'MILELEDGER_PUBLIC_ORIGIN')
  if (configured) {
    try {
      hosts.add(new URL(configured).host.toLowerCase())
    } catch {
      // Ignore a malformed public origin override.
    }
  }
  return hosts
}

function originHost(value) {
  try {
    return new URL(value).host.toLowerCase()
  } catch {
    return ''
  }
}

export function isSafeMethod(method) {
  const verb = String(method || 'GET').toUpperCase()
  return verb === 'GET' || verb === 'HEAD' || verb === 'OPTIONS'
}

export function csrfExempt(path, method) {
  const verb = String(method || 'GET').toUpperCase()
  if (isSafeMethod(verb)) return true
  if (path === '/api/auth/google/callback') return true
  if (path === '/api/billing/webhook' || path === '/api/stripe/webhook') return true
  return false
}

export function sameOriginRequest(req) {
  const site = headerValue(req, 'sec-fetch-site').toLowerCase()
  if (site && site !== 'same-origin' && site !== 'none') return false

  const hosts = requestHosts(req)
  const origin = headerValue(req, 'origin').trim()
  if (origin) {
    const host = originHost(origin)
    return Boolean(host && hosts.has(host))
  }

  const referer = headerValue(req, 'referer').trim()
  if (referer) {
    const host = originHost(referer)
    return Boolean(host && hosts.has(host))
  }

  return true
}

export function assertSameOrigin(req, path) {
  if (csrfExempt(path, req?.method)) return { ok: true }
  if (sameOriginRequest(req)) return { ok: true }
  return { ok: false, status: 403, error: 'Request origin is not allowed.' }
}
