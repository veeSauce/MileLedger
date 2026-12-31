import { t } from '../i18n/translate'
import { apiFetch } from './http'
import { formatLocaleDate } from './format'

export interface AdminUserRow {
  id: string | null
  contact: string
  role: string | null
  trialStartedAt: string | null
  accessExpiresAt: string | null
  paidAt: string | null
  subscriptionType: string | null
  accessSource: string | null
}

export interface AdminStats {
  includeDemo: boolean
  roles: {
    company_driver: number
    owner_driver: number
    fleet_owner: number
    unknown: number
    total: number
  }
  activeTrials: { count: number; users: AdminUserRow[] }
  activePaid: { count: number; users: AdminUserRow[] }
  lapsedTrials: { count: number; users: AdminUserRow[] }
}

export interface ReminderSummary {
  ok: boolean
  dryRun?: boolean
  sent10d?: number
  sent0d?: number
  skipped?: number
  failed?: number
  error?: string
}

async function readPayload(response: Response): Promise<Record<string, unknown>> {
  try {
    return (await response.json()) as Record<string, unknown>
  } catch {
    return {}
  }
}

export async function adminLogin(username: string, password: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await apiFetch('/api/admin/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
    const payload = await readPayload(response)
    if (!response.ok) return { ok: false, error: String(payload.error || 'Could not sign in as admin.') }
    return { ok: true }
  } catch {
    return { ok: false, error: 'Could not sign in as admin.' }
  }
}

export async function adminLogout(): Promise<void> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 2500)
  try {
    await apiFetch('/api/admin/logout', {
      method: 'POST',
      credentials: 'include',
      keepalive: true,
      signal: controller.signal,
    })
  } catch {
    // The dashboard still returns to the login form.
  } finally {
    window.clearTimeout(timer)
  }
}

export async function fetchAdminStats(includeDemo = false): Promise<{ ok: boolean; stats?: AdminStats; error?: string; status: number }> {
  try {
    const response = await apiFetch(`/api/admin/stats${includeDemo ? '?includeDemo=1' : ''}`, {
      credentials: 'include',
    })
    const payload = await readPayload(response)
    if (!response.ok) {
      return { ok: false, status: response.status, error: String(payload.error || 'Admin login required.') }
    }
    return { ok: true, status: response.status, stats: payload as unknown as AdminStats }
  } catch {
    return { ok: false, status: 0, error: 'Could not load admin stats.' }
  }
}

export async function runExpiryReminders(): Promise<ReminderSummary> {
  try {
    const response = await apiFetch('/api/admin/send-expiry-reminders', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    const payload = await readPayload(response)
    if (!response.ok) return { ok: false, error: String(payload.error || 'Could not run expiry reminders.') }
    return {
      ok: true,
      dryRun: Boolean(payload.dryRun),
      sent10d: Number(payload.sent10d || 0),
      sent0d: Number(payload.sent0d || 0),
      skipped: Number(payload.skipped || 0),
      failed: Number(payload.failed || 0),
    }
  } catch {
    return { ok: false, error: 'Could not run expiry reminders.' }
  }
}

export function formatAdminDate(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return '—'
  return formatLocaleDate(date)
}

export function roleLabel(role: string | null): string {
  if (role === 'company_driver') return t('role.companyDriver')
  if (role === 'owner_driver') return t('role.ownerDriver')
  if (role === 'fleet_owner') return t('role.fleetOwnerOperator')
  return t('role.unassigned')
}
