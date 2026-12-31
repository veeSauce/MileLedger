const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
const XSS_PATTERNS = [
  /<\s*script/i,
  /<\/\s*script/i,
  /<\s*iframe/i,
  /<\s*object/i,
  /<\s*embed/i,
  /<\s*svg/i,
  /<\s*img/i,
  /<\s*link/i,
  /<\s*meta/i,
  /on\w+\s*=/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
  /<\s*\/?\s*[a-z][^>]*>/i,
]

export const FIELD_LIMITS = {
  contact: 120,
  password: 200,
  promo: 80,
  address: 240,
  name: 80,
  notes: 2000,
  id: 80,
  date: 32,
  code: 40,
  sessionId: 200,
  filename: 180,
  documentText: 12000,
  role: 32,
  generic: 240,
  cargo: 200,
}

export const NUMBER_BOUNDS = {
  miles: { min: 0, max: 20000 },
  mpg: { min: 0, max: 40 },
  money: { min: 0, max: 10_000_000 },
  percent: { min: 0, max: 100 },
  salaryPerMile: { min: 0, max: 50 },
  tripsPerMonth: { min: 0, max: 400 },
  days: { min: 0, max: 366 },
  lat: { min: -90, max: 90 },
  lon: { min: -180, max: 180 },
  confidence: { min: 0, max: 1 },
}

export const BODY_LIMITS = {
  auth: 2048,
  json: 8192,
  account: 1_000_000,
  scan: 10 * 1024 * 1024,
}

const MAX_TRIPS = 2000
const MAX_DRIVERS = 500
const MAX_ROUTE_POINTS = 4000
const MAX_COST_KEYS = 200

export function httpError(status, message) {
  return Object.assign(new Error(message), { status, publicMessage: message })
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function leafletPopupText(value) {
  return escapeHtml(sanitizePlainText(value, { max: FIELD_LIMITS.address, allowNewlines: false, rejectXss: false }))
}

export function containsXss(value) {
  const text = String(value ?? '')
  return XSS_PATTERNS.some((pattern) => pattern.test(text))
}

export function stripControlChars(value, { allowNewlines = false } = {}) {
  const text = String(value ?? '')
  if (allowNewlines) return text.replace(CONTROL_CHARS, '')
  return text.replace(CONTROL_CHARS, '').replace(/[\r\n\t]/g, ' ')
}

export function sanitizePlainText(
  value,
  { max = FIELD_LIMITS.generic, allowNewlines = false, rejectXss = true, field = 'value' } = {},
) {
  if (value == null) return ''
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    throw httpError(400, `Invalid ${field}.`)
  }
  const raw = String(value)
  if (raw.includes('\0') || CONTROL_CHARS.test(raw)) {
    throw httpError(400, `Invalid ${field}.`)
  }
  const cleaned = stripControlChars(raw, { allowNewlines }).trim()
  if (cleaned.length > max) {
    throw httpError(400, `${field} is too long.`)
  }
  if (rejectXss && containsXss(cleaned)) {
    throw httpError(400, `Invalid ${field}.`)
  }
  return cleaned
}

export function sanitizePassword(value) {
  const raw = String(value ?? '')
  if (raw.includes('\0') || CONTROL_CHARS.test(raw)) {
    throw httpError(400, 'Invalid password.')
  }
  if (raw.length > FIELD_LIMITS.password) {
    throw httpError(400, 'Password is too long.')
  }
  return raw
}

export function sanitizeContact(value) {
  return sanitizePlainText(value, { max: FIELD_LIMITS.contact, field: 'contact' })
}

export function sanitizeRole(value) {
  const role = sanitizePlainText(value, { max: FIELD_LIMITS.role, field: 'role' })
  if (!role) return ''
  if (role !== 'company_driver' && role !== 'owner_driver' && role !== 'fleet_owner') {
    throw httpError(400, 'Choose Driver, Owner-Driver, or Owner-Operator.')
  }
  return role
}

export function sanitizePromoCode(value) {
  return sanitizePlainText(value, { max: FIELD_LIMITS.promo, field: 'promo code' })
}

export function sanitizeSessionId(value) {
  const id = sanitizePlainText(value, { max: FIELD_LIMITS.sessionId, field: 'session' })
  if (id && !/^[A-Za-z0-9_-]+$/.test(id)) {
    throw httpError(400, 'Invalid session.')
  }
  return id
}

export function sanitizeFilename(value) {
  return sanitizePlainText(value, { max: FIELD_LIMITS.filename, field: 'file name' })
}

export function sanitizeDocumentText(value) {
  return sanitizePlainText(value, {
    max: FIELD_LIMITS.documentText,
    allowNewlines: true,
    field: 'document text',
  })
}

export function finiteNumber(value, { min, max, field = 'number', integer = false } = {}) {
  if (value == null || value === '') return null
  const amount = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isFinite(amount)) {
    throw httpError(400, `Invalid ${field}.`)
  }
  if (integer && !Number.isInteger(amount)) {
    throw httpError(400, `Invalid ${field}.`)
  }
  if (amount < min || amount > max) {
    throw httpError(400, `${field} is out of range.`)
  }
  return amount
}

export function optionalNumber(value, bounds, field) {
  if (value == null || value === '') return value === '' ? '' : value ?? null
  return finiteNumber(value, { ...bounds, field })
}

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null
}

function sanitizeCoord(value, field) {
  const source = asObject(value)
  if (!source) return null
  const lat = finiteNumber(source.lat, { ...NUMBER_BOUNDS.lat, field: `${field} latitude` })
  const lon = finiteNumber(source.lon, { ...NUMBER_BOUNDS.lon, field: `${field} longitude` })
  if (lat == null || lon == null) return null
  return { lat, lon }
}

function sanitizeRoute(value) {
  if (!Array.isArray(value)) return undefined
  if (value.length > MAX_ROUTE_POINTS) throw httpError(400, 'Route is too large.')
  return value.map((point, index) => sanitizeCoord(point, `route ${index}`)).filter(Boolean)
}

function sanitizeExpenses(value) {
  const source = asObject(value) || {}
  const expenses = {}
  const moneyFields = [
    'monthlyInsurance',
    'insurancePerTrip',
    'tolls',
    'fuelPrice',
    'dieselCost',
    'dispatchAmount',
    'monthlyEld',
    'eldFee',
    'equipmentCost',
    'usedTruckPrice',
    'usedTruckMonthly',
    'monthlyMaintenance',
    'maintenancePerTrip',
    'monthlyEquipment',
    'driverSalaryCost',
  ]
  for (const field of moneyFields) {
    if (source[field] == null || source[field] === '') continue
    expenses[field] = finiteNumber(source[field], { ...NUMBER_BOUNDS.money, field })
  }
  if (source.tripsPerMonth != null && source.tripsPerMonth !== '') {
    expenses.tripsPerMonth = finiteNumber(source.tripsPerMonth, { ...NUMBER_BOUNDS.tripsPerMonth, field: 'tripsPerMonth' })
  }
  if (source.tripDays != null && source.tripDays !== '') {
    expenses.tripDays = finiteNumber(source.tripDays, { ...NUMBER_BOUNDS.days, field: 'tripDays' })
  }
  if (source.avgMpg != null && source.avgMpg !== '') {
    expenses.avgMpg = finiteNumber(source.avgMpg, { ...NUMBER_BOUNDS.mpg, field: 'avgMpg' })
  }
  if (source.dispatchPercent != null && source.dispatchPercent !== '') {
    expenses.dispatchPercent = finiteNumber(source.dispatchPercent, { ...NUMBER_BOUNDS.percent, field: 'dispatchPercent' })
  }
  if (source.driverSalaryPerMile != null && source.driverSalaryPerMile !== '') {
    expenses.driverSalaryPerMile = finiteNumber(source.driverSalaryPerMile, {
      ...NUMBER_BOUNDS.salaryPerMile,
      field: 'driverSalaryPerMile',
    })
  }
  if (source.equipmentMode != null) {
    const mode = sanitizePlainText(source.equipmentMode, { max: 12, field: 'equipmentMode' })
    if (mode && mode !== 'skip' && mode !== 'new' && mode !== 'used') {
      throw httpError(400, 'Invalid equipmentMode.')
    }
    if (mode) expenses.equipmentMode = mode
  }
  return expenses
}

function sanitizeTrip(value) {
  const source = asObject(value)
  if (!source || !source.id) return null
  const trip = {
    id: sanitizePlainText(source.id, { max: FIELD_LIMITS.id, field: 'trip id' }),
    date: source.date == null ? '' : sanitizePlainText(source.date, { max: FIELD_LIMITS.date, field: 'date' }),
    origin: source.origin == null ? '' : sanitizePlainText(source.origin, { max: FIELD_LIMITS.address, field: 'origin' }),
    destination:
      source.destination == null
        ? ''
        : sanitizePlainText(source.destination, { max: FIELD_LIMITS.address, field: 'destination' }),
    truckUnit:
      source.truckUnit == null ? '' : sanitizePlainText(source.truckUnit, { max: FIELD_LIMITS.code, field: 'truck unit' }),
    driverName:
      source.driverName == null ? '' : sanitizePlainText(source.driverName, { max: FIELD_LIMITS.name, field: 'driver name' }),
    notes:
      source.notes == null
        ? ''
        : sanitizePlainText(source.notes, { max: FIELD_LIMITS.notes, allowNewlines: true, field: 'notes' }),
    source: source.source == null ? 'manual' : sanitizePlainText(source.source, { max: 16, field: 'source' }),
  }
  if (trip.source && trip.source !== 'sample' && trip.source !== 'manual' && trip.source !== 'bol') {
    throw httpError(400, 'Invalid trip source.')
  }
  if (source.driverId) trip.driverId = sanitizePlainText(source.driverId, { max: FIELD_LIMITS.id, field: 'driver id' })
  const mileFields = ['loadedMiles', 'deadheadMiles', 'totalMiles']
  for (const field of mileFields) {
    if (source[field] == null || source[field] === '') continue
    trip[field] = finiteNumber(source[field], { ...NUMBER_BOUNDS.miles, field })
  }
  const moneyFields = ['payRatePerMile', 'tripPay', 'grossTripPrice', 'netIncome']
  for (const field of moneyFields) {
    if (source[field] == null || source[field] === '') continue
    trip[field] = finiteNumber(source[field], {
      min: field === 'netIncome' ? -NUMBER_BOUNDS.money.max : NUMBER_BOUNDS.money.min,
      max: NUMBER_BOUNDS.money.max,
      field,
    })
  }
  if (source.expenses) trip.expenses = sanitizeExpenses(source.expenses)
  if (source.route) trip.route = sanitizeRoute(source.route)
  if (source.routeFrom) trip.routeFrom = sanitizeCoord(source.routeFrom, 'routeFrom')
  if (source.routeTo) trip.routeTo = sanitizeCoord(source.routeTo, 'routeTo')
  return trip
}

function sanitizeProfile(value) {
  const source = asObject(value)
  if (!source) return null
  const profile = {
    mcNumber: source.mcNumber == null ? '' : sanitizePlainText(source.mcNumber, { max: FIELD_LIMITS.code, field: 'MC number' }),
    dotNumber:
      source.dotNumber == null ? '' : sanitizePlainText(source.dotNumber, { max: FIELD_LIMITS.code, field: 'DOT number' }),
    insurance:
      source.insurance == null ? '' : sanitizePlainText(source.insurance, { max: FIELD_LIMITS.name, field: 'insurance' }),
    defaultTruckUnit:
      source.defaultTruckUnit == null
        ? ''
        : sanitizePlainText(source.defaultTruckUnit, { max: FIELD_LIMITS.code, field: 'truck unit' }),
    defaultDriverName:
      source.defaultDriverName == null
        ? ''
        : sanitizePlainText(source.defaultDriverName, { max: FIELD_LIMITS.name, field: 'driver name' }),
  }
  const moneyFields = [
    'payRatePerMile',
    'monthlyInsurance',
    'fuelPrice',
    'eldFee',
    'usedTruckPrice',
    'usedTruckMonthly',
  ]
  for (const field of moneyFields) {
    if (source[field] == null || source[field] === '') continue
    profile[field] = finiteNumber(source[field], { ...NUMBER_BOUNDS.money, field })
  }
  if (source.tripsPerMonth != null && source.tripsPerMonth !== '') {
    profile.tripsPerMonth = finiteNumber(source.tripsPerMonth, { ...NUMBER_BOUNDS.tripsPerMonth, field: 'tripsPerMonth' })
  }
  if (source.avgMpg != null && source.avgMpg !== '') {
    profile.avgMpg = finiteNumber(source.avgMpg, { ...NUMBER_BOUNDS.mpg, field: 'avgMpg' })
  }
  if (source.dispatchPercent != null && source.dispatchPercent !== '') {
    profile.dispatchPercent = finiteNumber(source.dispatchPercent, { ...NUMBER_BOUNDS.percent, field: 'dispatchPercent' })
  }
  if (source.defaultDeadhead != null && source.defaultDeadhead !== '') {
    profile.defaultDeadhead = finiteNumber(source.defaultDeadhead, { ...NUMBER_BOUNDS.miles, field: 'defaultDeadhead' })
  }
  if (source.equipmentMode != null) {
    const mode = sanitizePlainText(source.equipmentMode, { max: 12, field: 'equipmentMode' })
    if (mode && mode !== 'skip' && mode !== 'new' && mode !== 'used') {
      throw httpError(400, 'Invalid equipmentMode.')
    }
    if (mode) profile.equipmentMode = mode
  }
  return profile
}

function sanitizeCostDefaults(value) {
  const source = asObject(value) || {}
  const keys = Object.keys(source)
  if (keys.length > MAX_COST_KEYS) throw httpError(400, 'Too many cost defaults.')
  const out = {}
  for (const key of keys) {
    const safeKey = sanitizePlainText(key, { max: FIELD_LIMITS.contact, field: 'cost key' })
    const entry = asObject(source[key]) || {}
    const cleaned = {}
    for (const [field, raw] of Object.entries(entry)) {
      const safeField = sanitizePlainText(field, { max: 40, field: 'cost field' })
      if (raw == null) continue
      cleaned[safeField] = sanitizePlainText(raw, { max: 24, field: safeField })
      if (cleaned[safeField] !== '') {
        const numeric = Number(cleaned[safeField])
        if (!Number.isFinite(numeric)) throw httpError(400, `Invalid ${safeField}.`)
      }
    }
    out[safeKey] = cleaned
  }
  return out
}

export function sanitizeLedger(input) {
  const source = input && typeof input === 'object' ? input : {}
  const trips = Array.isArray(source.trips) ? source.trips : []
  const drivers = Array.isArray(source.fleetDrivers) ? source.fleetDrivers : []
  if (trips.length > MAX_TRIPS) throw httpError(400, 'Too many trips.')
  if (drivers.length > MAX_DRIVERS) throw httpError(400, 'Too many drivers.')
  return {
    profile: sanitizeProfile(source.profile),
    costDefaults: sanitizeCostDefaults(source.costDefaults),
    fleetDrivers: drivers
      .filter((driver) => driver && typeof driver === 'object' && driver.id && driver.name)
      .map((driver) => ({
        id: sanitizePlainText(driver.id, { max: FIELD_LIMITS.id, field: 'driver id' }),
        name: sanitizePlainText(driver.name, { max: FIELD_LIMITS.name, field: 'driver name' }),
        costSetupComplete: driver.costSetupComplete !== false,
      })),
    selectedDriverId: source.selectedDriverId
      ? sanitizePlainText(source.selectedDriverId, { max: FIELD_LIMITS.id, field: 'driver id' })
      : null,
    trips: trips.map((trip) => sanitizeTrip(trip)).filter((trip) => trip && trip.id),
  }
}

export function sanitizeAuthBody(body) {
  const source = asObject(body) || {}
  return {
    contact: source.contact == null ? '' : sanitizeContact(source.contact),
    password: source.password == null ? '' : sanitizePassword(source.password),
    role: source.role == null ? undefined : sanitizeRole(source.role),
    demo: source.demo === true,
    signup: source.signup === true,
  }
}

export function sanitizePromoBody(body) {
  const source = asObject(body) || {}
  return {
    code: source.code == null ? '' : sanitizePromoCode(source.code),
    contact: source.contact == null ? '' : sanitizeContact(source.contact),
    password: source.password == null ? '' : sanitizePassword(source.password),
    role: source.role == null ? undefined : sanitizeRole(source.role),
  }
}

export function sanitizeAdminLoginBody(body) {
  const source = asObject(body) || {}
  return {
    username: source.username == null ? '' : sanitizePlainText(source.username, { max: FIELD_LIMITS.name, field: 'username' }),
    password: source.password == null ? '' : sanitizePassword(source.password),
  }
}

export function sanitizeScanExtraction(value) {
  const source = asObject(value) || {}
  const fromAddress = sanitizePlainText(source.fromAddress || source.origin || '', {
    max: FIELD_LIMITS.address,
    field: 'origin',
    rejectXss: false,
  })
  const toAddress = sanitizePlainText(source.toAddress || source.destination || '', {
    max: FIELD_LIMITS.address,
    field: 'destination',
    rejectXss: false,
  })
  const cleanedFrom = containsXss(fromAddress) ? '' : fromAddress
  const cleanedTo = containsXss(toAddress) ? '' : toAddress
  let gross = source.grossTripPrice
  if (gross != null && gross !== '') {
    try {
      gross = finiteNumber(gross, { ...NUMBER_BOUNDS.money, field: 'grossTripPrice' })
    } catch {
      gross = null
    }
  } else {
    gross = null
  }
  let confidence = 0
  try {
    confidence = finiteNumber(source.confidence ?? 0, { ...NUMBER_BOUNDS.confidence, field: 'confidence' }) ?? 0
  } catch {
    confidence = 0
  }
  return {
    ...source,
    fromAddress: cleanedFrom,
    toAddress: cleanedTo,
    origin: cleanedFrom,
    destination: cleanedTo,
    documentDate:
      source.documentDate == null
        ? ''
        : sanitizePlainText(source.documentDate, { max: FIELD_LIMITS.date, field: 'document date', rejectXss: false }),
    grossTripPrice: gross,
    confidence,
    isShippingDoc: source.isShippingDoc === true,
  }
}

export function declaredBodyTooLarge(req, maxBytes) {
  const headers = req?.headers
  const raw =
    typeof headers?.get === 'function'
      ? headers.get('content-length')
      : headers?.['content-length'] || headers?.['Content-Length']
  const declared = Number(raw || 0)
  return Number.isFinite(declared) && declared > maxBytes
}

export function bodyLimitFor(path, method) {
  const verb = String(method || 'GET').toUpperCase()
  if (path === '/api/scan-document' && verb === 'POST') return BODY_LIMITS.scan
  if (path === '/api/account/data' && verb === 'PUT') return BODY_LIMITS.account
  if (
    path === '/api/auth/login' ||
    path === '/api/auth/signup' ||
    path === '/api/session' ||
    path === '/api/auth/oauth/complete' ||
    path === '/api/admin/login'
  ) {
    return BODY_LIMITS.auth
  }
  return BODY_LIMITS.json
}

export function publicErrorMessage(error, fallback = 'Request failed.') {
  if (error?.publicMessage) return String(error.publicMessage)
  if (error?.status && error.status < 500 && error.message && !/sql|postgres|enoent|\/|\\/i.test(error.message)) {
    return String(error.message)
  }
  return fallback
}
