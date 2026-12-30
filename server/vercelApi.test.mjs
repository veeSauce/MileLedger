import assert from 'node:assert/strict'
import { POST as login } from '../api/auth/login.js'
import { POST as signup } from '../api/auth/signup.js'
import { resetAuthRateLimits } from './authRateLimit.mjs'
import { closeDb, sql } from './db.mjs'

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

await resetAuthRateLimits()
const stamp = Date.now()
const contact = `serverless-signup-${stamp}@example.com`

const created = await signup(
  jsonRequest('/api/auth/signup', { contact, password: 'secret', role: 'owner_driver' }),
)
const createdPayload = await created.json()
assert.equal(created.status, 200)
assert.equal(createdPayload.ok, true)
assert.equal(createdPayload.contact, contact)
assert.equal(createdPayload.role, 'owner_driver')
assert.equal(createdPayload.hasActiveAccess, false)
assert.match(String(created.headers.get('set-cookie') || ''), /ml_session=/)

const missing = await login(jsonRequest('/api/auth/login', { contact: `missing-${stamp}@example.com`, password: 'secret' }))
const missingPayload = await missing.json()
assert.equal(missing.status, 401)
assert.equal(missingPayload.error, 'No username found')

const wrong = await login(jsonRequest('/api/auth/login', { contact, password: 'nope' }))
const wrongPayload = await wrong.json()
assert.equal(wrong.status, 401)
assert.equal(wrongPayload.error, 'Incorrect credentials')

const ok = await login(jsonRequest('/api/auth/login', { contact, password: 'secret' }))
const okPayload = await ok.json()
assert.equal(ok.status, 200)
assert.equal(okPayload.ok, true)
assert.equal(okPayload.hasActiveAccess, false)

await sql('delete from scan_accounts where contact = $1', [contact])
await resetAuthRateLimits()
await closeDb()
console.log(JSON.stringify({ ok: true, contact }))
