import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { bindTextPopup, bindTextTooltip } from '../lib/escapeHtml'
import { cityFromAddress, valhallaTruckRoute, verifyAddress, type Coord } from '../lib/geo'

interface TripRouteMapProps {
  origin: string
  destination: string
  from?: Coord | null
  to?: Coord | null
  route?: Coord[]
}

function pinIcon(kind: 'origin' | 'destination') {
  const label = kind === 'origin' ? 'Origin' : 'Destination'
  return L.divIcon({
    className: `route-pin route-pin-${kind}`,
    html: `<span class="route-pin-marker" aria-hidden="true"></span><span class="route-pin-label">${label}</span>`,
    iconSize: [92, 46],
    iconAnchor: [46, 34],
  })
}

async function resolvePoint(address: string, known?: Coord | null): Promise<Coord | null> {
  if (known && Number.isFinite(known.lat) && Number.isFinite(known.lon)) return known
  const verified = await verifyAddress(address)
  if (verified) return { lat: verified.lat, lon: verified.lon }
  const city = cityFromAddress(address)
  if (city) return { lat: city.lat, lon: city.lon }
  return null
}

function hasRoadShape(route: Coord[] | undefined): route is Coord[] {
  return Boolean(route && route.length > 2)
}

export function TripRouteMap({ origin, destination, from, to, route }: TripRouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const [note, setNote] = useState('Loading the truck road route…')

  useEffect(() => {
    const node = containerRef.current
    if (!node) return
    const map = L.map(node, {
      scrollWheelZoom: false,
      attributionControl: true,
      zoomControl: true,
    })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map)
    const layers = L.layerGroup().addTo(map)
    mapRef.current = map
    layerRef.current = layers
    const frame = window.requestAnimationFrame(() => map.invalidateSize())
    return () => {
      window.cancelAnimationFrame(frame)
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function drawRoute() {
      const map = mapRef.current
      const layers = layerRef.current
      if (!map || !layers) return
      layers.clearLayers()
      setNote('Loading the truck road route…')

      const start = await resolvePoint(origin, from)
      const end = await resolvePoint(destination, to)
      if (cancelled || !mapRef.current || !layerRef.current) return
      if (!start || !end) {
        setNote('Origin and destination pins will appear once both addresses can be located.')
        return
      }

      let path = hasRoadShape(route) ? route : null
      if (!path) {
        const routed = await valhallaTruckRoute(start, end)
        if (cancelled || !mapRef.current || !layerRef.current) return
        if (hasRoadShape(routed?.coords)) path = routed.coords
      }

      const roadPath = path ?? [start, end]
      const latLngs = roadPath.map((point) => L.latLng(point.lat, point.lon))
      L.polyline(latLngs, {
        color: path ? '#047857' : '#d4920b',
        weight: path ? 5 : 3,
        opacity: 0.92,
        dashArray: path ? undefined : '8 8',
        smoothFactor: 1.2,
      }).addTo(layers)
      const originMarker = L.marker([start.lat, start.lon], {
        icon: pinIcon('origin'),
        title: 'Origin',
        keyboard: false,
      }).addTo(layers)
      const destinationMarker = L.marker([end.lat, end.lon], {
        icon: pinIcon('destination'),
        title: 'Destination',
        keyboard: false,
      }).addTo(layers)
      bindTextPopup(originMarker, origin)
      bindTextPopup(destinationMarker, destination)
      bindTextTooltip(originMarker, origin)
      bindTextTooltip(destinationMarker, destination)

      map.invalidateSize()
      map.fitBounds(L.latLngBounds(latLngs), { padding: [36, 36], maxZoom: 12 })
      setNote(
        path
          ? 'Truck road route from origin to destination.'
          : 'Road route unavailable. Showing origin and destination.',
      )
    }

    void drawRoute()
    return () => {
      cancelled = true
    }
  }, [destination, from, origin, route, to])

  return (
    <section className="ledger-card trip-route-card overflow-hidden" aria-labelledby="traveled-lanes-heading">
      <div className="px-5 pt-5">
        <h2 id="traveled-lanes-heading" className="display text-3xl leading-none">
          Traveled Lanes
        </h2>
        <p className="mt-1 text-sm text-[#5d6b7a]">{note}</p>
      </div>
      <div className="px-5 pb-5 pt-3">
        <div ref={containerRef} className="trip-route-map" role="img" aria-label="Road map from origin to destination" />
      </div>
    </section>
  )
}
