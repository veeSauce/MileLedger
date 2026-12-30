import type { DistanceResult } from '../types'
import {
  findCity,
  findStateCentroid,
  laneMiles,
  roadMilesFromCoords,
  type CityPoint,
} from './cities'

export interface Coord {
  lat: number
  lon: number
}

export interface VerifiedAddress {
  query: string
  normalized: string
  lat: number
  lon: number
  source: 'nominatim' | 'photon'
  postcode?: string
  state?: string
}

function shortNominatimName(displayName: string, address?: Record<string, string>): string {
  if (address) {
    const street = [address.house_number, address.road].filter(Boolean).join(' ')
    const city = address.city || address.town || address.village || address.hamlet
    const state = address.state
    const zip = address.postcode
    const parts = [street, city, [state, zip].filter(Boolean).join(' ')].filter(Boolean)
    if (parts.length >= 2) return parts.join(', ')
  }
  return displayName.split(',').slice(0, 4).join(',').trim()
}

const GEOCODE_TIMEOUT_MS = 6000

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), GEOCODE_TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function geocodeNominatim(query: string): Promise<VerifiedAddress | null> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=us&limit=1&q=${encodeURIComponent(query)}`
  const response = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } })
  if (!response.ok) return null
  const data = (await response.json()) as Array<{
    lat: string
    lon: string
    display_name: string
    address?: Record<string, string>
  }>
  if (!data[0]) return null
  return {
    query,
    normalized: shortNominatimName(data[0].display_name, data[0].address),
    lat: Number(data[0].lat),
    lon: Number(data[0].lon),
    source: 'nominatim',
    postcode: data[0].address?.postcode,
    state: data[0].address?.state,
  }
}

async function geocodePhoton(query: string): Promise<VerifiedAddress | null> {
  const response = await fetchWithTimeout(`https://photon.komoot.io/api/?limit=1&q=${encodeURIComponent(query)}`)
  if (!response.ok) return null
  const data = (await response.json()) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] }
      properties?: { housenumber?: string; street?: string; name?: string; city?: string; state?: string; postcode?: string }
    }>
  }
  const feature = data.features?.[0]
  const coords = feature?.geometry?.coordinates
  if (!feature || !coords) return null
  const props = feature.properties ?? {}
  const street = [props.housenumber, props.street || props.name].filter(Boolean).join(' ')
  const normalized = [street, props.city, [props.state, props.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return {
    query,
    normalized: normalized || query,
    lat: coords[1],
    lon: coords[0],
    source: 'photon',
    postcode: props.postcode,
    state: props.state,
  }
}

function queryZip(query: string): string | null {
  return query.match(/\b(\d{5})(?:-\d{4})?\b/)?.[1] ?? null
}

function agreesWithQuery(query: string, result: VerifiedAddress): boolean {
  const zip = queryZip(query)
  if (zip && result.postcode && !result.postcode.startsWith(zip)) return false
  return Number.isFinite(result.lat) && Number.isFinite(result.lon)
}

export async function verifyAddress(query: string): Promise<VerifiedAddress | null> {
  const trimmed = query.trim()
  if (!trimmed) return null
  let nominatim: VerifiedAddress | null = null
  try {
    nominatim = await geocodeNominatim(trimmed)
    if (nominatim && agreesWithQuery(trimmed, nominatim)) return nominatim
  } catch {
    nominatim = null
  }
  try {
    const photon = await geocodePhoton(trimmed)
    if (photon && agreesWithQuery(trimmed, photon)) return photon
    if (nominatim && agreesWithQuery(trimmed, nominatim)) return nominatim
    if (queryZip(trimmed)) return null
    return photon ?? nominatim
  } catch {
    return nominatim && agreesWithQuery(trimmed, nominatim) ? nominatim : null
  }
}

const VALHALLA_ROUTE_URL = 'https://valhalla1.openstreetmap.de/route'
const VALHALLA_TIMEOUT_MS = 12000
const TRUCK_COSTING = {
  height: 4.11,
  width: 2.6,
  length: 21.64,
  weight: 36.3,
  axle_load: 9.07,
  axle_count: 5,
  hazmat: false,
}

export interface TruckRoute {
  miles: number
  coords: Coord[]
}

function decodePolyline(encoded: string, precision = 6): Coord[] {
  let index = 0
  let lat = 0
  let lon = 0
  const factor = 10 ** precision
  const coords: Coord[] = []
  while (index < encoded.length) {
    let result = 0
    let shift = 0
    let byte = 0
    do {
      byte = encoded.charCodeAt(index) - 63
      index += 1
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20)
    lat += result & 1 ? ~(result >> 1) : result >> 1
    result = 0
    shift = 0
    do {
      byte = encoded.charCodeAt(index) - 63
      index += 1
      result |= (byte & 0x1f) << shift
      shift += 5
    } while (byte >= 0x20)
    lon += result & 1 ? ~(result >> 1) : result >> 1
    coords.push({ lat: lat / factor, lon: lon / factor })
  }
  return coords
}

export async function valhallaTruckRoute(from: Coord, to: Coord): Promise<TruckRoute | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), VALHALLA_TIMEOUT_MS)
  try {
    const response = await fetch(VALHALLA_ROUTE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        locations: [
          { lat: from.lat, lon: from.lon },
          { lat: to.lat, lon: to.lon },
        ],
        costing: 'truck',
        costing_options: { truck: TRUCK_COSTING },
        units: 'miles',
      }),
    })
    if (!response.ok) return null
    const data = (await response.json()) as {
      trip?: {
        summary?: { length?: number }
        legs?: Array<{ shape?: string; summary?: { length?: number } }>
      }
    }
    const miles = data.trip?.summary?.length ?? data.trip?.legs?.[0]?.summary?.length
    if (!miles || miles <= 0) return null
    const shapes = (data.trip?.legs ?? []).map((leg) => leg.shape).filter((shape): shape is string => Boolean(shape))
    const coords = shapes.flatMap((shape) => decodePolyline(shape, 6))
    return {
      miles: Math.round(miles),
      coords: coords.length > 1 ? coords : [from, to],
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function fallbackPoint(query: string): { point: Coord; city: CityPoint | null } | null {
  const city = findCity(query)
  if (city) return { point: { lat: city.lat, lon: city.lon }, city }
  const centroid = findStateCentroid(query)
  if (centroid) return { point: centroid, city: null }
  return null
}

export async function lookupDistance(
  origin: string,
  destination: string,
  coords?: { from?: Coord; to?: Coord },
): Promise<DistanceResult> {
  if (coords?.from && coords?.to) {
    try {
      const routed = await valhallaTruckRoute(coords.from, coords.to)
      if (routed && routed.miles > 0) {
        return {
          miles: routed.miles,
          source: 'valhalla',
          detail: 'Truck-friendly (Valhalla OSM)',
          route: routed.coords,
          from: coords.from,
          to: coords.to,
        }
      }
    } catch {
      // Continue with the address lookup below.
    }
  }

  const fromCity = findCity(origin)
  const toCity = findCity(destination)
  if (fromCity && toCity) {
    const known = laneMiles(fromCity, toCity)
    if (known) {
      return {
        miles: known,
        source: 'lane',
        detail: `Freight lane table: ${fromCity.city} to ${toCity.city}`,
      }
    }
  }

  try {
    const [fromGeo, toGeo] = await Promise.all([verifyAddress(origin), verifyAddress(destination)])
    if (fromGeo && toGeo) {
      const routed = await valhallaTruckRoute(fromGeo, toGeo)
      if (routed && routed.miles > 0) {
        return {
          miles: routed.miles,
          source: 'valhalla',
          detail: 'Truck-friendly (Valhalla OSM)',
          route: routed.coords,
          from: { lat: fromGeo.lat, lon: fromGeo.lon },
          to: { lat: toGeo.lat, lon: toGeo.lon },
        }
      }
      return {
        miles: roadMilesFromCoords(fromGeo, toGeo),
        source: 'city-fallback',
        detail: 'Road-adjusted miles from geocoded coordinates',
        from: { lat: fromGeo.lat, lon: fromGeo.lon },
        to: { lat: toGeo.lat, lon: toGeo.lon },
      }
    }
  } catch {
    // External lookup is optional; the city table below always returns a mile estimate.
  }

  const fromFallback = fallbackPoint(origin)
  const toFallback = fallbackPoint(destination)
  if (fromFallback && toFallback) {
    if (fromFallback.city && toFallback.city) {
      const known = laneMiles(fromFallback.city, toFallback.city)
      if (known) {
        return {
          miles: known,
          source: 'lane',
          detail: `Freight lane table: ${fromFallback.city.city} to ${toFallback.city.city}`,
        }
      }
    }
    return {
      miles: roadMilesFromCoords(fromFallback.point, toFallback.point),
      source: 'city-fallback',
      detail: 'Built-in US freight city estimate',
    }
  }

  return {
    miles: 250,
    source: 'city-fallback',
    detail: 'Default corridor estimate. Edit loaded miles if you have a more precise figure.',
  }
}

export function cityFromAddress(address: string): CityPoint | null {
  return findCity(address)
}
