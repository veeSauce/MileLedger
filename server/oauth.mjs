import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import {
  getAccountByContact,
  getAccountByGoogleSub,
  grantPromoAccess,
  newAccountId,
  VALID_ROLES,
} from './access.mjs'
import { isValidContact, normalizeContact } from './contact.mjs'
import { sql } from './db.mjs'
import { cookieSecureSuffix } from './cookies.mjs'
import { envTrimmed, envValue } from './env.mjs'
import { grantPromoIfEligible, lookupPromoCode, promoCodeFromText } from './promo.mjs'
import { readXaiApiKey } from './xaiVision.mjs'

const STATE_COOKIE = 'ml_oauth_state'
const PENDING_COOKIE = 'ml_oauth_pending'
const STATE_MS = 10 * 60 * 1000
const PENDING_MS = 15 * 60 * 1000
const localSecret = randomBytes(32)

function signingKey() {
  const material = String(process.env.SESSION_SECRET || readXaiApiKey() || '')
  if (!material) return localSecret
  return createHash('sha256').update('mileledger-oauth-v1:').update(material).digest()
}

function sign(value) {
  return createHmac('sha256', signingKey()).update(value).digest('base64url')
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''))
  const b = Buffer.from(String(right || ''))
  return a.length === b.length && timingSafeEqual(a, b)
}

function encodeToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${encoded}.${sign(encoded)}`
}

function decodeToken(token) {
  const [encoded, signature] = String(token || '').split('.')
  if (!encoded || !signature || !safeEqual(sign(encoded), signature)) return null
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    return null
  }
}

export function readNamedCookie(req, name) {
  const headers = req?.headers
  const header = typeof headers?.get === 'function' ? headers.get('cookie') || '' : headers?.cookie || headers?.Cookie || ''
  for (const part of String(header).split(';')) {
    const [cookieName, ...rest] = part.trim().split('=')
    if (cookieName === name) return rest.join('=')
  }
  return ''
}

function headerValue(req, name) {
  const headers = req?.headers
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  return headers[name] || headers[name.toLowerCase()] || ''
}

function firstForwarded(value) {
  return String(value || '')
    .split(',')[0]
    .trim()
}

function isLoopbackHost(host) {
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)
}

export function requestPublicOrigin(req) {
  const forwardedHost = firstForwarded(headerValue(req, 'x-forwarded-host'))
  const host = forwardedHost || String(headerValue(req, 'host') || '').trim()
  const forwardedProto = firstForwarded(headerValue(req, 'x-forwarded-proto')).toLowerCase()
  if (host) {
    const proto =
      forwardedProto === 'http' || forwardedProto === 'https'
        ? forwardedProto
        : isLoopbackHost(host)
          ? 'http'
          : 'https'
    return `${proto}://${host}`
  }
  const configured = envValue('TORAMILE_PUBLIC_ORIGIN', 'MILELEDGER_PUBLIC_ORIGIN').replace(/\/$/, '')
  if (configured) return configured
  return 'http://127.0.0.1:43123'
}

export function googleConfigured() {
  return Boolean(
    envTrimmed('TORAMILE_GOOGLE_CLIENT_ID', 'MILELEDGER_GOOGLE_CLIENT_ID') &&
      envTrimmed('TORAMILE_GOOGLE_CLIENT_SECRET', 'MILELEDGER_GOOGLE_CLIENT_SECRET'),
  )
}

function googleAuthBase() {
  return String(process.env.GOOGLE_OAUTH_AUTH_BASE || 'https://accounts.google.com').replace(/\/$/, '')
}

function googleTokenUrl() {
  return String(process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token')
}

function googleUserInfoUrl() {
  return String(process.env.GOOGLE_OAUTH_USERINFO_URL || 'https://openidconnect.googleapis.com/v1/userinfo')
}

export function issueOauthState({ provider, promo, origin, linkContact = '' }) {
  const nonce = randomBytes(16).toString('hex')
  const payload = {
    nonce,
    provider,
    promo: promoCodeFromText(promo || ''),
    origin,
    linkContact: normalizeContact(linkContact || ''),
    exp: Date.now() + STATE_MS,
  }
  return { nonce, token: encodeToken(payload), payload }
}

export function readOauthState(token) {
  const payload = decodeToken(token)
  if (!payload || !payload.nonce || !payload.provider || !payload.origin) return null
  if (!Number.isFinite(payload.exp) || payload.exp <= Date.now()) return null
  return payload
}

export function issuePendingOauth(payload) {
  return encodeToken({ ...payload, exp: Date.now() + PENDING_MS })
}

export function readPendingOauth(token) {
  const payload = decodeToken(token)
  if (!payload || !payload.provider || !payload.sub || !payload.email) return null
  if (!Number.isFinite(payload.exp) || payload.exp <= Date.now()) return null
  return payload
}

export function stateCookie(token) {
  return `${STATE_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${Math.floor(STATE_MS / 1000)}; SameSite=Lax${cookieSecureSuffix()}`
}

export function clearStateCookie() {
  return `${STATE_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax${cookieSecureSuffix()}`
}

export function pendingCookie(token) {
  return `${PENDING_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(PENDING_MS / 1000)}${cookieSecureSuffix()}`
}

export function clearPendingCookie() {
  return `${PENDING_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${cookieSecureSuffix()}`
}

export function googleStartUrl({ origin, state }) {
  const redirectUri = `${origin}/api/auth/google/callback`
  const params = new URLSearchParams({
    client_id: envTrimmed('TORAMILE_GOOGLE_CLIENT_ID', 'MILELEDGER_GOOGLE_CLIENT_ID'),
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    access_type: 'online',
    prompt: 'select_account',
  })
  return `${googleAuthBase()}/o/oauth2/v2/auth?${params}`
}

export async function exchangeGoogleCode({ code, origin }) {
  const body = new URLSearchParams({
    code,
    client_id: envTrimmed('TORAMILE_GOOGLE_CLIENT_ID', 'MILELEDGER_GOOGLE_CLIENT_ID'),
    client_secret: envTrimmed('TORAMILE_GOOGLE_CLIENT_SECRET', 'MILELEDGER_GOOGLE_CLIENT_SECRET'),
    redirect_uri: `${origin}/api/auth/google/callback`,
    grant_type: 'authorization_code',
  })
  const tokenResponse = await fetch(googleTokenUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const tokens = await tokenResponse.json().catch(() => ({}))
  if (!tokenResponse.ok || !tokens.access_token) {
    throw new Error('Google could not finish sign-in.')
  }
  const profileResponse = await fetch(googleUserInfoUrl(), {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  })
  const profile = await profileResponse.json().catch(() => ({}))
  const email = normalizeContact(profile.email || '')
  const verified = profile.email_verified === true || profile.verified_email === true
  if (!profileResponse.ok || !profile.sub || !email || !verified || !isValidContact(email)) {
    throw new Error('Google did not return a verified email address.')
  }
  return { sub: String(profile.sub), email }
}

const PASSWORD_ACCOUNT_MESSAGE =
  'An account already exists for that email. Sign in with your email or phone and password.'

async function linkGoogle(account, sub) {
  const current = account.google_sub
  if (current && current !== sub) {
    throw new Error('That email is already linked to a different sign-in.')
  }
  if (!current) {
    await sql('update scan_accounts set google_sub = $1 where id = $2 and google_sub is null', [sub, account.id])
  }
  return getAccountByContact(account.contact)
}

function isOauthOwnedAccount(account) {
  return Boolean(account?.email_verified) || String(account?.password_hash || '').startsWith('oauth:')
}

export async function resolveOauthIdentity({ sub, email }) {
  const bySub = await getAccountByGoogleSub(sub)
  if (bySub) return { kind: 'existing', account: bySub }
  if (email) {
    const byEmail = await getAccountByContact(email)
    if (byEmail) {
      if (!isOauthOwnedAccount(byEmail)) {
        return { kind: 'password_account', account: byEmail, error: PASSWORD_ACCOUNT_MESSAGE }
      }
      const linked = await linkGoogle(byEmail, sub)
      return { kind: 'existing', account: linked }
    }
  }
  if (!email || !isValidContact(email)) {
    return { kind: 'missing_email' }
  }
  return { kind: 'new', provider: 'google', sub, email }
}

export async function linkOauthToSignedInAccount({ contact, sub, email }) {
  const sessionContact = normalizeContact(contact)
  const verifiedEmail = normalizeContact(email)
  if (!sessionContact || sessionContact !== verifiedEmail) {
    return { ok: false, status: 403, error: 'Sign in with the matching email before linking Google.' }
  }
  const account = await getAccountByContact(sessionContact)
  if (!account) return { ok: false, status: 401, error: 'Log in before linking Google.' }
  const linked = await linkGoogle(account, sub)
  await sql('update scan_accounts set email_verified = true where id = $1', [linked.id])
  return { ok: true, account: await getAccountByContact(sessionContact) }
}

export async function createOauthAccount({ sub, email, role, promo }) {
  if (!VALID_ROLES.has(role)) {
    return { ok: false, status: 400, error: 'Choose Driver, Owner-Driver, or Owner-Operator.' }
  }
  const existing = await resolveOauthIdentity({ sub, email })
  if (existing.kind === 'existing') {
    const granted = await grantPromoIfEligible(existing.account, promo)
    if (!granted.ok) return granted
    return { ok: true, account: granted.account, created: false }
  }
  if (existing.kind === 'password_account') {
    return { ok: false, status: 409, error: existing.error }
  }
  if (existing.kind !== 'new') {
    return { ok: false, status: 400, error: 'That sign-in did not include an email address.' }
  }
  const id = newAccountId()
  const passwordHash = `oauth:${randomBytes(24).toString('hex')}`
  await sql(
    `insert into scan_accounts (contact, password_hash, id, role, google_sub, email_verified)
     values ($1, $2, $3, $4, $5, true)`,
    [email, passwordHash, id, role, sub],
  )
  let account = await getAccountByContact(email)
  const promoCheck = promo ? await lookupPromoCode(promo) : { ok: false }
  if (promoCheck.ok) {
    account = await grantPromoAccess(account.id)
  }
  return { ok: true, account, created: true }
}

export { STATE_COOKIE, PENDING_COOKIE }
