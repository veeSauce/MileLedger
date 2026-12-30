import { accessPayload } from './access.mjs'
import { readJson, sendJson } from './httpJson.mjs'
import {
  appleConfigured,
  appleStartUrl,
  clearPendingCookie,
  clearStateCookie,
  createOauthAccount,
  exchangeAppleCode,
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
    apple: appleConfigured(),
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
    return new URL(req.url || '/', 'http://127.0.0.1').searchParams.get(name) || ''
  } catch {
    return ''
  }
}

async function readForm(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > 8192) throw Object.assign(new Error('Request is too large.'), { status: 413 })
    chunks.push(buffer)
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')))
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
  redirect(res, googleStartUrl({ origin, state: issued.nonce }), [stateCookie(issued.token, 'google')])
}

export async function handleAppleStartRequest(req, res) {
  const origin = requestPublicOrigin(req)
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Start Apple sign-in with GET.' })
    return
  }
  if (!appleConfigured()) {
    redirect(res, `${origin}/?oauth=unconfigured`)
    return
  }
  const session = readSession(req)
  const linking = queryParam(req, 'link') === '1'
  if (linking && !session) {
    redirect(res, failHome(origin, 'Log in before linking Apple.'))
    return
  }
  const issued = issueOauthState({
    provider: 'apple',
    promo: queryParam(req, 'promo'),
    origin,
    linkContact: linking ? session.contact : '',
  })
  redirect(res, appleStartUrl({ origin, state: issued.nonce }), [stateCookie(issued.token, 'apple')])
}

async function finishOauth(res, { req, origin, provider, identity, promo, linkContact }) {
  if (linkContact) {
    const session = readSession(req)
    if (!session || session.contact !== linkContact) {
      redirect(res, failHome(origin, 'Log in with the same account before linking Google or Apple.'), [
        clearStateCookie(provider),
        clearPendingCookie(),
      ])
      return
    }
    try {
      const linked = await linkOauthToSignedInAccount({
        contact: session.contact,
        provider,
        sub: identity.sub,
        email: identity.email,
      })
      if (!linked.ok) {
        redirect(res, failHome(origin, linked.error), [clearStateCookie(provider), clearPendingCookie()])
        return
      }
      const next = issueSession(linked.account.contact)
      redirect(res, `${origin}/?oauth=success`, [next.cookie, clearStateCookie(provider), clearPendingCookie()])
    } catch (error) {
      redirect(res, failHome(origin, error.message || 'Could not link that sign-in.'), [
        clearStateCookie(provider),
        clearPendingCookie(),
      ])
    }
    return
  }
  const resolved = await resolveOauthIdentity({ provider, sub: identity.sub, email: identity.email })
  if (resolved.kind === 'missing_email') {
    redirect(res, failHome(origin, 'That sign-in did not include an email address.'), [clearStateCookie(provider)])
    return
  }
  if (resolved.kind === 'password_account') {
    redirect(res, failHome(origin, resolved.error), [clearStateCookie(provider), clearPendingCookie()])
    return
  }
  if (resolved.kind === 'existing') {
    const session = issueSession(resolved.account.contact)
    redirect(res, `${origin}/?oauth=success`, [session.cookie, clearStateCookie(provider), clearPendingCookie()])
    return
  }
  const pending = issuePendingOauth({
    provider,
    sub: identity.sub,
    email: identity.email,
    promo: promo || '',
  })
  redirect(res, `${origin}/?oauth=role&provider=${provider}`, [
    pendingCookie(pending),
    clearStateCookie(provider),
  ])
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
    redirect(res, failHome(state?.origin || origin, 'Google sign-in could not be verified.'), [
      clearStateCookie('google'),
    ])
    return
  }
  const code = queryParam(req, 'code')
  if (!code) {
    redirect(res, failHome(state.origin, 'Google sign-in was canceled.'), [clearStateCookie('google')])
    return
  }
  try {
    const identity = await exchangeGoogleCode({ code, origin: state.origin })
    await finishOauth(res, {
      req,
      origin: state.origin,
      provider: 'google',
      identity,
      promo: state.promo,
      linkContact: state.linkContact,
    })
  } catch (error) {
    redirect(res, failHome(state.origin, error.message || 'Google sign-in failed.'), [clearStateCookie('google')])
  }
}

export async function handleAppleCallbackRequest(req, res) {
  const origin = requestPublicOrigin(req)
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Finish Apple sign-in with POST.' })
    return
  }
  let form = {}
  try {
    form = await readForm(req)
  } catch {
    redirect(res, failHome(origin, 'Apple sign-in could not be read.'), [clearStateCookie('apple')])
    return
  }
  const state = readOauthState(readNamedCookie(req, STATE_COOKIE))
  if (!state || state.provider !== 'apple' || !form.state || form.state !== state.nonce) {
    redirect(res, failHome(state?.origin || origin, 'Apple sign-in could not be verified.'), [
      clearStateCookie('apple'),
    ])
    return
  }
  if (!form.code) {
    redirect(res, failHome(state.origin, 'Apple sign-in was canceled.'), [clearStateCookie('apple')])
    return
  }
  try {
    const identity = await exchangeAppleCode({ code: form.code, origin: state.origin })
    await finishOauth(res, {
      req,
      origin: state.origin,
      provider: 'apple',
      identity: { sub: identity.sub, email: identity.email },
      promo: state.promo,
      linkContact: state.linkContact,
    })
  } catch (error) {
    redirect(res, failHome(state.origin, error.message || 'Apple sign-in failed.'), [clearStateCookie('apple')])
  }
}

export async function handleOauthPendingRequest(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Read pending sign-in with GET.' })
    return
  }
  const pending = readPendingOauth(readNamedCookie(req, PENDING_COOKIE))
  if (!pending) {
    sendJson(res, 401, { ok: false, error: 'Start Google or Apple sign-in again.' })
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
    sendJson(res, 401, { ok: false, error: 'Start Google or Apple sign-in again.' })
    return
  }
  try {
    const body = await readJson(req)
    const created = await createOauthAccount({
      provider: pending.provider,
      sub: pending.sub,
      email: pending.email,
      role: body?.role,
      promo: pending.promo,
    })
    if (!created.ok) {
      sendJson(res, created.status, { ok: false, error: created.error })
      return
    }
    const session = issueSession(created.account.contact)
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
