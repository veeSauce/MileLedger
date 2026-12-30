import {
  createHash,
  createHmac,
  createPublicKey,
  createPrivateKey,
  randomBytes,
  sign as signBytes,
  timingSafeEqual,
  verify as verifyBytes,
} from 'node:crypto'
import {
  getAccountByAppleSub,
  getAccountByContact,
  getAccountByGoogleSub,
  grantPromoAccess,
  newAccountId,
  VALID_ROLES,
} from './access.mjs'
import { isValidContact, normalizeContact } from './contact.mjs'
import { sql } from './db.mjs'
import { lookupPromoCode, promoCodeFromText } from './promo.mjs'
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

function originFromUrl(value) {
  try {
    const url = new URL(String(value || ''))
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin
  } catch {
    return ''
  }
  return ''
}

function headerValue(req, name) {
  const headers = req?.headers
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  return headers[name] || headers[name.toLowerCase()] || ''
}

export function requestPublicOrigin(req) {
  const origin = originFromUrl(headerValue(req, 'origin'))
  if (origin) return origin
  const referer = originFromUrl(headerValue(req, 'referer'))
  if (referer && !/accounts\.google\.com|appleid\.apple\.com/i.test(referer)) return referer
  const host = String(headerValue(req, 'host') || '')
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) return `http://${host}`
  return String(process.env.MILELEDGER_PUBLIC_ORIGIN || 'https://mileledger-72c5.apps.grok.bot').replace(/\/$/, '')
}

export function googleConfigured() {
  return Boolean(
    String(process.env.MILELEDGER_GOOGLE_CLIENT_ID || '').trim() &&
      String(process.env.MILELEDGER_GOOGLE_CLIENT_SECRET || '').trim(),
  )
}

export function appleConfigured() {
  return Boolean(
    String(process.env.MILELEDGER_APPLE_CLIENT_ID || '').trim() &&
      String(process.env.MILELEDGER_APPLE_TEAM_ID || '').trim() &&
      String(process.env.MILELEDGER_APPLE_KEY_ID || '').trim() &&
      normalizeApplePrivateKey(process.env.MILELEDGER_APPLE_PRIVATE_KEY),
  )
}

export function normalizeApplePrivateKey(value) {
  let key = String(value || '').trim()
  if (!key) return ''
  key = key.replace(/\\n/g, '\n')
  const armor = '-'.repeat(5)
  const begin = `${armor}BEGIN PRIVATE KEY${armor}`
  const end = `${armor}END PRIVATE KEY${armor}`
  if (!key.includes(begin)) {
    key = `${begin}\n${key}\n${end}`
  }
  return key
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

function appleAuthBase() {
  return String(process.env.APPLE_OAUTH_AUTH_BASE || 'https://appleid.apple.com').replace(/\/$/, '')
}

function appleTokenUrl() {
  return String(process.env.APPLE_OAUTH_TOKEN_URL || 'https://appleid.apple.com/auth/token')
}

function appleJwksUrl() {
  return String(process.env.APPLE_OAUTH_JWKS_URL || 'https://appleid.apple.com/auth/keys')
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

export function stateCookie(token, provider) {
  const apple = provider === 'apple'
  return `${STATE_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${Math.floor(STATE_MS / 1000)}; ${
    apple ? 'SameSite=None; Secure' : 'SameSite=Lax'
  }`
}

export function clearStateCookie(provider) {
  const apple = provider === 'apple'
  return `${STATE_COOKIE}=; HttpOnly; Path=/; Max-Age=0; ${apple ? 'SameSite=None; Secure' : 'SameSite=Lax'}`
}

export function pendingCookie(token) {
  return `${PENDING_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(PENDING_MS / 1000)}`
}

export function clearPendingCookie() {
  return `${PENDING_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`
}

export function googleStartUrl({ origin, state }) {
  const redirectUri = `${origin}/api/auth/google/callback`
  const params = new URLSearchParams({
    client_id: String(process.env.MILELEDGER_GOOGLE_CLIENT_ID || '').trim(),
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    access_type: 'online',
    prompt: 'select_account',
  })
  return `${googleAuthBase()}/o/oauth2/v2/auth?${params}`
}

export function appleStartUrl({ origin, state }) {
  const redirectUri = `${origin}/api/auth/apple/callback`
  const params = new URLSearchParams({
    client_id: String(process.env.MILELEDGER_APPLE_CLIENT_ID || '').trim(),
    redirect_uri: redirectUri,
    response_type: 'code',
    response_mode: 'form_post',
    scope: 'name email',
    state,
  })
  return `${appleAuthBase()}/auth/authorize?${params}`
}

function base64urlJson(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

export function createAppleClientSecret(now = Math.floor(Date.now() / 1000)) {
  const teamId = String(process.env.MILELEDGER_APPLE_TEAM_ID || '').trim()
  const keyId = String(process.env.MILELEDGER_APPLE_KEY_ID || '').trim()
  const clientId = String(process.env.MILELEDGER_APPLE_CLIENT_ID || '').trim()
  const privateKey = normalizeApplePrivateKey(process.env.MILELEDGER_APPLE_PRIVATE_KEY)
  if (!teamId || !keyId || !clientId || !privateKey) {
    throw new Error('Apple Sign-In is not configured.')
  }
  const header = base64urlJson({ alg: 'ES256', kid: keyId })
  const payload = base64urlJson({
    iss: teamId,
    iat: now,
    exp: now + 60 * 5,
    aud: 'https://appleid.apple.com',
    sub: clientId,
  })
  const data = `${header}.${payload}`
  const signature = signBytes('sha256', Buffer.from(data), {
    key: createPrivateKey(privateKey),
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url')
  return `${data}.${signature}`
}

function decodeJwtPart(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
}

export async function verifyAppleIdToken(idToken) {
  const [headerPart, payloadPart, signaturePart] = String(idToken || '').split('.')
  if (!headerPart || !payloadPart || !signaturePart) {
    throw new Error('Apple identity token is invalid.')
  }
  const header = decodeJwtPart(headerPart)
  const payload = decodeJwtPart(payloadPart)
  const jwksResponse = await fetch(appleJwksUrl())
  const jwks = await jwksResponse.json().catch(() => ({ keys: [] }))
  const jwk = (jwks.keys || []).find((key) => key.kid === header.kid) || (jwks.keys || [])[0]
  if (!jwk) throw new Error('Apple signing keys are unavailable.')
  const key = createPublicKey({ key: jwk, format: 'jwk' })
  const ok = verifyBytes(
    'RSA-SHA256',
    Buffer.from(`${headerPart}.${payloadPart}`),
    key,
    Buffer.from(signaturePart, 'base64url'),
  )
  if (!ok) throw new Error('Apple identity token could not be verified.')
  const audience = String(process.env.MILELEDGER_APPLE_CLIENT_ID || '').trim()
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
  if (payload.iss !== 'https://appleid.apple.com' || !aud.includes(audience)) {
    throw new Error('Apple identity token claims are invalid.')
  }
  if (!payload.exp || payload.exp * 1000 <= Date.now()) {
    throw new Error('Apple identity token has expired.')
  }
  if (!payload.sub) throw new Error('Apple identity token is missing a subject.')
  return {
    sub: String(payload.sub),
    email: payload.email ? normalizeContact(payload.email) : '',
    emailVerified: payload.email_verified === true || payload.email_verified === 'true',
  }
}

export async function exchangeGoogleCode({ code, origin }) {
  const body = new URLSearchParams({
    code,
    client_id: String(process.env.MILELEDGER_GOOGLE_CLIENT_ID || '').trim(),
    client_secret: String(process.env.MILELEDGER_GOOGLE_CLIENT_SECRET || '').trim(),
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

export async function exchangeAppleCode({ code, origin }) {
  const body = new URLSearchParams({
    code,
    client_id: String(process.env.MILELEDGER_APPLE_CLIENT_ID || '').trim(),
    client_secret: createAppleClientSecret(),
    redirect_uri: `${origin}/api/auth/apple/callback`,
    grant_type: 'authorization_code',
  })
  const tokenResponse = await fetch(appleTokenUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const tokens = await tokenResponse.json().catch(() => ({}))
  if (!tokenResponse.ok || !tokens.id_token) {
    throw new Error('Apple could not finish sign-in.')
  }
  return verifyAppleIdToken(tokens.id_token)
}

const PASSWORD_ACCOUNT_MESSAGE =
  'An account already exists for that email. Sign in with your email or phone and password.'

async function linkProvider(account, provider, sub) {
  const column = provider === 'google' ? 'google_sub' : 'apple_sub'
  const current = account[column]
  if (current && current !== sub) {
    throw new Error('That email is already linked to a different sign-in.')
  }
  if (!current) {
    await sql(`update scan_accounts set ${column} = $1 where id = $2 and ${column} is null`, [sub, account.id])
  }
  return getAccountByContact(account.contact)
}

function isOauthOwnedAccount(account) {
  return Boolean(account?.email_verified) || String(account?.password_hash || '').startsWith('oauth:')
}

export async function resolveOauthIdentity({ provider, sub, email }) {
  const bySub = provider === 'google' ? await getAccountByGoogleSub(sub) : await getAccountByAppleSub(sub)
  if (bySub) return { kind: 'existing', account: bySub }
  if (email) {
    const byEmail = await getAccountByContact(email)
    if (byEmail) {
      if (!isOauthOwnedAccount(byEmail)) {
        return { kind: 'password_account', account: byEmail, error: PASSWORD_ACCOUNT_MESSAGE }
      }
      const linked = await linkProvider(byEmail, provider, sub)
      return { kind: 'existing', account: linked }
    }
  }
  if (!email || !isValidContact(email)) {
    return { kind: 'missing_email' }
  }
  return { kind: 'new', provider, sub, email }
}

export async function linkOauthToSignedInAccount({ contact, provider, sub, email }) {
  const sessionContact = normalizeContact(contact)
  const verifiedEmail = normalizeContact(email)
  if (!sessionContact || sessionContact !== verifiedEmail) {
    return { ok: false, status: 403, error: 'Sign in with the matching email before linking Google or Apple.' }
  }
  const account = await getAccountByContact(sessionContact)
  if (!account) return { ok: false, status: 401, error: 'Log in before linking Google or Apple.' }
  const linked = await linkProvider(account, provider, sub)
  await sql('update scan_accounts set email_verified = true where id = $1', [linked.id])
  return { ok: true, account: await getAccountByContact(sessionContact) }
}

export async function createOauthAccount({ provider, sub, email, role, promo }) {
  if (!VALID_ROLES.has(role)) {
    return { ok: false, status: 400, error: 'Choose Driver, Owner-Driver, or Owner-Operator.' }
  }
  const existing = await resolveOauthIdentity({ provider, sub, email })
  if (existing.kind === 'existing') {
    return { ok: true, account: existing.account, created: false }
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
    `insert into scan_accounts (contact, password_hash, id, role, google_sub, apple_sub, email_verified)
     values ($1, $2, $3, $4, $5, $6, true)`,
    [email, passwordHash, id, role, provider === 'google' ? sub : null, provider === 'apple' ? sub : null],
  )
  let account = await getAccountByContact(email)
  const promoCheck = promo ? await lookupPromoCode(promo) : { ok: false }
  if (promoCheck.ok) {
    account = await grantPromoAccess(account.id)
  }
  return { ok: true, account, created: true }
}

export { STATE_COOKIE, PENDING_COOKIE }
