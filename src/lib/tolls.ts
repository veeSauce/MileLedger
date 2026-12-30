import { geoContains } from 'd3-geo'
import { feature } from 'topojson-client'
import type { Topology, GeometryCollection } from 'topojson-specification'
import { cityKey, findCity } from './cities'
import { valhallaTruckRoute, type Coord } from './geo'

export interface TollEstimate {
  amount: number
  detail: string
  states: string[]
}

const KNOWN_LANE_TOLLS: Record<string, number> = {
  'atlanta|ga::dallas|tx': 48,
  'atlanta|ga::miami|fl': 54,
  'chicago|il::dallas|tx': 86,
  'chicago|il::denver|co': 42,
  'chicago|il::indianapolis|in': 18,
  'chicago|il::kansas city|mo': 28,
  'chicago|il::memphis|tn': 24,
  'chicago|il::minneapolis|mn': 16,
  'dallas|tx::houston|tx': 22,
  'dallas|tx::los angeles|ca': 36,
  'denver|co::salt lake city|ut': 27,
  'houston|tx::new orleans|la': 18,
  'indianapolis|in::columbus|oh': 14,
  'kansas city|mo::omaha|ne': 9,
  'los angeles|ca::phoenix|az': 11,
  'los angeles|ca::seattle|wa': 18,
  'memphis|tn::nashville|tn': 0,
  'newark|nj::boston|ma': 46,
  'phoenix|az::dallas|tx': 74,
  'seattle|wa::portland|or': 0,
  'st. louis|mo::chicago|il': 31,
}

const STATE_TRUCK_TOLLS: Record<string, number> = {
  DE: 14,
  FL: 22,
  IL: 32,
  IN: 34,
  KS: 16,
  MA: 16,
  MD: 18,
  ME: 10,
  NH: 8,
  NJ: 48,
  NY: 42,
  OH: 38,
  OK: 18,
  PA: 72,
  TX: 14,
  VA: 10,
  WV: 12,
}

const STATE_NAMES: Record<string, string> = {
  Alabama: 'AL',
  Alaska: 'AK',
  Arizona: 'AZ',
  Arkansas: 'AR',
  California: 'CA',
  Colorado: 'CO',
  Connecticut: 'CT',
  Delaware: 'DE',
  'District of Columbia': 'DC',
  Florida: 'FL',
  Georgia: 'GA',
  Hawaii: 'HI',
  Idaho: 'ID',
  Illinois: 'IL',
  Indiana: 'IN',
  Iowa: 'IA',
  Kansas: 'KS',
  Kentucky: 'KY',
  Louisiana: 'LA',
  Maine: 'ME',
  Maryland: 'MD',
  Massachusetts: 'MA',
  Michigan: 'MI',
  Minnesota: 'MN',
  Mississippi: 'MS',
  Missouri: 'MO',
  Montana: 'MT',
  Nebraska: 'NE',
  Nevada: 'NV',
  'New Hampshire': 'NH',
  'New Jersey': 'NJ',
  'New Mexico': 'NM',
  'New York': 'NY',
  'North Carolina': 'NC',
  'North Dakota': 'ND',
  Ohio: 'OH',
  Oklahoma: 'OK',
  Oregon: 'OR',
  Pennsylvania: 'PA',
  'Rhode Island': 'RI',
  'South Carolina': 'SC',
  'South Dakota': 'SD',
  Tennessee: 'TN',
  Texas: 'TX',
  Utah: 'UT',
  Vermont: 'VT',
  Virginia: 'VA',
  Washington: 'WA',
  'West Virginia': 'WV',
  Wisconsin: 'WI',
  Wyoming: 'WY',
}

let statesPromise: Promise<Array<{ name: string; abbr: string; geom: GeoJSON.Feature }>> | null = null

function laneToll(origin: string, destination: string): number | null {
  const from = findCity(origin)
  const to = findCity(destination)
  if (!from || !to) return null
  const left = cityKey(from.city, from.state)
  const right = cityKey(to.city, to.state)
  return KNOWN_LANE_TOLLS[`${left}::${right}`] ?? KNOWN_LANE_TOLLS[`${right}::${left}`] ?? null
}

async function loadStates() {
  if (!statesPromise) {
    statesPromise = fetch('/states-10m.json')
      .then((response) => response.json())
      .then((topology: Topology) => {
        const collection = feature(topology, topology.objects.states as GeometryCollection)
        return collection.features.flatMap((geom) => {
          const name = String((geom.properties as { name?: string } | null)?.name ?? '')
          const abbr = STATE_NAMES[name]
          return abbr ? [{ name, abbr, geom }] : []
        })
      })
      .catch(() => [])
  }
  return statesPromise
}

function stateAt(
  point: Coord,
  states: Array<{ abbr: string; geom: GeoJSON.Feature }>,
): string | null {
  const hit = states.find((state) => geoContains(state.geom, [point.lon, point.lat]))
  return hit?.abbr ?? null
}

async function routeGeometry(from: Coord, to: Coord): Promise<Coord[]> {
  const route = await valhallaTruckRoute(from, to)
  if (route?.coords.length) return route.coords
  return [from, to]
}

export async function statesAlongRoute(points: Coord[]): Promise<string[]> {
  if (!points.length) return []
  const mapStates = await loadStates()
  const traversed = sampleRoute(points)
    .map((point) => stateAt(point, mapStates))
    .filter((state): state is string => Boolean(state))
  return [...new Set(traversed)]
}

function sampleRoute(points: Coord[]): Coord[] {
  if (points.length <= 24) return points
  const step = Math.max(1, Math.floor(points.length / 24))
  const sampled = points.filter((_, index) => index % step === 0)
  const last = points[points.length - 1]
  if (sampled[sampled.length - 1] !== last) sampled.push(last)
  return sampled
}

function tollsFromStates(states: string[], miles: number): number {
  const unique = [...new Set(states)]
  const corridor = unique.reduce((sum, state) => sum + (STATE_TRUCK_TOLLS[state] ?? 0), 0)
  if (corridor > 0) return corridor
  if (miles >= 700 && unique.some((state) => state === 'TX' || state === 'CA' || state === 'CO')) {
    return Math.round(miles * 0.02)
  }
  return 0
}

export async function estimateRouteTolls(
  origin: string,
  destination: string,
  coords?: { from?: Coord; to?: Coord },
  miles = 0,
): Promise<TollEstimate> {
  const known = laneToll(origin, destination)
  const fromCity = findCity(origin)
  const toCity = findCity(destination)
  const fallbackStates = [fromCity?.state, toCity?.state].filter((state): state is string => Boolean(state))

  if (known != null) {
    return {
      amount: known,
      states: fallbackStates,
      detail: `Commercial truck toll estimate for the ${fromCity?.city ?? 'origin'} to ${toCity?.city ?? 'destination'} corridor. Edit if your actual tolls differ.`,
    }
  }

  let states = fallbackStates
  if (coords?.from && coords?.to) {
    try {
      const [route, mapStates] = await Promise.all([routeGeometry(coords.from, coords.to), loadStates()])
      const traversed = sampleRoute(route)
        .map((point) => stateAt(point, mapStates))
        .filter((state): state is string => Boolean(state))
      if (traversed.length) states = [...new Set(traversed)]
    } catch {
      states = fallbackStates
    }
  }

  const amount = tollsFromStates(states, miles)
  const corridor = states.length ? states.join(' → ') : 'this route'
  return {
    amount,
    states,
    detail:
      amount > 0
        ? `Commercial truck toll estimate for ${corridor}. Edit if your actual tolls differ.`
        : `No commercial tolls estimated for ${corridor}. Edit if you paid tolls.`,
  }
}
