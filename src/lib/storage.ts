import type { CarrierProfile, FleetDriver, Role, SessionState, Trip, UserAccount } from '../types'
import { defaultProfile } from './calc'
import { canonicalDemoContact, normalizeContact } from './contact'
import { normalizeFleetDriver } from './fleetOwnerFlow'
import { uid } from './format'

const USERS_KEY = 'mileledger.users'
const SESSION_KEY = 'mileledger.session'
const TRIAL_KEY = 'mileledger.simulateTrialExpired'
const PROFILE_KEY = 'mileledger.profiles'
const TRIPS_KEY = 'mileledger.trips.v2'
const LEGACY_TRIPS_KEY = 'mileledger.trips'
const COST_DEFAULTS_KEY = 'mileledger.costDefaults.v1'
const FLEET_DRIVERS_KEY = 'mileledger.fleetDrivers.v1'
const SELECTED_DRIVER_KEY = 'mileledger.selectedDriver.v1'

const DEMO_FLEET_DRIVERS: FleetDriver[] = [
  { id: 'driver-marcus-vance', name: 'Marcus Vance' },
  { id: 'driver-elena-brooks', name: 'Elena Brooks' },
  { id: 'driver-luis-ortega', name: 'Luis Ortega' },
]

export interface CostStageDefaults {
  avgMpg: string
  equipmentCost: string
  insurance: string
  eld: string
  dispatch: string
  maintenance: string
  driverSalary?: string
}

export const DEMO_ACCOUNTS: Array<{ contact: string; role: Role; displayName: string }> = [
  { contact: 'driver@mileledger.demo', role: 'company_driver', displayName: 'Riley Chen' },
  { contact: 'owner@mileledger.demo', role: 'owner_driver', displayName: 'Sam Ortega' },
  { contact: 'fleet@mileledger.demo', role: 'fleet_owner', displayName: 'Northline Fleet' },
]

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  localStorage.setItem(key, JSON.stringify(value))
}

function tripBucket(userId: string, role: Role): string {
  return `${userId}:${role}`
}

export function getUsers(): UserAccount[] {
  return readJson<UserAccount[]>(USERS_KEY, [])
}

export function saveUsers(users: UserAccount[]): void {
  writeJson(USERS_KEY, users)
}

export function getSession(): SessionState | null {
  return readJson<SessionState | null>(SESSION_KEY, null)
}

export function setSession(session: SessionState | null): void {
  if (!session) localStorage.removeItem(SESSION_KEY)
  else writeJson(SESSION_KEY, session)
}

export function getSimulateTrialExpired(): boolean {
  return readJson<boolean>(TRIAL_KEY, false)
}

export function setSimulateTrialExpired(value: boolean): void {
  writeJson(TRIAL_KEY, value)
}

export function getProfile(userId: string, role: Role): CarrierProfile {
  const all = readJson<Record<string, CarrierProfile>>(PROFILE_KEY, {})
  return { ...defaultProfile(role), ...(all[tripBucket(userId, role)] ?? {}) }
}

export function saveProfile(userId: string, role: Role, profile: CarrierProfile): void {
  const all = readJson<Record<string, CarrierProfile>>(PROFILE_KEY, {})
  all[tripBucket(userId, role)] = profile
  writeJson(PROFILE_KEY, all)
}

function accountKey(contact: string): string {
  return normalizeContact(contact) || contact.trim().toLowerCase()
}

function filledAmount(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed === '' || trimmed === '.') return false
  const value = Number(trimmed)
  return Number.isFinite(value) && value >= 0
}

function filledMpg(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed === '' || trimmed === '.') return false
  const value = Number(trimmed)
  return Number.isFinite(value) && value > 0
}

function readCostDefaults(value: unknown): CostStageDefaults | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<CostStageDefaults>
  const defaults = {
    avgMpg: String(record.avgMpg ?? '').trim(),
    equipmentCost: String(record.equipmentCost ?? '').trim(),
    insurance: String(record.insurance ?? '').trim(),
    eld: String(record.eld ?? '').trim(),
    dispatch: String(record.dispatch ?? '').trim(),
    maintenance: String(record.maintenance ?? '').trim(),
    driverSalary: String(record.driverSalary ?? '').trim(),
  }
  if (
    !filledMpg(defaults.avgMpg) ||
    !filledAmount(defaults.equipmentCost) ||
    !filledAmount(defaults.insurance) ||
    !filledAmount(defaults.eld) ||
    !filledAmount(defaults.dispatch) ||
    !filledAmount(defaults.maintenance)
  ) {
    return null
  }
  return defaults
}

function costDefaultsBucket(contact: string, driverId?: string): string {
  const base = accountKey(contact)
  return driverId ? `${base}:${driverId}` : base
}

export function getCostStageDefaults(contact: string, driverId?: string): CostStageDefaults | null {
  const all = readJson<Record<string, CostStageDefaults>>(COST_DEFAULTS_KEY, {})
  return readCostDefaults(all[costDefaultsBucket(contact, driverId)])
}

export function getAllCostStageDefaults(contact: string): Record<string, CostStageDefaults> {
  const all = readJson<Record<string, CostStageDefaults>>(COST_DEFAULTS_KEY, {})
  const prefix = accountKey(contact)
  const next: Record<string, CostStageDefaults> = {}
  for (const [key, value] of Object.entries(all)) {
    if (key === prefix || key.startsWith(`${prefix}:`)) {
      const saved = readCostDefaults(value)
      if (saved) next[key] = saved
    }
  }
  return next
}

export function replaceCostStageDefaults(contact: string, defaults: Record<string, CostStageDefaults>): void {
  const all = readJson<Record<string, CostStageDefaults>>(COST_DEFAULTS_KEY, {})
  const prefix = accountKey(contact)
  for (const key of Object.keys(all)) {
    if (key === prefix || key.startsWith(`${prefix}:`)) delete all[key]
  }
  for (const [key, value] of Object.entries(defaults || {})) {
    const saved = readCostDefaults(value)
    if (saved && (key === prefix || key.startsWith(`${prefix}:`))) all[key] = saved
  }
  writeJson(COST_DEFAULTS_KEY, all)
}

export function saveCostStageDefaults(contact: string, defaults: CostStageDefaults, driverId?: string): void {
  const saved = readCostDefaults(defaults)
  if (!saved) return
  if (driverId && !filledAmount(saved.driverSalary ?? '')) return
  const all = readJson<Record<string, CostStageDefaults>>(COST_DEFAULTS_KEY, {})
  all[costDefaultsBucket(contact, driverId)] = saved
  writeJson(COST_DEFAULTS_KEY, all)
}

export function getFleetDrivers(userId: string, contact: string): FleetDriver[] {
  const all = readJson<Record<string, FleetDriver[]>>(FLEET_DRIVERS_KEY, {})
  if (Array.isArray(all[userId])) return all[userId].map(normalizeFleetDriver)
  if (canonicalDemoContact(contact) === 'fleet@mileledger.demo') {
    all[userId] = DEMO_FLEET_DRIVERS.map((driver) => normalizeFleetDriver({ ...driver }))
    writeJson(FLEET_DRIVERS_KEY, all)
    return all[userId]
  }
  return []
}

export function saveFleetDrivers(userId: string, drivers: FleetDriver[]): void {
  const all = readJson<Record<string, FleetDriver[]>>(FLEET_DRIVERS_KEY, {})
  all[userId] = drivers.map(normalizeFleetDriver)
  writeJson(FLEET_DRIVERS_KEY, all)
}

export function getSelectedDriverId(userId: string): string | null {
  const all = readJson<Record<string, string>>(SELECTED_DRIVER_KEY, {})
  return all[userId] ?? null
}

export function saveSelectedDriverId(userId: string, driverId: string | null): void {
  const all = readJson<Record<string, string>>(SELECTED_DRIVER_KEY, {})
  if (!driverId) delete all[userId]
  else all[userId] = driverId
  writeJson(SELECTED_DRIVER_KEY, all)
}

export function tripBelongsToDriver(trip: Trip, driver: FleetDriver): boolean {
  if (trip.driverId) return trip.driverId === driver.id
  return trip.driverName.trim().toLowerCase() === driver.name.trim().toLowerCase()
}

function withoutSampleTrips(trips: Trip[]): Trip[] {
  return trips.filter((trip) => trip.source !== 'sample')
}

export function getTrips(userId: string, role: Role): Trip[] {
  localStorage.removeItem(LEGACY_TRIPS_KEY)
  const all = readJson<Record<string, Trip[]>>(TRIPS_KEY, {})
  const key = tripBucket(userId, role)
  const trips = withoutSampleTrips(all[key] ?? [])
  if (!all[key] || trips.length !== (all[key] ?? []).length) {
    all[key] = trips
    writeJson(TRIPS_KEY, all)
  }
  return trips
}

export function saveTrips(userId: string, role: Role, trips: Trip[]): void {
  const all = readJson<Record<string, Trip[]>>(TRIPS_KEY, {})
  all[tripBucket(userId, role)] = trips
  writeJson(TRIPS_KEY, all)
}

async function hashPassword(password: string, salt: string = crypto.randomUUID()): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `sha256$${salt}$${hex}`
}

export async function verifyPassword(user: UserAccount, password: string): Promise<boolean> {
  if (user.demo || !user.password) return false
  if (user.password.startsWith('sha256$')) {
    const salt = user.password.split('$')[1]
    if (!salt) return false
    return (await hashPassword(password, salt)) === user.password
  }
  if (user.password !== password) return false
  const users = getUsers()
  const match = users.find((account) => account.id === user.id)
  if (match) {
    match.password = await hashPassword(password)
    saveUsers(users)
  }
  return true
}

export function ensureDemoUsers(): UserAccount[] {
  const users = getUsers()
  let changed = false
  for (const demo of DEMO_ACCOUNTS) {
    const existing = users.find((user) => user.contact === demo.contact)
    if (!existing) {
      users.push({
        id: uid('user'),
        contact: demo.contact,
        password: '',
        role: demo.role,
        createdAt: new Date().toISOString(),
        trialStartedAt: new Date().toISOString(),
        displayName: demo.displayName,
        demo: true,
      })
      changed = true
    } else if (!existing.demo || existing.password) {
      existing.demo = true
      existing.password = ''
      changed = true
    }
  }
  if (changed) saveUsers(users)
  return users
}

export function findUser(contact: string): UserAccount | undefined {
  const normalized = canonicalDemoContact(contact)
  return getUsers().find((user) => canonicalDemoContact(user.contact) === normalized)
}

export async function createUser(input: {
  contact: string
  password: string
  role: Role
  profile?: Partial<CarrierProfile>
}): Promise<UserAccount> {
  const users = getUsers()
  const contact = normalizeContact(input.contact) || input.contact.trim()
  const user: UserAccount = {
    id: uid('user'),
    contact,
    password: await hashPassword(input.password),
    role: input.role,
    createdAt: new Date().toISOString(),
    trialStartedAt: new Date().toISOString(),
    displayName: contact.includes('@') ? contact.split('@')[0] || 'ToraMile user' : contact,
  }
  users.push(user)
  saveUsers(users)
  const profile = { ...defaultProfile(input.role), ...input.profile }
  saveProfile(user.id, input.role, profile)
  saveTrips(user.id, input.role, [])
  if (input.role === 'fleet_owner') saveFleetDrivers(user.id, [])
  return user
}

export function trialDaysLeft(user: UserAccount): number {
  const started = new Date(user.trialStartedAt).getTime()
  const elapsed = Math.floor((Date.now() - started) / 86_400_000)
  return Math.max(0, 30 - elapsed)
}

export function isOwnerRole(role: Role): boolean {
  return role === 'owner_driver' || role === 'fleet_owner'
}
