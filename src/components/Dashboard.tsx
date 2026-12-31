import { useMemo, useState } from 'react'
import type { CarrierProfile, FleetDriver, Role, Trip, UserAccount } from '../types'
import { roleLabel, useLanguage } from '../i18n'
import { defaultProfile, headlineAmount } from '../lib/calc'
import { driverHasCompletedCostSetup } from '../lib/fleetOwnerFlow'
import { fleetOwnerBannerSummary } from '../lib/fleetSummary'
import { miles, money, uid } from '../lib/format'
import { pushAccountLedger } from '../lib/accountData'
import { formatAccessDate, type AccessState } from '../lib/billing'
import {
  getCostStageDefaults,
  getFleetDrivers,
  getProfile,
  getSelectedDriverId,
  getTrips,
  saveFleetDrivers,
  saveSelectedDriverId,
  saveTrips,
  tripBelongsToDriver,
} from '../lib/storage'
import { DriversSidebar } from './DriversSidebar'
import { HistoryPanel } from './HistoryPanel'
import { LanguagePicker } from './LanguagePicker'
import { TripComposer } from './TripComposer'

function profileForRole(userId: string, role: Role): CarrierProfile {
  const profile = getProfile(userId, role)
  if (role !== 'owner_driver') return profile
  return { ...profile, tripsPerMonth: defaultProfile('owner_driver').tripsPerMonth }
}

function initialDrivers(user: UserAccount, role: Role): FleetDriver[] {
  return role === 'fleet_owner' ? getFleetDrivers(user.id, user.contact) : []
}

function initialSelectedDriverId(user: UserAccount, role: Role, drivers: FleetDriver[]): string | null {
  if (role !== 'fleet_owner' || drivers.length === 0) return null
  const saved = getSelectedDriverId(user.id)
  if (saved && drivers.some((driver) => driver.id === saved)) return saved
  return drivers[0]?.id ?? null
}

interface DashboardProps {
  user: UserAccount
  role: Role
  access: AccessState | null
  onLogout: () => void
}

export function Dashboard({ user, role, access, onLogout }: DashboardProps) {
  const { t } = useLanguage()
  const [profile] = useState<CarrierProfile>(() => profileForRole(user.id, role))
  const [trips, setTrips] = useState<Trip[]>(() => getTrips(user.id, role))
  const [drivers, setDrivers] = useState<FleetDriver[]>(() => initialDrivers(user, role))
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(() =>
    initialSelectedDriverId(user, role, initialDrivers(user, role)),
  )
  const [editingTrip, setEditingTrip] = useState<Trip | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [costParametersOpen, setCostParametersOpen] = useState(false)
  const selectedDriver = drivers.find((driver) => driver.id === selectedDriverId) ?? null
  const selectedDriverCostSetupComplete = driverHasCompletedCostSetup(
    selectedDriver,
    Boolean(selectedDriver && getCostStageDefaults(user.contact, selectedDriver.id)),
  )
  const visibleTrips = useMemo(() => {
    if (role !== 'fleet_owner') return trips
    if (!selectedDriver) return []
    return trips.filter((trip) => tripBelongsToDriver(trip, selectedDriver))
  }, [role, selectedDriver, trips])

  const summary = useMemo(() => {
    return visibleTrips.reduce(
      (acc, trip) => {
        acc.miles += trip.totalMiles
        acc.net += headlineAmount(trip, role)
        return acc
      },
      { miles: 0, net: 0 },
    )
  }, [role, visibleTrips])

  const fleetSummary = useMemo(() => {
    if (role !== 'fleet_owner') return { miles: 0, net: 0, trips: 0 }
    return fleetOwnerBannerSummary(trips, drivers, selectedDriverId)
  }, [drivers, role, selectedDriverId, trips])

  const bannerSummary = role === 'fleet_owner' ? fleetSummary : summary

  function persistDrivers(next: FleetDriver[], nextSelectedId: string | null) {
    setDrivers(next)
    saveFleetDrivers(user.id, next)
    setSelectedDriverId(nextSelectedId)
    saveSelectedDriverId(user.id, nextSelectedId)
    void pushAccountLedger(user, role)
  }

  function selectDriver(driverId: string) {
    setSelectedDriverId(driverId)
    saveSelectedDriverId(user.id, driverId)
    setEditingTrip(null)
    setHistoryOpen(false)
    setCostParametersOpen(false)
    void pushAccountLedger(user, role)
  }

  function addDriver(name: string) {
    const driver = { id: uid('driver'), name, costSetupComplete: false }
    persistDrivers([...drivers, driver], driver.id)
    setEditingTrip(null)
    setHistoryOpen(false)
    setCostParametersOpen(false)
  }

  function markSelectedDriverCostSetupComplete() {
    if (!selectedDriverId) return
    const next = drivers.map((driver) =>
      driver.id === selectedDriverId ? { ...driver, costSetupComplete: true } : driver,
    )
    setDrivers(next)
    saveFleetDrivers(user.id, next)
    setCostParametersOpen(false)
    void pushAccountLedger(user, role)
  }

  function removeDriver(driverId: string) {
    const index = drivers.findIndex((driver) => driver.id === driverId)
    const next = drivers.filter((driver) => driver.id !== driverId)
    const removingSelected = selectedDriverId === driverId
    const nextSelected = removingSelected ? (next[index]?.id ?? next[index - 1]?.id ?? null) : selectedDriverId
    persistDrivers(next, nextSelected && next.some((driver) => driver.id === nextSelected) ? nextSelected : null)
    setCostParametersOpen(false)
    if (removingSelected) {
      setEditingTrip(null)
      setHistoryOpen(false)
    }
  }

  function addTrip(trip: Trip) {
    const tagged =
      role === 'fleet_owner' && selectedDriver
        ? { ...trip, driverId: selectedDriver.id, driverName: selectedDriver.name }
        : trip
    if (editingTrip) {
      const saved = { ...tagged, id: editingTrip.id }
      const next = trips.map((item) => (item.id === editingTrip.id ? saved : item))
      setTrips(next)
      saveTrips(user.id, role, next)
      setEditingTrip(saved)
      void pushAccountLedger(user, role)
      return
    }
    const next = [tagged, ...trips]
    setTrips(next)
    saveTrips(user.id, role, next)
    setEditingTrip(null)
    void pushAccountLedger(user, role)
  }

  function openTrip(trip: Trip) {
    setEditingTrip(trip)
    setHistoryOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function startNewTrip() {
    setEditingTrip(null)
  }

  function deleteTrip(id: string) {
    const next = trips.filter((trip) => trip.id !== id)
    setTrips(next)
    saveTrips(user.id, role, next)
    void pushAccountLedger(user, role)
  }

  const fleetReady = role !== 'fleet_owner' || Boolean(selectedDriver)

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-[#e4d8c4] bg-[#0f1c2e] text-[#f6f1e7]">
        <div className="dash-banner mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="banner-brand">
            <div className="banner-brand-copy">
              <div className="banner-brand-row">
                <p className="display text-3xl leading-none">ToraMile</p>
                <LanguagePicker />
              </div>
              <p className="text-sm text-[#d8c7a4]">
                {user.displayName}
                {user.demo
                  ? t('dash.demoAccess')
                  : access?.accessExpiresAt
                    ? t('dash.accessThrough', { date: formatAccessDate(access.accessExpiresAt) })
                    : ''}
              </p>
            </div>
          </div>
          <div className="dash-banner-actions">
            {role === 'fleet_owner' && (
              <button
                type="button"
                className="cost-banner-btn"
                disabled={!selectedDriver}
                aria-label={t('dash.costParametersAria')}
                onClick={() => {
                  setHistoryOpen(false)
                  setCostParametersOpen(true)
                }}
              >
                {t('dash.costParameters')}
              </button>
            )}
            <div
              className="banner-summary"
              aria-label={
                role === 'fleet_owner'
                  ? t('dash.fleetBannerAria', {
                      miles: miles(bannerSummary.miles),
                      net: money(bannerSummary.net),
                    })
                  : undefined
              }
            >
              <span>
                <span className="banner-summary-kicker">{t('dash.totalMiles')}</span>
                <span className="banner-summary-value">{miles(bannerSummary.miles)}</span>
              </span>
              <span>
                <span className="banner-summary-kicker">{role === 'fleet_owner' ? t('dash.totalNetIncome') : t('dash.totalIncome')}</span>
                <span className="banner-summary-value net-figure">{money(bannerSummary.net)}</span>
              </span>
            </div>
            <button
              type="button"
              className="history-btn"
              aria-haspopup="dialog"
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen(true)}
            >
              {t('dash.history')}
            </button>
            <p className="role-badge">{roleLabel(role)}</p>
            <button type="button" className="rounded-lg border border-[#35506d] px-3 py-2" onClick={onLogout}>
              {t('dash.logOut')}
            </button>
          </div>
        </div>
      </header>

      <main className={`mx-auto grid max-w-7xl gap-5 px-4 py-6 ${role === 'fleet_owner' ? 'fleet-dashboard' : ''}`}>
        {role === 'fleet_owner' && (
          <DriversSidebar
            drivers={drivers}
            selectedId={selectedDriverId}
            fleetNet={fleetSummary.net}
            fleetMiles={fleetSummary.miles}
            fleetTrips={fleetSummary.trips}
            onSelect={selectDriver}
            onAdd={addDriver}
            onRemove={removeDriver}
          />
        )}
        <div className="grid gap-5">
          <section className="grid gap-3 md:grid-cols-3">
            <article className="ledger-card p-4">
              <p className="text-sm text-[#5d6b7a]">{t('dash.activeRole')}</p>
              <p className="display text-3xl">{roleLabel(role)}</p>
            </article>
            <article className="ledger-card p-4">
              <p className="text-sm text-[#5d6b7a]">{t('dash.loggedMiles')}</p>
              <p className="display text-3xl">{miles(summary.miles)}</p>
            </article>
            <article className="ledger-card p-4">
              <p className="text-sm text-[#5d6b7a]">{role === 'company_driver' ? t('dash.tripPayToDate') : t('dash.netIncomeToDate')}</p>
              <p className="net-figure display text-3xl">{money(summary.net)}</p>
            </article>
          </section>

          <div className="grid gap-5">
            <div className={role === 'company_driver' ? '' : 'w-full'}>
              <div className="w-full">
                {fleetReady ? (
                  <TripComposer
                    key={`${role}-${selectedDriver?.id ?? 'solo'}-${editingTrip?.id ?? 'new'}`}
                    role={role}
                    profile={profile}
                    accountKey={user.contact}
                    driverId={selectedDriver?.id}
                    driverName={selectedDriver?.name}
                    driverCostSetupComplete={selectedDriverCostSetupComplete}
                    costParametersOpen={costParametersOpen}
                    editingTrip={editingTrip}
                    onSave={addTrip}
                    onCancelEdit={startNewTrip}
                    onCostSetupComplete={markSelectedDriverCostSetupComplete}
                  />
                ) : (
                  <section className="ledger-card cost-scorecard p-6">
                    <h2 className="display text-4xl">{t('dash.addDriver')}</h2>
                    <p className="mt-2 text-base text-[#5d6b7a]">{t('dash.addDriverHint')}</p>
                  </section>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      {historyOpen && (
        <div className="history-drawer-backdrop" onClick={() => setHistoryOpen(false)}>
          <aside
            className="history-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="historical-data-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex justify-end">
              <button type="button" className="rounded-lg border border-[#e4d8c4] px-3 py-2 text-sm" onClick={() => setHistoryOpen(false)}>
                {t('dash.close')}
              </button>
            </div>
            <HistoryPanel
              role={role}
              trips={visibleTrips}
              driverScoped={role === 'fleet_owner'}
              onDelete={deleteTrip}
              onOpen={openTrip}
            />
          </aside>
        </div>
      )}
    </div>
  )
}
