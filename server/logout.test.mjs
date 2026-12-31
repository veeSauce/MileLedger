import assert from 'node:assert/strict'
import { GET, POST, DELETE } from '../api/index.js'
import { resetAuthRateLimits } from './authRateLimit.mjs'
import { closeDb, sql } from './db.mjs'
import { resetApiRateLimits } from './security/rateLimit.mjs'

function jsonRequest(path, body, headers = {}) {
  return new Request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://127.0.0.1',
      'sec-fetch-site': 'same-origin',
      ...headers,
    },
    body: JSON.stringify(body ?? {}),
  })
}

function cookieFrom(response) {
  const raw = response.headers.getSetCookie?.() || [response.headers.get('set-cookie') || '']
  const session = raw.find((value) => String(value).startsWith('ml_session=')) || raw[0] || ''
  return String(session).split(';')[0]
}

function setCookieList(response) {
  if (typeof response.headers.getSetCookie === 'function') return response.headers.getSetCookie()
  const single = response.headers.get('set-cookie')
  return single ? [single] : []
}

await resetAuthRateLimits()
await resetApiRateLimits()

const stamp = Date.now()
const contact = `logout-${stamp}@example.com`

const created = await POST(jsonRequest('/api/auth/signup', { contact, password: 'secret', role: 'owner_driver' }))
assert.equal(created.status, 200)
const sessionCookie = cookieFrom(created)
assert.match(sessionCookie, /^ml_session=/)

const meBefore = await GET(
  new Request('http://127.0.0.1/api/auth/me', {
    headers: { cookie: sessionCookie },
  }),
)
assert.equal(meBefore.status, 200)
const meBeforePayload = await meBefore.json()
assert.equal(meBeforePayload.contact, contact)

const logout = await POST(
  jsonRequest('/api/auth/logout', {}, { cookie: sessionCookie }),
)
assert.equal(logout.status, 200)
const cleared = setCookieList(logout).join('\n')
assert.match(cleared, /ml_session=/)
assert.match(cleared, /Max-Age=0/)
assert.match(cleared, /Path=\//)
assert.match(cleared, /HttpOnly/)
assert.match(cleared, /SameSite=Lax/)

const meAfterLogout = await GET(new Request('http://127.0.0.1/api/auth/me'))
assert.equal(meAfterLogout.status, 401)
const meAfterPayload = await meAfterLogout.json()
assert.equal(meAfterPayload.ok, false)

const login = await POST(jsonRequest('/api/auth/login', { contact, password: 'secret' }))
assert.equal(login.status, 200)
const loginCookie = cookieFrom(login)

const csrfLogout = await POST(
  jsonRequest('/api/auth/logout', {}, { cookie: loginCookie, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }),
)
assert.equal(csrfLogout.status, 200)
assert.match(setCookieList(csrfLogout).join('\n'), /Max-Age=0/)

const demo = await POST(jsonRequest('/api/session', { contact: 'driver@mileledger.demo', demo: true }))
assert.equal(demo.status, 200)
const demoCookie = cookieFrom(demo)
const deleted = await DELETE(
  new Request('http://127.0.0.1/api/session', {
    method: 'DELETE',
    headers: {
      cookie: demoCookie,
      origin: 'https://evil.example',
      'sec-fetch-site': 'cross-site',
    },
  }),
)
assert.equal(deleted.status, 200)
assert.match(setCookieList(deleted).join('\n'), /Max-Age=0/)

const rewritten = await POST(
  jsonRequest('/api/index?__ml_path=auth/logout', {}, { cookie: loginCookie }),
)
assert.equal(rewritten.status, 200)
assert.match(setCookieList(rewritten).join('\n'), /Max-Age=0/)

await sql('delete from scan_accounts where contact = $1', [contact])
await resetAuthRateLimits()
await resetApiRateLimits()
await closeDb()
console.log(JSON.stringify({ ok: true, logout: true }))
