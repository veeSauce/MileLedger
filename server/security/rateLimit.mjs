import { trustedClientIp } from '../authRateLimit.mjs'
import { sql } from '../db.mjs'
import { readSession } from '../session.mjs'

const WINDOWS = {
  auth: { windowMs: 10 * 60 * 1000, ip: 20, user: 12 },
  scan: { windowMs: 10 * 60 * 1000, ip: 8, user: 6 },
  billing: { windowMs: 10 * 60 * 1000, ip: 12, user: 8 },
  promo: { windowMs: 10 * 60 * 1000, ip: 10, user: 8 },
  write: { windowMs: 10 * 60 * 1000, ip: 40, user: 30 },
  read: { windowMs: 10 * 60 * 1000, ip: 120, user: 90 },
}

const HANDLER_LIMITED = new Set(['/api/auth/login', '/api/auth/signup', '/api/session', '/api/admin/login'])

function parseHits(value) {
  if (Array.isArray(value)) return value.map(Number).filter((stamp) => Number.isFinite(stamp))
  if (typeof value === 'string') {
    try {
      return parseHits(JSON.parse(value))
    } catch {
      return []
    }
  }
  return []
}

async function readBucket(bucket) {
  const rows = await sql('select hits, failures, locked_until from auth_rate_limits where bucket = $1', [bucket])
  return rows[0] || { hits: [], failures: 0, locked_until: null }
}

async function writeBucket(bucket, hits) {
  await sql(
    `insert into auth_rate_limits (bucket, hits, failures, locked_until, updated_at)
     values ($1, $2::jsonb, 0, null, now())
     on conflict (bucket) do update set
       hits = excluded.hits,
       updated_at = now()`,
    [bucket, JSON.stringify(hits)],
  )
}

export function classifyRoute(path, method) {
  const verb = String(method || 'GET').toUpperCase()
  if (path.startsWith('/api/auth/') || path === '/api/session') return 'auth'
  if (path.startsWith('/api/admin/')) return 'auth'
  if (path === '/api/scan-document') return verb === 'GET' ? 'read' : 'scan'
  if (path.startsWith('/api/billing/')) return 'billing'
  if (path.startsWith('/api/promo/')) return 'promo'
  if (path.startsWith('/api/account')) return verb === 'GET' ? 'read' : 'write'
  return 'read'
}

function retryAfterSeconds(hits, windowMs, now) {
  if (!hits.length) return 1
  const oldest = Math.min(...hits)
  return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000))
}

async function takeBucket(bucket, limit, windowMs, now) {
  const row = await readBucket(bucket)
  const hits = parseHits(row.hits).filter((stamp) => now - stamp < windowMs)
  if (hits.length >= limit) {
    const retryAfter = retryAfterSeconds(hits, windowMs, now)
    return {
      ok: false,
      limit,
      remaining: 0,
      reset: Math.ceil((now + retryAfter * 1000) / 1000),
      retryAfter,
    }
  }
  hits.push(now)
  await writeBucket(bucket, hits)
  return {
    ok: true,
    limit,
    remaining: Math.max(0, limit - hits.length),
    reset: Math.ceil((now + windowMs) / 1000),
    retryAfter: 0,
  }
}

export async function assertApiRateLimit(req, path) {
  if (path === '/api/cron/expiry-reminders') {
    return { ok: true, skipped: true }
  }
  const method = String(req.method || 'GET').toUpperCase()
  if (path === '/api/auth/logout' || path === '/api/admin/logout' || (path === '/api/session' && method === 'DELETE')) {
    return { ok: true, skipped: true }
  }
  if (HANDLER_LIMITED.has(path) && method !== 'GET') {
    return { ok: true, skipped: true }
  }
  const kind = classifyRoute(path, req.method)
  const rules = WINDOWS[kind] || WINDOWS.read
  const now = Date.now()
  const ip = trustedClientIp(req)
  const ipResult = await takeBucket(`api:${kind}:ip:${ip}`, rules.ip, rules.windowMs, now)
  if (!ipResult.ok) {
    return {
      ok: false,
      status: 429,
      error: 'Too many requests. Please wait and try again.',
      ...ipResult,
    }
  }
  const session = readSession(req)
  if (session?.contact) {
    const userResult = await takeBucket(`api:${kind}:user:${session.contact}`, rules.user, rules.windowMs, now)
    if (!userResult.ok) {
      return {
        ok: false,
        status: 429,
        error: 'Too many requests. Please wait and try again.',
        ...userResult,
      }
    }
    return { ok: true, ...userResult }
  }
  return { ok: true, ...ipResult }
}

export async function resetApiRateLimits() {
  await sql("delete from auth_rate_limits where bucket like 'api:%'")
}

export { WINDOWS as API_RATE_LIMITS }
