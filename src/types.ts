export type Role = 'company_driver' | 'owner_driver' | 'fleet_owner'

export type EquipmentMode = 'skip' | 'new' | 'used'

export type PeriodFilter = 'weekly' | 'monthly' | 'total'

export interface TripCoord {
  lat: number
  lon: number
}

export interface FleetDriver {
  id: string
  name: string
  /** False only for a newly added driver who has not finished Stage 1 cost setup. */
  costSetupComplete?: boolean
}

export interface UserAccount {
  id: string
  contact: string
  password: string
  role: Role
  createdAt: string
  trialStartedAt: string
  displayName: string
  demo?: boolean
}

export interface CarrierProfile {
  mcNumber: string
  dotNumber: string
  insurance: string
  payRatePerMile: number
  monthlyInsurance: number
  tripsPerMonth: number
  avgMpg: number
  fuelPrice: number
  dispatchPercent: number
  eldFee: number
  equipmentMode: EquipmentMode
  usedTruckPrice: number
  usedTruckMonthly: number
  defaultDeadhead: number
  defaultTruckUnit: string
  defaultDriverName: string
}

export interface TripExpenses {
  monthlyInsurance: number
  insurancePerTrip: number
  tripsPerMonth: number
  tripDays?: number
  tolls: number
  avgMpg: number
  fuelPrice: number
  dieselCost: number
  dispatchPercent: number
  dispatchAmount: number
  monthlyEld?: number
  eldFee: number
  equipmentMode: EquipmentMode
  monthlyEquipment?: number
  equipmentCost: number
  usedTruckPrice: number
  usedTruckMonthly: number
  monthlyMaintenance?: number
  maintenancePerTrip?: number
  driverSalaryPerMile?: number
  driverSalaryCost?: number
}

export interface Trip {
  id: string
  date: string
  origin: string
  destination: string
  loadedMiles: number
  deadheadMiles: number
  totalMiles: number
  payRatePerMile: number
  tripPay: number
  grossTripPrice: number
  expenses: TripExpenses
  netIncome: number
  truckUnit: string
  driverName: string
  driverId?: string
  notes: string
  source: 'sample' | 'manual' | 'bol'
  route?: TripCoord[]
  routeFrom?: TripCoord
  routeTo?: TripCoord
}

export interface SessionState {
  userId: string
  role: Role
}

export interface BolPreset {
  id: string
  label: string
  origin: string
  destination: string
  shipper: string
  consignee: string
  commodity: string
  proNumber: string
}

export interface DistanceResult {
  miles: number
  source: 'valhalla' | 'lane' | 'city-fallback'
  detail: string
  route?: Array<{ lat: number; lon: number }>
  from?: { lat: number; lon: number }
  to?: { lat: number; lon: number }
}

export const ROLE_LABELS: Record<Role, string> = {
  company_driver: 'Company Driver',
  owner_driver: 'Owner-Driver',
  fleet_owner: 'Fleet Owner',
}

export const ROLE_BLURBS: Record<Role, string> = {
  company_driver: 'Paid per mile. Track loaded and deadhead miles, carrier numbers, and trip pay.',
  owner_driver: 'Run the truck as a business. Price the load, subtract every trip cost, and keep net income.',
  fleet_owner: 'Same owner math, plus truck and driver tags and fleet rollups across the board.',
}
