import { grantPromoAccess, VALID_ROLES } from './access.mjs'
import { isValidContact, normalizeContact } from './contact.mjs'
import { sql } from './db.mjs'
import { acceptLogin } from './session.mjs'

const EXISTING_ACCOUNT_ERROR =
  'This account already used its free pass or already exists. Log in and renew with the $10 paywall.'

export function normalizePromoCode(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
}

export function promoCodeFromText(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  try {
    const url = new URL(raw)
    const fromQuery = url.searchParams.get('promo')
    if (fromQuery) return normalizePromoCode(fromQuery)
  } catch {
    // Raw promo codes are not URLs.
  }
  const match = raw.match(/[?&]promo=([A-Za-z0-9]+)/i)
  if (match) return normalizePromoCode(match[1])
  return normalizePromoCode(raw)
}

export async function lookupPromoCode(value) {
  const code = promoCodeFromText(value)
  if (!code) return { ok: false, status: 400, error: 'Enter a promo code.' }
  const rows = await sql('select code, days, active from promo_codes where code = $1', [code])
  const promo = rows[0]
  if (!promo || !promo.active) {
    return { ok: false, status: 404, error: 'That promo code is not valid.' }
  }
  return { ok: true, code: promo.code, days: Number(promo.days) || 30 }
}

export async function redeemPromoAccount({ code, contact, password, role }) {
  const promo = await lookupPromoCode(code)
  if (!promo.ok) return promo
  if (!isValidContact(contact)) {
    return { ok: false, status: 400, error: 'Enter an email address or phone number.' }
  }
  if (!VALID_ROLES.has(role)) {
    return { ok: false, status: 400, error: 'Choose Driver, Owner-Driver, or Owner-Operator.' }
  }
  const secretPassword = String(password || '')
  if (secretPassword.length < 4) {
    return { ok: false, status: 400, error: 'Enter a password of at least 4 characters.' }
  }
  const normalized = normalizeContact(contact)
  const existing = await sql(
    'select id, promo_redeemed from scan_accounts where contact = $1',
    [normalized],
  )
  if (existing[0]) {
    return { ok: false, status: 409, error: EXISTING_ACCOUNT_ERROR }
  }
  const created = await acceptLogin({
    contact: normalized,
    password: secretPassword,
    signup: true,
    role,
  })
  if (!created.ok) {
    if (created.status === 409) return { ok: false, status: 409, error: EXISTING_ACCOUNT_ERROR }
    return created
  }
  const account = await grantPromoAccess(created.id)
  return {
    ok: true,
    contact: created.contact,
    id: created.id,
    role,
    account,
  }
}
