import { assertAuthAllowed, recordAuthFailure, recordAuthSuccess } from './authRateLimit.mjs'
import {
  acceptLogin,
  clearSessionCookie,
  issueSession,
  sameOriginRequest,
} from './session.mjs'

async function readJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > 2048) throw Object.assign(new Error('Login request is too large.'), { status: 413 })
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

export async function handleSessionRequest(req, res) {
  if (req.method === 'DELETE') {
    send(res, 200, { ok: true }, clearSessionCookie())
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
    const body = await readJson(req)
    const contact = String(body?.contact || '')
    const allowed = await assertAuthAllowed(req, contact)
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
    const session = issueSession(accepted.contact)
    send(res, 200, { ok: true }, session.cookie)
  } catch {
    send(res, 400, { ok: false, error: 'Log in before scanning a document.' })
  }
}

export async function sessionResponse(request) {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  if (request.method === 'DELETE') {
    headers.set('Set-Cookie', clearSessionCookie())
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers })
  }
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Log in with POST.' }), { status: 405, headers })
  }
  if (!sameOriginRequest(request)) {
    return new Response(JSON.stringify({ ok: false, error: 'Log in before scanning a document.' }), { status: 403, headers })
  }
  try {
    const body = await request.json()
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
    const session = issueSession(accepted.contact)
    headers.set('Set-Cookie', session.cookie)
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers })
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Log in before scanning a document.' }), { status: 400, headers })
  }
}
