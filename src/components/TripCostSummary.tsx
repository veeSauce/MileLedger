import { useState } from 'react'
import { DAYS_PER_MONTH, MILES_PER_DAY } from '../lib/calc'
import { money, tripDayLabel } from '../lib/format'
import type { TripExpenses } from '../types'
import { useLanguage } from '../i18n'
import { DieselPriceFallbackNotice } from './DieselPriceFallbackNotice'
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
  dieselFallbackNotice: boolean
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
  dieselFallbackNotice,
  dieselSource,
  onFuelPriceChange,
  showDriverSalary = false,
}: TripCostSummaryProps) {
  const { t } = useLanguage()
  const fixedCosts = [
    { key: 'summary.insurance' as const, monthly: monthlyInsurance, share: expenses.insurancePerTrip },
    { key: 'summary.eld' as const, monthly: monthlyEld, share: expenses.eldFee },
    { key: 'summary.equipment' as const, monthly: monthlyEquipment, share: expenses.equipmentCost },
    { key: 'summary.maintenance' as const, monthly: monthlyMaintenance, share: expenses.maintenancePerTrip ?? 0 },
  ]
  const fixedTripShare =
    expenses.insurancePerTrip + expenses.eldFee + expenses.equipmentCost + (expenses.maintenancePerTrip ?? 0)
  const [dieselDraft, setDieselDraft] = useState(String(expenses.fuelPrice))
  const [dieselFocused, setDieselFocused] = useState(false)
  const dieselShown = dieselFocused ? dieselDraft : String(expenses.fuelPrice)

  return (
    <aside className="ledger-card trip-cost-summary p-6" aria-labelledby="trip-summary-heading">
      <div className="rounded-2xl bg-[#ecfdf5] p-5 text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#047857]">{t('summary.netIncome')}</p>
        <p className="net-figure display text-5xl">{money(net)}</p>
        <p className="mt-2 text-sm text-[#5d6b7a]">
          {showDriverSalary
            ? t('summary.netMathDriver', {
                gross: money(gross),
                fixed: money(fixedTripShare),
                fuel: money(expenses.dieselCost),
                tolls: money(expenses.tolls),
                dispatch: money(expenses.dispatchAmount),
                salary: money(expenses.driverSalaryCost ?? 0),
              })
            : t('summary.netMath', {
                gross: money(gross),
                fixed: money(fixedTripShare),
                fuel: money(expenses.dieselCost),
                tolls: money(expenses.tolls),
                dispatch: money(expenses.dispatchAmount),
              })}
        </p>
      </div>

      <h2 id="trip-summary-heading" className="display mt-5 text-4xl">
        {t('summary.tripSummary')}
      </h2>
      <p className="mt-1 text-base text-[#5d6b7a]">{t('summary.itemized')}</p>
      <p className="mt-4 text-sm font-semibold">
        {t('summary.tripDays', { days: tripDayLabel(operatingDays), mpd: MILES_PER_DAY })}
      </p>
      <p className="mt-1 text-sm text-[#5d6b7a]">{t('summary.fixedExplain')}</p>
      <p className="mt-1 text-sm text-[#5d6b7a]">{t('summary.totalMiles', { miles: totalMiles })}</p>

      <div className="mt-4 grid gap-3">
        {fixedCosts.map((row) => (
          <div key={row.key} className="trip-cost-block">
            <p className="font-semibold">{t(row.key)}</p>
            <div className="trip-cost-line">
              <span>{t('summary.dailyRate')}</span>
              <span className="trip-cost-amount">{money(dailyRate(row.monthly))}</span>
            </div>
            <p className="text-sm text-[#5d6b7a]">{t('summary.perThirty', { amount: money(row.monthly) })}</p>
            <div className="trip-cost-line">
              <span>{t('summary.tripShare')}</span>
              <span className="trip-cost-amount">{money(row.share)}</span>
            </div>
            <p className="text-sm text-[#5d6b7a]">{t('summary.dailyTimesDays', { days: tripDayLabel(operatingDays) })}</p>
          </div>
        ))}
      </div>

      <dl className="mt-4 grid gap-2 text-sm">
        <div className="trip-cost-line">
          <dt>{t('summary.fuel')}</dt>
          <dd>{money(expenses.dieselCost)}</dd>
        </div>
        <div className="diesel-price-row">
          <p className="diesel-price-line">
            <span>
              {t('summary.perGal', { price: money(expenses.fuelPrice) })}
              {dieselSource
                ? ` · ${dieselSource}`
                : dieselWeek
                  ? t('summary.eiaWeek', { date: dieselWeek })
                  : dieselFallback
                    ? t('summary.eiaUnavailable')
                    : ''}
            </span>
            <DieselPriceInfo />
          </p>
          {dieselFallbackNotice && <DieselPriceFallbackNotice />}
          <label className="grid gap-1 text-sm font-semibold">
            {t('summary.overrideDiesel')}
            <input
              className={`field${dieselFallbackNotice ? ' field-diesel-fallback' : ''}`}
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
          <dt>{t('summary.tolls')}</dt>
          <dd>{money(expenses.tolls)}</dd>
        </div>
        <div className="trip-cost-line">
          <dt>{t('summary.dispatch')}</dt>
          <dd>{money(expenses.dispatchAmount)}</dd>
        </div>
        {showDriverSalary && (
          <div className="trip-cost-block">
            <p className="font-semibold">{t('summary.driverSalary')}</p>
            <div className="trip-cost-line">
              <span>
                {t('summary.salaryMath', {
                  rate: money(expenses.driverSalaryPerMile ?? 0),
                  miles: totalMiles,
                })}
              </span>
              <span className="trip-cost-amount">{money(expenses.driverSalaryCost ?? 0)}</span>
            </div>
          </div>
        )}
        <div className="trip-cost-line">
          <dt>{t('summary.gross')}</dt>
          <dd>{money(gross)}</dd>
        </div>
      </dl>
    </aside>
  )
}
