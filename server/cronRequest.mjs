import { createHash, timingSafeEqual } from 'node:crypto'
import { sendExpiryReminders } from './expiryReminders.mjs'
import { sendJson } from './httpJson.mjs'

function headerValue(req, name) {
  const headers = req?.headers
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  return headers[name] || headers[name.toLowerCase()] || ''
}

function secretsEqual(left, right) {
  const a = createHash('sha256').update(String(left ?? ''), 'utf8').digest()
  const b = createHash('sha256').update(String(right ?? ''), 'utf8').digest()
  return timingSafeEqual(a, b)
}

export function authorizeCron(req) {
  const secret = String(process.env.CRON_SECRET || '').trim()
  if (!secret) return { ok: false, status: 401, error: 'Cron secret is not configured.' }
  const header = String(headerValue(req, 'authorization') || '')
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''
  if (!token || !secretsEqual(token, secret)) {
    return { ok: false, status: 401, error: 'Cron authorization failed.' }
  }
  return { ok: true }
}

export async function handleCronExpiryRemindersRequest(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Run expiry reminders with GET.' })
    return
  }
  const allowed = authorizeCron(req)
  if (!allowed.ok) {
    sendJson(res, allowed.status, { ok: false, error: allowed.error })
    return
  }
  try {
    const summary = await sendExpiryReminders()
    sendJson(res, 200, summary)
  } catch {
    sendJson(res, 500, { ok: false, error: 'Could not run expiry reminders.' })
  }
}
