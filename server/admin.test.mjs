import assert from 'node:assert/strict'
import { GET, POST } from '../api/index.js'
import { grantAccess, grantPromoAccess } from './access.mjs'
import { resetAuthRateLimits } from './authRateLimit.mjs'
import { closeDb, sql } from './db.mjs'
import { acceptLogin } from './session.mjs'

function jsonRequest(path, body, headers = {}) {
  return new Request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

function getRequest(path, headers = {}) {
  return new Request(`http://127.0.0.1${path}`, {
    method: 'GET',
    headers,
  })
}

function cookieFrom(response) {
  return String(response.headers.get('set-cookie') || '').split(';')[0]
}

const previousUser = process.env.MILELEDGER_ADMIN_USERNAME
const previousPass = process.env.MILELEDGER_ADMIN_PASSWORD
const previousToramileUser = process.env.TORAMILE_ADMIN_USERNAME
const previousToramilePass = process.env.TORAMILE_ADMIN_PASSWORD
delete process.env.MILELEDGER_ADMIN_USERNAME
delete process.env.MILELEDGER_ADMIN_PASSWORD
delete process.env.TORAMILE_ADMIN_USERNAME
delete process.env.TORAMILE_ADMIN_PASSWORD

await resetAuthRateLimits()
const missingConfig = await POST(jsonRequest('/api/admin/login', { username: 'admin', password: 'secret' }))
const missingConfigPayload = await missingConfig.json()
assert.equal(missingConfig.status, 503)
assert.equal(missingConfigPayload.error, 'Admin login not configured')

process.env.MILELEDGER_ADMIN_USERNAME = 'ledger-admin'
process.env.MILELEDGER_ADMIN_PASSWORD = 'correct-horse'

const invalid = await POST(jsonRequest('/api/admin/login', { username: 'ledger-admin', password: 'wrong' }))
const invalidPayload = await invalid.json()
assert.equal(invalid.status, 401)
assert.equal(invalidPayload.error, 'Incorrect admin credentials')

const valid = await POST(jsonRequest('/api/admin/login', { username: 'ledger-admin', password: 'correct-horse' }))
const validPayload = await valid.json()
assert.equal(valid.status, 200)
assert.equal(validPayload.ok, true)
const adminCookie = cookieFrom(valid)
assert.match(String(valid.headers.get('set-cookie') || ''), /ml_admin=/)
assert.match(String(valid.headers.get('set-cookie') || ''), /HttpOnly/)
assert.match(String(valid.headers.get('set-cookie') || ''), /SameSite=Strict/)

const unauth = await GET(getRequest('/api/admin/stats'))
assert.equal(unauth.status, 401)

const stamp = Date.now()
const driver = `admin-driver-${stamp}@example.com`
const owner = `admin-owner-${stamp}@example.com`
const fleet = `admin-fleet-${stamp}@example.com`
const trial = `admin-trial-${stamp}@example.com`
const paid = `admin-paid-${stamp}@example.com`
const lapsed = `admin-lapsed-${stamp}@example.com`

const driverAccount = await acceptLogin({ contact: driver, password: 'secret', signup: true, role: 'company_driver' })
const ownerAccount = await acceptLogin({ contact: owner, password: 'secret', signup: true, role: 'owner_driver' })
const fleetAccount = await acceptLogin({ contact: fleet, password: 'secret', signup: true, role: 'fleet_owner' })
const trialAccount = await acceptLogin({ contact: trial, password: 'secret', signup: true, role: 'owner_driver' })
const paidAccount = await acceptLogin({ contact: paid, password: 'secret', signup: true, role: 'company_driver' })
const lapsedAccount = await acceptLogin({ contact: lapsed, password: 'secret', signup: true, role: 'fleet_owner' })
assert.equal(driverAccount.ok && ownerAccount.ok && fleetAccount.ok && trialAccount.ok && paidAccount.ok && lapsedAccount.ok, true)

await grantPromoAccess(trialAccount.id)
await grantAccess(paidAccount.id, `cs_admin_${stamp}`)
await grantPromoAccess(lapsedAccount.id)
await sql('update scan_accounts set access_expires_at = $1 where id = $2', [
  '2026-12-01T00:00:00.000Z',
  lapsedAccount.id,
])

const statsResponse = await GET(getRequest('/api/admin/stats', { cookie: adminCookie }))
const stats = await statsResponse.json()
assert.equal(statsResponse.status, 200)
assert.equal(stats.ok, true)
assert.ok(stats.roles.company_driver >= 2)
assert.ok(stats.roles.owner_driver >= 2)
assert.ok(stats.roles.fleet_owner >= 2)
assert.ok(stats.roles.total >= 6)
assert.ok(stats.activeTrials.users.some((user) => user.contact === trial))
assert.ok(stats.activePaid.users.some((user) => user.contact === paid))
assert.ok(stats.lapsedTrials.users.some((user) => user.contact === lapsed))
assert.equal(stats.lapsedTrials.users.some((user) => user.contact === paid), false)
assert.ok(stats.activeTrials.count >= 1)
assert.ok(stats.activePaid.count >= 1)
assert.ok(stats.lapsedTrials.count >= 1)

await resetAuthRateLimits()
for (let i = 0; i < 8; i += 1) {
  const failed = await POST(
    jsonRequest(
      '/api/admin/login',
      { username: `spray-admin-${i}`, password: 'nope' },
      { 'x-forwarded-for': `203.0.113.${i + 10}` },
    ),
  )
  assert.equal(failed.status, 401)
}
const limited = await POST(
  jsonRequest('/api/admin/login', { username: 'ledger-admin', password: 'correct-horse' }),
)
assert.equal(limited.status, 429)

const logout = await POST(jsonRequest('/api/admin/logout', {}, { cookie: adminCookie }))
assert.equal(logout.status, 200)
assert.match(String(logout.headers.get('set-cookie') || ''), /Max-Age=0/)

await sql(
  `delete from scan_accounts
   where contact = $1 or contact = $2 or contact = $3 or contact = $4 or contact = $5 or contact = $6`,
  [driver, owner, fleet, trial, paid, lapsed],
)
await resetAuthRateLimits()
if (previousUser) process.env.MILELEDGER_ADMIN_USERNAME = previousUser
else delete process.env.MILELEDGER_ADMIN_USERNAME
if (previousPass) process.env.MILELEDGER_ADMIN_PASSWORD = previousPass
else delete process.env.MILELEDGER_ADMIN_PASSWORD
if (previousToramileUser) process.env.TORAMILE_ADMIN_USERNAME = previousToramileUser
else delete process.env.TORAMILE_ADMIN_USERNAME
if (previousToramilePass) process.env.TORAMILE_ADMIN_PASSWORD = previousToramilePass
else delete process.env.TORAMILE_ADMIN_PASSWORD
await closeDb()
console.log(JSON.stringify({ ok: true, roles: stats.roles.total }))
