import { canonicalDemoContact } from './contact'
import { apiFetch } from './http'

const DEMO_CONTACTS = new Set([
  'driver@mileledger.demo',
  'owner@mileledger.demo',
  'fleet@mileledger.demo',
])

export interface ScanSessionResult {
  ok: boolean
  status: number
  error: string
  hasActiveAccess?: boolean
  paidAt?: string | null
  accessExpiresAt?: string | null
  id?: string | null
  role?: string | null
}

export async function openScanSession(input: {
  contact: string
  password?: string
  demo?: boolean
  signup?: boolean
  role?: string
}): Promise<ScanSessionResult> {
  const demo =
    Boolean(input.demo) || DEMO_CONTACTS.has(canonicalDemoContact(input.contact))
  const path = demo ? '/api/session' : input.signup ? '/api/auth/signup' : '/api/auth/login'
  try {
    const response = await apiFetch(path, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        demo
          ? { contact: input.contact, password: input.password || '', demo: true }
          : { contact: input.contact, password: input.password || '', role: input.role },
      ),
    })
    let error = ''
    let payload: {
      error?: string
      hasActiveAccess?: boolean
      paidAt?: string | null
      accessExpiresAt?: string | null
      id?: string | null
      role?: string | null
    } = {}
    try {
      payload = (await response.json()) as typeof payload
      error = payload.error || ''
    } catch {
      error = ''
    }
    return {
      ok: response.ok,
      status: response.status,
      error: error || (response.ok ? '' : 'Could not complete that request.'),
      hasActiveAccess: payload.hasActiveAccess,
      paidAt: payload.paidAt ?? null,
      accessExpiresAt: payload.accessExpiresAt ?? null,
      id: payload.id ?? null,
      role: payload.role ?? null,
    }
  } catch {
    return { ok: false, status: 0, error: 'Could not reach ToraMile. Try again.' }
  }
}

export async function closeScanSession(): Promise<void> {
  try {
    await apiFetch('/api/session', { method: 'DELETE', credentials: 'include' })
  } catch {
    // The local logout still clears the browser session.
  }
}
