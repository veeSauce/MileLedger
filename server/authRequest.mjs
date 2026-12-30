import { readAccessForContact } from './access.mjs'
import { assertAuthAllowed, recordAuthFailure, recordAuthSuccess } from './authRateLimit.mjs'
import { isValidContact, normalizeContact } from './contact.mjs'
import { acceptLogin, issueSession, sameOriginRequest } from './session.mjs'

async function readJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > 2048) throw Object.assign(new Error('Auth request is too large.'), { status: 413 })
    chunks.push(buffer)
  }
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function send(res, status, payload, cookie) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  if (cookie) res.setHeader('Set-Cookie', cookie)
  res.end(JSON.stringify(payload))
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
    const body = await readJson(req)
    const contact = String(body?.contact || '')
    const allowed = await assertAuthAllowed(req, contact)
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
    const session = issueSession(accepted.contact)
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
    send(res, 400, { ok: false, error: signup ? 'Could not create that account.' : 'Could not log in.' })
  }
}
