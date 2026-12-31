import { trustedClientIp } from './authRateLimit.mjs'
import { sql } from './db.mjs'

export const SUCCESS_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const ERROR_TTL_MS = 10 * 60 * 1000
const RATE_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT = 6
const GLOBAL_WINDOW_MS = 10 * 60 * 1000
const GLOBAL_LIMIT = 24

const results = new Map()
const inflight = new Map()
const hits = new Map()
let globalHits = []

function cacheKey(fileHash, documentKind = '') {
  return `${fileHash}:${documentKind || ''}`
}

function prune(now) {
  for (const [key, entry] of results) {
    if (entry.expires <= now) results.delete(key)
  }
  for (const [key, stamps] of hits) {
    const kept = stamps.filter((stamp) => now - stamp < RATE_WINDOW_MS)
    if (kept.length) hits.set(key, kept)
    else hits.delete(key)
  }
  globalHits = globalHits.filter((stamp) => now - stamp < GLOBAL_WINDOW_MS)
}

function readMemory(fileHash, documentKind) {
  const now = Date.now()
  prune(now)
  const entry = results.get(cacheKey(fileHash, documentKind))
  if (!entry || entry.expires <= now) return null
  return entry.payload
}

function writeMemory(fileHash, documentKind, payload, ttlMs) {
  results.set(cacheKey(fileHash, documentKind), { payload, expires: Date.now() + ttlMs })
}

function parsePayload(value) {
  if (value == null) return null
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return null
    }
  }
  if (typeof value === 'object') return value
  return null
}

function logCacheFailure(event, error) {
  console.error(
    JSON.stringify({
      event,
      reason: String(error?.message || error || '').slice(0, 160),
    }),
  )
}

export function clientKey(req) {
  return trustedClientIp(req)
}

export async function readCached(fileHash, documentKind = '') {
  try {
    const rows = await sql(
      `select payload_json
       from scan_cache
       where file_hash = $1 and document_kind = $2 and expires_at > now()`,
      [fileHash, documentKind || ''],
    )
    const payload = parsePayload(rows[0]?.payload_json)
    if (payload) {
      writeMemory(fileHash, documentKind, payload, SUCCESS_TTL_MS)
      return payload
    }
  } catch (error) {
    logCacheFailure('scan_cache_read_failed', error)
  }
  return readMemory(fileHash, documentKind)
}

export async function writeCached(fileHash, payload, { documentKind = '', ttlMs = SUCCESS_TTL_MS } = {}) {
  writeMemory(fileHash, documentKind, payload, ttlMs)
  try {
    await sql(
      `insert into scan_cache (file_hash, document_kind, payload_json, created_at, expires_at)
       values ($1, $2, $3::jsonb, now(), now() + ($4::bigint * interval '1 millisecond'))
       on conflict (file_hash, document_kind) do update set
         payload_json = excluded.payload_json,
         created_at = now(),
         expires_at = excluded.expires_at`,
      [fileHash, documentKind || '', JSON.stringify(payload), ttlMs],
    )
    await sql('delete from scan_cache where expires_at <= now()')
  } catch (error) {
    logCacheFailure('scan_cache_write_failed', error)
  }
}

export function getInflight(fileHash, documentKind = '') {
  return inflight.get(cacheKey(fileHash, documentKind)) || null
}

export function setInflight(fileHash, promise, documentKind = '') {
  const key = cacheKey(fileHash, documentKind)
  inflight.set(key, promise)
  promise.finally(() => {
    if (inflight.get(key) === promise) inflight.delete(key)
  })
}

export function takeRateSlot(key) {
  const now = Date.now()
  prune(now)
  const stamps = hits.get(key) || []
  if (stamps.length >= RATE_LIMIT || globalHits.length >= GLOBAL_LIMIT) {
    return false
  }
  stamps.push(now)
  hits.set(key, stamps)
  globalHits.push(now)
  return true
}

export function resetMemoryScanCache() {
  results.clear()
  inflight.clear()
}

export async function resetScanGuards() {
  resetMemoryScanCache()
  hits.clear()
  globalHits = []
  try {
    await sql('delete from scan_cache')
  } catch (error) {
    logCacheFailure('scan_cache_reset_failed', error)
  }
}
