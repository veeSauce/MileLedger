import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')

const localStore = new Map()
const sessionStore = new Map()

function memoryStorage(store) {
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null
    },
    setItem(key, value) {
      store.set(key, String(value))
    },
    removeItem(key) {
      store.delete(key)
    },
  }
}

globalThis.localStorage = memoryStorage(localStore)
globalThis.sessionStorage = memoryStorage(sessionStore)

const historyCalls = []
globalThis.window = {
  location: {
    pathname: '/',
    search: '',
    hash: '',
    href: 'http://127.0.0.1/',
  },
  history: {
    pushState(_state, _title, url) {
      historyCalls.push(['push', String(url)])
      window.location.pathname = String(url)
      window.location.search = ''
      window.location.hash = ''
    },
    replaceState(_state, _title, url) {
      historyCalls.push(['replace', String(url)])
      window.location.pathname = String(url)
      window.location.search = ''
      window.location.hash = ''
    },
  },
  setTimeout,
  clearTimeout,
}

let fetchImpl = async () =>
  new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
const fetchCalls = []
globalThis.fetch = async (input, init) => {
  fetchCalls.push({ url: String(input), method: init?.method || 'GET', keepalive: Boolean(init?.keepalive) })
  return fetchImpl(input, init)
}

const vite = await createServer({
  configFile: false,
  root,
  server: { middlewareMode: true },
  appType: 'custom',
})

const {
  LOGIN_PATH,
  allowSessionRestore,
  beginSessionRestore,
  completeClientLogout,
  logoutAndRouteToLogin,
  resetAuthSessionForTests,
  sessionRestoreBlocked,
  sessionRestoreIsCurrent,
} = await vite.ssrLoadModule('/src/lib/authSession.ts')
const { getSession, setSession } = await vite.ssrLoadModule('/src/lib/storage.ts')

function resetClient() {
  localStore.clear()
  sessionStore.clear()
  historyCalls.length = 0
  fetchCalls.length = 0
  window.location.pathname = '/'
  window.location.search = ''
  window.location.hash = ''
  resetAuthSessionForTests()
  allowSessionRestore()
  fetchImpl = async () =>
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
}

try {
  resetClient()
  setSession({ userId: 'user-1', role: 'owner_driver' })
  completeClientLogout()
  assert.equal(getSession(), null)
  assert.equal(window.location.pathname, LOGIN_PATH)
  assert.equal(sessionRestoreBlocked(), true)
  assert.deepEqual(historyCalls.at(-1), ['push', '/login'])

  resetClient()
  setSession({ userId: 'user-2', role: 'company_driver' })
  fetchImpl = async () => {
    throw new Error('network down')
  }
  await logoutAndRouteToLogin()
  assert.equal(getSession(), null)
  assert.equal(window.location.pathname, LOGIN_PATH)
  assert.equal(sessionRestoreBlocked(), true)
  assert.ok(fetchCalls.some((call) => call.url === '/api/auth/logout' && call.method === 'POST' && call.keepalive))

  resetClient()
  setSession({ userId: 'user-3', role: 'fleet_owner' })
  fetchImpl = (_input, init) =>
    new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const error = new Error('aborted')
        error.name = 'AbortError'
        reject(error)
      })
    })
  const started = Date.now()
  await logoutAndRouteToLogin()
  assert.equal(getSession(), null)
  assert.equal(window.location.pathname, LOGIN_PATH)
  assert.ok(Date.now() - started < 8000, 'logout must not hang when the server call times out')

  resetClient()
  const restore = beginSessionRestore()
  assert.equal(sessionRestoreIsCurrent(restore.generation), true)
  completeClientLogout()
  assert.equal(sessionRestoreIsCurrent(restore.generation), false)
  assert.equal(restore.signal.aborted, true)
  const staleMe = { contact: 'driver@example.com' }
  if (sessionRestoreIsCurrent(restore.generation) && staleMe.contact) {
    setSession({ userId: 'user-stale', role: 'owner_driver' })
  }
  assert.equal(getSession(), null, 'an in-flight /api/auth/me response must not restore the session after logout')

  resetClient()
  window.location.pathname = '/login'
  completeClientLogout()
  assert.equal(window.location.pathname, '/login')
} finally {
  await vite.close()
}

console.log(JSON.stringify({ ok: true, login: LOGIN_PATH }))
