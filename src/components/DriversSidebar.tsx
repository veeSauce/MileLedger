import { useState } from 'react'
import type { FleetDriver } from '../types'
import { useLanguage } from '../i18n'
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
  const { t } = useLanguage()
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
    <aside className="drivers-sidebar ledger-card" aria-label={t('fleet.ariaDrivers')}>
      <section className="fleet-net-card" aria-label={t('fleet.ariaNet')}>
        <p className="fleet-net-kicker">{t('fleet.netIncome')}</p>
        <p className="net-figure display text-4xl">{money(fleetNet)}</p>
        <p className="fleet-net-meta">
          {miles(fleetMiles)} · {fleetTrips} {fleetTrips === 1 ? t('fleet.trip') : t('fleet.trips')}
        </p>
      </section>
      <h2 className="display mt-4 text-3xl leading-none">{t('fleet.drivers')}</h2>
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
                aria-label={t('fleet.removeAria', { name: driver.name })}
                onClick={() => setPendingRemoveId(driver.id)}
              >
                {t('fleet.remove')}
              </button>
            </div>
          )
        })}
        {drivers.length === 0 && (
          <p className="text-sm text-[#5d6b7a]">{t('fleet.addToStart')}</p>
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
            {t('fleet.driverName')}
            <input
              className="field"
              value={name}
              autoFocus
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" className="rounded-lg bg-[#0f1c2e] px-3 py-2 text-sm font-semibold text-[#fff8ea]">
              {t('fleet.add')}
            </button>
            <button
              type="button"
              className="rounded-lg border border-[#e4d8c4] px-3 py-2 text-sm"
              onClick={() => {
                setAdding(false)
                setName('')
              }}
            >
              {t('history.cancel')}
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="drivers-add mt-4" onClick={() => setAdding(true)}>
          {t('fleet.addDriver')}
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
              {t('history.deleteConfirm')}
            </p>
            <div className="delete-confirm-actions">
              <button type="button" className="btn-block btn-ghost" onClick={() => setPendingRemoveId(null)}>
                {t('history.cancel')}
              </button>
              <button
                type="button"
                className="btn-block btn-primary"
                onClick={() => {
                  onRemove(pendingDriver.id)
                  setPendingRemoveId(null)
                }}
              >
                {t('history.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}
