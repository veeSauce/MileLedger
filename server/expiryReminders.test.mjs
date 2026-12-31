import assert from 'node:assert/strict'
import { GET } from '../api/index.js'
import { grantAccess, grantPromoAccess } from './access.mjs'
import { authorizeCron } from './cronRequest.mjs'
import { closeDb, sql } from './db.mjs'
import { classifyExpiryReminder, sendExpiryReminders } from './expiryReminders.mjs'
import { acceptLogin } from './session.mjs'

const now = new Date('2026-12-30T14:00:00.000Z')
const inTenDays = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000).toISOString()
const inNineDays = new Date(now.getTime() + 9.5 * 24 * 60 * 60 * 1000).toISOString()
const today = new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString()
const later = new Date(now.getTime() + 20 * 24 * 60 * 60 * 1000).toISOString()

assert.equal(classifyExpiryReminder({ access_expires_at: inTenDays }, now), '10d')
assert.equal(classifyExpiryReminder({ access_expires_at: inNineDays }, now), '10d')
assert.equal(classifyExpiryReminder({ access_expires_at: today }, now), '0d')
assert.equal(classifyExpiryReminder({ access_expires_at: later }, now), null)
assert.equal(
  classifyExpiryReminder(
    { access_expires_at: inTenDays, expiry_reminder_10d_sent_for: inTenDays },
    now,
  ),
  null,
)

const stamp = Date.now()
const tenDayContact = `remind-10d-${stamp}@example.com`
const todayContact = `remind-0d-${stamp}@example.com`
const phoneContact = `312555${String(stamp).slice(-4)}`
const tenDay = await acceptLogin({ contact: tenDayContact, password: 'secret', signup: true, role: 'owner_driver' })
const todayAccount = await acceptLogin({
  contact: todayContact,
  password: 'secret',
  signup: true,
  role: 'company_driver',
})
const phone = await acceptLogin({ contact: phoneContact, password: 'secret', signup: true, role: 'fleet_owner' })
await grantPromoAccess(tenDay.id)
await grantPromoAccess(todayAccount.id)
await grantPromoAccess(phone.id)
await sql('update scan_accounts set access_expires_at = $1 where id = $2', [inTenDays, tenDay.id])
await sql('update scan_accounts set access_expires_at = $1 where id = $2', [today, todayAccount.id])
await sql('update scan_accounts set access_expires_at = $1 where id = $2', [inTenDays, phone.id])

const sent = []
async function mockSend(message) {
  sent.push(message)
  return { ok: true, dryRun: false }
}

const first = await sendExpiryReminders({ now, sendEmail: mockSend })
assert.equal(first.ok, true)
assert.equal(sent.filter((item) => item.to === tenDayContact && item.kind === '10d').length, 1)
assert.equal(sent.filter((item) => item.to === todayContact && item.kind === '0d').length, 1)
assert.equal(sent.some((item) => item.to === phoneContact), false)
assert.match(sent.find((item) => item.kind === '10d').subject, /ToraMile pass expires in 10 days/)
assert.match(sent.find((item) => item.kind === '0d').subject, /ToraMile pass expires today/)
assert.equal(sent.some((item) => `${item.subject} ${item.text} ${item.html}`.includes('MileLedger')), false)

const second = await sendExpiryReminders({ now, sendEmail: mockSend })
assert.equal(second.sent10d, 0)
assert.equal(second.sent0d, 0)
assert.equal(sent.filter((item) => item.to === tenDayContact).length, 1)
assert.equal(sent.filter((item) => item.to === todayContact).length, 1)

const renewed = await grantAccess(tenDay.id, `cs_remind_${stamp}`, new Date('2026-12-31T14:00:00.000Z'))
const renewedExpiry = new Date(renewed.access_expires_at)
const tenDaysBeforeRenewal = new Date(renewedExpiry.getTime() - 10 * 24 * 60 * 60 * 1000)
const afterRenewal = await sendExpiryReminders({ now: tenDaysBeforeRenewal, sendEmail: mockSend })
assert.equal(afterRenewal.sent10d >= 1, true)
assert.equal(sent.filter((item) => item.to === tenDayContact && item.kind === '10d').length, 2)

const previousSecret = process.env.CRON_SECRET
delete process.env.CRON_SECRET
assert.equal(authorizeCron({ headers: { authorization: 'Bearer anything' } }).ok, false)
const missingCron = await GET(new Request('http://127.0.0.1/api/cron/expiry-reminders'))
assert.equal(missingCron.status, 401)

process.env.CRON_SECRET = 'cron-secret-value'
assert.equal(authorizeCron({ headers: { authorization: 'Bearer wrong' } }).ok, false)
assert.equal(authorizeCron({ headers: { authorization: 'Bearer cron-secret-value' } }).ok, true)
const badCron = await GET(
  new Request('http://127.0.0.1/api/cron/expiry-reminders', {
    headers: { authorization: 'Bearer wrong' },
  }),
)
assert.equal(badCron.status, 401)
const goodCron = await GET(
  new Request('http://127.0.0.1/api/cron/expiry-reminders', {
    headers: { authorization: 'Bearer cron-secret-value' },
  }),
)
assert.equal(goodCron.status, 200)
const cronPayload = await goodCron.json()
assert.equal(cronPayload.ok, true)

await sql('delete from scan_accounts where contact = $1 or contact = $2 or contact = $3', [
  tenDayContact,
  todayContact,
  phoneContact,
])
if (previousSecret) process.env.CRON_SECRET = previousSecret
else delete process.env.CRON_SECRET
await closeDb()
console.log(JSON.stringify({ ok: true, sent: sent.length }))
