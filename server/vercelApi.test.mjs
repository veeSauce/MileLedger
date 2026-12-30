import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GET, POST as apiPost } from '../api/index.js'
import { restoreOriginalApiUrl } from './apiRouter.mjs'
import { resetAuthRateLimits } from './authRateLimit.mjs'
import { closeDb, sql } from './db.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const apiFiles = readdirSync(join(root, 'api'), { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => entry.name)
assert.deepEqual(apiFiles, ['index.js'])

function jsonRequest(path, body) {
  return new Request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify(body),
  })
}

const rewrittenSignup = restoreOriginalApiUrl({
  url: '/api/index?__ml_path=auth/signup',
  headers: {},
})
assert.equal(rewrittenSignup, '/api/auth/signup')

const rewrittenCallback = restoreOriginalApiUrl({
  url: '/api/index?__ml_path=auth/google/callback&code=abc&state=nonce',
  headers: {},
})
assert.equal(rewrittenCallback, '/api/auth/google/callback?code=abc&state=nonce')

const rewrittenDiesel = restoreOriginalApiUrl({
  url: '/api/index?__ml_path=diesel-price&date=2026-01-05&states=TX,OK',
  headers: {},
})
assert.equal(rewrittenDiesel, '/api/diesel-price?date=2026-01-05&states=TX%2COK')

const preserved = restoreOriginalApiUrl({
  url: '/api/auth/login?next=1&__ml_path=auth/login',
  headers: {},
})
assert.equal(preserved, '/api/auth/login?next=1')

await resetAuthRateLimits()
const stamp = Date.now()
const contact = `serverless-signup-${stamp}@example.com`

const created = await apiPost(
  jsonRequest('/api/auth/signup', { contact, password: 'secret', role: 'owner_driver' }),
)
const createdPayload = await created.json()
assert.equal(created.status, 200)
assert.equal(createdPayload.ok, true)
assert.equal(createdPayload.contact, contact)
assert.equal(createdPayload.role, 'owner_driver')
assert.equal(createdPayload.hasActiveAccess, false)
assert.match(String(created.headers.get('set-cookie') || ''), /ml_session=/)

const missing = await apiPost(jsonRequest('/api/auth/login', { contact: `missing-${stamp}@example.com`, password: 'secret' }))
const missingPayload = await missing.json()
assert.equal(missing.status, 401)
assert.equal(missingPayload.error, 'No username found')

const wrong = await apiPost(jsonRequest('/api/auth/login', { contact, password: 'nope' }))
const wrongPayload = await wrong.json()
assert.equal(wrong.status, 401)
assert.equal(wrongPayload.error, 'Incorrect credentials')

const ok = await apiPost(jsonRequest('/api/auth/login', { contact, password: 'secret' }))
const okPayload = await ok.json()
assert.equal(ok.status, 200)
assert.equal(okPayload.ok, true)
assert.equal(okPayload.hasActiveAccess, false)

const rewrittenLogin = await apiPost(
  jsonRequest('/api/index?__ml_path=auth/login', { contact, password: 'secret' }),
)
const rewrittenLoginPayload = await rewrittenLogin.json()
assert.equal(rewrittenLogin.status, 200)
assert.equal(rewrittenLoginPayload.ok, true)

const providers = await GET(new Request('http://127.0.0.1/api/auth/providers'))
assert.equal(providers.status, 200)

await sql('delete from scan_accounts where contact = $1', [contact])
await resetAuthRateLimits()
await closeDb()
console.log(JSON.stringify({ ok: true, contact }))
