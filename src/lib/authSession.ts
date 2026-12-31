import { apiFetch } from './http'
import { setSession } from './storage'

export const LOGIN_PATH = '/login'
export const LOGOUT_LATCH_KEY = 'mileledger.loggedOut'
const LOGOUT_TIMEOUT_MS = 2500

let authGeneration = 0
let restoreBlocked = false
const restoreControllers = new Set<AbortController>()

function readLatch(): boolean {
  try {
    return sessionStorage.getItem(LOGOUT_LATCH_KEY) === '1'
  } catch {
    return false
  }
}

function writeLatch(blocked: boolean): void {
  try {
    if (blocked) sessionStorage.setItem(LOGOUT_LATCH_KEY, '1')
    else sessionStorage.removeItem(LOGOUT_LATCH_KEY)
  } catch {
    // Ignore storage failures; in-memory restoreBlocked still holds for this page.
  }
}

export function currentAuthGeneration(): number {
  return authGeneration
}

export function resetAuthSessionForTests(): void {
  authGeneration = 0
  restoreBlocked = false
  for (const controller of restoreControllers) controller.abort()
  restoreControllers.clear()
  writeLatch(false)
}

export function sessionRestoreBlocked(): boolean {
  return restoreBlocked || readLatch()
}

export function beginSessionRestore(): { generation: number; signal: AbortSignal } {
  const controller = new AbortController()
  restoreControllers.add(controller)
  controller.signal.addEventListener('abort', () => {
    restoreControllers.delete(controller)
  })
  return { generation: authGeneration, signal: controller.signal }
}

export function sessionRestoreIsCurrent(generation: number): boolean {
  return generation === authGeneration && !sessionRestoreBlocked()
}

export function allowSessionRestore(): void {
  restoreBlocked = false
  writeLatch(false)
}

export function blockSessionRestore(): void {
  restoreBlocked = true
  authGeneration += 1
  for (const controller of restoreControllers) controller.abort()
  restoreControllers.clear()
  writeLatch(true)
}

export function routeToLoginPage(): void {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  if (path === '/truck_extra') return
  const next = `${LOGIN_PATH}`
  if (window.location.pathname === next && !window.location.search && !window.location.hash) {
    window.history.replaceState({}, '', next)
    return
  }
  window.history.pushState({}, '', next)
}

async function logoutFetch(path: string, method: 'POST' | 'DELETE'): Promise<boolean> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), LOGOUT_TIMEOUT_MS)
  try {
    const response = await apiFetch(path, {
      method,
      credentials: 'include',
      keepalive: true,
      signal: controller.signal,
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'POST' ? '{}' : undefined,
    })
    return response.ok
  } catch {
    return false
  } finally {
    window.clearTimeout(timer)
  }
}

export async function requestServerLogout(): Promise<void> {
  const cleared = await logoutFetch('/api/auth/logout', 'POST')
  if (cleared) return
  await logoutFetch('/api/session', 'DELETE')
}

export function completeClientLogout(): void {
  blockSessionRestore()
  setSession(null)
  routeToLoginPage()
}

export async function logoutAndRouteToLogin(): Promise<void> {
  completeClientLogout()
  try {
    await requestServerLogout()
  } finally {
    setSession(null)
  }
}
