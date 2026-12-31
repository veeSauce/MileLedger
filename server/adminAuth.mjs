import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { cookieSecureSuffix } from './cookies.mjs'
import { sql } from './db.mjs'
import { envTrimmed, envValue } from './env.mjs'
import { trustedClientIp } from './authRateLimit.mjs'
import { readXaiApiKey } from './xaiVision.mjs'

const COOKIE = 'ml_admin'
const SESSION_MS = 8 * 60 * 60 * 1000
const IP_WINDOW_MS = 15 * 60 * 1000
const IP_LIMIT = 8
const ACCOUNT_FAILURE_LIMIT = 5
const LOCK_MS = 15 * 60 * 1000

const localSecret = randomBytes(32)

function signingKey() {
  const material = String(process.env.SESSION_SECRET || readXaiApiKey() || '')
  if (!material) return localSecret
  return createHash('sha256').update('mileledger-ml-admin-v1:').update(material).digest()
}

function sign(value) {
  return createHmac('sha256', signingKey()).update(value).digest('base64url')
}

function digest(value) {
  return createHash('sha256').update(String(value ?? ''), 'utf8').digest()
}

export function secretsEqual(left, right) {
  return timingSafeEqual(digest(left), digest(right))
}

function cookieHeader(req) {
  const headers = req?.headers
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get('cookie') || ''
  return headers.cookie || headers.Cookie || ''
}

function readCookie(header, name) {
  const parts = String(header || '').split(';')
  for (const part of parts) {
    const [cookieName, ...rest] = part.trim().split('=')
    if (cookieName === name) return rest.join('=')
  }
  return ''
}

function adminUsername() {
  return envTrimmed('TORAMILE_ADMIN_USERNAME', 'MILELEDGER_ADMIN_USERNAME')
}

function adminPassword() {
  return envValue('TORAMILE_ADMIN_PASSWORD', 'MILELEDGER_ADMIN_PASSWORD')
}

export function adminCredentialsConfigured() {
  return Boolean(adminUsername() && adminPassword())
}

export function verifyAdminCredentials(username, password) {
  if (!adminCredentialsConfigured()) {
    return { ok: false, status: 503, error: 'Admin login not configured' }
  }
  const expectedUser = adminUsername()
  const expectedPass = adminPassword()
  const userOk = secretsEqual(String(username || '').trim(), expectedUser)
  const passOk = secretsEqual(String(password || ''), expectedPass)
  if (!userOk || !passOk) {
    return { ok: false, status: 401, error: 'Incorrect admin credentials' }
  }
  return { ok: true, username: expectedUser }
}

export function issueAdminSession(username, req) {
  const expires = Date.now() + SESSION_MS
  const payload = `${String(username || '').trim()}|${expires}`
  const token = `${Buffer.from(payload).toString('base64url')}.${sign(payload)}`
  return {
    username: String(username || '').trim(),
    cookie: `${COOKIE}=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${Math.floor(SESSION_MS / 1000)}${cookieSecureSuffix(req)}`,
  }
}

export function clearAdminSessionCookie(req) {
  return `${COOKIE}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0${cookieSecureSuffix(req)}`
}

export function readAdminSession(req) {
  const token = readCookie(cookieHeader(req), COOKIE)
  const [encoded, signature] = String(token || '').split('.')
  if (!encoded || !signature) return null
  let payload = ''
  try {
    payload = Buffer.from(encoded, 'base64url').toString('utf8')
  } catch {
    return null
  }
  const expected = sign(payload)
  const left = Buffer.from(expected)
  const right = Buffer.from(signature)
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null
  const split = payload.lastIndexOf('|')
  if (split < 1) return null
  const username = payload.slice(0, split)
  const expires = Number(payload.slice(split + 1))
  if (!username || !Number.isFinite(expires) || expires <= Date.now()) return null
  if (!adminCredentialsConfigured()) return null
  if (!secretsEqual(username, adminUsername())) return null
  return { username }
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

export async function assertAdminLoginAllowed(req, username) {
  const now = Date.now()
  const ip = trustedClientIp(req)
  const account = String(username || '').trim().toLowerCase()
  const ipRow = await readBucket(`admin-ip:${ip}`)
  const ipHits = parseHits(ipRow.hits).filter((stamp) => now - stamp < IP_WINDOW_MS)
  if (locked(ipRow, now) || ipHits.length >= IP_LIMIT) {
    const retryAfter = retryAfterSeconds(ipHits, IP_WINDOW_MS, now, ipRow.locked_until)
    return {
      ok: false,
      status: 429,
      error: 'Too many admin login attempts. Please wait and try again.',
      limit: IP_LIMIT,
      remaining: 0,
      reset: Math.ceil((now + retryAfter * 1000) / 1000),
      retryAfter,
    }
  }
  if (account) {
    const accountRow = await readBucket(`admin-account:${account}`)
    if (locked(accountRow, now)) {
      const retryAfter = retryAfterSeconds([], IP_WINDOW_MS, now, accountRow.locked_until)
      return {
        ok: false,
        status: 429,
        error: 'Too many admin login attempts. Please wait and try again.',
        limit: ACCOUNT_FAILURE_LIMIT,
        remaining: 0,
        reset: Math.ceil((now + retryAfter * 1000) / 1000),
        retryAfter,
      }
    }
  }
  ipHits.push(now)
  await writeBucket(`admin-ip:${ip}`, {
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

export async function recordAdminLoginFailure(username) {
  const account = String(username || '').trim().toLowerCase()
  if (!account) return
  const now = Date.now()
  const row = await readBucket(`admin-account:${account}`)
  const hits = parseHits(row.hits).filter((stamp) => now - stamp < IP_WINDOW_MS)
  hits.push(now)
  const failures = hits.length
  let lockedUntil = row.locked_until || null
  if (failures >= ACCOUNT_FAILURE_LIMIT) {
    lockedUntil = new Date(now + LOCK_MS).toISOString()
  }
  await writeBucket(`admin-account:${account}`, { hits, failures, lockedUntil })
}

export async function recordAdminLoginSuccess(username) {
  const account = String(username || '').trim().toLowerCase()
  if (!account) return
  await writeBucket(`admin-account:${account}`, { hits: [], failures: 0, lockedUntil: null })
}

export function requireAdmin(req) {
  const session = readAdminSession(req)
  if (!session) return { ok: false, status: 401, error: 'Admin login required.' }
  return { ok: true, session }
}
