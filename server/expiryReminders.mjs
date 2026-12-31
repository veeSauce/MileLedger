import { isEmailContact } from './contact.mjs'
import { sql } from './db.mjs'
import { envTrimmed } from './env.mjs'
import { isDemoContact } from './session.mjs'

const DAY_MS = 24 * 60 * 60 * 1000
const DEFAULT_FROM = 'ToraMile <onboarding@resend.dev>'

export function reminderAppUrl() {
  const configured = envTrimmed('TORAMILE_PUBLIC_ORIGIN', 'MILELEDGER_PUBLIC_ORIGIN').replace(/\/$/, '')
  if (configured) return configured
  const vercel = String(process.env.VERCEL_URL || '').trim().replace(/\/$/, '')
  if (vercel) return vercel.startsWith('http') ? vercel : `https://${vercel}`
  return 'https://mile-ledger-ashen.vercel.app'
}

export function readResendConfig() {
  return {
    apiKey: String(process.env.RESEND_API_KEY || '').trim(),
    from: envTrimmed('TORAMILE_FROM_EMAIL', 'MILELEDGER_FROM_EMAIL') || DEFAULT_FROM,
  }
}

function toIso(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

function sameInstant(left, right) {
  const a = toIso(left)
  const b = toIso(right)
  return Boolean(a && b && a === b)
}

export function classifyExpiryReminder(account, now = new Date()) {
  const expiresAt = account?.access_expires_at ? new Date(account.access_expires_at) : null
  if (!expiresAt || !Number.isFinite(expiresAt.getTime())) return null
  const remaining = expiresAt.getTime() - now.getTime()
  if (remaining <= DAY_MS && remaining > -DAY_MS) {
    if (sameInstant(account.expiry_reminder_0d_sent_for, expiresAt)) return null
    return '0d'
  }
  if (remaining > DAY_MS && remaining <= 10 * DAY_MS) {
    if (sameInstant(account.expiry_reminder_10d_sent_for, expiresAt)) return null
    return '10d'
  }
  return null
}

function emailCopy(kind, expiresAt) {
  const appUrl = reminderAppUrl()
  const when = expiresAt.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
  if (kind === '10d') {
    return {
      subject: 'Your ToraMile pass expires in 10 days',
      text: `Your ToraMile pass expires on ${when}. Renew now to keep uninterrupted access: ${appUrl}`,
      html: `<p>Your ToraMile pass expires on ${when}.</p><p>Renew now to keep uninterrupted access.</p><p><a href="${appUrl}">Open ToraMile and renew</a></p>`,
    }
  }
  return {
    subject: 'Your ToraMile pass expires today — renew to continue',
    text: `Your ToraMile pass expires today (${when}). Renew to continue using ToraMile: ${appUrl}`,
    html: `<p>Your ToraMile pass expires today (${when}).</p><p>Renew to continue using ToraMile.</p><p><a href="${appUrl}">Open ToraMile and renew</a></p>`,
  }
}

async function defaultSendEmail({ to, subject, text, html }) {
  const { apiKey, from } = readResendConfig()
  if (!apiKey) {
    console.log(JSON.stringify({ event: 'expiry_reminder_dry_run', to, subject }))
    return { ok: true, dryRun: true }
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to: [to], subject, text, html }),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    return { ok: false, error: detail || `Resend returned ${response.status}` }
  }
  return { ok: true, dryRun: false }
}

async function markSent(accountId, kind, expiresAt) {
  if (kind === '10d') {
    await sql('update scan_accounts set expiry_reminder_10d_sent_for = $1 where id = $2', [toIso(expiresAt), accountId])
    return
  }
  await sql('update scan_accounts set expiry_reminder_0d_sent_for = $1 where id = $2', [toIso(expiresAt), accountId])
}

export async function sendExpiryReminders({ now = new Date(), sendEmail = defaultSendEmail } = {}) {
  const rows = await sql(
    `select id, contact, access_expires_at, expiry_reminder_10d_sent_for, expiry_reminder_0d_sent_for
     from scan_accounts
     where access_expires_at is not null`,
  )
  const summary = {
    ok: true,
    dryRun: !readResendConfig().apiKey,
    checked: 0,
    sent10d: 0,
    sent0d: 0,
    skipped: 0,
    failed: 0,
    results: [],
  }

  for (const row of rows) {
    if (isDemoContact(row.contact) || !isEmailContact(row.contact)) {
      summary.skipped += 1
      continue
    }
    summary.checked += 1
    const kind = classifyExpiryReminder(row, now)
    if (!kind) {
      summary.skipped += 1
      continue
    }
    const expiresAt = new Date(row.access_expires_at)
    const copy = emailCopy(kind, expiresAt)
    const sent = await sendEmail({ to: row.contact, ...copy, kind })
    if (!sent?.ok) {
      summary.failed += 1
      summary.results.push({ contact: row.contact, kind, status: 'failed', error: sent?.error || 'send failed' })
      continue
    }
    if (!sent.dryRun) await markSent(row.id, kind, expiresAt)
    if (kind === '10d') summary.sent10d += 1
    else summary.sent0d += 1
    summary.results.push({
      contact: row.contact,
      kind,
      status: sent.dryRun ? 'dry-run' : 'sent',
    })
  }

  return summary
}
