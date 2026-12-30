import {
  adminCredentialsConfigured,
  assertAdminLoginAllowed,
  clearAdminSessionCookie,
  issueAdminSession,
  recordAdminLoginFailure,
  recordAdminLoginSuccess,
  requireAdmin,
  verifyAdminCredentials,
} from './adminAuth.mjs'
import { loadAdminStats } from './adminStats.mjs'
import { sendExpiryReminders } from './expiryReminders.mjs'
import { readJson, sendJson } from './httpJson.mjs'
import { sanitizeAdminLoginBody } from './security/sanitize.mjs'
import { sameOriginRequest } from './session.mjs'

function queryFlag(req, name) {
  try {
    return new URL(req.url || '/', 'http://127.0.0.1').searchParams.get(name)
  } catch {
    return ''
  }
}

function sendCaught(res, error, fallback) {
  sendJson(res, error?.status || 400, {
    ok: false,
    error: error?.status === 413 ? 'Request is too large.' : error?.publicMessage || fallback,
  })
}

export async function handleAdminLoginRequest(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Log in to admin with POST.' })
    return
  }
  if (!sameOriginRequest(req)) {
    sendJson(res, 403, { ok: false, error: 'Open MileLedger to sign in as admin.' })
    return
  }
  if (!adminCredentialsConfigured()) {
    sendJson(res, 503, { ok: false, error: 'Admin login not configured' })
    return
  }
  try {
    const body = sanitizeAdminLoginBody(await readJson(req, 2048))
    const username = String(body?.username || '')
    const allowed = await assertAdminLoginAllowed(req, username)
    res.rateLimit = allowed
    if (!allowed.ok) {
      sendJson(res, allowed.status, { ok: false, error: allowed.error })
      return
    }
    const verified = verifyAdminCredentials(username, body?.password)
    if (!verified.ok) {
      await recordAdminLoginFailure(username)
      sendJson(res, verified.status, { ok: false, error: verified.error })
      return
    }
    await recordAdminLoginSuccess(verified.username)
    const session = issueAdminSession(verified.username, req)
    sendJson(res, 200, { ok: true, username: verified.username }, session.cookie)
  } catch (error) {
    sendCaught(res, error, 'Could not sign in as admin.')
  }
}

export async function handleAdminLogoutRequest(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Log out of admin with POST.' })
    return
  }
  if (!sameOriginRequest(req)) {
    sendJson(res, 403, { ok: false, error: 'Open MileLedger to sign out of admin.' })
    return
  }
  sendJson(res, 200, { ok: true }, clearAdminSessionCookie(req))
}

export async function handleAdminStatsRequest(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Read admin stats with GET.' })
    return
  }
  const admin = requireAdmin(req)
  if (!admin.ok) {
    sendJson(res, admin.status, { ok: false, error: admin.error })
    return
  }
  try {
    const includeDemo = queryFlag(req, 'includeDemo') === '1'
    const stats = await loadAdminStats({ includeDemo })
    sendJson(res, 200, { ok: true, ...stats })
  } catch {
    sendJson(res, 500, { ok: false, error: 'Could not load admin stats.' })
  }
}

export async function handleAdminReminderRequest(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Run expiry reminders with POST.' })
    return
  }
  if (!sameOriginRequest(req)) {
    sendJson(res, 403, { ok: false, error: 'Open MileLedger to run reminders.' })
    return
  }
  const admin = requireAdmin(req)
  if (!admin.ok) {
    sendJson(res, admin.status, { ok: false, error: admin.error })
    return
  }
  try {
    await readJson(req, 2048)
    const summary = await sendExpiryReminders()
    sendJson(res, 200, summary)
  } catch (error) {
    sendCaught(res, error, 'Could not run expiry reminders.')
  }
}
