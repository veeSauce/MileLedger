import type { Role } from '../types'
import { apiFetch } from './http'

export const OAUTH_UNCONFIGURED_NOTICE =
  "Google Sign-In isn't configured yet — please use Phone/Email or a Promo QR code."

export function promoCodeFromSearch(search = window.location.search): string {
  return new URLSearchParams(search).get('promo')?.trim() || ''
}

export function promoCodeFromText(value: string): string {
  const raw = value.trim()
  if (!raw) return ''
  try {
    const url = new URL(raw)
    const fromQuery = url.searchParams.get('promo')
    if (fromQuery) return fromQuery.trim().toUpperCase()
  } catch {
    // Raw promo codes are not URLs.
  }
  const match = raw.match(/[?&]promo=([A-Za-z0-9]+)/i)
  if (match) return match[1].toUpperCase()
  return raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
}

export function samplePromoUrl(code = 'FREE30'): string {
  const url = new URL('/login', window.location.origin)
  url.searchParams.set('promo', code)
  return url.toString()
}

async function readPayload(response: Response): Promise<Record<string, unknown>> {
  try {
    return (await response.json()) as Record<string, unknown>
  } catch {
    return {}
  }
}

export function oauthStartUrl(promo = promoCodeFromSearch()): string {
  const url = new URL('/api/auth/google/start', window.location.origin)
  if (promo) url.searchParams.set('promo', promo)
  return url.toString()
}

export async function fetchOauthPending(): Promise<{
  ok: boolean
  provider?: string
  email?: string
  promo?: string
  error?: string
}> {
  try {
    const response = await apiFetch('/api/auth/oauth/pending', { credentials: 'include' })
    const payload = await readPayload(response)
    if (!response.ok) return { ok: false, error: String(payload.error || 'Start Google sign-in again.') }
    return {
      ok: true,
      provider: String(payload.provider || ''),
      email: String(payload.email || ''),
      promo: String(payload.promo || ''),
    }
  } catch {
    return { ok: false, error: 'Could not continue that sign-in.' }
  }
}

export async function completeOauthRole(role: Role): Promise<{
  ok: boolean
  error?: string
  contact?: string
  role?: Role
}> {
  try {
    const response = await apiFetch('/api/auth/oauth/complete', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    })
    const payload = await readPayload(response)
    if (!response.ok) return { ok: false, error: String(payload.error || 'Could not finish that sign-in.') }
    return {
      ok: true,
      contact: String(payload.contact || ''),
      role: (payload.role as Role) || role,
    }
  } catch {
    return { ok: false, error: 'Could not finish that sign-in.' }
  }
}

export async function fetchOauthProviders(): Promise<{ google: boolean }> {
  try {
    const response = await apiFetch('/api/auth/providers', { credentials: 'include' })
    const payload = await readPayload(response)
    return { google: Boolean(payload.google) }
  } catch {
    return { google: false }
  }
}

export async function validatePromoCode(code: string): Promise<{ ok: boolean; code?: string; error?: string }> {
  try {
    const response = await apiFetch('/api/promo/validate', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    })
    const payload = await readPayload(response)
    if (!response.ok) return { ok: false, error: String(payload.error || 'That promo code is not valid.') }
    return { ok: true, code: String(payload.code || code) }
  } catch {
    return { ok: false, error: 'Could not check that promo code.' }
  }
}

export async function redeemPromoForSession(code: string): Promise<{
  ok: boolean
  error?: string
  hasActiveAccess?: boolean
  promoRedeemed?: boolean
}> {
  try {
    const response = await apiFetch('/api/promo/redeem', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    })
    const payload = await readPayload(response)
    if (!response.ok) return { ok: false, error: String(payload.error || 'Could not redeem that promo code.') }
    return {
      ok: true,
      hasActiveAccess: Boolean(payload.hasActiveAccess),
      promoRedeemed: Boolean(payload.promoRedeemed),
    }
  } catch {
    return { ok: false, error: 'Could not redeem that promo code.' }
  }
}

export async function redeemPromoAccount(input: {
  code: string
  contact: string
  password: string
  role: Role
}): Promise<{
  ok: boolean
  error?: string
  contact?: string
  role?: Role
  hasActiveAccess?: boolean
  paidAt?: string | null
  accessExpiresAt?: string | null
}> {
  try {
    const response = await apiFetch('/api/promo/redeem', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    const payload = await readPayload(response)
    if (!response.ok) return { ok: false, error: String(payload.error || 'Could not redeem that promo code.') }
    return {
      ok: true,
      contact: String(payload.contact || input.contact),
      role: (payload.role as Role) || input.role,
      hasActiveAccess: Boolean(payload.hasActiveAccess),
      paidAt: typeof payload.paidAt === 'string' ? payload.paidAt : null,
      accessExpiresAt: typeof payload.accessExpiresAt === 'string' ? payload.accessExpiresAt : null,
    }
  } catch {
    return { ok: false, error: 'Could not redeem that promo code.' }
  }
}
