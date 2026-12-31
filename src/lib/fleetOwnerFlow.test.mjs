import assert from 'node:assert/strict'
import {
  driverHasCompletedCostSetup,
  fleetOwnerInitialCostStage,
  fleetOwnerStageAfterContinueFromCosts,
  fleetOwnerStageAfterCostParameters,
  fleetOwnerStageAfterSave,
  normalizeFleetDriver,
} from './fleetOwnerFlow.ts'

const FLEET_DRIVERS_KEY = 'mileledger.fleetDrivers.v1'
const COST_DEFAULTS_KEY = 'mileledger.costDefaults.v1'
const store = new Map()
const localStorage = {
  getItem(key) {
    return store.has(key) ? store.get(key) : null
  },
  setItem(key, value) {
    store.set(key, String(value))
  },
}

function saveFleetDrivers(userId, drivers) {
  const all = JSON.parse(localStorage.getItem(FLEET_DRIVERS_KEY) || '{}')
  all[userId] = drivers.map(normalizeFleetDriver)
  localStorage.setItem(FLEET_DRIVERS_KEY, JSON.stringify(all))
}

function getFleetDrivers(userId) {
  const all = JSON.parse(localStorage.getItem(FLEET_DRIVERS_KEY) || '{}')
  return Array.isArray(all[userId]) ? all[userId].map(normalizeFleetDriver) : []
}

function saveCostStageDefaults(contact, driverId, defaults) {
  const all = JSON.parse(localStorage.getItem(COST_DEFAULTS_KEY) || '{}')
  all[`${contact}:${driverId}`] = defaults
  localStorage.setItem(COST_DEFAULTS_KEY, JSON.stringify(all))
}

function getCostStageDefaults(contact, driverId) {
  const all = JSON.parse(localStorage.getItem(COST_DEFAULTS_KEY) || '{}')
  return all[`${contact}:${driverId}`] ?? null
}

const newDriver = { id: 'drv-new', name: 'Nina Shah', costSetupComplete: false }
assert.equal(driverHasCompletedCostSetup(newDriver, false), false)
assert.equal(
  fleetOwnerInitialCostStage({
    role: 'fleet_owner',
    editingTrip: false,
    driverCostSetupComplete: driverHasCompletedCostSetup(newDriver, false),
  }),
  1,
  'adding a brand-new driver opens Stage 1 Cost Card',
)

assert.equal(fleetOwnerStageAfterContinueFromCosts(), 2, 'saving/continuing Stage 1 opens Stage 2 Upload Document')
const initializedDriver = { ...newDriver, costSetupComplete: true }
assert.equal(driverHasCompletedCostSetup(initializedDriver, true), true)
assert.equal(
  fleetOwnerStageAfterSave({ role: 'fleet_owner', driverCostSetupComplete: true }),
  2,
  'starting another trip after setup opens Stage 2',
)

assert.equal(
  fleetOwnerInitialCostStage({
    role: 'fleet_owner',
    editingTrip: false,
    driverCostSetupComplete: true,
  }),
  2,
  'logging back in or selecting an existing driver opens Stage 2',
)

assert.equal(fleetOwnerStageAfterCostParameters(), 1)
assert.equal(
  fleetOwnerInitialCostStage({
    role: 'fleet_owner',
    editingTrip: false,
    driverCostSetupComplete: true,
    costParametersOpen: true,
  }),
  1,
  'Cost Parameters opens the selected driver Stage 1 Cost Card',
)

assert.equal(
  fleetOwnerInitialCostStage({
    role: 'owner_driver',
    editingTrip: false,
    driverCostSetupComplete: true,
  }),
  1,
)
assert.equal(
  fleetOwnerInitialCostStage({
    role: 'owner_driver',
    editingTrip: true,
    driverCostSetupComplete: true,
  }),
  3,
)

assert.equal(normalizeFleetDriver({ id: 'legacy', name: 'Legacy Driver' }).costSetupComplete, true)
assert.equal(normalizeFleetDriver(newDriver).costSetupComplete, false)

saveFleetDrivers('user-fleet', [
  { id: 'drv-existing', name: 'Elena Brooks' },
  { id: 'drv-new', name: 'Nina Shah', costSetupComplete: false },
])
saveCostStageDefaults('fleet@example.com', 'drv-existing', {
  avgMpg: '6.4',
  equipmentCost: '1650',
  insurance: '4200',
  eld: '18',
  dispatch: '12',
  maintenance: '300',
  driverSalary: '0.55',
})

const reloaded = getFleetDrivers('user-fleet')
assert.equal(reloaded.find((driver) => driver.id === 'drv-existing')?.costSetupComplete, true)
assert.equal(reloaded.find((driver) => driver.id === 'drv-new')?.costSetupComplete, false)
assert.equal(Boolean(getCostStageDefaults('fleet@example.com', 'drv-existing')), true)
assert.equal(Boolean(getCostStageDefaults('fleet@example.com', 'drv-new')), false)

const loginStageForExisting = fleetOwnerInitialCostStage({
  role: 'fleet_owner',
  editingTrip: false,
  driverCostSetupComplete: driverHasCompletedCostSetup(
    reloaded.find((driver) => driver.id === 'drv-existing'),
    Boolean(getCostStageDefaults('fleet@example.com', 'drv-existing')),
  ),
})
assert.equal(loginStageForExisting, 2)

const loginStageForUnfinished = fleetOwnerInitialCostStage({
  role: 'fleet_owner',
  editingTrip: false,
  driverCostSetupComplete: driverHasCompletedCostSetup(
    reloaded.find((driver) => driver.id === 'drv-new'),
    Boolean(getCostStageDefaults('fleet@example.com', 'drv-new')),
  ),
})
assert.equal(loginStageForUnfinished, 1)

saveFleetDrivers(
  'user-fleet',
  reloaded.map((driver) => (driver.id === 'drv-new' ? { ...driver, costSetupComplete: true } : driver)),
)
const afterSetup = getFleetDrivers('user-fleet')
assert.equal(afterSetup.find((driver) => driver.id === 'drv-new')?.costSetupComplete, true)
assert.equal(
  fleetOwnerInitialCostStage({
    role: 'fleet_owner',
    editingTrip: false,
    driverCostSetupComplete: driverHasCompletedCostSetup(
      afterSetup.find((driver) => driver.id === 'drv-new'),
      false,
    ),
  }),
  2,
  'initialized driver still opens Stage 2 after refresh/login even before defaults lookup',
)

console.log(JSON.stringify({ ok: true, existing: loginStageForExisting, added: 1 }))
