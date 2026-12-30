const FRED_CSV = (id) => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`
const HAULERS_URL = 'https://haulersunited.org/blog/diesel-prices'
const EIA_WEEKLY = (series) =>
  `https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?f=w&n=PET&s=${series}`
const CACHE_TTL_MS = 8 * 60 * 60 * 1000
const FALLBACK_PRICE = 3.79
const FETCH_TIMEOUT_MS = 12000
const RECENT_DAYS = 7

const MONTHS = {
  Jan: '01',
  Feb: '02',
  Mar: '03',
  Apr: '04',
  May: '05',
  Jun: '06',
  Jul: '07',
  Aug: '08',
  Sep: '09',
  Oct: '10',
  Nov: '11',
  Dec: '12',
}

const STATE_REGION = {
  CT: '1A',
  ME: '1A',
  MA: '1A',
  NH: '1A',
  RI: '1A',
  VT: '1A',
  DE: '1B',
  DC: '1B',
  MD: '1B',
  NJ: '1B',
  NY: '1B',
  PA: '1B',
  FL: '1C',
  GA: '1C',
  NC: '1C',
  SC: '1C',
  VA: '1C',
  WV: '1C',
  IL: '2',
  IN: '2',
  IA: '2',
  KS: '2',
  KY: '2',
  MI: '2',
  MN: '2',
  MO: '2',
  NE: '2',
  ND: '2',
  SD: '2',
  OH: '2',
  OK: '2',
  TN: '2',
  WI: '2',
  AL: '3',
  AR: '3',
  LA: '3',
  MS: '3',
  NM: '3',
  TX: '3',
  CO: '4',
  ID: '4',
  MT: '4',
  UT: '4',
  WY: '4',
  AK: '5',
  AZ: '5',
  HI: '5',
  NV: '5',
  OR: '5',
  WA: '5',
  CA: 'CA',
}

const REGION_SOURCES = {
  '1A': [
    { kind: 'eia', id: 'EMD_EPD2D_PTE_R1X_DPG', label: 'EIA New England' },
    { kind: 'fred', id: 'GASDESECW', label: 'EIA East Coast' },
  ],
  '1B': [
    { kind: 'eia', id: 'EMD_EPD2D_PTE_R1Y_DPG', label: 'EIA Central Atlantic' },
    { kind: 'fred', id: 'GASDESECW', label: 'EIA East Coast' },
  ],
  '1C': [
    { kind: 'eia', id: 'EMD_EPD2D_PTE_R1Z_DPG', label: 'EIA Lower Atlantic' },
    { kind: 'fred', id: 'GASDESECW', label: 'EIA East Coast' },
  ],
  '2': [{ kind: 'fred', id: 'GASDESMWW', label: 'EIA Midwest' }],
  '3': [{ kind: 'fred', id: 'GASDESGCW', label: 'EIA Gulf Coast' }],
  '4': [{ kind: 'fred', id: 'GASDESRMW', label: 'EIA Rocky Mountain' }],
  '5': [{ kind: 'fred', id: 'GASDESWCW', label: 'EIA West Coast' }],
  CA: [
    { kind: 'eia', id: 'EMD_EPD2D_PTE_SCA_DPG', label: 'EIA California' },
    { kind: 'fred', id: 'GASDESWCW', label: 'EIA West Coast' },
  ],
}

/** @type {Map<string, { expires: number, value: unknown }>} */
const cache = new Map()
/** @type {Map<string, Promise<unknown>>} */
const inflight = new Map()

export function parseDieselCsv(csv) {
  const rows = []
  for (const line of String(csv).split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.toLowerCase().startsWith('observation_date') || trimmed.toLowerCase().startsWith('date')) {
      continue
    }
    const [date, rawPrice] = trimmed.split(',')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) continue
    const price = Number(rawPrice)
    if (!Number.isFinite(price) || price <= 0) continue
    rows.push({ date, price })
  }
  rows.sort((a, b) => a.date.localeCompare(b.date))
  return rows
}

export function dieselPriceForDate(rows, date) {
  if (!rows.length) return null
  let chosen = rows[0]
  for (const row of rows) {
    if (row.date <= date) chosen = row
    else break
  }
  if (date >= rows[rows.length - 1].date) chosen = rows[rows.length - 1]
  return chosen
}

export function parseStates(raw) {
  const seen = new Set()
  const states = []
  for (const part of String(raw || '').split(',')) {
    const code = part.trim().toUpperCase()
    if (!/^[A-Z]{2}$/.test(code) || seen.has(code)) continue
    seen.add(code)
    states.push(code)
  }
  return states
}

export function isRecentTripDate(date, today = utcToday()) {
  const trip = Date.parse(`${date}T12:00:00Z`)
  const now = Date.parse(`${today}T12:00:00Z`)
  if (!Number.isFinite(trip) || !Number.isFinite(now)) return false
  const ageDays = (now - trip) / 86400000
  return ageDays <= RECENT_DAYS
}

export function parseHaulersDiesel(html) {
  const prices = {}
  const pattern = /data-st="([A-Z]{2})"[^>]*data-p="\$([0-9]+(?:\.[0-9]+)?)"/g
  let match
  while ((match = pattern.exec(String(html)))) {
    const price = Number(match[2])
    if (Number.isFinite(price) && price > 0) prices[match[1]] = price
  }
  const title = String(html).match(/\$([0-9]+(?:\.[0-9]+)?)\s+Average\s+\(([^)]+)\)/i)
  const national = title ? Number(title[1]) : null
  const effectiveDate = title ? parseLooseDate(title[2]) : null
  return {
    prices,
    national: Number.isFinite(national) && national > 0 ? national : null,
    effectiveDate,
  }
}

export function parseEiaWeeklyHtml(html) {
  const text = String(html)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#160;/g, ' ')
    .replace(/\s+/g, ' ')
  const rows = []
  let year = null
  let rowMonth = null
  const token =
    /(\d{4})-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)|(\d{2})\/(\d{2})\s+([0-9]+\.[0-9]+)/g
  let match
  while ((match = token.exec(text))) {
    if (match[1]) {
      year = Number(match[1])
      rowMonth = MONTHS[match[2]]
      continue
    }
    if (!year || !rowMonth) continue
    let dateYear = year
    if (rowMonth === '12' && match[3] === '01') dateYear += 1
    if (rowMonth === '01' && match[3] === '12') dateYear -= 1
    const price = Number(match[5])
    if (!Number.isFinite(price) || price <= 0) continue
    rows.push({ date: `${dateYear}-${match[3]}-${match[4]}`, price })
  }
  rows.sort((a, b) => a.date.localeCompare(b.date))
  return rows
}

export function regionsForStates(states) {
  const regions = []
  const seen = new Set()
  for (const state of states) {
    const region = STATE_REGION[state]
    if (!region || seen.has(region)) continue
    seen.add(region)
    regions.push(region)
  }
  return regions
}

function utcToday() {
  return new Date().toISOString().slice(0, 10)
}

function parseLooseDate(value) {
  const text = String(value || '').replace(/\./g, '').trim()
  const match = text.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/)
  if (!match) return null
  const month = MONTHS[match[1].slice(0, 3)]
  if (!month) return null
  return `${match[3]}-${month}-${String(match[2]).padStart(2, '0')}`
}

function roundPrice(value) {
  return Math.round(value * 1000) / 1000
}

function average(values) {
  if (!values.length) return null
  return roundPrice(values.reduce((sum, value) => sum + value, 0) / values.length)
}

async function fetchText(url, accept) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      headers: {
        Accept: accept,
        'User-Agent': 'Mozilla/5.0 (compatible; MileLedger/1.0)',
      },
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`Diesel source returned ${response.status}`)
    const text = await response.text()
    if (/Access Denied/i.test(text) && text.length < 2000) throw new Error('Diesel source denied the request')
    return text
  } finally {
    clearTimeout(timer)
  }
}

async function cached(key, loader) {
  const hit = cache.get(key)
  if (hit && hit.expires > Date.now()) return hit.value
  if (inflight.has(key)) return inflight.get(key)
  const pending = loader()
    .then((value) => {
      cache.set(key, { value, expires: Date.now() + CACHE_TTL_MS })
      return value
    })
    .finally(() => {
      inflight.delete(key)
    })
  inflight.set(key, pending)
  return pending
}

async function loadFredRows(id) {
  return cached(`fred:${id}`, async () => {
    const rows = parseDieselCsv(await fetchText(FRED_CSV(id), 'text/csv,text/plain,*/*'))
    if (!rows.length) throw new Error(`No weekly prices for ${id}`)
    return rows
  })
}

async function loadEiaRows(series) {
  return cached(`eia:${series}`, async () => {
    const rows = parseEiaWeeklyHtml(await fetchText(EIA_WEEKLY(series), 'text/html,*/*'))
    if (!rows.length) throw new Error(`No weekly prices for ${series}`)
    return rows
  })
}

async function loadHaulers() {
  return cached('haulers', async () => {
    const parsed = parseHaulersDiesel(await fetchText(HAULERS_URL, 'text/html,*/*'))
    if (!parsed.national && Object.keys(parsed.prices).length < 40) {
      throw new Error('Daily diesel averages were incomplete')
    }
    return parsed
  })
}

async function weeklyMatch(source, date) {
  const rows = source.kind === 'eia' ? await loadEiaRows(source.id) : await loadFredRows(source.id)
  const match = dieselPriceForDate(rows, date)
  if (!match) throw new Error(`No price for ${source.id}`)
  return { price: match.price, weekDate: match.date, label: source.label }
}

async function regionalPrice(region, date) {
  const sources = REGION_SOURCES[region] || []
  let lastError = null
  for (const source of sources) {
    try {
      return await weeklyMatch(source, date)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError || new Error(`No regional price for ${region}`)
}

async function nationalWeekly(date) {
  const match = await weeklyMatch({ kind: 'fred', id: 'GASDESW', label: 'EIA U.S.' }, date)
  return {
    pricePerGallon: match.price,
    effectiveDate: match.weekDate,
    sourceLabel: `EIA U.S. · week of ${match.weekDate}`,
    fallback: false,
  }
}

async function dailyLookup(states) {
  const daily = await loadHaulers()
  if (states.length) {
    const picked = states.filter((state) => Number.isFinite(daily.prices[state]))
    const price = average(picked.map((state) => daily.prices[state]))
    if (price != null && picked.length) {
      return {
        pricePerGallon: price,
        effectiveDate: daily.effectiveDate,
        sourceLabel: `Daily state avg (${picked.join(', ')})`,
        fallback: false,
      }
    }
  }
  if (daily.national) {
    return {
      pricePerGallon: daily.national,
      effectiveDate: daily.effectiveDate,
      sourceLabel: 'Daily U.S. avg',
      fallback: false,
    }
  }
  throw new Error('Daily diesel average unavailable')
}

async function historicalLookup(states, date) {
  const regions = regionsForStates(states)
  if (!regions.length) return nationalWeekly(date)
  const matches = []
  for (const region of regions) {
    matches.push(await regionalPrice(region, date))
  }
  const price = average(matches.map((match) => match.price))
  if (price == null) throw new Error('Regional diesel average unavailable')
  const weeks = [...new Set(matches.map((match) => match.weekDate))].sort()
  const weekDate = weeks[0]
  const labels = [...new Set(matches.map((match) => match.label))]
  return {
    pricePerGallon: price,
    effectiveDate: weekDate,
    sourceLabel: `${labels.join(', ')} · week of ${weekDate}`,
    fallback: false,
  }
}

export async function lookupDieselPrice(date, states = []) {
  if (isRecentTripDate(date)) {
    try {
      return await dailyLookup(states)
    } catch {
      // Fall through to weekly regional or national history.
    }
  }
  try {
    return await historicalLookup(states, date)
  } catch {
    try {
      return await nationalWeekly(date)
    } catch {
      return {
        pricePerGallon: FALLBACK_PRICE,
        effectiveDate: null,
        sourceLabel: 'EIA price unavailable',
        fallback: true,
      }
    }
  }
}

function send(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(payload))
}

async function dieselPricePayload(method, requestUrl) {
  if (method !== 'GET') {
    return { status: 405, payload: { ok: false, error: 'Use GET to look up the diesel price.' } }
  }

  const url = new URL(requestUrl || '/', 'http://127.0.0.1')
  const date = String(url.searchParams.get('date') || '')
  if (date.includes('\0') || /[<>]/.test(date) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { status: 400, payload: { ok: false, error: 'Pass date as YYYY-MM-DD.' } }
  }

  const rawStates = String(url.searchParams.get('states') || '')
  if (rawStates.includes('\0') || /[<>]|javascript:|on\w+=/i.test(rawStates) || rawStates.length > 200) {
    return { status: 400, payload: { ok: false, error: 'Pass states as a comma-separated list of US state codes.' } }
  }
  const states = parseStates(rawStates)
  const result = await lookupDieselPrice(date, states)
  return {
    status: 200,
    payload: {
      ok: true,
      date,
      states,
      pricePerGallon: result.pricePerGallon,
      price: result.pricePerGallon,
      effectiveDate: result.effectiveDate,
      weekDate: result.effectiveDate,
      sourceLabel: result.sourceLabel,
      source: result.fallback ? 'fallback' : 'diesel',
      fallback: result.fallback,
    },
  }
}

export async function handleDieselPriceRequest(req, res) {
  const { status, payload } = await dieselPricePayload(req.method, req.url || '/')
  send(res, status, payload)
}

export async function dieselPriceResponse(request) {
  const { status, payload } = await dieselPricePayload(request.method, request.url)
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}
