import assert from 'node:assert/strict'
import {
  DAYS_PER_MONTH,
  MILES_PER_DAY,
  buildExpenses,
  defaultProfile,
  dailyFixedCost,
  driverSalaryCost,
  monthlyFixedTotal,
  netIncome,
  periodSummaryNet,
  prorateMonthlyByMiles,
  tripMonthlyFixedCosts,
  totalMiles,
  tripDays,
} from './calc.ts'

const loadedMiles = 900
const deadheadMiles = 80
const milesTotal = totalMiles(loadedMiles, deadheadMiles)
assert.equal(milesTotal, 980)
assert.equal(MILES_PER_DAY, 700)
assert.equal(DAYS_PER_MONTH, 30)
assert.equal(tripDays(0), 0)
assert.equal(tripDays(1), 1)
assert.equal(tripDays(700), 1)
assert.equal(tripDays(701), 2)
assert.equal(tripDays(1400), 2)
assert.equal(tripDays(1401), 3)
assert.equal(tripDays(2100), 3)
assert.equal(tripDays(milesTotal), 2)
assert.equal(prorateMonthlyByMiles(1500, milesTotal), (1500 / 30) * 2)

const profile = defaultProfile('owner_driver')
const expenses = buildExpenses(profile, milesTotal, 2450, {
  monthlyInsurance: 1500,
  monthlyEld: 90,
  monthlyEquipment: 1800,
  monthlyMaintenance: 300,
  tolls: 86,
  avgMpg: 6,
  fuelPrice: 4,
  dispatchPercent: 10,
  equipmentMode: 'skip',
})

assert.equal(expenses.tripDays, 2)
assert.equal(expenses.insurancePerTrip, (1500 / 30) * 2)
assert.equal(expenses.eldFee, (90 / 30) * 2)
assert.equal(expenses.equipmentCost, (1800 / 30) * 2)
assert.equal(expenses.maintenancePerTrip, (300 / 30) * 2)
assert.equal(expenses.dieselCost, (980 / 6) * 4)
assert.equal(expenses.tolls, 86)
assert.equal(expenses.dispatchAmount, 2450 * 0.1)
assert.equal(expenses.driverSalaryPerMile, 0)
assert.equal(expenses.driverSalaryCost, 0)

const fixed =
  expenses.insurancePerTrip + expenses.eldFee + expenses.equipmentCost + (expenses.maintenancePerTrip ?? 0)
assert.ok(
  Math.abs(netIncome(2450, expenses) - (2450 - (fixed + expenses.dieselCost + expenses.tolls + expenses.dispatchAmount))) < 1e-9,
)

assert.equal(driverSalaryCost(980, 0.5), 490)
assert.equal(driverSalaryCost(980, 0), 0)

const fleetSalary = buildExpenses(defaultProfile('fleet_owner'), milesTotal, 2450, {
  monthlyInsurance: 1500,
  monthlyEld: 90,
  monthlyEquipment: 1800,
  monthlyMaintenance: 300,
  tolls: 86,
  avgMpg: 6,
  fuelPrice: 4,
  dispatchPercent: 10,
  equipmentMode: 'skip',
  driverSalaryPerMile: 0.5,
})
assert.equal(fleetSalary.driverSalaryPerMile, 0.5)
assert.equal(fleetSalary.driverSalaryCost, 980 * 0.5)
assert.ok(Math.abs(netIncome(2450, fleetSalary) - (netIncome(2450, expenses) - 490)) < 1e-9)

const fleetZeroSalary = buildExpenses(defaultProfile('fleet_owner'), milesTotal, 2450, {
  driverSalaryPerMile: 0,
})
assert.equal(fleetZeroSalary.driverSalaryCost, 0)

const fleet = buildExpenses(defaultProfile('fleet_owner'), 700, 2000, {
  monthlyInsurance: 3000,
  monthlyEld: 60,
  equipmentMode: 'used',
  usedTruckMonthly: 1650,
  monthlyMaintenance: 0,
  dispatchPercent: 0,
  tolls: 0,
  avgMpg: 7,
  fuelPrice: 3.5,
})
assert.equal(fleet.tripDays, 1)
assert.equal(fleet.insurancePerTrip, 3000 / 30)
assert.equal(fleet.eldFee, 60 / 30)
assert.equal(fleet.equipmentCost, 1650 / 30)

const sameMilesDifferentTrips = buildExpenses(profile, milesTotal, 2450, {
  monthlyInsurance: 1500,
  monthlyEld: 90,
  monthlyEquipment: 1800,
  monthlyMaintenance: 300,
  tripsPerMonth: 42,
  tolls: 86,
  avgMpg: 6,
  fuelPrice: 4,
  dispatchPercent: 10,
  equipmentMode: 'skip',
})
assert.equal(sameMilesDifferentTrips.insurancePerTrip, expenses.insurancePerTrip)
assert.equal(sameMilesDifferentTrips.eldFee, expenses.eldFee)
assert.equal(sameMilesDifferentTrips.equipmentCost, expenses.equipmentCost)
assert.equal(sameMilesDifferentTrips.maintenancePerTrip, expenses.maintenancePerTrip)

const fleetMaintenance = buildExpenses(defaultProfile('fleet_owner'), 980, 2000, {
  monthlyMaintenance: 300,
  equipmentMode: 'skip',
  dispatchPercent: 0,
  tolls: 0,
})
assert.equal(fleetMaintenance.tripDays, 2)
assert.equal(fleetMaintenance.maintenancePerTrip, (300 / 30) * 2)

const summaryTrip = {
  expenses,
  netIncome: netIncome(2450, expenses),
}
const monthlyFixed = tripMonthlyFixedCosts(summaryTrip)
assert.equal(monthlyFixedTotal(monthlyFixed), 1500 + 90 + 1800 + 300)
assert.equal(dailyFixedCost(monthlyFixed), (1500 + 90 + 1800 + 300) / 30)

const weekly = periodSummaryNet({
  role: 'owner_driver',
  period: 'weekly',
  tripNets: [summaryTrip.netIncome, 100],
  monthlyFixed,
})
assert.equal(weekly.fixedDeduction, dailyFixedCost(monthlyFixed) * 7)
assert.equal(weekly.net, summaryTrip.netIncome + 100 - weekly.fixedDeduction)

const monthly = periodSummaryNet({
  role: 'fleet_owner',
  period: 'monthly',
  tripNets: [summaryTrip.netIncome],
  monthlyFixed,
})
assert.equal(monthly.fixedDeduction, 1500 + 90 + 1800 + 300)
assert.equal(monthly.net, summaryTrip.netIncome - monthly.fixedDeduction)

const emptyWeek = periodSummaryNet({
  role: 'owner_driver',
  period: 'weekly',
  tripNets: [],
  monthlyFixed,
})
assert.equal(emptyWeek.net, 0)
assert.equal(emptyWeek.fixedDeduction, 0)

const emptyMonth = periodSummaryNet({
  role: 'owner_driver',
  period: 'monthly',
  tripNets: [],
  monthlyFixed,
})
assert.equal(emptyMonth.net, 0)
assert.equal(emptyMonth.fixedDeduction, 0)

const companyWeek = periodSummaryNet({
  role: 'company_driver',
  period: 'weekly',
  tripNets: [420, 180],
  monthlyFixed,
})
assert.equal(companyWeek.net, 600)
assert.equal(companyWeek.fixedDeduction, 0)
assert.equal(companyWeek.deductionDays, 7)
assert.equal(companyWeek.tripNetTotal, 600)

const companyMonth = periodSummaryNet({
  role: 'company_driver',
  period: 'monthly',
  tripNets: [420, 180],
  monthlyFixed,
})
assert.equal(companyMonth.net, 600)
assert.equal(companyMonth.fixedDeduction, 0)
assert.equal(companyMonth.deductionDays, 30)

const emptyCompanyWeek = periodSummaryNet({
  role: 'company_driver',
  period: 'weekly',
  tripNets: [],
  monthlyFixed,
})
assert.equal(emptyCompanyWeek.net, 0)
assert.equal(emptyCompanyWeek.fixedDeduction, 0)

const allTime = periodSummaryNet({
  role: 'owner_driver',
  period: 'total',
  tripNets: [summaryTrip.netIncome],
  monthlyFixed,
})
assert.equal(allTime.net, summaryTrip.netIncome)
assert.equal(allTime.fixedDeduction, 0)

console.log(JSON.stringify({ ok: true, tripDays: expenses.tripDays, net: netIncome(2450, expenses) }))
