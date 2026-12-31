import type { FleetDriver, Role } from '../types'

export type CostStage = 1 | 2 | 3

export function normalizeFleetDriver(driver: FleetDriver): FleetDriver {
  return {
    id: driver.id,
    name: driver.name,
    costSetupComplete: driver.costSetupComplete !== false,
  }
}

export function driverHasCompletedCostSetup(
  driver: FleetDriver | null | undefined,
  hasSavedDefaults = false,
): boolean {
  if (!driver) return false
  if (hasSavedDefaults) return true
  return driver.costSetupComplete !== false
}

export function fleetOwnerInitialCostStage(options: {
  role: Role
  editingTrip: boolean
  driverCostSetupComplete: boolean
  costParametersOpen?: boolean
}): CostStage {
  if (options.role !== 'fleet_owner') {
    return options.editingTrip && options.role !== 'company_driver' ? 3 : 1
  }
  if (options.costParametersOpen) return 1
  if (options.editingTrip) return 3
  return options.driverCostSetupComplete ? 2 : 1
}

export function fleetOwnerStageAfterSave(options: {
  role: Role
  driverCostSetupComplete: boolean
}): CostStage {
  if (options.role === 'fleet_owner' && options.driverCostSetupComplete) return 2
  return 1
}

export function fleetOwnerStageAfterCostParameters(): CostStage {
  return 1
}

export function fleetOwnerStageAfterContinueFromCosts(): CostStage {
  return 2
}
