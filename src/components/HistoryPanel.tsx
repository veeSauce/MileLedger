import { useMemo, useState } from 'react'
import type { PeriodFilter, Role, Trip } from '../types'
import { useLanguage } from '../i18n'
import {
  dailyFixedCost,
  expenseTotal,
  headlineAmount,
  monthlyFixedTotal,
  periodSummaryNet,
  tripDays,
  tripMonthlyFixedCosts,
} from '../lib/calc'
import { miles, money, shortDate, tripDayLabel } from '../lib/format'
import {
  defaultMonthKey,
  defaultWeekStart,
  monthKeysForTrips,
  monthLabel,
  tripInMonth,
  tripInWeek,
  weekLabel,
  weekStartsForTrips,
} from '../lib/historyPeriods'
import { DieselPriceInfo } from './DieselPriceInfo'

interface HistoryPanelProps {
  role: Role
  trips: Trip[]
  driverScoped?: boolean
  onDelete: (id: string) => void
  onOpen: (trip: Trip) => void
}

export function HistoryPanel({ role, trips, driverScoped = false, onDelete, onOpen }: HistoryPanelProps) {
  const { t } = useLanguage()
  const [period, setPeriod] = useState<PeriodFilter>('weekly')
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
  const tripDates = useMemo(() => trips.map((trip) => trip.date), [trips])
  const monthOptions = useMemo(() => monthKeysForTrips(tripDates), [tripDates])
  const weekOptions = useMemo(() => weekStartsForTrips(tripDates), [tripDates])
  const [selectedMonth, setSelectedMonth] = useState(() => defaultMonthKey(tripDates))
  const [selectedWeek, setSelectedWeek] = useState(() => defaultWeekStart(tripDates))
  const activeMonth = monthOptions.includes(selectedMonth) ? selectedMonth : defaultMonthKey(tripDates)
  const activeWeek = weekOptions.includes(selectedWeek) ? selectedWeek : defaultWeekStart(tripDates)

  const visible = useMemo(() => {
    const filtered = trips.filter((trip) => {
      if (period === 'total') return true
      if (period === 'monthly') return tripInMonth(trip.date, activeMonth)
      return tripInWeek(trip.date, activeWeek)
    })
    return filtered.sort((a, b) => b.date.localeCompare(a.date))
  }, [activeMonth, activeWeek, period, trips])

  const totals = useMemo(() => {
    return visible.reduce(
      (acc, trip) => {
        acc.miles += trip.totalMiles
        acc.loaded += trip.loadedMiles
        acc.deadhead += trip.deadheadMiles
        acc.gross += trip.grossTripPrice
        acc.insurance += trip.expenses.insurancePerTrip
        acc.tolls += trip.expenses.tolls
        acc.diesel += trip.expenses.dieselCost
        acc.dispatch += trip.expenses.dispatchAmount
        acc.eld += trip.expenses.eldFee
        acc.equipment += trip.expenses.equipmentCost
        acc.maintenance += trip.expenses.maintenancePerTrip ?? 0
        acc.driverSalary += trip.expenses.driverSalaryCost ?? 0
        acc.net += headlineAmount(trip, role)
        return acc
      },
      {
        miles: 0,
        loaded: 0,
        deadhead: 0,
        gross: 0,
        insurance: 0,
        tolls: 0,
        diesel: 0,
        dispatch: 0,
        eld: 0,
        equipment: 0,
        maintenance: 0,
        driverSalary: 0,
        net: 0,
      },
    )
  }, [role, visible])

  const periodCosts = useMemo(() => {
    if (role === 'company_driver') return { insurance: 0, eld: 0, equipment: 0, maintenance: 0 }
    const latest = visible[0]
    return latest
      ? tripMonthlyFixedCosts(latest)
      : { insurance: 0, eld: 0, equipment: 0, maintenance: 0 }
  }, [role, visible])

  const periodSummary = useMemo(
    () =>
      periodSummaryNet({
        role,
        period,
        tripNets: visible.map((trip) => headlineAmount(trip, role)),
        monthlyFixed: periodCosts,
      }),
    [period, periodCosts, role, visible],
  )

  const fleetRollup = useMemo(() => {
    if (role !== 'fleet_owner') return []
    const map = new Map<string, { unit: string; driver: string; miles: number; net: number; trips: number }>()
    for (const trip of visible) {
      const key = `${trip.truckUnit}|${trip.driverName}`
      const current = map.get(key) ?? {
        unit: trip.truckUnit || t('role.unassigned'),
        driver: trip.driverName || t('role.unassigned'),
        miles: 0,
        net: 0,
        trips: 0,
      }
      current.miles += trip.totalMiles
      current.net += trip.netIncome
      current.trips += 1
      map.set(key, current)
    }
    return [...map.values()]
  }, [role, t, visible])

  const periodWord = period === 'weekly' ? t('history.weeklyWord') : t('history.monthlyWord')

  return (
    <section className="ledger-card scroll-mt-24 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="historical-data-title" className="display text-3xl">{t('history.title')}</h2>
          <p className="text-sm text-[#5d6b7a]">
            {role === 'company_driver' ? t('history.subtitlePay') : t('history.subtitleNet')}
          </p>
        </div>
        <div className="flex gap-2">
          {(['weekly', 'monthly', 'total'] as PeriodFilter[]).map((value) => (
            <button
              key={value}
              type="button"
              className={`chip ${period === value ? 'chip-active' : ''}`}
              onClick={() => setPeriod(value)}
            >
              {value === 'weekly' ? t('history.weekly') : value === 'monthly' ? t('history.monthly') : t('history.total')}
            </button>
          ))}
        </div>
      </div>

      {period !== 'total' && (
        <label className="history-period-picker mt-4 grid gap-1 text-sm font-semibold">
          {period === 'weekly' ? t('history.week') : t('history.month')}
          <select
            className="field"
            value={period === 'weekly' ? activeWeek : activeMonth}
            onChange={(event) => {
              if (period === 'weekly') setSelectedWeek(event.target.value)
              else setSelectedMonth(event.target.value)
            }}
          >
            {(period === 'weekly' ? weekOptions : monthOptions).map((value) => (
              <option key={value} value={value}>
                {period === 'weekly' ? weekLabel(value) : monthLabel(value)}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="mt-4 grid gap-3">
        <div className="rounded-2xl bg-[#f6f1e7] p-4">
          <p className="text-sm text-[#5d6b7a]">{t('history.totalMiles')}</p>
          <p className="display text-3xl whitespace-nowrap">{miles(totals.miles)}</p>
          <p className="text-sm whitespace-nowrap">
            {t('history.loadedDeadhead', { loaded: miles(totals.loaded), deadhead: miles(totals.deadhead) })}
          </p>
        </div>
        <div className="rounded-2xl bg-[#f6f1e7] p-4">
          <p className="text-sm text-[#5d6b7a]">{t('history.trips')}</p>
          <p className="display text-3xl">{visible.length}</p>
          <p className="text-sm">{t('history.gross', { amount: money(totals.gross) })}</p>
        </div>
        <div className="rounded-2xl bg-[#ecfdf5] p-4">
          <p className="text-sm text-[#5d6b7a]">{role === 'company_driver' ? t('history.periodTripPay') : t('history.periodNet')}</p>
          <p className="net-figure display text-3xl">{money(periodSummary.net)}</p>
        </div>
      </div>

      {(role !== 'company_driver' || periodSummary.deductionDays > 0) && (
        <div className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
          {role !== 'company_driver' && (
            <>
              <p>{t('history.insurance', { amount: money(totals.insurance) })}</p>
              <p>{t('history.tolls', { amount: money(totals.tolls) })}</p>
              <p>{t('history.diesel', { amount: money(totals.diesel) })}</p>
              <p>{t('history.dispatch', { amount: money(totals.dispatch) })}</p>
              <p>{t('history.eld', { amount: money(totals.eld) })}</p>
              <p>{t('history.equipment', { amount: money(totals.equipment) })}</p>
              <p>{t('history.maintenance', { amount: money(totals.maintenance) })}</p>
              {role === 'fleet_owner' && <p>{t('history.driverSalary', { amount: money(totals.driverSalary) })}</p>}
            </>
          )}
          {periodSummary.deductionDays > 0 && (
            <>
              <p className="sm:col-span-3">
                {role === 'company_driver'
                  ? t('history.tripPayAmount', { amount: money(periodSummary.tripNetTotal) })
                  : t('history.tripNetAmount', { amount: money(periodSummary.tripNetTotal) })}
              </p>
              <p className="sm:col-span-3">
                {t('history.dailyFixed', {
                  daily: money(dailyFixedCost(periodCosts)),
                  insurance: money(periodCosts.insurance),
                  eld: money(periodCosts.eld),
                  equipment: money(periodCosts.equipment),
                  maintenance: money(periodCosts.maintenance),
                })}
              </p>
              <p className="sm:col-span-3">
                {period === 'weekly'
                  ? t('history.weeklyDeduction', {
                      days: periodSummary.deductionDays,
                      amount: money(periodSummary.fixedDeduction),
                    })
                  : t('history.monthlyDeduction', {
                      days: periodSummary.deductionDays,
                      amount: money(periodSummary.fixedDeduction),
                      monthTotal: money(monthlyFixedTotal(periodCosts)),
                    })}
              </p>
              <p className="sm:col-span-3">
                {role === 'company_driver'
                  ? t('history.periodPayMath', {
                      net: money(periodSummary.net),
                      tripNet: money(periodSummary.tripNetTotal),
                      period: periodWord,
                      deduction: money(periodSummary.fixedDeduction),
                    })
                  : t('history.periodNetMath', {
                      net: money(periodSummary.net),
                      tripNet: money(periodSummary.tripNetTotal),
                      period: periodWord,
                      deduction: money(periodSummary.fixedDeduction),
                    })}
              </p>
            </>
          )}
        </div>
      )}

      {!driverScoped && fleetRollup.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <h3 className="display text-2xl">{t('history.fleetRollup')}</h3>
          <table className="mt-2 w-full text-left text-sm">
            <thead>
              <tr className="text-[#5d6b7a]">
                <th className="py-2">{t('history.unit')}</th>
                <th>{t('history.driver')}</th>
                <th>{t('history.trips')}</th>
                <th>{t('history.miles')}</th>
                <th>{t('history.netIncome')}</th>
              </tr>
            </thead>
            <tbody>
              {fleetRollup.map((row) => (
                <tr key={`${row.unit}-${row.driver}`} className="border-t border-[#e4d8c4]">
                  <td className="py-2">{row.unit}</td>
                  <td>{row.driver}</td>
                  <td>{row.trips}</td>
                  <td>{miles(row.miles)}</td>
                  <td className="net-figure">{money(row.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-4 grid gap-3">
        {visible.map((trip) => (
          <article
            key={trip.id}
            className="history-trip-card rounded-2xl border border-[#e4d8c4] p-4"
            role="button"
            tabIndex={0}
            onClick={() => onOpen(trip)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onOpen(trip)
              }
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm text-[#5d6b7a]">{shortDate(trip.date)}</p>
                <p className="font-semibold">
                  {trip.origin} → {trip.destination}
                </p>
                <p className="text-sm">
                  {t('history.loadedLine', {
                    loaded: miles(trip.loadedMiles),
                    deadhead: miles(trip.deadheadMiles),
                    total: miles(trip.totalMiles),
                  })}
                </p>
                {role === 'fleet_owner' && trip.driverName && (
                  <p className="text-sm text-[#5d6b7a]">{trip.driverName}</p>
                )}
              </div>
              <div className="text-right">
                <p className="text-sm">{role === 'company_driver' ? t('history.tripPay') : t('history.netIncome')}</p>
                <p className="net-figure display text-3xl">{money(headlineAmount(trip, role))}</p>
                <div className="mt-2 flex justify-end gap-3 text-sm text-[#5d6b7a]">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      onOpen(trip)
                    }}
                  >
                    {t('history.edit')}
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      setPendingDeleteId(trip.id)
                    }}
                  >
                    {t('history.delete')}
                  </button>
                </div>
              </div>
            </div>
            {role !== 'company_driver' && (
              <div className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
                <p>{t('history.grossAmount', { amount: money(trip.grossTripPrice) })}</p>
                <p>
                  {t('history.tripDays', {
                    days: tripDayLabel(
                      trip.expenses.tripDays == null
                        ? tripDays(trip.totalMiles)
                        : Math.ceil(Math.max(0, trip.expenses.tripDays)),
                    ),
                  })}
                </p>
                <p>
                  {t('history.insuranceTrip', {
                    monthly: money(trip.expenses.monthlyInsurance),
                    share: money(trip.expenses.insurancePerTrip),
                  })}
                </p>
                <p>{t('history.tolls', { amount: money(trip.expenses.tolls) })}</p>
                <p>
                  {t('history.dieselLine', {
                    cost: money(trip.expenses.dieselCost),
                    mpg: trip.expenses.avgMpg,
                    price: money(trip.expenses.fuelPrice),
                  })}{' '}
                  <DieselPriceInfo />
                </p>
                <p>
                  {t('history.dispatchLine', {
                    percent: trip.expenses.dispatchPercent,
                    amount: money(trip.expenses.dispatchAmount),
                  })}
                </p>
                <p>
                  {t('history.eldTrip', {
                    monthly: money(trip.expenses.monthlyEld ?? trip.expenses.eldFee),
                    share: money(trip.expenses.eldFee),
                  })}
                </p>
                <p>
                  {t('history.equipmentTrip', {
                    monthly: money(trip.expenses.monthlyEquipment ?? trip.expenses.equipmentCost),
                    share: money(trip.expenses.equipmentCost),
                  })}
                </p>
                <p>
                  {t('history.maintenanceTrip', {
                    monthly: money(trip.expenses.monthlyMaintenance ?? 0),
                    share: money(trip.expenses.maintenancePerTrip ?? 0),
                  })}
                </p>
                {role === 'fleet_owner' && (
                  <p>
                    {t('history.salaryLine', {
                      rate: money(trip.expenses.driverSalaryPerMile ?? 0),
                      miles: trip.totalMiles,
                      cost: money(trip.expenses.driverSalaryCost ?? 0),
                    })}
                  </p>
                )}
                <p>{t('history.expenseTotal', { amount: money(expenseTotal(trip.expenses)) })}</p>
              </div>
            )}
          </article>
        ))}
        {visible.length === 0 && (
          <p className="text-sm text-[#5d6b7a]">
            {trips.length === 0
              ? t('history.empty')
              : period === 'monthly'
                ? t('history.emptyMonth', { period: monthLabel(activeMonth) })
                : period === 'weekly'
                  ? t('history.emptyWeek', { period: weekLabel(activeWeek) })
                  : t('history.emptyPeriod')}
          </p>
        )}
      </div>
      {pendingDeleteId && (
        <div className="delete-confirm-backdrop">
          <div
            className="delete-confirm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-confirm-title"
          >
            <p id="delete-confirm-title" className="text-lg font-semibold">
              {t('history.deleteConfirm')}
            </p>
            <div className="delete-confirm-actions">
              <button type="button" className="btn-block btn-ghost" onClick={() => setPendingDeleteId(null)}>
                {t('history.cancel')}
              </button>
              <button
                type="button"
                className="btn-block btn-primary"
                onClick={() => {
                  onDelete(pendingDeleteId)
                  setPendingDeleteId(null)
                }}
              >
                {t('history.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
