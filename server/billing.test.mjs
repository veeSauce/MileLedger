import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { accessPayload, ACCESS_AMOUNT_CENTS } from './access.mjs'
import { createCheckoutSession, readStripeSecret, verifyCheckoutSession } from './billing.mjs'
import { closeDb, sql } from './db.mjs'
import { acceptLogin, issueSession } from './session.mjs'

const unpaid = accessPayload(
  { id: 'acct_unpaid', contact: 'owner@example.com', paid_at: null, access_expires_at: null },
  'owner@example.com',
)
assert.equal(unpaid.hasActiveAccess, false)
assert.equal(unpaid.paidAt, null)

const expired = accessPayload(
  {
    id: 'acct_expired',
    contact: 'owner@example.com',
    paid_at: '2026-11-01T00:00:00.000Z',
    access_expires_at: '2026-12-01T00:00:00.000Z',
  },
  'owner@example.com',
)
assert.equal(expired.hasActiveAccess, false)
assert.equal(expired.accessExpiresAt, '2026-12-01T00:00:00.000Z')

const active = accessPayload(
  {
    id: 'acct_active',
    contact: 'owner@example.com',
    paid_at: new Date().toISOString(),
    access_expires_at: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
  },
  'owner@example.com',
)
assert.equal(active.hasActiveAccess, true)

const demo = accessPayload(null, 'fleet@mileledger.demo')
assert.equal(demo.hasActiveAccess, true)
assert.equal(demo.demo, true)
const demoAlias = accessPayload(null, 'fleet@toramile.demo')
assert.equal(demoAlias.hasActiveAccess, true)
assert.equal(demoAlias.demo, true)

const previousKey = process.env.MILELEDGER_STRIPE_SECRET_KEY
const previousToramileKey = process.env.TORAMILE_STRIPE_SECRET_KEY
const previousFallback = process.env.STRIPE_SECRET_KEY
const previousBase = process.env.STRIPE_API_BASE
delete process.env.MILELEDGER_STRIPE_SECRET_KEY
delete process.env.TORAMILE_STRIPE_SECRET_KEY
delete process.env.STRIPE_SECRET_KEY
assert.equal(readStripeSecret(), '')

const contact = `billing-${Date.now()}@example.com`
const signed = await acceptLogin({ contact, password: 'secret', signup: true })
assert.equal(signed.ok, true)
const cookie = issueSession(contact).cookie.split(';')[0]
const req = { headers: { cookie, origin: 'http://127.0.0.1:43123' } }

const missingKey = await createCheckoutSession(req)
assert.equal(missingKey.ok, false)
assert.equal(missingKey.error, 'Stripe payment key is not configured yet.')

let checkoutBody = ''
const stripe = createServer((request, response) => {
  const url = new URL(request.url || '/', 'http://127.0.0.1')
  response.setHeader('Content-Type', 'application/json')
  if (request.method === 'POST' && url.pathname === '/v1/checkout/sessions') {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      checkoutBody = Buffer.concat(chunks).toString('utf8')
      response.end(JSON.stringify({ id: 'cs_test_paid', url: 'https://checkout.stripe.test/pay' }))
    })
    return
  }
  if (request.method === 'GET' && url.pathname === '/v1/checkout/sessions/cs_test_paid') {
    response.end(
      JSON.stringify({
        id: 'cs_test_paid',
        payment_status: 'paid',
        amount_total: ACCESS_AMOUNT_CENTS,
        metadata: { userId: signed.id },
        client_reference_id: signed.id,
      }),
    )
    return
  }
  if (request.method === 'GET' && url.pathname === '/v1/checkout/sessions/cs_test_wrong_user') {
    response.end(
      JSON.stringify({
        id: 'cs_test_wrong_user',
        payment_status: 'paid',
        amount_total: ACCESS_AMOUNT_CENTS,
        metadata: { userId: 'acct_someone_else' },
      }),
    )
    return
  }
  if (request.method === 'GET' && url.pathname === '/v1/checkout/sessions/cs_test_unpaid') {
    response.end(
      JSON.stringify({
        id: 'cs_test_unpaid',
        payment_status: 'unpaid',
        amount_total: ACCESS_AMOUNT_CENTS,
        metadata: { userId: signed.id },
      }),
    )
    return
  }
  response.statusCode = 404
  response.end(JSON.stringify({ error: 'missing' }))
})

await new Promise((resolve) => stripe.listen(0, '127.0.0.1', resolve))
const stripePort = stripe.address().port
process.env.MILELEDGER_STRIPE_SECRET_KEY = 'sk_test_mileledger'
process.env.STRIPE_API_BASE = `http://127.0.0.1:${stripePort}`

const checkout = await createCheckoutSession(req)
assert.equal(checkout.ok, true)
assert.equal(checkout.url, 'https://checkout.stripe.test/pay')
assert.match(checkoutBody, /ToraMile/)
assert.equal(checkoutBody.includes('MileLedger'), false)

const unpaidVerify = await verifyCheckoutSession(req, 'cs_test_unpaid')
assert.equal(unpaidVerify.ok, false)
assert.equal(unpaidVerify.status, 402)

const wrongUser = await verifyCheckoutSession(req, 'cs_test_wrong_user')
assert.equal(wrongUser.ok, false)
assert.equal(wrongUser.status, 402)

const verified = await verifyCheckoutSession(req, 'cs_test_paid')
assert.equal(verified.ok, true)
assert.equal(verified.hasActiveAccess, true)
assert.ok(verified.paidAt)
assert.ok(verified.accessExpiresAt)
const paidAt = new Date(verified.paidAt).getTime()
const expiresAt = new Date(verified.accessExpiresAt).getTime()
assert.ok(Math.abs(expiresAt - paidAt - 30 * 24 * 60 * 60 * 1000) < 2000)

const replay = await verifyCheckoutSession(req, 'cs_test_paid')
assert.equal(replay.ok, true)
assert.equal(replay.paidAt, verified.paidAt)
assert.equal(replay.accessExpiresAt, verified.accessExpiresAt)

const other = await acceptLogin({
  contact: `billing-other-${Date.now()}@example.com`,
  password: 'secret',
  signup: true,
})
assert.equal(other.ok, true)
const otherReq = {
  headers: { cookie: issueSession(other.contact).cookie.split(';')[0], origin: 'http://127.0.0.1:43123' },
}
const crossUser = await verifyCheckoutSession(otherReq, 'cs_test_paid')
assert.equal(crossUser.ok, false)
assert.equal(crossUser.status, 409)

await sql('delete from scan_accounts where contact = $1 or contact = $2', [contact, other.contact])
await new Promise((resolve) => stripe.close(resolve))
await closeDb()

if (previousKey == null) delete process.env.MILELEDGER_STRIPE_SECRET_KEY
else process.env.MILELEDGER_STRIPE_SECRET_KEY = previousKey
if (previousToramileKey == null) delete process.env.TORAMILE_STRIPE_SECRET_KEY
else process.env.TORAMILE_STRIPE_SECRET_KEY = previousToramileKey
if (previousFallback == null) delete process.env.STRIPE_SECRET_KEY
else process.env.STRIPE_SECRET_KEY = previousFallback
if (previousBase == null) delete process.env.STRIPE_API_BASE
else process.env.STRIPE_API_BASE = previousBase

console.log(JSON.stringify({ ok: true, paidAt: verified.paidAt, accessExpiresAt: verified.accessExpiresAt }))
