import assert from 'node:assert/strict'
import { fleetBannerTotals, fleetOwnerBannerSummary, driverLedgerTotals } from './fleetSummary.ts'

function trip(overrides) {
  return {
    id: overrides.id,
    date: '2026-12-30',
    origin: 'Chicago, IL',
    destination: 'Dallas, TX',
    loadedMiles: overrides.loadedMiles,
    deadheadMiles: overrides.deadheadMiles,
    totalMiles: overrides.loadedMiles + overrides.deadheadMiles,
    payRatePerMile: 0,
    tripPay: 0,
    grossTripPrice: 0,
    expenses: {},
    netIncome: overrides.netIncome,
    truckUnit: 'T-101',
    driverName: overrides.driverName,
    driverId: overrides.driverId,
    notes: '',
    source: 'manual',
  }
}

const drivers = [
  { id: 'drv-a', name: 'Ava Cole', costSetupComplete: true },
  { id: 'drv-b', name: 'Ben Ruiz', costSetupComplete: true },
  { id: 'drv-c', name: 'Cara Singh', costSetupComplete: true },
]

const trips = [
  trip({ id: 't1', driverId: 'drv-a', driverName: 'Ava Cole', loadedMiles: 400, deadheadMiles: 40, netIncome: 820.5 }),
  trip({ id: 't2', driverId: 'drv-a', driverName: 'Ava Cole', loadedMiles: 210, deadheadMiles: 18, netIncome: 145.25 }),
  trip({ id: 't3', driverId: 'drv-b', driverName: 'Ben Ruiz', loadedMiles: 90, deadheadMiles: 12, netIncome: -76.4 }),
  trip({ id: 't4', driverId: 'drv-c', driverName: 'Cara Singh', loadedMiles: 0, deadheadMiles: 0, netIncome: 0 }),
]

const ava = driverLedgerTotals(trips, drivers[0])
const ben = driverLedgerTotals(trips, drivers[1])
const cara = driverLedgerTotals(trips, drivers[2])

assert.equal(ava.miles, 400 + 40 + 210 + 18)
assert.equal(ava.net, 820.5 + 145.25)
assert.equal(ben.miles, 90 + 12)
assert.equal(ben.net, -76.4)
assert.equal(cara.miles, 0)
assert.equal(cara.net, 0)

function nearlyEqual(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} should equal ${expected}`)
}

const banner = fleetBannerTotals(trips, drivers)
assert.equal(banner.miles, ava.miles + ben.miles + cara.miles)
nearlyEqual(banner.net, ava.net + ben.net + cara.net)
assert.equal(banner.trips, 4)

for (const selectedDriverId of ['drv-a', 'drv-b', 'drv-c', null]) {
  const selectedBanner = fleetOwnerBannerSummary(trips, drivers, selectedDriverId)
  assert.equal(selectedBanner.miles, banner.miles)
  nearlyEqual(selectedBanner.net, banner.net)
}

const afterEdit = trips.map((item) => (item.id === 't3' ? { ...item, loadedMiles: 150, deadheadMiles: 20, netIncome: 33.1 } : item))
const editedBanner = fleetOwnerBannerSummary(afterEdit, drivers, 'drv-a')
assert.equal(editedBanner.miles, banner.miles - (90 + 12) + (150 + 20))
nearlyEqual(editedBanner.net, banner.net - -76.4 + 33.1)

const afterDelete = afterEdit.filter((item) => item.id !== 't1')
const deletedBanner = fleetOwnerBannerSummary(afterDelete, drivers, 'drv-b')
assert.equal(deletedBanner.miles, editedBanner.miles - (400 + 40))
nearlyEqual(deletedBanner.net, editedBanner.net - 820.5)

const afterAddDriver = [...drivers, { id: 'drv-d', name: 'Drew Patel', costSetupComplete: false }]
const addedDriverBanner = fleetOwnerBannerSummary(afterDelete, afterAddDriver, 'drv-d')
assert.equal(addedDriverBanner.miles, deletedBanner.miles)
nearlyEqual(addedDriverBanner.net, deletedBanner.net)

const afterRemoveDriver = afterAddDriver.filter((driver) => driver.id !== 'drv-c')
const remainingTrips = afterDelete.filter((item) => item.driverId !== 'drv-c')
const removedBanner = fleetOwnerBannerSummary(remainingTrips, afterRemoveDriver, 'drv-a')
assert.equal(removedBanner.miles, deletedBanner.miles)
nearlyEqual(removedBanner.net, deletedBanner.net)

console.log(JSON.stringify({ ok: true, miles: banner.miles, net: banner.net }))
