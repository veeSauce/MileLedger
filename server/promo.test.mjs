import assert from 'node:assert/strict'
import { readAccessForContact, grantAccess } from './access.mjs'
import { ledgerHasData, readLedger, writeLedger } from './accountData.mjs'
import { requirePaidAccount } from './billing.mjs'
import { closeDb, sql } from './db.mjs'
import { lookupPromoCode, redeemPromoAccount } from './promo.mjs'
import { acceptLogin, issueSession } from './session.mjs'

const free = await lookupPromoCode('free30')
assert.equal(free.ok, true)
assert.equal(free.code, 'FREE30')

const mile = await lookupPromoCode('https://mileledger.test/?promo=MILE30')
assert.equal(mile.ok, true)
assert.equal(mile.code, 'MILE30')

const invalid = await lookupPromoCode('NOPE')
assert.equal(invalid.ok, false)
assert.equal(invalid.status, 404)

const contact = `promo-${Date.now()}@example.com`
const redeemed = await redeemPromoAccount({
  code: 'FREE30',
  contact,
  password: 'secret',
  role: 'owner_driver',
})
assert.equal(redeemed.ok, true)
assert.equal(redeemed.account.access_source, 'promo_qr')
assert.equal(redeemed.account.promo_redeemed, true)
assert.ok(redeemed.account.paid_at)
assert.ok(redeemed.account.access_expires_at)

const access = await readAccessForContact(contact)
assert.equal(access.hasActiveAccess, true)
assert.equal(access.accessSource, 'promo_qr')
assert.equal(access.promoRedeemed, true)
assert.equal(access.role, 'owner_driver')

const saved = await writeLedger(redeemed.id, {
  profile: { avgMpg: 6.5 },
  costDefaults: { [contact]: { avgMpg: '6.5', equipmentCost: '1800', insurance: '900', eld: '40', dispatch: '8', maintenance: '250' } },
  fleetDrivers: [],
  selectedDriverId: null,
  trips: [{ id: 'trip_keep', origin: 'Chicago, IL', destination: 'Dallas, TX', totalMiles: 967 }],
})
assert.equal(saved.trips[0].id, 'trip_keep')
assert.equal(ledgerHasData(await readLedger(redeemed.id)), true)

const repeat = await redeemPromoAccount({
  code: 'MILE30',
  contact,
  password: 'secret',
  role: 'owner_driver',
})
assert.equal(repeat.ok, false)
assert.equal(repeat.status, 409)
assert.equal(repeat.error, 'Your account has already used its one-time 30-day free pass. Please subscribe to continue.')

const unpaidContact = `unpaid-${Date.now()}@example.com`
const unpaid = await acceptLogin({ contact: unpaidContact, password: 'secret', signup: true, role: 'company_driver' })
assert.equal(unpaid.ok, true)
const unpaidPromo = await redeemPromoAccount({
  code: 'FREE30',
  contact: unpaidContact,
  password: 'secret',
  role: 'company_driver',
})
assert.equal(unpaidPromo.ok, true)
assert.equal(unpaidPromo.account.promo_redeemed, true)
assert.equal(unpaidPromo.account.subscription_type, 'trial')
const unpaidRepeat = await redeemPromoAccount({
  code: 'FREE30',
  contact: unpaidContact,
  password: 'secret',
  role: 'company_driver',
})
assert.equal(unpaidRepeat.ok, false)
assert.equal(unpaidRepeat.status, 409)
assert.equal(unpaidRepeat.error, 'Your account has already used its one-time 30-day free pass. Please subscribe to continue.')

await sql('update scan_accounts set access_expires_at = $1 where contact = $2', [
  '2026-12-01T00:00:00.000Z',
  contact,
])
const expired = await readAccessForContact(contact)
assert.equal(expired.hasActiveAccess, false)
assert.equal(expired.accessExpiresAt, '2026-12-01T00:00:00.000Z')

const cookie = issueSession(contact).cookie.split(';')[0]
const expiredGate = await requirePaidAccount({ headers: { cookie } })
assert.equal(expiredGate.ok, false)
assert.equal(expiredGate.status, 402)

const retained = await readLedger(redeemed.id)
assert.equal(retained.trips[0].id, 'trip_keep')
assert.equal(retained.costDefaults[contact].avgMpg, '6.5')

const renewed = await grantAccess(redeemed.id, `cs_renew_${Date.now()}`)
assert.equal(renewed.access_source, 'stripe')
const restored = await readAccessForContact(contact)
assert.equal(restored.hasActiveAccess, true)
const afterRenew = await requirePaidAccount({ headers: { cookie } })
assert.equal(afterRenew.ok, true)
assert.equal((await readLedger(redeemed.id)).trips[0].origin, 'Chicago, IL')

const login = await acceptLogin({ contact, password: 'secret' })
assert.equal(login.ok, true)
assert.equal(login.role, 'owner_driver')

await sql('delete from account_ledger where account_id = $1', [redeemed.id])
await sql('delete from scan_accounts where contact = $1 or contact = $2', [contact, unpaidContact])
await closeDb()

console.log(JSON.stringify({ ok: true, contact, accessExpiresAt: restored.accessExpiresAt }))
