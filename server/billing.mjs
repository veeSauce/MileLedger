import {
  ACCESS_AMOUNT_CENTS,
  accessPayload,
  getAccountByContact,
  getAccountByStripeSession,
  grantAccess,
} from './access.mjs'
import { envTrimmed } from './env.mjs'
import { isDemoContact, readSession } from './session.mjs'

export function readStripeSecret() {
  return envTrimmed('TORAMILE_STRIPE_SECRET_KEY', 'MILELEDGER_STRIPE_SECRET_KEY', 'STRIPE_SECRET_KEY')
}

function stripeBase() {
  return String(process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/$/, '')
}

function requestOrigin(req) {
  const headers = req?.headers
  const header = (name) =>
    typeof headers?.get === 'function' ? headers.get(name) || '' : headers?.[name] || headers?.[name.toLowerCase()] || ''
  const origin = header('origin')
  if (origin && /^https?:\/\//i.test(origin)) return origin.replace(/\/$/, '')
  const forwardedHost = String(header('x-forwarded-host') || '')
    .split(',')[0]
    .trim()
  const host = forwardedHost || String(header('host') || '').trim()
  const forwardedProto = String(header('x-forwarded-proto') || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
  if (host) {
    const proto =
      forwardedProto === 'http' || forwardedProto === 'https'
        ? forwardedProto
        : /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)
          ? 'http'
          : 'https'
    return `${proto}://${host}`
  }
  return 'http://127.0.0.1:43123'
}

async function stripeRequest(path, { method = 'GET', body } = {}) {
  const secret = readStripeSecret()
  if (!secret) {
    return { ok: false, status: 503, error: 'Stripe payment key is not configured yet.' }
  }
  const response = await fetch(`${stripeBase()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret}`,
      ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body,
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    return { ok: false, status: 502, error: 'Stripe could not start checkout. Try again.' }
  }
  return { ok: true, payload }
}

export async function requirePaidAccount(req) {
  const session = readSession(req)
  if (!session) return { ok: false, status: 401, error: 'Log in before scanning a document.' }
  if (isDemoContact(session.contact)) return { ok: true, session, demo: true }
  const account = await getAccountByContact(session.contact)
  const access = accessPayload(account, session.contact)
  if (!access.hasActiveAccess) {
    return { ok: false, status: 402, error: 'Pay $10 to renew 30 days of ToraMile access.' }
  }
  return { ok: true, session, account, access }
}

export async function createCheckoutSession(req) {
  const session = readSession(req)
  if (!session) return { ok: false, status: 401, error: 'Log in before paying for access.' }
  if (isDemoContact(session.contact)) {
    return { ok: false, status: 400, error: 'Demo accounts already have access.' }
  }
  const account = await getAccountByContact(session.contact)
  if (!account?.id) return { ok: false, status: 401, error: 'Log in before paying for access.' }
  if (!readStripeSecret()) {
    return { ok: false, status: 503, error: 'Stripe payment key is not configured yet.' }
  }
  const origin = requestOrigin(req)
  const body = new URLSearchParams({
    mode: 'payment',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(ACCESS_AMOUNT_CENTS),
    'line_items[0][price_data][product_data][name]': 'ToraMile — 30-Day Access',
    'line_items[0][quantity]': '1',
    client_reference_id: account.id,
    'metadata[userId]': account.id,
    success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/?checkout=canceled`,
  })
  const created = await stripeRequest('/v1/checkout/sessions', { method: 'POST', body })
  if (!created.ok) return created
  const url = created.payload?.url
  if (!url) return { ok: false, status: 502, error: 'Stripe could not start checkout. Try again.' }
  return { ok: true, url }
}

export async function verifyCheckoutSession(req, sessionId) {
  const session = readSession(req)
  if (!session) return { ok: false, status: 401, error: 'Log in before verifying payment.' }
  if (isDemoContact(session.contact)) {
    return { ok: true, ...accessPayload(null, session.contact) }
  }
  const account = await getAccountByContact(session.contact)
  if (!account?.id) return { ok: false, status: 401, error: 'Log in before verifying payment.' }
  const id = String(sessionId || '').trim()
  if (!id) return { ok: false, status: 400, error: 'Missing Stripe session.' }
  if (!readStripeSecret()) {
    return { ok: false, status: 503, error: 'Stripe payment key is not configured yet.' }
  }

  if (account.last_stripe_session_id === id) {
    return { ok: true, ...accessPayload(account, session.contact) }
  }

  const claimed = await getAccountByStripeSession(id)
  if (claimed && claimed.id !== account.id) {
    return { ok: false, status: 409, error: 'That payment was already used for another account.' }
  }

  const retrieved = await stripeRequest(`/v1/checkout/sessions/${encodeURIComponent(id)}`)
  if (!retrieved.ok) return retrieved
  const checkout = retrieved.payload || {}
  const metadataUserId = checkout.metadata?.userId || checkout.client_reference_id
  if (
    checkout.payment_status !== 'paid' ||
    Number(checkout.amount_total) !== ACCESS_AMOUNT_CENTS ||
    metadataUserId !== account.id
  ) {
    return { ok: false, status: 402, error: 'That Stripe payment could not be verified.' }
  }

  const updated = await grantAccess(account.id, id)
  return { ok: true, ...accessPayload(updated, session.contact) }
}
