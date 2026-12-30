import { accountUsedFreePass, getAccountByContact, grantPromoAccess, VALID_ROLES } from './access.mjs'
import { isValidContact, normalizeContact } from './contact.mjs'
import { sql } from './db.mjs'
import { acceptLogin } from './session.mjs'

export const FREE_PASS_USED_ERROR =
  'Your account has already used its one-time 30-day free pass. Please subscribe to continue.'

const EXISTING_ACCOUNT_ERROR =
  'This account already exists. Log in with your password to redeem the 30-day free pass.'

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

async function existingAccount(contact) {
  const rows = await sql(
    'select id, promo_redeemed, trial_used_at, password_hash, role from scan_accounts where contact = $1',
    [contact],
  )
  return rows[0] || null
}

export async function redeemPromoAccount({ code, contact, password, role }) {
  const promo = await lookupPromoCode(code)
  if (!promo.ok) return promo
  if (!isValidContact(contact)) {
    return { ok: false, status: 400, error: 'Enter an email address or phone number.' }
  }
  const secretPassword = String(password || '')
  if (secretPassword.length < 4) {
    return { ok: false, status: 400, error: 'Enter a password of at least 4 characters.' }
  }
  const normalized = normalizeContact(contact)
  const existing = await existingAccount(normalized)
  if (existing) {
    if (accountUsedFreePass(existing)) {
      return { ok: false, status: 409, error: FREE_PASS_USED_ERROR }
    }
    const login = await acceptLogin({
      contact: normalized,
      password: secretPassword,
      signup: false,
      role: existing.role || role,
    })
    if (!login.ok) return login
    const account = await grantPromoAccess(login.id)
    return {
      ok: true,
      contact: login.contact,
      id: login.id,
      role: login.role || existing.role || role,
      account,
    }
  }
  if (!VALID_ROLES.has(role)) {
    return { ok: false, status: 400, error: 'Choose Driver, Owner-Driver, or Owner-Operator.' }
  }
  const created = await acceptLogin({
    contact: normalized,
    password: secretPassword,
    signup: true,
    role,
  })
  if (!created.ok) {
    if (created.status === 409) {
      const raced = await existingAccount(normalized)
      if (accountUsedFreePass(raced)) {
        return { ok: false, status: 409, error: FREE_PASS_USED_ERROR }
      }
      return { ok: false, status: 409, error: EXISTING_ACCOUNT_ERROR }
    }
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

export async function redeemPromoForContact(contact, code) {
  const promo = await lookupPromoCode(code)
  if (!promo.ok) return promo
  const account = await getAccountByContact(contact)
  return grantPromoIfEligible(account, promo.code)
}

export async function grantPromoIfEligible(account, promo) {
  if (!account?.id) return { ok: false, status: 401, error: 'Log in before redeeming a free pass.' }
  const promoCheck = promo ? await lookupPromoCode(promo) : { ok: false }
  if (!promoCheck.ok) return { ok: true, account, granted: false }
  if (accountUsedFreePass(account)) {
    return { ok: false, status: 409, error: FREE_PASS_USED_ERROR, account }
  }
  const updated = await grantPromoAccess(account.id)
  return { ok: true, account: updated, granted: true }
}
