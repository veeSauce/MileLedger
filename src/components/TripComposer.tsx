import { useEffect, useMemo, useRef, useState } from 'react'
import type { CarrierProfile, EquipmentMode, Role, Trip } from '../types'
import { buildExpenses, MILES_PER_DAY, netIncome, totalMiles, tripDays, tripPay } from '../lib/calc'
import { money, todayIso, tripDayLabel, uid } from '../lib/format'
import { extractGrossTripPrice, type AddressCandidate } from '../lib/bolParse'
import { lookupDistance, verifyAddress, type Coord, type VerifiedAddress } from '../lib/geo'
import { FILE_ACCEPT, validateClientFile } from '../lib/fileGuards'
import { previewBolFile, readBolDocument } from '../lib/ocr'
import { scanShippingDocument } from '../lib/scanDocument'
import { pushCurrentLedger } from '../lib/accountData'
import { apiFetch } from '../lib/http'
import { getCostStageDefaults, saveCostStageDefaults } from '../lib/storage'
import { findCity } from '../lib/cities'
import { estimateRouteTolls, statesAlongRoute } from '../lib/tolls'
import { DieselPriceInfo } from './DieselPriceInfo'
import { NumberField } from './NumberField'
import { TripCostSummary } from './TripCostSummary'
import { TripRouteMap } from './TripRouteMap'

interface TripComposerProps {
  role: Role
  profile: CarrierProfile
  accountKey: string
  driverId?: string
  driverName?: string
  editingTrip: Trip | null
  onSave: (trip: Trip) => void
  onCancelEdit: () => void
}

export function TripComposer({
  role,
  profile,
  accountKey,
  driverId,
  driverName: selectedDriverName,
  editingTrip,
  onSave,
  onCancelEdit,
}: TripComposerProps) {
  const savedDefaults = editingTrip ? null : getCostStageDefaults(accountKey, driverId)
  const [origin, setOrigin] = useState(editingTrip?.origin ?? '')
  const [destination, setDestination] = useState(editingTrip?.destination ?? '')
  const [loadedMiles, setLoadedMiles] = useState(editingTrip?.loadedMiles ?? 0)
  const [deadheadMiles, setDeadheadMiles] = useState(
    editingTrip?.deadheadMiles ?? (role === 'company_driver' ? profile.defaultDeadhead : 0),
  )
  const [deadheadText, setDeadheadText] = useState(
    editingTrip
      ? String(editingTrip.deadheadMiles)
      : role === 'company_driver'
        ? String(profile.defaultDeadhead)
        : '',
  )
  const [payRate, setPayRate] = useState(editingTrip?.payRatePerMile ?? profile.payRatePerMile)
  const [gross, setGross] = useState(editingTrip?.grossTripPrice ?? 0)
  const [tolls, setTolls] = useState(editingTrip?.expenses.tolls ?? 0)
  const [avgMpg, setAvgMpg] = useState(
    editingTrip?.expenses.avgMpg ?? (savedDefaults ? Number(savedDefaults.avgMpg) : profile.avgMpg),
  )
  const [fuelPrice, setFuelPrice] = useState(editingTrip?.expenses.fuelPrice ?? profile.fuelPrice)
  const [monthlyInsurance, setMonthlyInsurance] = useState(
    editingTrip?.expenses.monthlyInsurance ?? (savedDefaults ? Number(savedDefaults.insurance) : profile.monthlyInsurance),
  )
  const [tripsPerMonth] = useState(editingTrip?.expenses.tripsPerMonth ?? profile.tripsPerMonth)
  const [dispatchPercent, setDispatchPercent] = useState(
    editingTrip?.expenses.dispatchPercent ?? (savedDefaults ? Number(savedDefaults.dispatch) : profile.dispatchPercent),
  )
  const [monthlyEld, setMonthlyEld] = useState(
    editingTrip
      ? (editingTrip.expenses.monthlyEld ?? editingTrip.expenses.eldFee)
      : savedDefaults
        ? Number(savedDefaults.eld)
        : profile.eldFee,
  )
  const [equipmentMode, setEquipmentMode] = useState<EquipmentMode>(
    editingTrip?.expenses.equipmentMode ?? profile.equipmentMode,
  )
  const [usedTruckPrice, setUsedTruckPrice] = useState(
    editingTrip?.expenses.usedTruckPrice ?? profile.usedTruckPrice,
  )
  const [usedTruckMonthly, setUsedTruckMonthly] = useState(
    editingTrip?.expenses.usedTruckMonthly ?? profile.usedTruckMonthly,
  )
  const [date, setDate] = useState(editingTrip?.date ?? todayIso())
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState(0)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState('')
  const [rawText, setRawText] = useState('')
  const [distanceNote, setDistanceNote] = useState('')
  const [tollNote, setTollNote] = useState('')
  const [scanError, setScanError] = useState('')
  const [candidates, setCandidates] = useState<AddressCandidate[]>([])
  const [originCheck, setOriginCheck] = useState<VerifiedAddress | null>(null)
  const [destinationCheck, setDestinationCheck] = useState<VerifiedAddress | null>(null)
  const [routeCoords, setRouteCoords] = useState<Coord[]>(editingTrip?.route ?? [])
  const [routeFrom, setRouteFrom] = useState<Coord | null>(editingTrip?.routeFrom ?? null)
  const [routeTo, setRouteTo] = useState<Coord | null>(editingTrip?.routeTo ?? null)
  const [detailsOpen, setDetailsOpen] = useState(Boolean(editingTrip) || role === 'company_driver')
  const [costStage, setCostStage] = useState<1 | 2 | 3>(editingTrip && role !== 'company_driver' ? 3 : 1)
  const [mpgText, setMpgText] = useState(
    editingTrip ? String(editingTrip.expenses.avgMpg) : (savedDefaults?.avgMpg ?? ''),
  )
  const [insuranceText, setInsuranceText] = useState(
    editingTrip ? String(editingTrip.expenses.monthlyInsurance) : (savedDefaults?.insurance ?? ''),
  )
  const [eldText, setEldText] = useState(
    editingTrip
      ? String(editingTrip.expenses.monthlyEld ?? editingTrip.expenses.eldFee)
      : (savedDefaults?.eld ?? ''),
  )
  const [dispatchText, setDispatchText] = useState(
    editingTrip ? String(editingTrip.expenses.dispatchPercent) : (savedDefaults?.dispatch ?? ''),
  )
  const [equipmentCostText, setEquipmentCostText] = useState(
    editingTrip
      ? String(editingTrip.expenses.monthlyEquipment ?? editingTrip.expenses.equipmentCost)
      : (savedDefaults?.equipmentCost ?? ''),
  )
  const [maintenanceText, setMaintenanceText] = useState(
    editingTrip ? String(editingTrip.expenses.monthlyMaintenance ?? 0) : (savedDefaults?.maintenance ?? ''),
  )
  const [driverSalaryText, setDriverSalaryText] = useState(
    editingTrip
      ? String(editingTrip.expenses.driverSalaryPerMile ?? 0)
      : (savedDefaults?.driverSalary ?? ''),
  )
  const [driverSalaryPerMile, setDriverSalaryPerMile] = useState(
    editingTrip?.expenses.driverSalaryPerMile ??
      (savedDefaults?.driverSalary ? Number(savedDefaults.driverSalary) : 0),
  )
  const [equipmentCostAmount, setEquipmentCostAmount] = useState(
    editingTrip?.expenses.monthlyEquipment ??
      editingTrip?.expenses.equipmentCost ??
      (savedDefaults ? Number(savedDefaults.equipmentCost) : 0),
  )
  const [monthlyMaintenance, setMonthlyMaintenance] = useState(
    editingTrip?.expenses.monthlyMaintenance ?? (savedDefaults ? Number(savedDefaults.maintenance) : 0),
  )
  const fileInputRef = useRef<HTMLInputElement>(null)
  const scanIdRef = useRef(0)
  const fuelOverrideRef = useRef(false)
  const loadedMilesManualRef = useRef(false)
  const bolMilesAppliedRef = useRef(Boolean(editingTrip))
  const [dieselWeek, setDieselWeek] = useState<string | null>(null)
  const [dieselFallback, setDieselFallback] = useState(false)
  const [dieselSource, setDieselSource] = useState<string | null>(null)
  const [routeStates, setRouteStates] = useState<string[]>([])

  const milesTotal = totalMiles(loadedMiles, deadheadMiles)
  const costCard = role !== 'company_driver'

  const lookupStates = routeStates.length
    ? routeStates
    : [findCity(origin)?.state, findCity(destination)?.state].filter((state): state is string => Boolean(state))
  const lookupStateKey = lookupStates.join(',')

  useEffect(() => {
    fuelOverrideRef.current = false
  }, [date])

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    let cancelled = false
    const keepSavedPrice = Boolean(editingTrip && date === editingTrip.date)
    const statesQuery = lookupStateKey ? `&states=${encodeURIComponent(lookupStateKey)}` : ''
    void apiFetch(`/api/diesel-price?date=${encodeURIComponent(date)}${statesQuery}`)
      .then(async (response) => {
        const payload = (await response.json()) as {
          ok?: boolean
          price?: number
          pricePerGallon?: number
          weekDate?: string | null
          effectiveDate?: string | null
          sourceLabel?: string | null
          fallback?: boolean
        }
        const price = payload.pricePerGallon ?? payload.price
        if (!response.ok || !payload.ok || !Number.isFinite(price)) {
          throw new Error('Diesel price lookup failed.')
        }
        return { ...payload, price }
      })
      .then((payload) => {
        if (cancelled) return
        setDieselWeek(payload.effectiveDate ?? payload.weekDate ?? null)
        setDieselSource(payload.sourceLabel ?? null)
        setDieselFallback(Boolean(payload.fallback))
        if (!keepSavedPrice && !fuelOverrideRef.current) setFuelPrice(Number(payload.price))
      })
      .catch(() => {
        if (cancelled) return
        setDieselWeek(null)
        setDieselSource(null)
        setDieselFallback(true)
        if (!keepSavedPrice && !fuelOverrideRef.current) setFuelPrice(3.79)
      })
    return () => {
      cancelled = true
    }
  }, [date, editingTrip, lookupStateKey])

  useEffect(() => {
    if (!origin.trim() || !destination.trim()) return
    if (costCard && !editingTrip) return
    if (routeCoords.length > 2 && routeFrom && routeTo) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      void lookupDistance(origin, destination).then((result) => {
        if (cancelled) return
        if (result.route?.length) setRouteCoords(result.route)
        if (result.from) setRouteFrom(result.from)
        if (result.to) setRouteTo(result.to)
      })
    }, costCard ? 0 : 400)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [costCard, destination, editingTrip, origin, routeCoords.length, routeFrom, routeTo])

  const operatingDays = tripDays(milesTotal)
  const expenses = useMemo(
    () =>
      buildExpenses(profile, milesTotal, gross, {
        monthlyInsurance,
        tripsPerMonth,
        tolls,
        avgMpg,
        fuelPrice,
        dispatchPercent,
        monthlyEld,
        eldFee: monthlyEld,
        equipmentMode,
        usedTruckPrice,
        usedTruckMonthly,
        monthlyEquipment: costCard ? equipmentCostAmount : undefined,
        monthlyMaintenance: role === 'company_driver' ? 0 : monthlyMaintenance,
        driverSalaryPerMile: role === 'fleet_owner' ? driverSalaryPerMile : 0,
      }),
    [
      profile,
      milesTotal,
      gross,
      monthlyInsurance,
      tripsPerMonth,
      tolls,
      avgMpg,
      fuelPrice,
      dispatchPercent,
      monthlyEld,
      equipmentMode,
      usedTruckPrice,
      usedTruckMonthly,
      costCard,
      equipmentCostAmount,
      monthlyMaintenance,
      driverSalaryPerMile,
      role,
    ],
  )
  const pay = tripPay(milesTotal, payRate)
  const net = netIncome(gross, expenses)
  const owner = role !== 'company_driver'

  async function verifyStops(from: string, to: string) {
    const [fromCheck, toCheck] = await Promise.all([verifyAddress(from), verifyAddress(to)])
    setOriginCheck(fromCheck)
    setDestinationCheck(toCheck)
    return { fromCheck, toCheck }
  }

  async function applyDistance(
    from: string,
    to: string,
    known?: { fromCheck?: VerifiedAddress | null; toCheck?: VerifiedAddress | null },
    scanId?: number,
  ) {
    if (!from.trim() || !to.trim()) return
    if (scanId !== undefined && scanId !== scanIdRef.current) return
    setStatus('Verifying addresses and calculating truck-friendly miles and tolls…')
    const checks = known ?? (await verifyStops(from, to))
    if (scanId !== undefined && scanId !== scanIdRef.current) return
    const coords = {
      from: checks.fromCheck ? { lat: checks.fromCheck.lat, lon: checks.fromCheck.lon } : undefined,
      to: checks.toCheck ? { lat: checks.toCheck.lat, lon: checks.toCheck.lon } : undefined,
    }
    const result = await lookupDistance(from, to, coords)
    if (scanId !== undefined && scanId !== scanIdRef.current) return
    const keepCompanyMiles =
      role === 'company_driver' && (loadedMilesManualRef.current || bolMilesAppliedRef.current)
    if (!keepCompanyMiles) {
      setLoadedMiles(result.miles)
      setDistanceNote(`${result.miles} loaded miles · ${result.detail}`)
      if (role === 'company_driver') bolMilesAppliedRef.current = true
    } else {
      setDistanceNote('Keeping your loaded miles.')
    }
    setRouteCoords(result.route ?? [])
    setRouteFrom(result.from ?? coords.from ?? null)
    setRouteTo(result.to ?? coords.to ?? null)
    const tollEstimate = await estimateRouteTolls(from, to, coords, result.miles)
    if (scanId !== undefined && scanId !== scanIdRef.current) return
    setTolls(tollEstimate.amount)
    setTollNote(tollEstimate.detail)
    const traversed = result.route?.length ? await statesAlongRoute(result.route) : []
    if (scanId !== undefined && scanId !== scanIdRef.current) return
    setRouteStates(traversed.length ? traversed : tollEstimate.states)
    setStatus(
      role === 'company_driver'
        ? keepCompanyMiles
          ? 'Bill of lading addresses updated. Loaded miles were left as entered.'
          : 'Loaded miles calculated from the bill of lading.'
        : 'Route ready. Enter deadhead miles, then continue.',
    )
  }

  async function chooseCandidate(candidate: AddressCandidate, stop: 'origin' | 'destination') {
    const nextOrigin = stop === 'origin' ? candidate.text : origin
    const nextDestination = stop === 'destination' ? candidate.text : destination
    if (stop === 'origin') setOrigin(candidate.text)
    else setDestination(candidate.text)
    if (!nextOrigin || !nextDestination) return
    const checks = await verifyStops(nextOrigin, nextDestination)
    const verifiedOrigin = checks.fromCheck?.normalized || nextOrigin
    const verifiedDestination = checks.toCheck?.normalized || nextDestination
    setOrigin(verifiedOrigin)
    setDestination(verifiedDestination)
    await applyDistance(verifiedOrigin, verifiedDestination, checks)
  }

  const rateConfirmation = role !== 'company_driver'
  const documentKind = rateConfirmation ? 'rate-confirmation' : 'bill-of-lading'
  const uploadHeading = rateConfirmation ? 'Upload Rate Confirmation' : 'Upload Bill of Lading'
  const ADDRESS_ERROR = rateConfirmation
    ? 'The From and To addresses could not be determined from this file. Please try again with a clearer rate confirmation.'
    : 'The From and To addresses could not be determined from this file. Please try again with a clearer bill of lading.'

  function applyDocumentDate(value: string) {
    const raw = value.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      setDate(raw)
      return
    }
    const us = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/)
    if (!us) return
    const year = us[3].length === 2 ? `20${us[3]}` : us[3]
    const month = us[1].padStart(2, '0')
    const day = us[2].padStart(2, '0')
    setDate(`${year}-${month}-${day}`)
  }

  async function processFile(file: File) {
    if (busy) return
    const checked = await validateClientFile(file)
    if (!checked.ok) {
      setScanError(checked.error)
      setStatus(checked.error)
      if (costCard) setCostStage(2)
      return
    }

    const scanId = ++scanIdRef.current
    if (role === 'company_driver') {
      loadedMilesManualRef.current = false
      bolMilesAppliedRef.current = false
    }
    setBusy(true)
    setProgress(0.05)
    setRawText('')
    setScanError('')
    setDistanceNote('')
    setTollNote('')
    if (preview) URL.revokeObjectURL(preview)
    try {
      const nextPreview = await previewBolFile(file)
      if (scanId !== scanIdRef.current) {
        if (nextPreview) URL.revokeObjectURL(nextPreview)
        return
      }
      setPreview(nextPreview)
    } catch {
      if (scanId !== scanIdRef.current) return
      setPreview('')
    }
    try {
      setStatus('Checking the document…')
      setProgress(0.12)
      let originText = ''
      let destinationText = ''
      let raw = ''
      let nextCandidates: AddressCandidate[] = []
      let nextGross: number | null = null
      try {
        const vision = await scanShippingDocument(file, undefined, documentKind)
        if (scanId !== scanIdRef.current) return
        if (!vision.fallback) {
          originText = vision.scan.fromAddress
          destinationText = vision.scan.toAddress
          raw = `${originText}\n${destinationText}`
          nextGross = vision.scan.grossTripPrice
          if (vision.scan.documentDate) applyDocumentDate(vision.scan.documentDate)
        }
      } catch (error) {
        if (scanId !== scanIdRef.current) return
        throw error
      }

      if (!originText || !destinationText) {
        const extracted = await readBolDocument(file, (message, value) => {
          if (scanId !== scanIdRef.current) return
          setStatus(message)
          setProgress(value)
        })
        if (scanId !== scanIdRef.current) return
        originText = extracted.origin
        destinationText = extracted.destination
        raw = extracted.rawText
        nextCandidates = extracted.candidates
        if (rateConfirmation) nextGross = extractGrossTripPrice(extracted.rawText)
      }

      if (rateConfirmation) setGross(nextGross ?? 0)

      setRawText(raw)
      setCandidates(nextCandidates)
      if (!originText || !destinationText) {
        setOrigin('')
        setDestination('')
        setOriginCheck(null)
        setDestinationCheck(null)
        setScanError(ADDRESS_ERROR)
        setStatus(ADDRESS_ERROR)
        if (costCard) setCostStage(2)
        return
      }
      setOrigin(originText)
      setDestination(destinationText)
      setDetailsOpen(true)
      if (costCard) {
        if (!editingTrip) {
          setDeadheadText('')
          setDeadheadMiles(0)
        }
        setCostStage(2)
      }
      const checks = await verifyStops(originText, destinationText)
      if (scanId !== scanIdRef.current) return
      const verifiedOrigin = checks.fromCheck?.normalized || originText
      const verifiedDestination = checks.toCheck?.normalized || destinationText
      setOrigin(verifiedOrigin)
      setDestination(verifiedDestination)
      if (costCard && !editingTrip) {
        setDeadheadText('')
        setDeadheadMiles(0)
      }
      await applyDistance(verifiedOrigin, verifiedDestination, checks, scanId)
    } catch (error) {
      if (scanId !== scanIdRef.current) return
      const message = error instanceof Error ? error.message : 'Could not read that document.'
      setScanError(message)
      setStatus(message)
      if (costCard) setCostStage(2)
    } finally {
      if (scanId === scanIdRef.current) setBusy(false)
    }
  }

  function clearStage1() {
    setMpgText('')
    setEquipmentCostText('')
    setInsuranceText('')
    setEldText('')
    setDispatchText('')
    setMaintenanceText('')
    setDriverSalaryText('')
  }

  function clearCompanyDriver() {
    if (editingTrip) {
      onCancelEdit()
      return
    }
    scanIdRef.current += 1
    loadedMilesManualRef.current = false
    bolMilesAppliedRef.current = false
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (preview) URL.revokeObjectURL(preview)
    setPreview('')
    setRawText('')
    setCandidates([])
    setOrigin('')
    setDestination('')
    setOriginCheck(null)
    setDestinationCheck(null)
    setLoadedMiles(0)
    setDeadheadMiles(profile.defaultDeadhead)
    setPayRate(profile.payRatePerMile)
    setDate(todayIso())
    setTolls(0)
    setGross(0)
    setRouteCoords([])
    setRouteFrom(null)
    setRouteTo(null)
    setRouteStates([])
    setDistanceNote('')
    setTollNote('')
    setScanError('')
    setStatus('')
    setProgress(0)
    setBusy(false)
  }

  function clearUpload() {
    scanIdRef.current += 1
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (preview) URL.revokeObjectURL(preview)
    setPreview('')
    setRawText('')
    setCandidates([])
    setOrigin('')
    setDestination('')
    setOriginCheck(null)
    setDestinationCheck(null)
    setLoadedMiles(0)
    if (costCard) {
      setDeadheadText('')
      setDeadheadMiles(0)
    } else {
      setDeadheadMiles(profile.defaultDeadhead)
    }
    setTolls(0)
    setGross(0)
    setRouteCoords([])
    setRouteFrom(null)
    setRouteTo(null)
    setRouteStates([])
    setDistanceNote('')
    setTollNote('')
    setScanError('')
    setStatus('')
    setProgress(0)
    setBusy(false)
    setCostStage(2)
  }

  function deadheadReady() {
    const trimmed = deadheadText.trim()
    if (trimmed === '' || trimmed === '.') return false
    const value = Number(trimmed)
    return Number.isFinite(value) && value >= 0
  }

  function updateDeadheadText(next: string) {
    if (next !== '' && !/^\d*\.?\d*$/.test(next)) return
    setDeadheadText(next)
    if (next === '' || next === '.') {
      setDeadheadMiles(0)
      return
    }
    const parsed = Number(next)
    if (Number.isFinite(parsed)) setDeadheadMiles(parsed)
  }

  function saveTrip() {
    if (!origin.trim() || !destination.trim()) {
      setStatus('Add both From and To before saving.')
      return
    }
    if (costCard && !deadheadReady()) {
      setStatus('Enter deadhead miles before saving.')
      return
    }
    const trip: Trip = {
      id: uid('trip'),
      date,
      origin: origin.trim(),
      destination: destination.trim(),
      loadedMiles,
      deadheadMiles,
      totalMiles: milesTotal,
      payRatePerMile: payRate,
      tripPay: pay,
      grossTripPrice: owner ? gross : 0,
      expenses,
      netIncome: owner ? net : pay,
      truckUnit: role === 'fleet_owner' ? editingTrip?.truckUnit || '' : '',
      driverName: role === 'fleet_owner' ? selectedDriverName || editingTrip?.driverName || '' : '',
      driverId: role === 'fleet_owner' ? driverId || editingTrip?.driverId : undefined,
      notes: '',
      source: editingTrip?.source ?? (preview ? 'bol' : 'manual'),
      route: routeCoords.length > 2 ? routeCoords : editingTrip?.route,
      routeFrom: routeFrom ?? editingTrip?.routeFrom,
      routeTo: routeTo ?? editingTrip?.routeTo,
    }
    onSave(trip)
    setStatus(editingTrip ? 'Trip updated in history.' : 'Trip saved to history.')
    if (costCard && !editingTrip) {
      const defaults = getCostStageDefaults(accountKey, driverId)
      setCostStage(1)
      setMpgText(defaults?.avgMpg ?? '')
      setInsuranceText(defaults?.insurance ?? '')
      setEldText(defaults?.eld ?? '')
      setDispatchText(defaults?.dispatch ?? '')
      setEquipmentCostText(defaults?.equipmentCost ?? '')
      setMaintenanceText(defaults?.maintenance ?? '')
      setDriverSalaryText(defaults?.driverSalary ?? '')
      setEquipmentCostAmount(defaults ? Number(defaults.equipmentCost) : 0)
      setMonthlyMaintenance(defaults ? Number(defaults.maintenance) : 0)
      setDriverSalaryPerMile(defaults?.driverSalary ? Number(defaults.driverSalary) : 0)
      if (defaults) {
        setAvgMpg(Number(defaults.avgMpg))
        setMonthlyInsurance(Number(defaults.insurance))
        setMonthlyEld(Number(defaults.eld))
        setDispatchPercent(Number(defaults.dispatch))
      }
      setOrigin('')
      setDestination('')
      setPreview('')
      setCandidates([])
      setOriginCheck(null)
      setDestinationCheck(null)
      setGross(0)
      setDeadheadText('')
      setDeadheadMiles(0)
      setRouteCoords([])
      setRouteFrom(null)
      setRouteTo(null)
      setRouteStates([])
      setLoadedMiles(0)
      setDate(todayIso())
    }
  }

  const stage2Complete = Boolean(origin.trim() && destination.trim() && deadheadReady())

  function continueFromStage2() {
    if (!stage2Complete || busy) return
    setCostStage(3)
  }

  function amountFilled(text: string) {
    const trimmed = text.trim()
    if (trimmed === '' || trimmed === '.') return false
    const value = Number(trimmed)
    return Number.isFinite(value) && value >= 0
  }

  function mpgFilled(text: string) {
    const trimmed = text.trim()
    if (trimmed === '' || trimmed === '.') return false
    const value = Number(trimmed)
    return Number.isFinite(value) && value > 0
  }

  const fleetOwner = role === 'fleet_owner'
  const stage1Complete =
    mpgFilled(mpgText) &&
    amountFilled(equipmentCostText) &&
    amountFilled(insuranceText) &&
    amountFilled(eldText) &&
    amountFilled(dispatchText) &&
    amountFilled(maintenanceText) &&
    (!fleetOwner || amountFilled(driverSalaryText))

  function continueFromStage1() {
    if (!stage1Complete) return
    saveCostStageDefaults(
      accountKey,
      {
        avgMpg: mpgText.trim(),
        equipmentCost: equipmentCostText.trim(),
        insurance: insuranceText.trim(),
        eld: eldText.trim(),
        dispatch: dispatchText.trim(),
        maintenance: maintenanceText.trim(),
        ...(fleetOwner ? { driverSalary: driverSalaryText.trim() } : {}),
      },
      driverId,
    )
    void pushCurrentLedger()
    setAvgMpg(Number(mpgText))
    setEquipmentCostAmount(Number(equipmentCostText))
    setMonthlyInsurance(Number(insuranceText))
    setMonthlyEld(Number(eldText))
    setDispatchPercent(Number(dispatchText))
    setMonthlyMaintenance(Number(maintenanceText))
    if (fleetOwner) setDriverSalaryPerMile(Number(driverSalaryText))
    setCostStage(2)
  }

  if (costCard) {
    const showStage2Details = Boolean(origin.trim() && destination.trim())
    if (costStage === 3) {
      return (
        <div className="cost-scorecard-stage">
          {editingTrip && (
            <button type="button" className="btn-block btn-ghost" onClick={onCancelEdit}>
              New Trip
            </button>
          )}
          <TripCostSummary
            operatingDays={operatingDays}
            totalMiles={milesTotal}
            monthlyInsurance={monthlyInsurance}
            monthlyEld={monthlyEld}
            monthlyEquipment={equipmentCostAmount}
            monthlyMaintenance={monthlyMaintenance}
            expenses={expenses}
            gross={gross}
            net={net}
            showDriverSalary={fleetOwner}
            dieselWeek={dieselWeek}
            dieselFallback={dieselFallback}
            dieselSource={dieselSource}
            onFuelPriceChange={(value) => {
              fuelOverrideRef.current = true
              setFuelPrice(value)
            }}
          />
          <TripRouteMap
            origin={origin}
            destination={destination}
            from={routeFrom}
            to={routeTo}
            route={routeCoords}
          />
          <div className="cost-actions">
            <button type="button" className="btn-block btn-ghost" onClick={() => setCostStage(2)}>
              Back
            </button>
            {editingTrip && (
              <button type="button" className="btn-block btn-ghost" onClick={() => setCostStage(2)}>
                Edit Trip
              </button>
            )}
            <button type="button" className="btn-block btn-primary" onClick={saveTrip}>
              {editingTrip ? 'Save Changes' : 'Save Trip'}
            </button>
          </div>
          {status && <p className="text-sm text-[#5d6b7a]">{status}</p>}
        </div>
      )
    }

    return (
      <div className="mx-auto w-full max-w-xl">
      <section className="ledger-card cost-scorecard p-6">
        <div className="text-center">
          <h2 className="display text-4xl">
            {costStage === 2 ? uploadHeading : editingTrip ? 'Edit trip' : 'Cost'}
          </h2>
          {costStage === 1 && (
            <p className="mt-1 text-base text-[#5d6b7a]">Please enter trip details</p>
          )}
        </div>
        {editingTrip && (
          <button type="button" className="mt-2 text-sm font-semibold text-[#5d6b7a]" onClick={onCancelEdit}>
            New Trip
          </button>
        )}

        {costStage === 1 && (
          <div className="mt-5 grid gap-4">
            <label className="grid gap-1 text-sm font-semibold">
              Average MPG
              <input
                className="field"
                inputMode="decimal"
                value={mpgText}
                onChange={(event) => {
                  const next = event.target.value
                  if (next !== '' && !/^\d*\.?\d*$/.test(next)) return
                  setMpgText(next)
                }}
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              Equipment Cost ($ / month)
              <input
                className="field"
                inputMode="decimal"
                value={equipmentCostText}
                onChange={(event) => {
                  const next = event.target.value
                  if (next !== '' && !/^\d*\.?\d*$/.test(next)) return
                  setEquipmentCostText(next)
                }}
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              Insurance ($ / month)
              <input
                className="field"
                inputMode="decimal"
                value={insuranceText}
                onChange={(event) => {
                  const next = event.target.value
                  if (next !== '' && !/^\d*\.?\d*$/.test(next)) return
                  setInsuranceText(next)
                }}
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              ELD ($ / month)
              <input
                className="field"
                inputMode="decimal"
                value={eldText}
                onChange={(event) => {
                  const next = event.target.value
                  if (next !== '' && !/^\d*\.?\d*$/.test(next)) return
                  setEldText(next)
                }}
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              Dispatch (%)
              <input
                className="field"
                inputMode="decimal"
                value={dispatchText}
                onChange={(event) => {
                  const next = event.target.value
                  if (next !== '' && !/^\d*\.?\d*$/.test(next)) return
                  setDispatchText(next)
                }}
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              Maintenance ($ / month)
              <input
                className="field"
                inputMode="decimal"
                value={maintenanceText}
                onChange={(event) => {
                  const next = event.target.value
                  if (next !== '' && !/^\d*\.?\d*$/.test(next)) return
                  setMaintenanceText(next)
                }}
              />
            </label>
            {fleetOwner && (
              <label className="grid gap-1 text-sm font-semibold">
                Driver Salary ($/mile)
                <input
                  className="field"
                  inputMode="decimal"
                  placeholder="0.50"
                  value={driverSalaryText}
                  onChange={(event) => {
                    const next = event.target.value
                    if (next !== '' && !/^\d*\.?\d*$/.test(next)) return
                    setDriverSalaryText(next)
                  }}
                />
              </label>
            )}
            <div className="cost-actions">
              <button type="button" className="btn-block btn-ghost" onClick={clearStage1}>
                Clear
              </button>
              <button
                type="button"
                className="btn-block btn-primary"
                disabled={!stage1Complete}
                onClick={continueFromStage1}
              >
                Continue
              </button>
            </div>
          </div>
        )}

        {costStage === 2 && (
          <div className="mt-5 grid gap-4">
            {scanError && (
              <p className="scan-error" role="alert">
                {scanError}
              </p>
            )}
            <input
              ref={fileInputRef}
              className="field"
              type="file"
              accept={FILE_ACCEPT}
              aria-label={`${uploadHeading} picture or PDF`}
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void processFile(file)
              }}
            />
            <p className="text-sm font-normal text-[#5d6b7a]">
              Uploaded documents are sent to xAI to read the From and To addresses and the gross trip price.
            </p>
            {(busy || (status && !scanError)) && (
              <div className="rounded-xl bg-[#f6f1e7] p-3 text-sm">
                <p>{status}</p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white">
                  <div className="h-full bg-[#d4920b]" style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
              </div>
            )}
            {preview && (
              <img src={preview} alt="Uploaded rate confirmation preview" className="max-h-56 rounded-xl border border-[#e4d8c4]" />
            )}
            {showStage2Details && (
              <>
                <label className="grid gap-1 text-sm font-semibold">
                  From (Origin)
                  <input
                    className="field"
                    value={origin}
                    onChange={(event) => {
                      setOrigin(event.target.value)
                      setOriginCheck(null)
                      setRouteCoords([])
                      setRouteFrom(null)
                      setRouteStates([])
                    }}
                  />
                  {originCheck && <span className="verified-badge">Verified · {originCheck.normalized}</span>}
                </label>
                <label className="grid gap-1 text-sm font-semibold">
                  To (Destination)
                  <input
                    className="field"
                    value={destination}
                    onChange={(event) => {
                      setDestination(event.target.value)
                      setDestinationCheck(null)
                      setRouteCoords([])
                      setRouteTo(null)
                      setRouteStates([])
                    }}
                  />
                  {destinationCheck && <span className="verified-badge">Verified · {destinationCheck.normalized}</span>}
                </label>
                {candidates.length > 0 && (
                  <div className="rounded-2xl border border-[#e4d8c4] bg-[#f6f1e7] p-3">
                    <p className="text-sm font-semibold">Detected addresses</p>
                    <div className="mt-3 grid gap-2">
                      {candidates.map((candidate) => (
                        <div key={candidate.id} className="rounded-xl border border-[#e4d8c4] bg-white p-3">
                          <p className="text-sm font-semibold">{candidate.text}</p>
                          <p className="text-xs uppercase tracking-[0.08em] text-[#5d6b7a]">
                            {candidate.role === 'excluded' ? `Excluded · ${candidate.header}` : candidate.header || candidate.role}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button type="button" className="rounded-lg border border-[#e4d8c4] px-3 py-1 text-sm" onClick={() => void chooseCandidate(candidate, 'origin')}>
                              Use as From
                            </button>
                            <button type="button" className="rounded-lg border border-[#e4d8c4] px-3 py-1 text-sm" onClick={() => void chooseCandidate(candidate, 'destination')}>
                              Use as To
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <label className="grid gap-1 text-sm font-semibold">
                  Trip date
                  <input className="field" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                </label>
                <NumberField label="Loaded miles" value={loadedMiles} onChange={setLoadedMiles} />
                <label className="grid gap-1 text-sm font-semibold">
                  Deadhead miles
                  <input
                    className="field field-dh"
                    inputMode="decimal"
                    placeholder="Enter DH miles"
                    value={deadheadText}
                    onChange={(event) => updateDeadheadText(event.target.value)}
                  />
                </label>
                {distanceNote && <p className="text-sm text-[#5d6b7a]">{distanceNote}</p>}
              </>
            )}
            <div className="cost-actions">
              <button type="button" className="btn-block btn-ghost" onClick={() => setCostStage(1)}>
                Back
              </button>
              <button type="button" className="btn-block btn-ghost" onClick={clearUpload} disabled={busy}>
                Clear
              </button>
              <button
                type="button"
                className="btn-block btn-primary"
                disabled={!stage2Complete || busy}
                onClick={continueFromStage2}
              >
                Continue
              </button>
            </div>
          </div>
        )}
      </section>
      </div>
    )
  }

  return (
    <div className={role === 'company_driver' ? 'grid gap-5' : undefined}>
    <section className={`ledger-card ${costCard ? 'cost-scorecard p-6' : 'p-5'}`}>
      {costCard ? (
        <div className="text-center">
          <h2 className="display text-4xl">{editingTrip ? 'Edit trip' : 'Cost'}</h2>
          <p className="mt-1 text-base text-[#5d6b7a]">Please enter trip details</p>
        </div>
      ) : (
        <>
          <h2 className="display text-3xl">{editingTrip ? 'Edit trip' : 'New trip'}</h2>
          <p className="text-sm text-[#5d6b7a]">
            {role === 'company_driver'
              ? 'Upload a bill of lading or shipment photo.'
              : 'Upload a rate confirmation PDF or photo.'}
          </p>
        </>
      )}
      {editingTrip && (
        <button type="button" className="mt-2 text-sm font-semibold text-[#5d6b7a]" onClick={onCancelEdit}>
          New Trip
        </button>
      )}

      {costCard && (
        <div className="mt-5 grid gap-4">
          <label className="grid gap-1 text-sm font-semibold">
            Equipment Type
            <select
              className="field"
              value={equipmentMode}
              onChange={(event) => setEquipmentMode(event.target.value as EquipmentMode)}
            >
              <option value="new">New Truck</option>
              <option value="used">Used Truck</option>
              <option value="skip">Skip</option>
            </select>
          </label>
          <NumberField label="Insurance" value={monthlyInsurance} onChange={setMonthlyInsurance} />
          <p className="-mt-3 text-sm text-[#5d6b7a]">Cost of insurance per month</p>
          <NumberField label="ELD" value={monthlyEld} onChange={setMonthlyEld} />
          <p className="-mt-3 text-sm text-[#5d6b7a]">ELD cost per month</p>
          {!detailsOpen && (
            <button type="button" className="btn-block btn-primary w-full" onClick={() => setDetailsOpen(true)}>
              Next
            </button>
          )}
        </div>
      )}

      {detailsOpen && (
      <>
      <label className="mt-4 grid gap-1 text-sm font-semibold">
        {role === 'company_driver' ? 'Upload Bill of Lading' : 'Upload Rate Confirmation'}
        <input
          ref={fileInputRef}
          className="field"
          type="file"
          accept={FILE_ACCEPT}
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void processFile(file)
          }}
        />
        <span className="font-normal text-[#5d6b7a]">
          {role === 'company_driver'
            ? 'Uploaded documents are sent to xAI to read the From and To addresses.'
            : 'Uploaded documents are sent to xAI to read the From and To addresses and the gross trip price.'}
        </span>
      </label>

      {scanError && (
        <p className="scan-error mt-3" role="alert">
          {scanError}
        </p>
      )}

      {(busy || status) && (
        <div className="mt-3 rounded-xl bg-[#f6f1e7] p-3 text-sm">
          <p>{status}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white">
            <div className="h-full bg-[#d4920b]" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        </div>
      )}

      {preview && (
        <img
          src={preview}
          alt={role === 'company_driver' ? 'Uploaded bill of lading preview' : 'Uploaded rate confirmation preview'}
          className="mt-3 max-h-56 rounded-xl border border-[#e4d8c4]"
        />
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-semibold">
          From (Origin)
          <input
            className="field"
            value={origin}
            onChange={(event) => {
              setOrigin(event.target.value)
              setOriginCheck(null)
              setRouteStates([])
            }}
          />
          {originCheck && <span className="verified-badge">Verified · {originCheck.normalized}</span>}
        </label>
        <label className="grid gap-1 text-sm font-semibold">
          To (Destination)
          <input
            className="field"
            value={destination}
            onChange={(event) => {
              setDestination(event.target.value)
              setDestinationCheck(null)
              setRouteStates([])
            }}
          />
          {destinationCheck && <span className="verified-badge">Verified · {destinationCheck.normalized}</span>}
        </label>
        <label className="grid gap-1 text-sm font-semibold">
          Trip date
          <input className="field" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
        <NumberField
          label="Loaded miles"
          value={loadedMiles}
          onChange={(value) => {
            loadedMilesManualRef.current = true
            setLoadedMiles(value)
          }}
        />
        <NumberField label="Deadhead miles" value={deadheadMiles} onChange={setDeadheadMiles} />
      </div>
      {candidates.length > 0 && (
        <div className="mt-4 rounded-2xl border border-[#e4d8c4] bg-[#f6f1e7] p-3">
          <p className="text-sm font-semibold">Detected addresses</p>
          <p className="text-sm text-[#5d6b7a]">
            {candidates.length > 2
              ? 'More than two addresses were found. Pick the correct From and To if the scanner chose the wrong stop.'
              : role === 'company_driver'
                ? 'Review the addresses found on this bill of lading.'
                : 'Review the addresses found on this rate confirmation.'}
          </p>
          <div className="mt-3 grid gap-2">
            {candidates.map((candidate) => (
              <div key={candidate.id} className="rounded-xl border border-[#e4d8c4] bg-white p-3">
                <p className="text-sm font-semibold">{candidate.text}</p>
                <p className="text-xs uppercase tracking-[0.08em] text-[#5d6b7a]">
                  {candidate.role === 'excluded' ? `Excluded · ${candidate.header}` : candidate.header || candidate.role}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className="rounded-lg border border-[#e4d8c4] px-3 py-1 text-sm" onClick={() => void chooseCandidate(candidate, 'origin')}>
                    Use as From
                  </button>
                  <button type="button" className="rounded-lg border border-[#e4d8c4] px-3 py-1 text-sm" onClick={() => void chooseCandidate(candidate, 'destination')}>
                    Use as To
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {distanceNote && <p className="mt-2 text-sm text-[#5d6b7a]">{distanceNote}</p>}
      <p className="mt-2 text-sm text-[#5d6b7a]">
        From and To are checked with an OpenStreetMap address lookup, then loaded miles use a truck-friendly Valhalla OSM route for a US commercial semi. If that lookup times out, MileLedger falls back to its freight lane table.
      </p>
      <p className="mt-2 text-sm font-semibold">Total miles = loaded + deadhead = {milesTotal}</p>

      {role === 'company_driver' && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <NumberField label="Pay rate ($/mile)" value={payRate} onChange={setPayRate} step="0.01" />
          <div className="rounded-2xl bg-[#ecfdf5] p-4">
            <p className="text-sm">Trip pay</p>
            <p className="net-figure display text-4xl">{money(pay)}</p>
          </div>
        </div>
      )}

      {owner && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <NumberField label="Gross trip price" value={gross} onChange={setGross} blankZero />
          <NumberField label="Tolls" value={tolls} onChange={setTolls} />
          {tollNote && <p className="sm:col-span-2 text-sm text-[#5d6b7a]">{tollNote}</p>}
          {!costCard && <NumberField label="Monthly insurance" value={monthlyInsurance} onChange={setMonthlyInsurance} />}
          <p className="sm:col-span-2 text-sm text-[#5d6b7a]">
            Trip Days {tripDayLabel(operatingDays)} at {MILES_PER_DAY} mi/day. Trip days = total miles / 700, rounded up.
            Insurance {money(monthlyInsurance)} / 30 × {operatingDays} = {money(expenses.insurancePerTrip)} this trip.
          </p>
          <NumberField label="Avg MPG" value={avgMpg} onChange={setAvgMpg} step="0.1" />
          <NumberField
            label="Diesel $/gal"
            value={fuelPrice}
            onChange={setFuelPrice}
            step="0.01"
            accessory={<DieselPriceInfo />}
          />
          <p className="sm:col-span-2 text-sm text-[#5d6b7a]">
            Diesel = {milesTotal} miles / {avgMpg || 0} MPG × {money(fuelPrice)} = {money(expenses.dieselCost)}
            {dieselSource ? ` · ${dieselSource}` : ''}
          </p>
          <NumberField label="Dispatch %" value={dispatchPercent} onChange={setDispatchPercent} />
          <p className="self-end text-sm">Dispatch amount: {money(expenses.dispatchAmount)}</p>
          {!costCard && <NumberField label="ELD ($ / month)" value={monthlyEld} onChange={setMonthlyEld} />}
          <p className="sm:col-span-2 text-sm text-[#5d6b7a]">
            ELD {money(monthlyEld)} / 30 × {operatingDays} = {money(expenses.eldFee)} this trip.
          </p>
          <div className="sm:col-span-2 rounded-2xl border border-[#e4d8c4] p-4">
            <p className="font-semibold">Equipment cost</p>
            {!costCard && (
              <div className="mt-2 flex flex-wrap gap-2">
                {(['skip', 'new', 'used'] as EquipmentMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`chip ${equipmentMode === mode ? 'chip-active' : ''}`}
                    onClick={() => setEquipmentMode(mode)}
                  >
                    {mode === 'skip' ? 'Skip' : mode === 'new' ? 'New truck' : 'Used truck'}
                  </button>
                ))}
              </div>
            )}
            {equipmentMode === 'new' && (
              <p className="mt-2 text-sm">New truck: $0.30 / mile × {milesTotal} = {money(expenses.equipmentCost)}</p>
            )}
            {equipmentMode === 'used' && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <NumberField label="Purchase price" value={usedTruckPrice} onChange={setUsedTruckPrice} />
                <NumberField label="Monthly payment" value={usedTruckMonthly} onChange={setUsedTruckMonthly} />
                <p className="sm:col-span-2 text-sm text-[#5d6b7a]">
                  Used truck {money(usedTruckPrice)} purchase · {money(usedTruckMonthly)} / 30 × {operatingDays} ={' '}
                  {money(expenses.equipmentCost)} this trip.
                </p>
              </div>
            )}
            {equipmentMode === 'skip' && <p className="mt-2 text-sm text-[#5d6b7a]">Equipment cost skipped for this trip.</p>}
          </div>
          <div className="sm:col-span-2 rounded-2xl bg-[#ecfdf5] p-4">
            <p className="text-sm">Net income</p>
            <p className="net-figure display text-5xl">{money(net)}</p>
            <p className="text-sm text-[#5d6b7a]">
              Trip Days {tripDayLabel(operatingDays)} at {MILES_PER_DAY} mi/day. Gross {money(gross)} − insurance{' '}
              {money(expenses.insurancePerTrip)} − ELD {money(expenses.eldFee)} − equipment {money(expenses.equipmentCost)} −
              maintenance {money(expenses.maintenancePerTrip ?? 0)} − diesel {money(expenses.dieselCost)} − tolls{' '}
              {money(expenses.tolls)} − dispatch {money(expenses.dispatchAmount)}
            </p>
          </div>
        </div>
      )}

      {rawText && (
        <details className="mt-4 text-sm">
          <summary>OCR text</summary>
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-[#f6f1e7] p-3">{rawText}</pre>
        </details>
      )}

      <div className="company-driver-actions">
        <button type="button" className="btn-block btn-ghost" onClick={clearCompanyDriver} disabled={busy}>
          Clear
        </button>
        <button type="button" className="btn-block btn-primary" onClick={saveTrip}>
          {editingTrip ? 'Save Changes' : 'Save Trip'}
        </button>
      </div>
      </>
      )}
    </section>
    {role === 'company_driver' && origin.trim() && destination.trim() && (
      <TripRouteMap
        origin={origin}
        destination={destination}
        from={routeFrom}
        to={routeTo}
        route={routeCoords}
      />
    )}
    </div>
  )
}
