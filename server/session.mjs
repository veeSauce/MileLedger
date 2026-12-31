import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { newAccountId } from './access.mjs'
import { isValidContact, normalizeContact } from './contact.mjs'
import { cookieSecureSuffix } from './cookies.mjs'
import { sql } from './db.mjs'
import { sameOriginRequest as csrfSameOriginRequest } from './security/csrf.mjs'
import { readXaiApiKey } from './xaiVision.mjs'

const COOKIE = 'ml_session'
const SESSION_MS = 12 * 60 * 60 * 1000
const DEMO_CONTACTS = new Set([
  'driver@mileledger.demo',
  'owner@mileledger.demo',
  'fleet@mileledger.demo',
])

const localSecret = randomBytes(32)
const sessionHits = new Map()

function signingKey() {
  const material = String(process.env.SESSION_SECRET || readXaiApiKey() || '')
  if (!material) return localSecret
  return createHash('sha256').update('mileledger-ml-session-v1:').update(material).digest()
}

function sign(value) {
  return createHmac('sha256', signingKey()).update(value).digest('base64url')
}

function safeEqual(left, right) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function isDemoContact(contact) {
  return DEMO_CONTACTS.has(normalizeContact(contact))
}

export function issueSession(contact, req) {
  const normalized = normalizeContact(contact)
  const expires = Date.now() + SESSION_MS
  const payload = `${normalized}|${expires}`
  const token = `${Buffer.from(payload).toString('base64url')}.${sign(payload)}`
  return {
    contact: normalized,
    cookie: `${COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(SESSION_MS / 1000)}${cookieSecureSuffix(req)}`,
  }
}

export function clearSessionCookie(req) {
  const cleared = `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`
  const matched = `${cleared}${cookieSecureSuffix(req)}`
  // Expire both Secure and non-Secure variants so a flag mismatch cannot leave the session cookie behind.
  return [`${cleared}; Secure`, matched.endsWith('; Secure') ? cleared : matched]
}

function readCookie(header) {
  const parts = String(header || '').split(';')
  for (const part of parts) {
    const [name, ...rest] = part.trim().split('=')
    if (name === COOKIE) return rest.join('=')
  }
  return ''
}

export function cookieHeader(req) {
  const headers = req?.headers
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get('cookie') || ''
  return headers.cookie || headers.Cookie || ''
}

export function readSession(req) {
  const token = readCookie(cookieHeader(req))
  const [encoded, signature] = String(token || '').split('.')
  if (!encoded || !signature) return null
  let payload = ''
  try {
    payload = Buffer.from(encoded, 'base64url').toString('utf8')
  } catch {
    return null
  }
  if (!safeEqual(sign(payload), signature)) return null
  const split = payload.lastIndexOf('|')
  if (split < 1) return null
  const contact = payload.slice(0, split)
  const expires = Number(payload.slice(split + 1))
  if (!contact || !Number.isFinite(expires) || expires <= Date.now()) return null
  return { contact }
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 32).toString('hex')
  return `${salt}:${hash}`
}

function passwordMatches(password, stored) {
  const [salt, hash] = String(stored || '').split(':')
  if (!salt || !hash) return false
  const next = scryptSync(password, salt, 32)
  const previous = Buffer.from(hash, 'hex')
  return previous.length === next.length && timingSafeEqual(previous, next)
}

export async function acceptLogin({ contact, password, demo, signup, role }) {
  const normalized = normalizeContact(contact)
  if (!normalized || normalized.length > 120) {
    return { ok: false, status: 400, error: 'Log in before scanning a document.' }
  }
  if (!demo && !isDemoContact(normalized) && !isValidContact(contact)) {
    return { ok: false, status: 400, error: 'Enter an email address or phone number.' }
  }
  if (demo || isDemoContact(normalized)) {
    if (!isDemoContact(normalized)) {
      return { ok: false, status: 401, error: 'Log in before scanning a document.' }
    }
    return { ok: true, contact: normalized }
  }
  const secretPassword = String(password || '')
  const rows = await sql('select id, password_hash, role from scan_accounts where contact = $1', [normalized])
  const stored = rows[0]?.password_hash
  const allowedRole = role === 'company_driver' || role === 'owner_driver' || role === 'fleet_owner' ? role : null
  if (signup) {
    if (secretPassword.length < 4 || secretPassword.length > 200) {
      return { ok: false, status: 401, error: 'Log in before scanning a document.' }
    }
    if (stored) {
      return { ok: false, status: 409, error: 'That email or phone already has an account. Log in instead.' }
    }
    const id = newAccountId()
    await sql('insert into scan_accounts (contact, password_hash, id, role) values ($1, $2, $3, $4)', [
      normalized,
      hashPassword(secretPassword),
      id,
      allowedRole,
    ])
    return { ok: true, contact: normalized, id, role: allowedRole }
  }
  if (!stored) {
    return { ok: false, status: 401, error: 'No username found' }
  }
  if (secretPassword.length < 4 || secretPassword.length > 200 || !passwordMatches(secretPassword, stored)) {
    return { ok: false, status: 401, error: 'Incorrect credentials' }
  }
  let id = rows[0]?.id
  if (!id) {
    id = newAccountId()
    await sql('update scan_accounts set id = $1 where contact = $2 and id is null', [id, normalized])
  }
  let storedRole = rows[0]?.role || null
  if (!storedRole && allowedRole) {
    await sql('update scan_accounts set role = $1 where contact = $2 and role is null', [allowedRole, normalized])
    storedRole = allowedRole
  }
  return { ok: true, contact: normalized, id, role: storedRole }
}

export function takeSessionSlot(key) {
  const now = Date.now()
  const stamps = (sessionHits.get(key) || []).filter((stamp) => now - stamp < 10 * 60 * 1000)
  if (stamps.length >= 20) {
    sessionHits.set(key, stamps)
    return false
  }
  stamps.push(now)
  sessionHits.set(key, stamps)
  return true
}

export function resetSessions() {
  sessionHits.clear()
}

export function sameOriginRequest(req) {
  return csrfSameOriginRequest(req)
}
