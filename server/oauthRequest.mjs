import { accessPayload, getAccountByContact } from './access.mjs'
import { grantPromoIfEligible } from './promo.mjs'
import { readJson, sendJson } from './httpJson.mjs'
import { sanitizePlainText, sanitizePromoCode, sanitizeRole, FIELD_LIMITS } from './security/sanitize.mjs'
import {
  clearPendingCookie,
  clearStateCookie,
  createOauthAccount,
  exchangeGoogleCode,
  googleConfigured,
  googleStartUrl,
  issueOauthState,
  issuePendingOauth,
  linkOauthToSignedInAccount,
  pendingCookie,
  PENDING_COOKIE,
  readNamedCookie,
  readOauthState,
  readPendingOauth,
  requestPublicOrigin,
  resolveOauthIdentity,
  STATE_COOKIE,
  stateCookie,
} from './oauth.mjs'
import { issueSession, readSession, sameOriginRequest } from './session.mjs'

export function oauthProviders() {
  return {
    google: googleConfigured(),
  }
}

function redirect(res, location, cookies = []) {
  res.statusCode = 302
  res.setHeader('Location', location)
  res.setHeader('Cache-Control', 'no-store')
  if (cookies.length) res.setHeader('Set-Cookie', cookies)
  res.end()
}

function queryParam(req, name) {
  try {
    const value = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get(name) || ''
    if (name === 'promo') return sanitizePromoCode(value)
    if (name === 'code' || name === 'state') {
      return sanitizePlainText(value, { max: 512, field: name })
    }
    return sanitizePlainText(value, { max: FIELD_LIMITS.generic, field: name })
  } catch {
    return ''
  }
}

function failHome(origin, message) {
  return `${origin}/?oauth=error&oauth_error=${encodeURIComponent(message)}`
}

export async function handleOauthProvidersRequest(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Read sign-in options with GET.' })
    return
  }
  sendJson(res, 200, { ok: true, ...oauthProviders() })
}

export async function handleGoogleStartRequest(req, res) {
  const origin = requestPublicOrigin(req)
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Start Google sign-in with GET.' })
    return
  }
  if (!googleConfigured()) {
    redirect(res, `${origin}/?oauth=unconfigured`)
    return
  }
  const session = readSession(req)
  const linking = queryParam(req, 'link') === '1'
  if (linking && !session) {
    redirect(res, failHome(origin, 'Log in before linking Google.'))
    return
  }
  const issued = issueOauthState({
    provider: 'google',
    promo: queryParam(req, 'promo'),
    origin,
    linkContact: linking ? session.contact : '',
  })
  redirect(res, googleStartUrl({ origin, state: issued.nonce }), [stateCookie(issued.token)])
}

async function finishOauth(res, { req, origin, identity, promo, linkContact }) {
  if (linkContact) {
    const session = readSession(req)
    if (!session || session.contact !== linkContact) {
      redirect(res, failHome(origin, 'Log in with the same account before linking Google.'), [
        clearStateCookie(),
        clearPendingCookie(),
      ])
      return
    }
    try {
      const linked = await linkOauthToSignedInAccount({
        contact: session.contact,
        sub: identity.sub,
        email: identity.email,
      })
      if (!linked.ok) {
        redirect(res, failHome(origin, linked.error), [clearStateCookie(), clearPendingCookie()])
        return
      }
      const next = issueSession(linked.account.contact, req)
      redirect(res, `${origin}/?oauth=success`, [next.cookie, clearStateCookie(), clearPendingCookie()])
    } catch (error) {
      redirect(res, failHome(origin, error.message || 'Could not link that sign-in.'), [
        clearStateCookie(),
        clearPendingCookie(),
      ])
    }
    return
  }
  const resolved = await resolveOauthIdentity({ sub: identity.sub, email: identity.email })
  if (resolved.kind === 'missing_email') {
    redirect(res, failHome(origin, 'That sign-in did not include an email address.'), [clearStateCookie()])
    return
  }
  if (resolved.kind === 'password_account') {
    redirect(res, failHome(origin, resolved.error), [clearStateCookie(), clearPendingCookie()])
    return
  }
  if (resolved.kind === 'existing') {
    let account = resolved.account
    if (promo) {
      const granted = await grantPromoIfEligible(account, promo)
      if (!granted.ok) {
        redirect(res, failHome(origin, granted.error), [clearStateCookie(), clearPendingCookie()])
        return
      }
      account = granted.account || (await getAccountByContact(account.contact)) || account
    }
    const session = issueSession(account.contact, req)
    redirect(res, `${origin}/?oauth=success`, [session.cookie, clearStateCookie(), clearPendingCookie()])
    return
  }
  const pending = issuePendingOauth({
    provider: 'google',
    sub: identity.sub,
    email: identity.email,
    promo: promo || '',
  })
  redirect(res, `${origin}/?oauth=role&provider=google`, [pendingCookie(pending), clearStateCookie()])
}

export async function handleGoogleCallbackRequest(req, res) {
  const origin = requestPublicOrigin(req)
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Finish Google sign-in with GET.' })
    return
  }
  const state = readOauthState(readNamedCookie(req, STATE_COOKIE))
  const returned = queryParam(req, 'state')
  if (!state || state.provider !== 'google' || !returned || returned !== state.nonce) {
    redirect(res, failHome(state?.origin || origin, 'Google sign-in could not be verified.'), [clearStateCookie()])
    return
  }
  const code = queryParam(req, 'code')
  if (!code) {
    redirect(res, failHome(state.origin, 'Google sign-in was canceled.'), [clearStateCookie()])
    return
  }
  try {
    const identity = await exchangeGoogleCode({ code, origin: state.origin })
    await finishOauth(res, {
      req,
      origin: state.origin,
      identity,
      promo: state.promo,
      linkContact: state.linkContact,
    })
  } catch (error) {
    redirect(res, failHome(state.origin, error.message || 'Google sign-in failed.'), [clearStateCookie()])
  }
}

export async function handleOauthPendingRequest(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Read pending sign-in with GET.' })
    return
  }
  const pending = readPendingOauth(readNamedCookie(req, PENDING_COOKIE))
  if (!pending) {
    sendJson(res, 401, { ok: false, error: 'Start Google sign-in again.' })
    return
  }
  sendJson(res, 200, {
    ok: true,
    provider: pending.provider,
    email: pending.email,
    promo: pending.promo || '',
  })
}

export async function handleOauthCompleteRequest(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Finish sign-in with POST.' })
    return
  }
  if (!sameOriginRequest(req)) {
    sendJson(res, 403, { ok: false, error: 'Finish sign-in from MileLedger.' })
    return
  }
  const pending = readPendingOauth(readNamedCookie(req, PENDING_COOKIE))
  if (!pending) {
    sendJson(res, 401, { ok: false, error: 'Start Google sign-in again.' })
    return
  }
  try {
    const body = await readJson(req)
    const created = await createOauthAccount({
      sub: pending.sub,
      email: pending.email,
      role: sanitizeRole(body?.role),
      promo: pending.promo,
    })
    if (!created.ok) {
      sendJson(res, created.status, { ok: false, error: created.error })
      return
    }
    const session = issueSession(created.account.contact, req)
    const access = accessPayload(created.account, created.account.contact)
    sendJson(
      res,
      200,
      {
        ok: true,
        contact: created.account.contact,
        id: access.id,
        role: created.account.role || body?.role,
        hasActiveAccess: access.hasActiveAccess,
        paidAt: access.paidAt,
        accessExpiresAt: access.accessExpiresAt,
        accessSource: access.accessSource,
        promoRedeemed: access.promoRedeemed,
      },
      [session.cookie, clearPendingCookie()],
    )
  } catch {
    sendJson(res, 400, { ok: false, error: 'Could not finish that sign-in.' })
  }
}
