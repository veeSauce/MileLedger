import { readAccessForContact } from './access.mjs'
import { assertAuthAllowed, recordAuthFailure, recordAuthSuccess } from './authRateLimit.mjs'
import { isValidContact, normalizeContact } from './contact.mjs'
import { readJson, sendJson } from './httpJson.mjs'
import { sanitizeAuthBody } from './security/sanitize.mjs'
import { acceptLogin, clearSessionCookie, issueSession, sameOriginRequest } from './session.mjs'

function send(res, status, payload, cookie) {
  sendJson(res, status, payload, cookie)
}

async function acceptAuth(body, signup) {
  const contact = String(body?.contact || '')
  if (!isValidContact(contact)) {
    return { ok: false, status: 400, error: 'Enter an email address or phone number.' }
  }
  return acceptLogin({
    contact: normalizeContact(contact),
    password: body?.password,
    signup,
    role: body?.role,
  })
}

export async function handleAuthRequest(req, res, signup) {
  if (req.method !== 'POST') {
    send(res, 405, { ok: false, error: signup ? 'Sign up with POST.' : 'Log in with POST.' })
    return
  }
  if (!sameOriginRequest(req)) {
    send(res, 403, { ok: false, error: 'Log in before scanning a document.' })
    return
  }
  try {
    const body = sanitizeAuthBody(await readJson(req, 2048))
    const contact = String(body?.contact || '')
    const allowed = await assertAuthAllowed(req, contact)
    res.rateLimit = allowed
    if (!allowed.ok) {
      send(res, allowed.status, { ok: false, error: allowed.error })
      return
    }
    const accepted = await acceptAuth(body || {}, signup)
    if (!accepted.ok) {
      await recordAuthFailure(contact)
      send(res, accepted.status, { ok: false, error: accepted.error })
      return
    }
    await recordAuthSuccess(accepted.contact)
    const session = issueSession(accepted.contact, req)
    const access = await readAccessForContact(accepted.contact)
    send(
      res,
      200,
      {
        ok: true,
        contact: accepted.contact,
        id: access.id,
        role: accepted.role || access.role,
        hasActiveAccess: access.hasActiveAccess,
        paidAt: access.paidAt,
        accessExpiresAt: access.accessExpiresAt,
        accessSource: access.accessSource,
        promoRedeemed: access.promoRedeemed,
      },
      session.cookie,
    )
  } catch (error) {
    console.error(JSON.stringify({ event: signup ? 'signup_failed' : 'login_failed', message: error?.message || 'unknown' }))
    send(res, error?.status === 413 ? 413 : 400, {
      ok: false,
      error: error?.status === 413 ? 'Request is too large.' : signup ? 'Could not create that account.' : 'Could not log in.',
    })
  }
}

export async function handleLogoutRequest(req, res) {
  const method = String(req.method || 'GET').toUpperCase()
  if (method !== 'POST' && method !== 'DELETE') {
    send(res, 405, { ok: false, error: 'Log out with POST.' })
    return
  }
  send(res, 200, { ok: true }, clearSessionCookie(req))
}
