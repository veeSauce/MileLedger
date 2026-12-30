import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cookieSecureSuffix } from './cookies.mjs'
import { requestPublicOrigin, googleStartUrl } from './oauth.mjs'
import { postgresConnectionConfig, postgresPoolConfig } from './pgConfig.mjs'
import { issueSession } from './session.mjs'

const vercelOrigin = requestPublicOrigin({
  headers: {
    host: 'mileledger.vercel.app',
    'x-forwarded-host': 'mileledger.vercel.app',
    'x-forwarded-proto': 'https',
  },
})
assert.equal(vercelOrigin, 'https://mileledger.vercel.app')
assert.equal(
  `${vercelOrigin}/api/auth/google/callback`,
  'https://mileledger.vercel.app/api/auth/google/callback',
)

const previewOrigin = requestPublicOrigin({
  headers: {
    host: 'internal.vercel.app',
    'x-forwarded-host': 'mileledger-git-preview.vercel.app, internal.vercel.app',
    'x-forwarded-proto': 'https,http',
  },
})
assert.equal(previewOrigin, 'https://mileledger-git-preview.vercel.app')

const localOrigin = requestPublicOrigin({
  headers: { host: '127.0.0.1:43123' },
})
assert.equal(localOrigin, 'http://127.0.0.1:43123')

process.env.MILELEDGER_GOOGLE_CLIENT_ID = 'google-client'
const startUrl = googleStartUrl({ origin: vercelOrigin, state: 'nonce' })
assert.match(startUrl, /redirect_uri=https%3A%2F%2Fmileledger.vercel.app%2Fapi%2Fauth%2Fgoogle%2Fcallback/)

const neon = postgresConnectionConfig(
  'postgresql://user:pass@ep-example-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require',
)
assert.deepEqual(neon.ssl, { rejectUnauthorized: true })
assert.equal(postgresPoolConfig('postgresql://localhost/mileledger').max, 5)

const previousVercel = process.env.VERCEL
process.env.VERCEL = '1'
assert.equal(cookieSecureSuffix(), '; Secure')
assert.match(issueSession('driver@mileledger.demo').cookie, /; Secure$/)
assert.equal(postgresPoolConfig(neon.connectionString).max, 1)
if (previousVercel) process.env.VERCEL = previousVercel
else delete process.env.VERCEL

const migrate = spawnSync(process.execPath, ['scripts/migrate.mjs'], {
  encoding: 'utf8',
  env: { ...process.env, DATABASE_URL: '' },
})
assert.equal(migrate.status, 0)
assert.match(migrate.stdout, /migrate: nothing to do/)

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const apiEntries = readdirSync(join(root, 'api'))
assert.deepEqual(apiEntries, ['index.js'])
const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'))
assert.equal(vercel.rewrites[0].source, '/api/(.*)')
assert.match(String(vercel.rewrites[0].destination), /^\/api\/index/)
assert.equal(vercel.rewrites[1].destination, '/index.html')
assert.equal(vercel.functions['api/index.js'].includeFiles, 'migrations/**')
assert.equal(vercel.crons[0].path, '/api/cron/expiry-reminders')
assert.equal(vercel.crons[0].schedule, '0 14 * * *')
assert.equal(vercel.headers[0].headers.some((header) => header.key === 'Content-Security-Policy'), true)
assert.equal(vercel.headers[0].headers.some((header) => header.key === 'X-Content-Type-Options'), true)

console.log(JSON.stringify({ ok: true, origin: vercelOrigin }))
