import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { generateKeyPairSync, sign as signBytes, verify as verifyBytes } from 'node:crypto'
import { readAccessForContact } from './access.mjs'
import { requirePaidAccount } from './billing.mjs'
import { closeDb, sql } from './db.mjs'
import {
  createAppleClientSecret,
  createOauthAccount,
  issueOauthState,
  linkOauthToSignedInAccount,
  readOauthState,
  resolveOauthIdentity,
  verifyAppleIdToken,
} from './oauth.mjs'
import {
  handleGoogleCallbackRequest,
  handleGoogleStartRequest,
  handleOauthCompleteRequest,
} from './oauthRequest.mjs'
import { acceptLogin, issueSession } from './session.mjs'

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
    },
    end(body = '') {
      this.body = body
    },
  }
}

const issued = issueOauthState({
  provider: 'google',
  promo: 'FREE30',
  origin: 'http://127.0.0.1:43123',
})
const parsed = readOauthState(issued.token)
assert.equal(parsed.provider, 'google')
assert.equal(parsed.promo, 'FREE30')
assert.equal(parsed.nonce, issued.nonce)
assert.equal(readOauthState(`${issued.token}x`), null)
assert.equal(readOauthState('tampered.token'), null)

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
process.env.MILELEDGER_APPLE_CLIENT_ID = 'com.mileledger.web'
process.env.MILELEDGER_APPLE_TEAM_ID = 'TEAMID123'
process.env.MILELEDGER_APPLE_KEY_ID = 'KEYID123'
process.env.MILELEDGER_APPLE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/\n/g, '\\n')
const appleSecret = createAppleClientSecret(1_700_000_000)
const [appleHeader, applePayload, appleSignature] = appleSecret.split('.')
const appleHeaderJson = JSON.parse(Buffer.from(appleHeader, 'base64url').toString('utf8'))
const applePayloadJson = JSON.parse(Buffer.from(applePayload, 'base64url').toString('utf8'))
assert.equal(appleHeaderJson.alg, 'ES256')
assert.equal(appleHeaderJson.kid, 'KEYID123')
assert.equal(applePayloadJson.iss, 'TEAMID123')
assert.equal(applePayloadJson.sub, 'com.mileledger.web')
assert.equal(applePayloadJson.aud, 'https://appleid.apple.com')
assert.equal(
  verifyBytes(
    'sha256',
    Buffer.from(`${appleHeader}.${applePayload}`),
    { key: publicKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(appleSignature, 'base64url'),
  ),
  true,
)

const appleId = generateKeyPairSync('rsa', { modulusLength: 2048 })
const appleJwk = appleId.publicKey.export({ format: 'jwk' })
appleJwk.kid = 'apple-rsa'
appleJwk.alg = 'RS256'
appleJwk.use = 'sig'
const appleMock = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.url === '/auth/keys') {
    res.end(JSON.stringify({ keys: [appleJwk] }))
    return
  }
  res.statusCode = 404
  res.end('{}')
})
await new Promise((resolve) => appleMock.listen(0, '127.0.0.1', resolve))
process.env.APPLE_OAUTH_JWKS_URL = `http://127.0.0.1:${appleMock.address().port}/auth/keys`

const appleToken = (() => {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'apple-rsa' })).toString('base64url')
  const body = Buffer.from(
    JSON.stringify({
      iss: 'https://appleid.apple.com',
      aud: 'com.mileledger.web',
      exp: Math.floor(Date.now() / 1000) + 300,
      sub: 'apple-sub-1',
      email: 'apple.user@example.com',
      email_verified: 'true',
    }),
  ).toString('base64url')
  const data = `${header}.${body}`
  const signature = signBytes('RSA-SHA256', Buffer.from(data), appleId.privateKey).toString('base64url')
  return `${data}.${signature}`
})()

const appleVerified = await verifyAppleIdToken(appleToken)
assert.equal(appleVerified.sub, 'apple-sub-1')
assert.equal(appleVerified.email, 'apple.user@example.com')

const existingContact = `oauth-existing-${Date.now()}@example.com`
const created = await acceptLogin({
  contact: existingContact,
  password: 'secret',
  signup: true,
  role: 'fleet_owner',
})
assert.equal(created.ok, true)
await sql('update scan_accounts set google_sub = $1 where contact = $2', ['google-sub-existing', existingContact])
const existing = await resolveOauthIdentity({
  provider: 'google',
  sub: 'google-sub-existing',
  email: existingContact,
})
assert.equal(existing.kind, 'existing')
assert.equal(existing.account.role, 'fleet_owner')

const linkContact = `oauth-link-${Date.now()}@example.com`
const linkAccount = await acceptLogin({
  contact: linkContact,
  password: 'secret',
  signup: true,
  role: 'owner_driver',
})
assert.equal(linkAccount.ok, true)
const linked = await resolveOauthIdentity({
  provider: 'google',
  sub: 'google-sub-link',
  email: linkContact,
})
assert.equal(linked.kind, 'password_account')
assert.match(String(linked.error), /Sign in with your email or phone and password/)
const unlinked = await sql('select google_sub, email_verified from scan_accounts where contact = $1', [linkContact])
assert.equal(unlinked[0].google_sub, null)
assert.equal(Boolean(unlinked[0].email_verified), false)

const fresh = await resolveOauthIdentity({
  provider: 'apple',
  sub: 'apple-sub-new',
  email: `oauth-new-${Date.now()}@example.com`,
})
assert.equal(fresh.kind, 'new')

const newEmail = `oauth-complete-${Date.now()}@example.com`
const completed = await createOauthAccount({
  provider: 'google',
  sub: 'google-sub-complete',
  email: newEmail,
  role: 'company_driver',
})
assert.equal(completed.ok, true)
assert.equal(completed.account.role, 'company_driver')
assert.equal(completed.account.google_sub, 'google-sub-complete')
const unpaid = await readAccessForContact(newEmail)
assert.equal(unpaid.hasActiveAccess, false)

const promoEmail = `oauth-promo-${Date.now()}@example.com`
const promoAccount = await createOauthAccount({
  provider: 'apple',
  sub: 'apple-sub-promo',
  email: promoEmail,
  role: 'owner_driver',
  promo: 'FREE30',
})
assert.equal(promoAccount.ok, true)
assert.equal(promoAccount.account.access_source, 'promo_qr')
assert.equal((await readAccessForContact(promoEmail)).hasActiveAccess, true)

await sql('update scan_accounts set access_expires_at = $1 where contact = $2', [
  '2026-12-01T00:00:00.000Z',
  promoEmail,
])
const expired = await readAccessForContact(promoEmail)
assert.equal(expired.hasActiveAccess, false)
const expiredGate = await requirePaidAccount({
  headers: { cookie: issueSession(promoEmail).cookie.split(';')[0] },
})
assert.equal(expiredGate.ok, false)
assert.equal(expiredGate.status, 402)

delete process.env.MILELEDGER_GOOGLE_CLIENT_ID
delete process.env.MILELEDGER_GOOGLE_CLIENT_SECRET
const missingStart = mockRes()
await handleGoogleStartRequest(
  { method: 'GET', url: '/api/auth/google/start', headers: { host: '127.0.0.1:43123' } },
  missingStart,
)
assert.equal(missingStart.statusCode, 302)
assert.match(String(missingStart.headers.location), /oauth=unconfigured/)

process.env.MILELEDGER_GOOGLE_CLIENT_ID = 'google-client'
process.env.MILELEDGER_GOOGLE_CLIENT_SECRET = 'google-secret'
const start = mockRes()
await handleGoogleStartRequest(
  {
    method: 'GET',
    url: '/api/auth/google/start?promo=FREE30',
    headers: { host: '127.0.0.1:43123', referer: 'http://127.0.0.1:43123/' },
  },
  start,
)
assert.equal(start.statusCode, 302)
assert.match(String(start.headers.location), /accounts\.google\.com\/o\/oauth2\/v2\/auth/)
assert.match(String(start.headers.location), /scope=openid\+email\+profile/)
const startCookie = Array.isArray(start.headers['set-cookie'])
  ? start.headers['set-cookie'][0]
  : start.headers['set-cookie']
assert.match(String(startCookie), /ml_oauth_state=/)
assert.match(String(startCookie), /HttpOnly/)

const badCallback = mockRes()
await handleGoogleCallbackRequest(
  {
    method: 'GET',
    url: '/api/auth/google/callback?code=abc&state=wrong',
    headers: { host: '127.0.0.1:43123', cookie: String(startCookie).split(';')[0] },
  },
  badCallback,
)
assert.equal(badCallback.statusCode, 302)
assert.match(String(badCallback.headers.location), /oauth=error/)

const googleMock = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.method === 'POST' && req.url === '/token') {
    res.end(JSON.stringify({ access_token: 'google-access' }))
    return
  }
  if (req.url === '/userinfo') {
    res.end(JSON.stringify({ sub: 'google-sub-existing', email: existingContact, email_verified: true }))
    return
  }
  res.statusCode = 404
  res.end('{}')
})
await new Promise((resolve) => googleMock.listen(0, '127.0.0.1', resolve))
process.env.GOOGLE_OAUTH_AUTH_BASE = 'https://accounts.google.com'
process.env.GOOGLE_OAUTH_TOKEN_URL = `http://127.0.0.1:${googleMock.address().port}/token`
process.env.GOOGLE_OAUTH_USERINFO_URL = `http://127.0.0.1:${googleMock.address().port}/userinfo`

const startAgain = mockRes()
await handleGoogleStartRequest(
  {
    method: 'GET',
    url: '/api/auth/google/start',
    headers: { host: '127.0.0.1:43123', referer: 'http://127.0.0.1:43123/' },
  },
  startAgain,
)
const startAgainCookie = Array.isArray(startAgain.headers['set-cookie'])
  ? startAgain.headers['set-cookie'][0]
  : startAgain.headers['set-cookie']
const startState = new URL(startAgain.headers.location).searchParams.get('state')
const goodCallback = mockRes()
await handleGoogleCallbackRequest(
  {
    method: 'GET',
    url: `/api/auth/google/callback?code=good&state=${startState}`,
    headers: { host: '127.0.0.1:43123', cookie: String(startAgainCookie).split(';')[0] },
  },
  goodCallback,
)
assert.equal(goodCallback.statusCode, 302)
assert.match(String(goodCallback.headers.location), /oauth=success/)
assert.match(JSON.stringify(goodCallback.headers['set-cookie']), /ml_session=/)

const newGoogle = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.method === 'POST' && req.url === '/token') {
    res.end(JSON.stringify({ access_token: 'google-access-new' }))
    return
  }
  if (req.url === '/userinfo') {
    res.end(
      JSON.stringify({
        sub: 'google-sub-brand-new',
        email: `oauth-brand-${Date.now()}@example.com`,
        email_verified: true,
      }),
    )
    return
  }
  res.statusCode = 404
  res.end('{}')
})
await new Promise((resolve) => newGoogle.listen(0, '127.0.0.1', resolve))
process.env.GOOGLE_OAUTH_TOKEN_URL = `http://127.0.0.1:${newGoogle.address().port}/token`
process.env.GOOGLE_OAUTH_USERINFO_URL = `http://127.0.0.1:${newGoogle.address().port}/userinfo`

const startNew = mockRes()
await handleGoogleStartRequest(
  {
    method: 'GET',
    url: '/api/auth/google/start?promo=MILE30',
    headers: { host: '127.0.0.1:43123', referer: 'http://127.0.0.1:43123/' },
  },
  startNew,
)
const startNewCookie = Array.isArray(startNew.headers['set-cookie'])
  ? startNew.headers['set-cookie'][0]
  : startNew.headers['set-cookie']
const newState = new URL(startNew.headers.location).searchParams.get('state')
const newCallback = mockRes()
await handleGoogleCallbackRequest(
  {
    method: 'GET',
    url: `/api/auth/google/callback?code=new&state=${newState}`,
    headers: { host: '127.0.0.1:43123', cookie: String(startNewCookie).split(';')[0] },
  },
  newCallback,
)
assert.equal(newCallback.statusCode, 302)
assert.match(String(newCallback.headers.location), /oauth=role/)
const pendingCookie = (Array.isArray(newCallback.headers['set-cookie'])
  ? newCallback.headers['set-cookie']
  : [newCallback.headers['set-cookie']]
).find((cookie) => String(cookie).startsWith('ml_oauth_pending='))
assert.ok(pendingCookie)

const complete = mockRes()
await handleOauthCompleteRequest(
  {
    method: 'POST',
    headers: {
      cookie: String(pendingCookie).split(';')[0],
      'sec-fetch-site': 'same-origin',
    },
    body: { role: 'owner_driver' },
  },
  complete,
)
assert.equal(complete.statusCode, 200)
const completePayload = JSON.parse(complete.body)
assert.equal(completePayload.ok, true)
assert.equal(completePayload.role, 'owner_driver')
assert.equal(completePayload.hasActiveAccess, true)
assert.equal(completePayload.accessSource, 'promo_qr')

const passwordGoogle = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.method === 'POST' && req.url === '/token') {
    res.end(JSON.stringify({ access_token: 'google-access-password' }))
    return
  }
  if (req.url === '/userinfo') {
    res.end(JSON.stringify({ sub: 'google-sub-hijack', email: linkContact, email_verified: true }))
    return
  }
  res.statusCode = 404
  res.end('{}')
})
await new Promise((resolve) => passwordGoogle.listen(0, '127.0.0.1', resolve))
process.env.GOOGLE_OAUTH_TOKEN_URL = `http://127.0.0.1:${passwordGoogle.address().port}/token`
process.env.GOOGLE_OAUTH_USERINFO_URL = `http://127.0.0.1:${passwordGoogle.address().port}/userinfo`

const startPassword = mockRes()
await handleGoogleStartRequest(
  {
    method: 'GET',
    url: '/api/auth/google/start',
    headers: { host: '127.0.0.1:43123', referer: 'http://127.0.0.1:43123/' },
  },
  startPassword,
)
const startPasswordCookie = Array.isArray(startPassword.headers['set-cookie'])
  ? startPassword.headers['set-cookie'][0]
  : startPassword.headers['set-cookie']
const passwordState = new URL(startPassword.headers.location).searchParams.get('state')
const passwordCallback = mockRes()
await handleGoogleCallbackRequest(
  {
    method: 'GET',
    url: `/api/auth/google/callback?code=hijack&state=${passwordState}`,
    headers: { host: '127.0.0.1:43123', cookie: String(startPasswordCookie).split(';')[0] },
  },
  passwordCallback,
)
assert.equal(passwordCallback.statusCode, 302)
assert.match(String(passwordCallback.headers.location), /oauth=error/)
assert.match(decodeURIComponent(String(passwordCallback.headers.location)), /Sign in with your email or phone and password/)
assert.doesNotMatch(JSON.stringify(passwordCallback.headers['set-cookie'] || ''), /ml_session=/)
const stillUnlinked = await sql('select google_sub from scan_accounts where contact = $1', [linkContact])
assert.equal(stillUnlinked[0].google_sub, null)

const signedInLink = await linkOauthToSignedInAccount({
  contact: linkContact,
  provider: 'google',
  sub: 'google-sub-explicit',
  email: linkContact,
})
assert.equal(signedInLink.ok, true)
assert.equal(signedInLink.account.google_sub, 'google-sub-explicit')
const afterLink = await resolveOauthIdentity({
  provider: 'google',
  sub: 'google-sub-explicit',
  email: 'other-address@example.com',
})
assert.equal(afterLink.kind, 'existing')
assert.equal(afterLink.account.contact, linkContact)

await sql(
  `delete from scan_accounts
   where contact = $1 or contact = $2 or contact = $3 or contact = $4 or contact = $5`,
  [existingContact, linkContact, newEmail, promoEmail, completePayload.contact],
)
await new Promise((resolve) => passwordGoogle.close(resolve))
await new Promise((resolve) => appleMock.close(resolve))
await new Promise((resolve) => googleMock.close(resolve))
await new Promise((resolve) => newGoogle.close(resolve))
await closeDb()

console.log(JSON.stringify({ ok: true, appleSub: appleVerified.sub, unpaid: unpaid.hasActiveAccess }))
