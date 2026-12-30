import { useState } from 'react'
import { DAYS_PER_MONTH, MILES_PER_DAY } from '../lib/calc'
import { money, tripDayLabel } from '../lib/format'
import type { TripExpenses } from '../types'
import { DieselPriceInfo } from './DieselPriceInfo'

interface TripCostSummaryProps {
  operatingDays: number
  totalMiles: number
  monthlyInsurance: number
  monthlyEld: number
  monthlyEquipment: number
  monthlyMaintenance: number
  expenses: TripExpenses
  gross: number
  net: number
  dieselWeek: string | null
  dieselFallback: boolean
  dieselSource: string | null
  onFuelPriceChange: (value: number) => void
  showDriverSalary?: boolean
}

function dailyRate(monthly: number): number {
  return Math.max(0, monthly) / DAYS_PER_MONTH
}

export function TripCostSummary({
  operatingDays,
  totalMiles,
  monthlyInsurance,
  monthlyEld,
  monthlyEquipment,
  monthlyMaintenance,
  expenses,
  gross,
  net,
  dieselWeek,
  dieselFallback,
  dieselSource,
  onFuelPriceChange,
  showDriverSalary = false,
}: TripCostSummaryProps) {
  const fixedCosts = [
    { label: 'Insurance', monthly: monthlyInsurance, share: expenses.insurancePerTrip },
    { label: 'ELD', monthly: monthlyEld, share: expenses.eldFee },
    { label: 'Equipment', monthly: monthlyEquipment, share: expenses.equipmentCost },
    { label: 'Maintenance', monthly: monthlyMaintenance, share: expenses.maintenancePerTrip ?? 0 },
  ]
  const fixedTripShare =
    expenses.insurancePerTrip + expenses.eldFee + expenses.equipmentCost + (expenses.maintenancePerTrip ?? 0)
  const [dieselDraft, setDieselDraft] = useState(String(expenses.fuelPrice))
  const [dieselFocused, setDieselFocused] = useState(false)
  const dieselShown = dieselFocused ? dieselDraft : String(expenses.fuelPrice)

  return (
    <aside className="ledger-card trip-cost-summary p-6" aria-labelledby="trip-summary-heading">
      <div className="rounded-2xl bg-[#ecfdf5] p-5 text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#047857]">Net Income</p>
        <p className="net-figure display text-5xl">{money(net)}</p>
        <p className="mt-2 text-sm text-[#5d6b7a]">
          Gross {money(gross)} − fixed costs {money(fixedTripShare)} − fuel {money(expenses.dieselCost)} − tolls{' '}
          {money(expenses.tolls)} − dispatch {money(expenses.dispatchAmount)}
          {showDriverSalary ? ` − driver salary ${money(expenses.driverSalaryCost ?? 0)}` : ''}
        </p>
      </div>

      <h2 id="trip-summary-heading" className="display mt-5 text-4xl">
        Trip summary
      </h2>
      <p className="mt-1 text-base text-[#5d6b7a]">Itemized cost per day</p>
      <p className="mt-4 text-sm font-semibold">
        Trip Days {tripDayLabel(operatingDays)} at {MILES_PER_DAY} mi/day
      </p>
      <p className="mt-1 text-sm text-[#5d6b7a]">
        Daily fixed cost = monthly cost / 30. Trip days = total miles / 700, rounded up. Trip share = daily cost ×
        trip days.
      </p>
      <p className="mt-1 text-sm text-[#5d6b7a]">Total miles {totalMiles}</p>

      <div className="mt-4 grid gap-3">
        {fixedCosts.map((row) => (
          <div key={row.label} className="trip-cost-block">
            <p className="font-semibold">{row.label}</p>
            <div className="trip-cost-line">
              <span>Daily rate</span>
              <span className="trip-cost-amount">{money(dailyRate(row.monthly))}</span>
            </div>
            <p className="text-sm text-[#5d6b7a]">{money(row.monthly)} / 30</p>
            <div className="trip-cost-line">
              <span>Trip share</span>
              <span className="trip-cost-amount">{money(row.share)}</span>
            </div>
            <p className="text-sm text-[#5d6b7a]">Daily rate × {tripDayLabel(operatingDays)}</p>
          </div>
        ))}
      </div>

      <dl className="mt-4 grid gap-2 text-sm">
        <div className="trip-cost-line">
          <dt>Fuel</dt>
          <dd>{money(expenses.dieselCost)}</dd>
        </div>
        <div className="diesel-price-row">
          <p className="diesel-price-line">
            <span>
              {money(expenses.fuelPrice)}/gal
              {dieselSource
                ? ` · ${dieselSource}`
                : dieselWeek
                  ? ` · EIA week of ${dieselWeek}`
                  : dieselFallback
                    ? ' · EIA price unavailable'
                    : ''}
            </span>
            <DieselPriceInfo />
          </p>
          <label className="grid gap-1 text-sm font-semibold">
            Override diesel $/gal
            <input
              className="field"
              inputMode="decimal"
              value={dieselShown}
              onFocus={() => {
                setDieselFocused(true)
                setDieselDraft(String(expenses.fuelPrice))
              }}
              onChange={(event) => {
                const next = event.target.value
                if (next !== '' && !/^\d*\.?\d*$/.test(next)) return
                setDieselDraft(next)
                const parsed = Number(next)
                if (next !== '' && next !== '.' && Number.isFinite(parsed) && parsed >= 0) onFuelPriceChange(parsed)
              }}
              onBlur={() => {
                setDieselFocused(false)
                setDieselDraft(String(expenses.fuelPrice))
              }}
            />
          </label>
        </div>
        <div className="trip-cost-line">
          <dt>Tolls</dt>
          <dd>{money(expenses.tolls)}</dd>
        </div>
        <div className="trip-cost-line">
          <dt>Dispatch</dt>
          <dd>{money(expenses.dispatchAmount)}</dd>
        </div>
        {showDriverSalary && (
          <div className="trip-cost-block">
            <p className="font-semibold">Driver Salary</p>
            <div className="trip-cost-line">
              <span>
                {money(expenses.driverSalaryPerMile ?? 0)}/mi × {totalMiles}
              </span>
              <span className="trip-cost-amount">{money(expenses.driverSalaryCost ?? 0)}</span>
            </div>
          </div>
        )}
        <div className="trip-cost-line">
          <dt>Gross</dt>
          <dd>{money(gross)}</dd>
        </div>
      </dl>
    </aside>
  )
}
