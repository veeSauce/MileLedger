import { normalizeContact } from './contact.mjs'
import { sql } from './db.mjs'
import { envValue } from './env.mjs'

const IP_WINDOW_MS = 10 * 60 * 1000
const IP_LIMIT = 20
const ACCOUNT_WINDOW_MS = 15 * 60 * 1000
const ACCOUNT_FAILURE_LIMIT = 5
const BASE_LOCK_MS = 15 * 60 * 1000

function headerValue(req, name) {
  const headers = req?.headers
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  return headers[name] || headers[name.toLowerCase()] || ''
}

function normalizeIp(value) {
  return String(value || '')
    .trim()
    .replace(/^::ffff:/, '')
}

function trustedProxySet() {
  return new Set(
    envValue('TORAMILE_TRUSTED_PROXIES', 'MILELEDGER_TRUSTED_PROXIES')
      .split(',')
      .map((item) => normalizeIp(item))
      .filter(Boolean),
  )
}

function isPrivateOrLoopback(ip) {
  if (!ip) return false
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true
  if (ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('169.254.')) return true
  const match = ip.match(/^172\.(\d+)\./)
  if (match) {
    const second = Number(match[1])
    return second >= 16 && second <= 31
  }
  return ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:')
}

function publishedHost() {
  return Boolean(String(process.env.CURSOR_APP_ID || process.env.VERCEL || '').trim())
}

function trustForwardedHeaders(peer) {
  if (peer && trustedProxySet().has(peer)) return true
  const publishedOrFlag =
    publishedHost() || envValue('TORAMILE_TRUST_PROXY', 'MILELEDGER_TRUST_PROXY') === '1'
  if (publishedOrFlag && (!peer || isPrivateOrLoopback(peer))) return true
  return false
}

function forwardedHops(req, headerName) {
  return String(headerValue(req, headerName) || '')
    .split(',')
    .map((item) => normalizeIp(item))
    .filter(Boolean)
}

function rightmostHop(hops) {
  return hops.length ? hops[hops.length - 1] : ''
}

export function trustedClientIp(req) {
  const peer = normalizeIp(req?.socket?.remoteAddress || req?.remoteAddress || '')
  if (!trustForwardedHeaders(peer)) return peer || 'local'
  const vercelHops = forwardedHops(req, 'x-vercel-forwarded-for')
  const vercelIp = rightmostHop(vercelHops)
  if (vercelIp) return vercelIp
  const hops = forwardedHops(req, 'x-forwarded-for')
  const forwardedIp = rightmostHop(hops)
  if (forwardedIp) return forwardedIp
  const realIp = normalizeIp(headerValue(req, 'x-real-ip'))
  if (realIp) return realIp
  return peer || 'local'
}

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
  const rows = await sql(
    'select hits, failures, locked_until from auth_rate_limits where bucket = $1',
    [bucket],
  )
  return rows[0] || { hits: [], failures: 0, locked_until: null }
}

async function writeBucket(bucket, { hits, failures, lockedUntil }) {
  await sql(
    `insert into auth_rate_limits (bucket, hits, failures, locked_until, updated_at)
     values ($1, $2::jsonb, $3, $4, now())
     on conflict (bucket) do update set
       hits = excluded.hits,
       failures = excluded.failures,
       locked_until = excluded.locked_until,
       updated_at = now()`,
    [bucket, JSON.stringify(hits), failures, lockedUntil],
  )
}

function locked(row, now) {
  if (!row?.locked_until) return false
  return new Date(row.locked_until).getTime() > now
}

export async function assertAuthAllowed(req, contact) {
  const now = Date.now()
  const ip = trustedClientIp(req)
  const account = normalizeContact(contact || '')
  const ipRow = await readBucket(`ip:${ip}`)
  const ipHits = parseHits(ipRow.hits).filter((stamp) => now - stamp < IP_WINDOW_MS)
  if (locked(ipRow, now) || ipHits.length >= IP_LIMIT) {
    const retryAfter = retryAfterSeconds(ipHits, IP_WINDOW_MS, now, ipRow.locked_until)
    return {
      ok: false,
      status: 429,
      error: 'Too many login attempts. Please wait and try again.',
      limit: IP_LIMIT,
      remaining: 0,
      reset: Math.ceil((now + retryAfter * 1000) / 1000),
      retryAfter,
    }
  }
  if (account) {
    const accountRow = await readBucket(`account:${account}`)
    if (locked(accountRow, now)) {
      const retryAfter = retryAfterSeconds([], ACCOUNT_WINDOW_MS, now, accountRow.locked_until)
      return {
        ok: false,
        status: 429,
        error: 'Too many login attempts. Please wait and try again.',
        limit: ACCOUNT_FAILURE_LIMIT,
        remaining: 0,
        reset: Math.ceil((now + retryAfter * 1000) / 1000),
        retryAfter,
      }
    }
  }
  ipHits.push(now)
  await writeBucket(`ip:${ip}`, {
    hits: ipHits,
    failures: ipRow.failures || 0,
    lockedUntil: ipRow.locked_until || null,
  })
  return {
    ok: true,
    ip,
    account,
    limit: IP_LIMIT,
    remaining: Math.max(0, IP_LIMIT - ipHits.length),
    reset: Math.ceil((now + IP_WINDOW_MS) / 1000),
    retryAfter: 0,
  }
}

function retryAfterSeconds(hits, windowMs, now, lockedUntil) {
  if (lockedUntil) {
    const lockedMs = new Date(lockedUntil).getTime() - now
    if (lockedMs > 0) return Math.max(1, Math.ceil(lockedMs / 1000))
  }
  if (!hits.length) return Math.max(1, Math.ceil(windowMs / 1000))
  const oldest = Math.min(...hits)
  return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000))
}

export async function recordAuthFailure(contact) {
  const account = normalizeContact(contact || '')
  if (!account) return
  const now = Date.now()
  const row = await readBucket(`account:${account}`)
  const hits = parseHits(row.hits).filter((stamp) => now - stamp < ACCOUNT_WINDOW_MS)
  hits.push(now)
  const failures = hits.length
  let lockedUntil = row.locked_until || null
  if (failures >= ACCOUNT_FAILURE_LIMIT) {
    const extra = Math.max(0, failures - ACCOUNT_FAILURE_LIMIT)
    lockedUntil = new Date(now + BASE_LOCK_MS * 2 ** Math.min(extra, 4)).toISOString()
  }
  await writeBucket(`account:${account}`, { hits, failures, lockedUntil })
}

export async function recordAuthSuccess(contact) {
  const account = normalizeContact(contact || '')
  if (!account) return
  await writeBucket(`account:${account}`, { hits: [], failures: 0, lockedUntil: null })
}

export async function resetAuthRateLimits() {
  await sql('delete from auth_rate_limits')
}
