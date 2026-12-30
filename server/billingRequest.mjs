import { readAccessForContact } from './access.mjs'
import { createCheckoutSession, verifyCheckoutSession } from './billing.mjs'
import { readJson, sendJson } from './httpJson.mjs'
import { sanitizeSessionId } from './security/sanitize.mjs'
import { readSession, sameOriginRequest } from './session.mjs'

function send(res, status, payload) {
  sendJson(res, status, payload)
}

export async function handleMeRequest(req, res) {
  if (req.method !== 'GET') {
    send(res, 405, { ok: false, error: 'Read the current account with GET.' })
    return
  }
  const session = readSession(req)
  if (!session) {
    send(res, 401, { ok: false, error: 'Log in to continue.' })
    return
  }
  try {
    const access = await readAccessForContact(session.contact)
    send(res, 200, { ok: true, ...access })
  } catch {
    send(res, 500, { ok: false, error: 'Could not read account access.' })
  }
}

export async function handleCreateCheckoutRequest(req, res) {
  if (req.method !== 'POST') {
    send(res, 405, { ok: false, error: 'Start checkout with POST.' })
    return
  }
  if (!sameOriginRequest(req)) {
    send(res, 403, { ok: false, error: 'Log in before paying for access.' })
    return
  }
  try {
    const created = await createCheckoutSession(req)
    if (!created.ok) {
      send(res, created.status, { ok: false, error: created.error })
      return
    }
    send(res, 200, { url: created.url })
  } catch {
    send(res, 500, { ok: false, error: 'Could not start Stripe checkout.' })
  }
}

export async function handleVerifySessionRequest(req, res) {
  if (req.method !== 'POST') {
    send(res, 405, { ok: false, error: 'Verify payment with POST.' })
    return
  }
  if (!sameOriginRequest(req)) {
    send(res, 403, { ok: false, error: 'Log in before verifying payment.' })
    return
  }
  try {
    const body = await readJson(req)
    const verified = await verifyCheckoutSession(req, sanitizeSessionId(body?.sessionId))
    if (!verified.ok) {
      send(res, verified.status, { ok: false, error: verified.error })
      return
    }
    send(res, 200, { ok: true, ...verified })
  } catch {
    send(res, 400, { ok: false, error: 'Could not verify that payment.' })
  }
}
