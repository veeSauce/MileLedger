import { accountHasPaid, accountUsedFreePass } from './access.mjs'
import { sql } from './db.mjs'
import { isDemoContact } from './session.mjs'

const ROLE_KEYS = ['company_driver', 'owner_driver', 'fleet_owner']

function toIso(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

function isActive(expiresAt, now) {
  if (!expiresAt) return false
  const stamp = new Date(expiresAt).getTime()
  return Number.isFinite(stamp) && stamp > now
}

function isExpired(expiresAt, now) {
  if (!expiresAt) return false
  const stamp = new Date(expiresAt).getTime()
  return Number.isFinite(stamp) && stamp <= now
}

function publicUser(row) {
  return {
    id: row.id || null,
    contact: row.contact,
    role: row.role || null,
    trialStartedAt: toIso(row.trial_started_at || row.paid_at),
    accessExpiresAt: toIso(row.access_expires_at),
    paidAt: toIso(row.paid_at),
    subscriptionType: row.subscription_type || null,
    accessSource: row.access_source || null,
  }
}

export async function loadAdminStats({ includeDemo = false, now = Date.now() } = {}) {
  const rows = await sql(
    `select id, contact, role, paid_at, access_expires_at, last_stripe_session_id, access_source,
            promo_redeemed, trial_used_at, trial_started_at, subscription_type
     from scan_accounts
     order by contact asc`,
  )
  const users = includeDemo ? rows : rows.filter((row) => !isDemoContact(row.contact))
  const roles = {
    company_driver: 0,
    owner_driver: 0,
    fleet_owner: 0,
    unknown: 0,
    total: users.length,
  }
  const activeTrials = []
  const activePaid = []
  const lapsedTrials = []

  for (const row of users) {
    if (ROLE_KEYS.includes(row.role)) roles[row.role] += 1
    else roles.unknown += 1

    const paid = accountHasPaid(row)
    const usedTrial = accountUsedFreePass(row)
    const active = isActive(row.access_expires_at, now)
    const expired = isExpired(row.access_expires_at, now)

    if (usedTrial && !paid && active) activeTrials.push(publicUser(row))
    if (paid && active) activePaid.push(publicUser(row))
    if (usedTrial && !paid && expired) lapsedTrials.push(publicUser(row))
  }

  return {
    includeDemo: Boolean(includeDemo),
    roles,
    activeTrials: { count: activeTrials.length, users: activeTrials },
    activePaid: { count: activePaid.length, users: activePaid },
    lapsedTrials: { count: lapsedTrials.length, users: lapsedTrials },
  }
}
