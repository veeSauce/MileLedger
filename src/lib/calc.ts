import type { CarrierProfile, EquipmentMode, Role, Trip, TripExpenses } from '../types'
import { clampNumber } from './format'

export function totalMiles(loaded: number, deadhead: number): number {
  return Math.max(0, clampNumber(loaded)) + Math.max(0, clampNumber(deadhead))
}

export function dieselCost(milesTotal: number, avgMpg: number, fuelPrice: number): number {
  if (avgMpg <= 0) return 0
  return (milesTotal / avgMpg) * fuelPrice
}

export const MILES_PER_DAY = 700
export const DAYS_PER_MONTH = 30

export function tripDays(milesTotal: number): number {
  return Math.ceil(Math.max(0, clampNumber(milesTotal)) / MILES_PER_DAY)
}

export function prorateMonthlyByMiles(monthly: number, milesTotal: number): number {
  return (Math.max(0, clampNumber(monthly)) / DAYS_PER_MONTH) * tripDays(milesTotal)
}

export function equipmentCost(options: {
  mode: EquipmentMode
  milesTotal: number
  usedTruckMonthly: number
  monthlyEquipment?: number
}): number {
  if (options.monthlyEquipment != null) return prorateMonthlyByMiles(options.monthlyEquipment, options.milesTotal)
  if (options.mode === 'skip') return 0
  if (options.mode === 'new') return 0.3 * options.milesTotal
  return prorateMonthlyByMiles(options.usedTruckMonthly, options.milesTotal)
}

export function buildExpenses(
  profile: CarrierProfile,
  milesTotal: number,
  gross: number,
  overrides: Partial<TripExpenses> = {},
): TripExpenses {
  const monthlyInsurance = overrides.monthlyInsurance ?? profile.monthlyInsurance
  const tripsPerMonth = overrides.tripsPerMonth ?? profile.tripsPerMonth
  const avgMpg = overrides.avgMpg ?? profile.avgMpg
  const fuelPrice = overrides.fuelPrice ?? profile.fuelPrice
  const dispatchPercent = overrides.dispatchPercent ?? profile.dispatchPercent
  const eldFee = overrides.eldFee ?? profile.eldFee
  const equipmentMode = overrides.equipmentMode ?? profile.equipmentMode
  const usedTruckPrice = overrides.usedTruckPrice ?? profile.usedTruckPrice
  const usedTruckMonthly = overrides.usedTruckMonthly ?? profile.usedTruckMonthly
  const tolls = overrides.tolls ?? 0
  const monthlyMaintenance = overrides.monthlyMaintenance ?? 0
  const monthlyEld = overrides.monthlyEld ?? eldFee
  const monthlyEquipment = overrides.monthlyEquipment
  const driverSalaryPerMile = Math.max(0, clampNumber(overrides.driverSalaryPerMile ?? 0))

  return {
    monthlyInsurance,
    tripsPerMonth,
    tripDays: tripDays(milesTotal),
    insurancePerTrip: prorateMonthlyByMiles(monthlyInsurance, milesTotal),
    tolls,
    avgMpg,
    fuelPrice,
    dieselCost: dieselCost(milesTotal, avgMpg, fuelPrice),
    dispatchPercent,
    dispatchAmount: gross * (dispatchPercent / 100),
    monthlyEld,
    eldFee: prorateMonthlyByMiles(monthlyEld, milesTotal),
    equipmentMode,
    usedTruckPrice,
    usedTruckMonthly,
    monthlyEquipment: monthlyEquipment ?? (equipmentMode === 'used' ? usedTruckMonthly : 0),
    equipmentCost:
      overrides.equipmentCost ??
      equipmentCost({
        mode: equipmentMode,
        milesTotal,
        usedTruckMonthly,
        monthlyEquipment,
      }),
    monthlyMaintenance,
    maintenancePerTrip: prorateMonthlyByMiles(monthlyMaintenance, milesTotal),
    driverSalaryPerMile,
    driverSalaryCost: milesTotal * driverSalaryPerMile,
  }
}

export function driverSalaryCost(milesTotal: number, driverSalaryPerMile: number): number {
  return Math.max(0, clampNumber(milesTotal)) * Math.max(0, clampNumber(driverSalaryPerMile))
}

export function expenseTotal(expenses: TripExpenses): number {
  return (
    expenses.insurancePerTrip +
    expenses.tolls +
    expenses.dieselCost +
    expenses.dispatchAmount +
    expenses.eldFee +
    expenses.equipmentCost +
    (expenses.maintenancePerTrip ?? 0) +
    (expenses.driverSalaryCost ?? 0)
  )
}

export function netIncome(gross: number, expenses: TripExpenses): number {
  return gross - expenseTotal(expenses)
}

export function tripPay(milesTotal: number, rate: number): number {
  return milesTotal * rate
}

export function headlineAmount(trip: Trip, role: Role): number {
  return role === 'company_driver' ? trip.tripPay : trip.netIncome
}

export interface MonthlyFixedCosts {
  insurance: number
  eld: number
  equipment: number
  maintenance: number
}

export function tripMonthlyFixedCosts(trip: Trip): MonthlyFixedCosts {
  const expenses = trip.expenses
  return {
    insurance: Math.max(0, clampNumber(expenses.monthlyInsurance)),
    eld: Math.max(0, clampNumber(expenses.monthlyEld ?? 0)),
    equipment: Math.max(
      0,
      clampNumber(
        expenses.monthlyEquipment ?? (expenses.equipmentMode === 'used' ? expenses.usedTruckMonthly : 0),
      ),
    ),
    maintenance: Math.max(0, clampNumber(expenses.monthlyMaintenance ?? 0)),
  }
}

export function monthlyFixedTotal(costs: MonthlyFixedCosts): number {
  return costs.insurance + costs.eld + costs.equipment + costs.maintenance
}

export function dailyFixedCost(costs: MonthlyFixedCosts): number {
  return monthlyFixedTotal(costs) / DAYS_PER_MONTH
}

export function periodFixedDeduction(period: 'weekly' | 'monthly', costs: MonthlyFixedCosts): number {
  const days = period === 'weekly' ? 7 : 30
  return dailyFixedCost(costs) * days
}

export function periodSummaryNet(options: {
  role: Role
  period: 'weekly' | 'monthly' | 'total'
  tripNets: number[]
  monthlyFixed: MonthlyFixedCosts
}): { tripNetTotal: number; fixedDeduction: number; net: number; deductionDays: number } {
  const tripNetTotal = options.tripNets.reduce((sum, value) => sum + value, 0)
  const period = options.period
  const applies = (period === 'weekly' || period === 'monthly') && options.tripNets.length > 0
  if (!applies || (period !== 'weekly' && period !== 'monthly')) {
    return { tripNetTotal, fixedDeduction: 0, net: tripNetTotal, deductionDays: 0 }
  }
  const monthlyFixed =
    options.role === 'company_driver'
      ? { insurance: 0, eld: 0, equipment: 0, maintenance: 0 }
      : options.monthlyFixed
  const deductionDays = period === 'weekly' ? 7 : 30
  const fixedDeduction = periodFixedDeduction(period, monthlyFixed)
  return {
    tripNetTotal,
    fixedDeduction,
    net: tripNetTotal - fixedDeduction,
    deductionDays,
  }
}

export function defaultProfile(role: Role): CarrierProfile {
  return {
    mcNumber: role === 'company_driver' ? 'MC-441928' : role === 'fleet_owner' ? 'MC-772104' : 'MC-618330',
    dotNumber: role === 'company_driver' ? 'DOT 2291844' : role === 'fleet_owner' ? 'DOT 3188201' : 'DOT 2744190',
    insurance: 'National Indemnity · Policy NI-88421 · Exp 08/2027',
    payRatePerMile: 0.64,
    monthlyInsurance: role === 'fleet_owner' ? 4200 : 1480,
    tripsPerMonth: role === 'fleet_owner' ? 42 : 16,
    avgMpg: 6.4,
    fuelPrice: 3.79,
    dispatchPercent: 12,
    eldFee: 18,
    equipmentMode: 'skip',
    usedTruckPrice: 68000,
    usedTruckMonthly: 1650,
    defaultDeadhead: 38,
    defaultTruckUnit: role === 'fleet_owner' ? 'T-101' : '',
    defaultDriverName: role === 'fleet_owner' ? 'Marcus Hale' : '',
  }
}

export function emptyExpenses(profile: CarrierProfile): TripExpenses {
  return buildExpenses(profile, 0, 0)
}
