import { randomBytes } from 'node:crypto'
import { canonicalDemoContact, normalizeContact } from './contact.mjs'
import { sql } from './db.mjs'

const DEMO_CONTACTS = new Set([
  'driver@mileledger.demo',
  'owner@mileledger.demo',
  'fleet@mileledger.demo',
])

const ACCOUNT_COLUMNS =
  'id, contact, password_hash, paid_at, access_expires_at, last_stripe_session_id, role, access_source, promo_redeemed, google_sub, apple_sub, email_verified, trial_used_at, trial_started_at, subscription_type, expiry_reminder_10d_sent_for, expiry_reminder_0d_sent_for'

function isDemoContact(contact) {
  return DEMO_CONTACTS.has(canonicalDemoContact(contact))
}

export const ACCESS_DAYS = 30
export const ACCESS_AMOUNT_CENTS = 1000
export const VALID_ROLES = new Set(['company_driver', 'owner_driver', 'fleet_owner'])

export function newAccountId() {
  return `acct_${randomBytes(12).toString('hex')}`
}

function toIso(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

export function accessPayload(account, contact) {
  const normalized = canonicalDemoContact(contact || account?.contact || '')
  if (isDemoContact(normalized)) {
    return {
      id: account?.id || `demo_${normalized}`,
      contact: normalized,
      hasActiveAccess: true,
      paidAt: null,
      accessExpiresAt: null,
      accessSource: null,
      promoRedeemed: false,
      subscriptionType: null,
      trialStartedAt: null,
      trialUsedAt: null,
      role: account?.role || null,
      demo: true,
    }
  }
  const expiresAt = account?.access_expires_at ? new Date(account.access_expires_at).getTime() : 0
  return {
    id: account?.id || null,
    contact: normalized,
    hasActiveAccess: Boolean(expiresAt && expiresAt > Date.now()),
    paidAt: toIso(account?.paid_at),
    accessExpiresAt: toIso(account?.access_expires_at),
    accessSource: account?.access_source || null,
    promoRedeemed: Boolean(account?.promo_redeemed || account?.trial_used_at),
    subscriptionType: account?.subscription_type || null,
    trialStartedAt: toIso(account?.trial_started_at),
    trialUsedAt: toIso(account?.trial_used_at),
    role: account?.role || null,
    demo: false,
  }
}

export function accountUsedFreePass(account) {
  return Boolean(account?.promo_redeemed || account?.trial_used_at)
}

export function accountHasPaid(account) {
  return Boolean(
    account?.subscription_type === 'paid' ||
      account?.access_source === 'stripe' ||
      account?.last_stripe_session_id,
  )
}

const ACCOUNT_LOOKUP_COLUMNS = {
  contact: 'contact',
  id: 'id',
  last_stripe_session_id: 'last_stripe_session_id',
  google_sub: 'google_sub',
}

async function readAccount(where, value) {
  const column = ACCOUNT_LOOKUP_COLUMNS[where]
  if (!column) return null
  const rows = await sql(`select ${ACCOUNT_COLUMNS} from scan_accounts where ${column} = $1`, [value])
  return rows[0] || null
}

export async function getAccountByContact(contact) {
  const normalized = normalizeContact(contact)
  if (!normalized) return null
  const account = await readAccount('contact', normalized)
  if (!account) return null
  if (account.id) return account
  const id = newAccountId()
  await sql('update scan_accounts set id = $1 where contact = $2 and id is null', [id, normalized])
  return { ...account, id }
}

export async function getAccountById(id) {
  if (!id) return null
  return readAccount('id', id)
}

export async function getAccountByStripeSession(sessionId) {
  if (!sessionId) return null
  return readAccount('last_stripe_session_id', sessionId)
}

export async function getAccountByGoogleSub(sub) {
  if (!sub) return null
  return readAccount('google_sub', sub)
}

export async function readAccessForContact(contact) {
  const normalized = normalizeContact(contact)
  if (isDemoContact(normalized)) return accessPayload(null, normalized)
  const account = await getAccountByContact(normalized)
  return accessPayload(account, normalized)
}

export async function grantAccess(accountId, sessionId, now = new Date()) {
  const paidAt = now.toISOString()
  const expires = new Date(now.getTime() + ACCESS_DAYS * 24 * 60 * 60 * 1000).toISOString()
  await sql(
    `update scan_accounts
     set paid_at = $1, access_expires_at = $2, last_stripe_session_id = $3, access_source = $4,
         subscription_type = $5
     where id = $6`,
    [paidAt, expires, sessionId, 'stripe', 'paid', accountId],
  )
  return getAccountById(accountId)
}

export async function grantPromoAccess(accountId, now = new Date()) {
  const paidAt = now.toISOString()
  const expires = new Date(now.getTime() + ACCESS_DAYS * 24 * 60 * 60 * 1000).toISOString()
  await sql(
    `update scan_accounts
     set paid_at = $1, access_expires_at = $2, access_source = $3, promo_redeemed = true,
         subscription_type = $4, trial_used_at = coalesce(trial_used_at, $1),
         trial_started_at = coalesce(trial_started_at, $1)
     where id = $5`,
    [paidAt, expires, 'promo_qr', 'trial', accountId],
  )
  return getAccountById(accountId)
}
