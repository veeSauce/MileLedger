import type { CarrierProfile, FleetDriver, Role, Trip, UserAccount } from '../types'
import {
  getAllCostStageDefaults,
  getFleetDrivers,
  getProfile,
  getSelectedDriverId,
  getSession,
  getTrips,
  getUsers,
  replaceCostStageDefaults,
  saveFleetDrivers,
  saveProfile,
  saveSelectedDriverId,
  saveTrips,
  type CostStageDefaults,
} from './storage'
import { apiFetch } from './http'

export interface AccountLedger {
  profile: CarrierProfile | null
  costDefaults: Record<string, CostStageDefaults>
  fleetDrivers: FleetDriver[]
  selectedDriverId: string | null
  trips: Trip[]
}

export function snapshotLedger(user: UserAccount, role: Role): AccountLedger {
  return {
    profile: getProfile(user.id, role),
    costDefaults: getAllCostStageDefaults(user.contact),
    fleetDrivers: role === 'fleet_owner' ? getFleetDrivers(user.id, user.contact) : [],
    selectedDriverId: getSelectedDriverId(user.id),
    trips: getTrips(user.id, role),
  }
}

export function applyLedger(user: UserAccount, role: Role, ledger: AccountLedger): void {
  if (ledger.profile) saveProfile(user.id, role, ledger.profile)
  replaceCostStageDefaults(user.contact, ledger.costDefaults || {})
  if (role === 'fleet_owner') saveFleetDrivers(user.id, ledger.fleetDrivers || [])
  saveSelectedDriverId(user.id, ledger.selectedDriverId)
  saveTrips(user.id, role, ledger.trips || [])
}

function ledgerHasLocalData(ledger: AccountLedger): boolean {
  return Boolean(
    ledger.trips.length ||
      ledger.fleetDrivers.length ||
      ledger.selectedDriverId ||
      Object.keys(ledger.costDefaults).length,
  )
}

export async function pushAccountLedger(user: UserAccount, role: Role): Promise<void> {
  if (user.demo) return
  try {
    await apiFetch('/api/account/data', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ledger: snapshotLedger(user, role) }),
    })
  } catch {
    // Local saves still keep the current browser copy.
  }
}

export async function pushCurrentLedger(): Promise<void> {
  const session = getSession()
  if (!session) return
  const user = getUsers().find((account) => account.id === session.userId)
  if (!user) return
  await pushAccountLedger(user, user.role)
}

export async function hydrateAccountLedger(
  user: UserAccount,
  role: Role,
  init?: { signal?: AbortSignal },
): Promise<void> {
  if (user.demo) return
  try {
    const response = await apiFetch('/api/account/data', { credentials: 'include', signal: init?.signal })
    if (!response.ok) return
    const payload = (await response.json()) as { ledger?: AccountLedger; empty?: boolean }
    if (init?.signal?.aborted) return
    const remote = payload.ledger
    if (remote && !payload.empty) {
      applyLedger(user, role, remote)
      return
    }
    const local = snapshotLedger(user, role)
    if (ledgerHasLocalData(local)) await pushAccountLedger(user, role)
  } catch {
    // Keep the local copy if the account store is unreachable.
  }
}
