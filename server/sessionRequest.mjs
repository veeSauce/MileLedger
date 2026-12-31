import { assertAuthAllowed, recordAuthFailure, recordAuthSuccess } from './authRateLimit.mjs'
import { readJson, sendJson } from './httpJson.mjs'
import { sanitizeAuthBody } from './security/sanitize.mjs'
import {
  acceptLogin,
  clearSessionCookie,
  issueSession,
  sameOriginRequest,
} from './session.mjs'

function send(res, status, payload, cookie) {
  sendJson(res, status, payload, cookie)
}

export async function handleSessionRequest(req, res) {
  if (req.method === 'DELETE') {
    send(res, 200, { ok: true }, clearSessionCookie(req))
    return
  }
  if (req.method !== 'POST') {
    send(res, 405, { ok: false, error: 'Log in with POST.' })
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
    const accepted = await acceptLogin(body || {})
    if (!accepted.ok) {
      await recordAuthFailure(contact)
      send(res, accepted.status, { ok: false, error: accepted.error })
      return
    }
    await recordAuthSuccess(accepted.contact)
    const session = issueSession(accepted.contact, req)
    send(res, 200, { ok: true }, session.cookie)
  } catch {
    send(res, 400, { ok: false, error: 'Log in before scanning a document.' })
  }
}

function applyClearedSessionCookies(headers, req) {
  const cookies = clearSessionCookie(req)
  for (const cookie of Array.isArray(cookies) ? cookies : [cookies]) {
    headers.append('Set-Cookie', cookie)
  }
}

export async function sessionResponse(request) {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  if (request.method === 'DELETE') {
    applyClearedSessionCookies(headers, request)
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers })
  }
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Log in with POST.' }), { status: 405, headers })
  }
  if (!sameOriginRequest(request)) {
    return new Response(JSON.stringify({ ok: false, error: 'Log in before scanning a document.' }), { status: 403, headers })
  }
  try {
    const body = sanitizeAuthBody(await request.json())
    const contact = String(body?.contact || '')
    const allowed = await assertAuthAllowed(request, contact)
    if (!allowed.ok) {
      return new Response(JSON.stringify({ ok: false, error: allowed.error }), { status: allowed.status, headers })
    }
    const accepted = await acceptLogin(body || {})
    if (!accepted.ok) {
      await recordAuthFailure(contact)
      return new Response(JSON.stringify({ ok: false, error: accepted.error }), { status: accepted.status, headers })
    }
    await recordAuthSuccess(accepted.contact)
    const session = issueSession(accepted.contact, request)
    headers.set('Set-Cookie', session.cookie)
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers })
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Log in before scanning a document.' }), { status: 400, headers })
  }
}
