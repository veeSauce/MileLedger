import { apiFetch } from './http'
import { formatLocaleDate } from './format'

export interface AccessState {
  id: string | null
  contact: string
  hasActiveAccess: boolean
  paidAt: string | null
  accessExpiresAt: string | null
  accessSource?: string | null
  promoRedeemed?: boolean
  subscriptionType?: string | null
  trialStartedAt?: string | null
  trialUsedAt?: string | null
  role?: string | null
  demo?: boolean
}

async function readPayload(response: Response): Promise<Record<string, unknown>> {
  try {
    return (await response.json()) as Record<string, unknown>
  } catch {
    return {}
  }
}

export async function fetchAccess(init?: { signal?: AbortSignal }): Promise<AccessState | null> {
  try {
    const response = await apiFetch('/api/auth/me', { credentials: 'include', signal: init?.signal })
    if (!response.ok) return null
    const payload = await readPayload(response)
    return {
      id: typeof payload.id === 'string' ? payload.id : null,
      contact: String(payload.contact || ''),
      hasActiveAccess: Boolean(payload.hasActiveAccess),
      paidAt: typeof payload.paidAt === 'string' ? payload.paidAt : null,
      accessExpiresAt: typeof payload.accessExpiresAt === 'string' ? payload.accessExpiresAt : null,
      accessSource: typeof payload.accessSource === 'string' ? payload.accessSource : null,
      promoRedeemed: Boolean(payload.promoRedeemed),
      subscriptionType: typeof payload.subscriptionType === 'string' ? payload.subscriptionType : null,
      trialStartedAt: typeof payload.trialStartedAt === 'string' ? payload.trialStartedAt : null,
      trialUsedAt: typeof payload.trialUsedAt === 'string' ? payload.trialUsedAt : null,
      role: typeof payload.role === 'string' ? payload.role : null,
      demo: Boolean(payload.demo),
    }
  } catch {
    return null
  }
}

export async function startCheckout(): Promise<{ url?: string; error?: string }> {
  try {
    const response = await apiFetch('/api/billing/create-checkout-session', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    const payload = await readPayload(response)
    if (!response.ok || typeof payload.url !== 'string') {
      return { error: String(payload.error || 'Could not start Stripe checkout.') }
    }
    return { url: payload.url }
  } catch {
    return { error: 'Could not start Stripe checkout.' }
  }
}

export async function verifyCheckout(sessionId: string): Promise<AccessState & { ok: boolean; error?: string }> {
  try {
    const response = await apiFetch('/api/billing/verify-session', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    })
    const payload = await readPayload(response)
    return {
      ok: response.ok,
      error: response.ok ? undefined : String(payload.error || 'Could not verify that payment.'),
      id: typeof payload.id === 'string' ? payload.id : null,
      contact: String(payload.contact || ''),
      hasActiveAccess: Boolean(payload.hasActiveAccess),
      paidAt: typeof payload.paidAt === 'string' ? payload.paidAt : null,
      accessExpiresAt: typeof payload.accessExpiresAt === 'string' ? payload.accessExpiresAt : null,
      demo: Boolean(payload.demo),
    }
  } catch {
    return {
      ok: false,
      error: 'Could not verify that payment.',
      id: null,
      contact: '',
      hasActiveAccess: false,
      paidAt: null,
      accessExpiresAt: null,
    }
  }
}

export function formatAccessDate(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return ''
  return formatLocaleDate(date)
}
