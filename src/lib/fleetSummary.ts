import type { FleetDriver, Role, Trip } from '../types'

export interface LedgerTotals {
  miles: number
  net: number
  trips: number
}

function finiteMiles(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0
}

export function tripDrivenMiles(trip: Pick<Trip, 'loadedMiles' | 'deadheadMiles'>): number {
  return finiteMiles(trip.loadedMiles) + finiteMiles(trip.deadheadMiles)
}

function tripBelongsToDriver(trip: Trip, driver: FleetDriver): boolean {
  if (trip.driverId) return trip.driverId === driver.id
  return trip.driverName.trim().toLowerCase() === driver.name.trim().toLowerCase()
}

function tripHeadlineAmount(trip: Trip, role: Role): number {
  return role === 'company_driver' ? trip.tripPay : trip.netIncome
}

export function tripsForDriver(trips: Trip[], driver: FleetDriver): Trip[] {
  return trips.filter((trip) => tripBelongsToDriver(trip, driver))
}

export function driverLedgerTotals(trips: Trip[], driver: FleetDriver, role: Role = 'fleet_owner'): LedgerTotals {
  return tripsForDriver(trips, driver).reduce<LedgerTotals>(
    (acc, trip) => {
      acc.miles += tripDrivenMiles(trip)
      acc.net += tripHeadlineAmount(trip, role)
      acc.trips += 1
      return acc
    },
    { miles: 0, net: 0, trips: 0 },
  )
}

export function fleetBannerTotals(trips: Trip[], drivers: FleetDriver[]): LedgerTotals {
  return drivers.reduce<LedgerTotals>(
    (acc, driver) => {
      const totals = driverLedgerTotals(trips, driver, 'fleet_owner')
      acc.miles += totals.miles
      acc.net += totals.net
      acc.trips += totals.trips
      return acc
    },
    { miles: 0, net: 0, trips: 0 },
  )
}

export function fleetOwnerBannerSummary(
  trips: Trip[],
  drivers: FleetDriver[],
  _selectedDriverId?: string | null,
): LedgerTotals {
  return fleetBannerTotals(trips, drivers)
}
