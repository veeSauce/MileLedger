import { trustedClientIp } from './authRateLimit.mjs'

const DEDUPE_TTL_MS = 2 * 60 * 1000
const RATE_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT = 6
const GLOBAL_WINDOW_MS = 10 * 60 * 1000
const GLOBAL_LIMIT = 24

const results = new Map()
const inflight = new Map()
const hits = new Map()
let globalHits = []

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

export function clientKey(req) {
  return trustedClientIp(req)
}

export function readCached(hash) {
  const now = Date.now()
  prune(now)
  const entry = results.get(hash)
  if (!entry || entry.expires <= now) return null
  return entry.payload
}

export function writeCached(hash, payload) {
  results.set(hash, { payload, expires: Date.now() + DEDUPE_TTL_MS })
}

export function getInflight(hash) {
  return inflight.get(hash) || null
}

export function setInflight(hash, promise) {
  inflight.set(hash, promise)
  promise.finally(() => {
    if (inflight.get(hash) === promise) inflight.delete(hash)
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

export function resetScanGuards() {
  results.clear()
  inflight.clear()
  hits.clear()
  globalHits = []
}
