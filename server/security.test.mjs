import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handleApiRequest } from './apiRouter.mjs'
import { resetAuthRateLimits, trustedClientIp } from './authRateLimit.mjs'
import { closeDb, sql } from './db.mjs'
import { sameOriginRequest } from './security/csrf.mjs'
import { CONTENT_SECURITY_POLICY, SECURITY_HEADERS } from './security/headers.mjs'
import { resetApiRateLimits } from './security/rateLimit.mjs'
import {
  containsXss,
  leafletPopupText,
  sanitizeLedger,
  sanitizePlainText,
} from './security/sanitize.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function listen() {
  const server = createServer((req, res) => {
    void handleApiRequest(req, res).then((handled) => {
      if (!handled) {
        res.statusCode = 404
        res.end()
      }
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` })
    })
  })
}

async function request(url, path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: {
      Origin: url,
      ...(body && typeof body === 'string' && !headers['Content-Type'] ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body,
  })
  const text = await response.text()
  let payload = {}
  try {
    payload = text ? JSON.parse(text) : {}
  } catch {
    payload = { raw: text }
  }
  return { status: response.status, payload, headers: response.headers }
}

assert.equal(containsXss('<script>alert(1)</script>'), true)
assert.equal(containsXss('javascript:alert(1)'), true)
assert.equal(containsXss('Chicago, IL'), false)
assert.throws(() => sanitizePlainText('<img src=x onerror=alert(1)>', { field: 'origin' }), /Invalid origin/)
assert.throws(() => sanitizePlainText('Dallas\0TX', { field: 'destination' }), /Invalid destination/)
assert.equal(sanitizePlainText('  Dallas, TX  ', { field: 'destination' }), 'Dallas, TX')
assert.equal(leafletPopupText('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;')
assert.equal(leafletPopupText('Chicago & Dallas'), 'Chicago &amp; Dallas')

assert.throws(
  () =>
    sanitizeLedger({
      trips: [{ id: 'trip_xss', origin: '<script>alert(1)</script>', destination: 'Dallas, TX' }],
    }),
  /Invalid origin/,
)
assert.throws(
  () =>
    sanitizeLedger({
      fleetDrivers: [{ id: 'drv1', name: 'Pat <img src=x onerror=alert(1)>' }],
    }),
  /Invalid driver name/,
)
const cleanedLedger = sanitizeLedger({
  trips: [{ id: 'trip_ok', origin: 'Chicago, IL', destination: 'Dallas, TX', totalMiles: 967, notes: 'On time' }],
  fleetDrivers: [{ id: 'drv1', name: 'Riley Chen' }],
})
assert.equal(cleanedLedger.trips[0].origin, 'Chicago, IL')
assert.equal(cleanedLedger.fleetDrivers[0].name, 'Riley Chen')
assert.equal(cleanedLedger.fleetDrivers[0].costSetupComplete, true)
const unfinishedDriverLedger = sanitizeLedger({
  fleetDrivers: [{ id: 'drv2', name: 'Nina Shah', costSetupComplete: false }],
})
assert.equal(unfinishedDriverLedger.fleetDrivers[0].costSetupComplete, false)

assert.equal(
  sameOriginRequest({
    method: 'POST',
    headers: { host: '127.0.0.1:43123', origin: 'https://evil.example' },
  }),
  false,
)
assert.equal(
  sameOriginRequest({
    method: 'POST',
    headers: { host: '127.0.0.1:43123', origin: 'http://127.0.0.1:43123' },
  }),
  true,
)

const previousVercel = process.env.VERCEL
process.env.VERCEL = '1'
assert.equal(
  trustedClientIp({
    headers: {
      'x-vercel-forwarded-for': '203.0.113.9, 198.51.100.7',
      'x-forwarded-for': '192.0.2.1, 198.51.100.8',
    },
    socket: { remoteAddress: '10.0.0.8' },
  }),
  '198.51.100.7',
)
if (previousVercel) process.env.VERCEL = previousVercel
else delete process.env.VERCEL

const serverFiles = [
  ...readdirSync(join(root, 'server')).filter((name) => name.endsWith('.mjs')).map((name) => join('server', name)),
  ...readdirSync(join(root, 'server/security'))
    .filter((name) => name.endsWith('.mjs'))
    .map((name) => join('server/security', name)),
]
for (const file of serverFiles) {
  const source = readFileSync(join(root, file), 'utf8')
  assert.equal(/sql\(\s*`[^`]*\$\{(?!ACCOUNT_COLUMNS|column)/.test(source), false, `${file} must not interpolate SQL`)
}

const apiFiles = readdirSync(join(root, 'api'))
assert.deepEqual(apiFiles, ['index.js'])

const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'))
const csp = vercel.headers[0].headers.find((header) => header.key === 'Content-Security-Policy')
assert.equal(csp.value, CONTENT_SECURITY_POLICY)
assert.equal(vercel.headers[0].headers.find((header) => header.key === 'X-Frame-Options').value, 'DENY')

await resetAuthRateLimits()
await resetApiRateLimits()

const { server, url } = await listen()
try {
  const providers = await request(url, '/api/auth/providers')
  assert.equal(providers.status, 200)
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    assert.equal(providers.headers.get(name), value, `${name} missing`)
  }

  const xssLogin = await request(url, '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ contact: '<script>alert(1)</script>@example.com', password: 'secret' }),
  })
  assert.equal(xssLogin.status, 400)

  const oversized = await request(url, '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contact: 'driver@example.com', password: 'x'.repeat(4000) }),
  })
  assert.equal(oversized.status, 413)

  const csrf = await request(url, '/api/auth/login', {
    method: 'POST',
    headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
    body: JSON.stringify({ contact: 'driver@mileledger.demo', demo: true }),
  })
  assert.equal(csrf.status, 403)

  const stamp = Date.now()
  await resetAuthRateLimits()
  for (let i = 0; i < 20; i += 1) {
    const attempt = await request(url, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ contact: `limit-${stamp}-${i}@example.com`, password: 'secret' }),
    })
    assert.equal(attempt.status, 401)
  }
  const authLimited = await request(url, '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ contact: `limit-${stamp}-final@example.com`, password: 'secret' }),
  })
  assert.equal(authLimited.status, 429)
  assert.ok(Number(authLimited.headers.get('retry-after')) >= 1)
  assert.equal(authLimited.headers.get('x-ratelimit-remaining'), '0')

  await resetAuthRateLimits()
  await resetApiRateLimits()
  for (let i = 0; i < 10; i += 1) {
    const promo = await request(url, '/api/promo/validate', {
      method: 'POST',
      body: JSON.stringify({ code: 'NOPE' }),
    })
    assert.equal(promo.status, 404)
  }
  const promoLimited = await request(url, '/api/promo/validate', {
    method: 'POST',
    body: JSON.stringify({ code: 'FREE30' }),
  })
  assert.equal(promoLimited.status, 429)
  assert.ok(promoLimited.headers.get('retry-after'))

  await resetAuthRateLimits()
  const demo = await request(url, '/api/session', {
    method: 'POST',
    body: JSON.stringify({ contact: 'owner@mileledger.demo', demo: true }),
  })
  assert.equal(demo.status, 200)
  const cookie = String(demo.headers.get('set-cookie') || '').split(';')[0]
  await resetApiRateLimits()
  let scanLimited = null
  for (let i = 0; i < 9; i += 1) {
    const scan = await request(url, '/api/scan-document', {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'image/png',
        'X-File-Name': 'bol.png',
      },
      body: Buffer.from('not-an-image'),
    })
    if (scan.status === 429) {
      scanLimited = scan
      break
    }
  }
  assert.ok(scanLimited, 'scan endpoint should rate-limit repeated uploads')
  assert.equal(scanLimited.status, 429)
  assert.ok(scanLimited.headers.get('retry-after'))

  await resetApiRateLimits()
  let dieselLimited = null
  for (let i = 0; i < 121; i += 1) {
    const diesel = await request(url, '/api/diesel-price?date=2026-01-05&states=TX')
    if (diesel.status === 429) {
      dieselLimited = diesel
      break
    }
    assert.equal(diesel.status, 200)
  }
  assert.ok(dieselLimited, 'diesel price endpoint should rate-limit bursts')
  assert.equal(dieselLimited.status, 429)
  assert.ok(dieselLimited.headers.get('retry-after'))
  assert.ok(dieselLimited.headers.get('x-ratelimit-limit'))
} finally {
  await new Promise((resolve) => server.close(resolve))
}

await sql('delete from scan_accounts where contact like $1', [`limit-%@example.com`])
await resetAuthRateLimits()
await resetApiRateLimits()
await closeDb()
console.log(JSON.stringify({ ok: true, security: true }))
