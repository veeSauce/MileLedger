import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { handleAuthRequest } from './authRequest.mjs'
import { resetAuthRateLimits, trustedClientIp } from './authRateLimit.mjs'
import { closeDb, sql } from './db.mjs'
import { handlePromoRedeemRequest } from './promoRequest.mjs'
import { handleSessionRequest } from './sessionRequest.mjs'

function listen() {
  const server = createServer((req, res) => {
    const path = req.url?.split('?')[0]
    if (path === '/api/auth/login') {
      void handleAuthRequest(req, res, false)
      return
    }
    if (path === '/api/auth/signup') {
      void handleAuthRequest(req, res, true)
      return
    }
    if (path === '/api/session') {
      void handleSessionRequest(req, res)
      return
    }
    if (path === '/api/promo/redeem') {
      void handlePromoRedeemRequest(req, res)
      return
    }
    res.statusCode = 404
    res.end()
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` })
    })
  })
}

async function post(url, path, body, headers = {}) {
  const response = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => ({}))
  return { status: response.status, payload }
}

assert.equal(
  trustedClientIp({
    headers: { 'x-forwarded-for': '203.0.113.9, 198.51.100.7' },
    socket: { remoteAddress: '127.0.0.1' },
  }),
  '127.0.0.1',
)

const previousAppId = process.env.CURSOR_APP_ID
process.env.CURSOR_APP_ID = 'published-app'
assert.equal(
  trustedClientIp({
    headers: { 'x-forwarded-for': '203.0.113.9, 198.51.100.7' },
    socket: { remoteAddress: '10.0.0.8' },
  }),
  '198.51.100.7',
)
if (previousAppId) process.env.CURSOR_APP_ID = previousAppId
else delete process.env.CURSOR_APP_ID

await resetAuthRateLimits()
const stamp = Date.now()
const missingContact = `missing-${stamp}@example.com`
const knownContact = `known-${stamp}@example.com`
const promoContact = `promo-limit-${stamp}@example.com`

const signup = await (async () => {
  const { server, url } = await listen()
  try {
    const created = await post(url, '/api/auth/signup', {
      contact: knownContact,
      password: 'secret',
      role: 'owner_driver',
    })
    assert.equal(created.status, 200)

    const missing = await post(url, '/api/auth/login', { contact: missingContact, password: 'secret' })
    assert.equal(missing.status, 401)
    assert.equal(missing.payload.error, 'No username found')

    const wrong = await post(url, '/api/auth/login', { contact: knownContact, password: 'nope' })
    assert.equal(wrong.status, 401)
    assert.equal(wrong.payload.error, 'Incorrect credentials')

    await resetAuthRateLimits()
    for (let i = 0; i < 5; i += 1) {
      const failed = await post(
        url,
        '/api/auth/login',
        { contact: knownContact, password: 'nope' },
        { 'X-Forwarded-For': `203.0.113.${i + 1}` },
      )
      assert.equal(failed.status, 401)
      assert.equal(failed.payload.error, 'Incorrect credentials')
    }
    const locked = await post(
      url,
      '/api/auth/login',
      { contact: knownContact, password: 'secret' },
      { 'X-Forwarded-For': '198.51.100.20' },
    )
    assert.equal(locked.status, 429)

    await resetAuthRateLimits()
    for (let i = 0; i < 20; i += 1) {
      const attempt = await post(
        url,
        '/api/auth/login',
        { contact: `spray-${stamp}-${i}@example.com`, password: 'secret' },
        { 'X-Forwarded-For': `198.51.100.${i + 1}` },
      )
      assert.equal(attempt.status, 401)
      assert.equal(attempt.payload.error, 'No username found')
    }
    const ipLocked = await post(
      url,
      '/api/auth/login',
      { contact: `spray-${stamp}-final@example.com`, password: 'secret' },
      { 'X-Forwarded-For': '192.0.2.55' },
    )
    assert.equal(ipLocked.status, 429)

    await resetAuthRateLimits()
    for (let i = 0; i < 5; i += 1) {
      const redeem = await post(url, '/api/promo/redeem', {
        code: 'NOPE',
        contact: promoContact,
        password: 'secret',
        role: 'company_driver',
      })
      assert.equal(redeem.status, 404)
    }
    const promoLocked = await post(url, '/api/promo/redeem', {
      code: 'FREE30',
      contact: promoContact,
      password: 'secret',
      role: 'company_driver',
    })
    assert.equal(promoLocked.status, 429)

    return true
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})()

assert.equal(signup, true)
await sql('delete from scan_accounts where contact = $1 or contact = $2 or contact = $3', [
  knownContact,
  missingContact,
  promoContact,
])
await resetAuthRateLimits()
await closeDb()
console.log(JSON.stringify({ ok: true, locked: true }))
