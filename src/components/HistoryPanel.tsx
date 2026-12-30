import { useMemo, useState } from 'react'
import type { PeriodFilter, Role, Trip } from '../types'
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
        unit: trip.truckUnit || 'Unassigned',
        driver: trip.driverName || 'Unassigned',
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
  }, [role, visible])

  return (
    <section className="ledger-card scroll-mt-24 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="historical-data-title" className="display text-3xl">Historical Data</h2>
          <p className="text-sm text-[#5d6b7a]">Miles, lanes, expenses, and {role === 'company_driver' ? 'trip pay' : 'net income'}.</p>
        </div>
        <div className="flex gap-2">
          {(['weekly', 'monthly', 'total'] as PeriodFilter[]).map((value) => (
            <button
              key={value}
              type="button"
              className={`chip ${period === value ? 'chip-active' : ''}`}
              onClick={() => setPeriod(value)}
            >
              {value[0].toUpperCase() + value.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {period !== 'total' && (
        <label className="history-period-picker mt-4 grid gap-1 text-sm font-semibold">
          {period === 'weekly' ? 'Week' : 'Month'}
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
          <p className="text-sm text-[#5d6b7a]">Total miles</p>
          <p className="display text-3xl whitespace-nowrap">{miles(totals.miles)}</p>
          <p className="text-sm whitespace-nowrap">Loaded {miles(totals.loaded)} · Deadhead {miles(totals.deadhead)}</p>
        </div>
        <div className="rounded-2xl bg-[#f6f1e7] p-4">
          <p className="text-sm text-[#5d6b7a]">Trips</p>
          <p className="display text-3xl">{visible.length}</p>
          <p className="text-sm">Gross {money(totals.gross)}</p>
        </div>
        <div className="rounded-2xl bg-[#ecfdf5] p-4">
          <p className="text-sm text-[#5d6b7a]">{role === 'company_driver' ? 'Period trip pay' : 'Period net income'}</p>
          <p className="net-figure display text-3xl">{money(periodSummary.net)}</p>
        </div>
      </div>

      {(role !== 'company_driver' || periodSummary.deductionDays > 0) && (
        <div className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
          {role !== 'company_driver' && (
            <>
              <p>Insurance {money(totals.insurance)}</p>
              <p>Tolls {money(totals.tolls)}</p>
              <p>Diesel {money(totals.diesel)}</p>
              <p>Dispatch {money(totals.dispatch)}</p>
              <p>ELD {money(totals.eld)}</p>
              <p>Equipment {money(totals.equipment)}</p>
              <p>Maintenance {money(totals.maintenance)}</p>
              {role === 'fleet_owner' && <p>Driver Salary {money(totals.driverSalary)}</p>}
            </>
          )}
          {periodSummary.deductionDays > 0 && (
            <>
              <p className="sm:col-span-3">
                {role === 'company_driver' ? 'Trip pay' : 'Trip net income'} {money(periodSummary.tripNetTotal)}
              </p>
              <p className="sm:col-span-3">
                Daily fixed cost {money(dailyFixedCost(periodCosts))} = ({money(periodCosts.insurance)} insurance +{' '}
                {money(periodCosts.eld)} ELD + {money(periodCosts.equipment)} equipment + {money(periodCosts.maintenance)}{' '}
                maintenance) / 30
              </p>
              <p className="sm:col-span-3">
                {period === 'weekly' ? 'Weekly' : 'Monthly'} fixed-cost deduction ({periodSummary.deductionDays} days){' '}
                {money(periodSummary.fixedDeduction)} = daily fixed cost × {periodSummary.deductionDays}
                {period === 'monthly' ? ` = ${money(monthlyFixedTotal(periodCosts))}` : ''}
              </p>
              <p className="sm:col-span-3">
                {role === 'company_driver' ? 'Period trip pay' : 'Period net income'} {money(periodSummary.net)} ={' '}
                {role === 'company_driver' ? 'trip pay' : 'trip net income'} {money(periodSummary.tripNetTotal)} −{' '}
                {period === 'weekly' ? 'weekly' : 'monthly'} fixed-cost deduction {money(periodSummary.fixedDeduction)}
              </p>
            </>
          )}
        </div>
      )}

      {!driverScoped && fleetRollup.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <h3 className="display text-2xl">Fleet rollup</h3>
          <table className="mt-2 w-full text-left text-sm">
            <thead>
              <tr className="text-[#5d6b7a]">
                <th className="py-2">Unit</th>
                <th>Driver</th>
                <th>Trips</th>
                <th>Miles</th>
                <th>Net income</th>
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
                  {miles(trip.loadedMiles)} loaded + {miles(trip.deadheadMiles)} deadhead = {miles(trip.totalMiles)}
                </p>
                {role === 'fleet_owner' && trip.driverName && (
                  <p className="text-sm text-[#5d6b7a]">{trip.driverName}</p>
                )}
              </div>
              <div className="text-right">
                <p className="text-sm">{role === 'company_driver' ? 'Trip pay' : 'Net income'}</p>
                <p className="net-figure display text-3xl">{money(headlineAmount(trip, role))}</p>
                <div className="mt-2 flex justify-end gap-3 text-sm text-[#5d6b7a]">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      onOpen(trip)
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      setPendingDeleteId(trip.id)
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
            {role !== 'company_driver' && (
              <div className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
                <p>Gross {money(trip.grossTripPrice)}</p>
                <p>
                  Trip Days{' '}
                  {tripDayLabel(
                    trip.expenses.tripDays == null
                      ? tripDays(trip.totalMiles)
                      : Math.ceil(Math.max(0, trip.expenses.tripDays)),
                  )}{' '}
                  at 700 mi/day
                </p>
                <p>
                  Insurance {money(trip.expenses.monthlyInsurance)} / mo → {money(trip.expenses.insurancePerTrip)}
                </p>
                <p>Tolls {money(trip.expenses.tolls)}</p>
                <p>
                  Diesel {money(trip.expenses.dieselCost)} ({trip.expenses.avgMpg} MPG · {money(trip.expenses.fuelPrice)}
                  /gal <DieselPriceInfo />)
                </p>
                <p>
                  Dispatch {trip.expenses.dispatchPercent}% = {money(trip.expenses.dispatchAmount)}
                </p>
                <p>
                  ELD {money(trip.expenses.monthlyEld ?? trip.expenses.eldFee)} / mo → {money(trip.expenses.eldFee)}
                </p>
                <p>
                  Equipment {money(trip.expenses.monthlyEquipment ?? trip.expenses.equipmentCost)} / mo →{' '}
                  {money(trip.expenses.equipmentCost)}
                </p>
                <p>
                  Maintenance {money(trip.expenses.monthlyMaintenance ?? 0)} / mo → {money(trip.expenses.maintenancePerTrip ?? 0)}
                </p>
                {role === 'fleet_owner' && (
                  <p>
                    Driver Salary {money(trip.expenses.driverSalaryPerMile ?? 0)}/mi × {trip.totalMiles} ={' '}
                    {money(trip.expenses.driverSalaryCost ?? 0)}
                  </p>
                )}
                <p>Expense total {money(expenseTotal(trip.expenses))}</p>
              </div>
            )}
          </article>
        ))}
        {visible.length === 0 && (
          <p className="text-sm text-[#5d6b7a]">
            {trips.length === 0
              ? 'No trips logged yet. Save a trip to start your history.'
              : period === 'monthly'
                ? `No trips in ${monthLabel(activeMonth)}.`
                : period === 'weekly'
                  ? `No trips in ${weekLabel(activeWeek)}.`
                  : 'No trips in this period yet.'}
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
              Are you sure you want to delete?
            </p>
            <div className="delete-confirm-actions">
              <button type="button" className="btn-block btn-ghost" onClick={() => setPendingDeleteId(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-block btn-primary"
                onClick={() => {
                  onDelete(pendingDeleteId)
                  setPendingDeleteId(null)
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
