import { sql } from './db.mjs'

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null
}

function asArray(value) {
  return Array.isArray(value) ? value : []
}

export function emptyLedger() {
  return {
    profile: null,
    costDefaults: {},
    fleetDrivers: [],
    selectedDriverId: null,
    trips: [],
  }
}

export function normalizeLedger(input) {
  const source = input && typeof input === 'object' ? input : {}
  return {
    profile: asObject(source.profile),
    costDefaults: asObject(source.costDefaults) || {},
    fleetDrivers: asArray(source.fleetDrivers)
      .filter((driver) => driver && typeof driver === 'object' && driver.id && driver.name)
      .map((driver) => ({ id: String(driver.id), name: String(driver.name) })),
    selectedDriverId: source.selectedDriverId ? String(source.selectedDriverId) : null,
    trips: asArray(source.trips).filter((trip) => trip && typeof trip === 'object' && trip.id),
  }
}

export async function readLedger(accountId) {
  if (!accountId) return emptyLedger()
  const rows = await sql(
    `select profile, cost_defaults, fleet_drivers, selected_driver_id, trips
     from account_ledger where account_id = $1`,
    [accountId],
  )
  const row = rows[0]
  if (!row) return emptyLedger()
  return normalizeLedger({
    profile: row.profile,
    costDefaults: row.cost_defaults,
    fleetDrivers: row.fleet_drivers,
    selectedDriverId: row.selected_driver_id,
    trips: row.trips,
  })
}

export async function writeLedger(accountId, input) {
  const ledger = normalizeLedger(input)
  await sql(
    `insert into account_ledger (account_id, profile, cost_defaults, fleet_drivers, selected_driver_id, trips, updated_at)
     values ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5, $6::jsonb, now())
     on conflict (account_id) do update set
       profile = excluded.profile,
       cost_defaults = excluded.cost_defaults,
       fleet_drivers = excluded.fleet_drivers,
       selected_driver_id = excluded.selected_driver_id,
       trips = excluded.trips,
       updated_at = now()`,
    [
      accountId,
      JSON.stringify(ledger.profile),
      JSON.stringify(ledger.costDefaults),
      JSON.stringify(ledger.fleetDrivers),
      ledger.selectedDriverId,
      JSON.stringify(ledger.trips),
    ],
  )
  return ledger
}

export function ledgerHasData(ledger) {
  return Boolean(
    ledger?.profile ||
      ledger?.selectedDriverId ||
      (ledger?.trips && ledger.trips.length) ||
      (ledger?.fleetDrivers && ledger.fleetDrivers.length) ||
      (ledger?.costDefaults && Object.keys(ledger.costDefaults).length),
  )
}
