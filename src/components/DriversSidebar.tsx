import { useState } from 'react'
import type { FleetDriver } from '../types'
import { miles, money } from '../lib/format'

interface DriversSidebarProps {
  drivers: FleetDriver[]
  selectedId: string | null
  fleetNet: number
  fleetMiles: number
  fleetTrips: number
  onSelect: (driverId: string) => void
  onAdd: (name: string) => void
  onRemove: (driverId: string) => void
}

export function DriversSidebar({
  drivers,
  selectedId,
  fleetNet,
  fleetMiles,
  fleetTrips,
  onSelect,
  onAdd,
  onRemove,
}: DriversSidebarProps) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null)
  const pendingDriver = drivers.find((driver) => driver.id === pendingRemoveId) ?? null

  function submitAdd() {
    const trimmed = name.trim()
    if (!trimmed) return
    onAdd(trimmed)
    setName('')
    setAdding(false)
  }

  return (
    <aside className="drivers-sidebar ledger-card" aria-label="Drivers">
      <section className="fleet-net-card" aria-label="Fleet Net Income">
        <p className="fleet-net-kicker">Fleet Net Income</p>
        <p className="net-figure display text-4xl">{money(fleetNet)}</p>
        <p className="fleet-net-meta">
          {miles(fleetMiles)} · {fleetTrips} {fleetTrips === 1 ? 'trip' : 'trips'}
        </p>
      </section>
      <h2 className="display mt-4 text-3xl leading-none">Drivers</h2>
      <div className="mt-4 grid gap-2">
        {drivers.map((driver) => {
          const active = driver.id === selectedId
          return (
            <div key={driver.id} className={`driver-row ${active ? 'driver-row-active' : ''}`}>
              <button
                type="button"
                className="driver-row-select"
                aria-pressed={active}
                onClick={() => onSelect(driver.id)}
              >
                {driver.name}
              </button>
              <button
                type="button"
                className="driver-row-remove"
                aria-label={`Remove ${driver.name}`}
                onClick={() => setPendingRemoveId(driver.id)}
              >
                Remove
              </button>
            </div>
          )
        })}
        {drivers.length === 0 && (
          <p className="text-sm text-[#5d6b7a]">Add a driver to start logging trips.</p>
        )}
      </div>
      {adding ? (
        <form
          className="mt-4 grid gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            submitAdd()
          }}
        >
          <label className="grid gap-1 text-sm font-semibold">
            Driver name
            <input
              className="field"
              value={name}
              autoFocus
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" className="rounded-lg bg-[#0f1c2e] px-3 py-2 text-sm font-semibold text-[#fff8ea]">
              Add
            </button>
            <button
              type="button"
              className="rounded-lg border border-[#e4d8c4] px-3 py-2 text-sm"
              onClick={() => {
                setAdding(false)
                setName('')
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="drivers-add mt-4" onClick={() => setAdding(true)}>
          + Add Driver
        </button>
      )}
      {pendingDriver && (
        <div className="delete-confirm-backdrop">
          <div
            className="delete-confirm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="driver-delete-confirm-title"
          >
            <p id="driver-delete-confirm-title" className="text-lg font-semibold">
              Are you sure you want to delete?
            </p>
            <div className="delete-confirm-actions">
              <button type="button" className="btn-block btn-ghost" onClick={() => setPendingRemoveId(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-block btn-primary"
                onClick={() => {
                  onRemove(pendingDriver.id)
                  setPendingRemoveId(null)
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}
