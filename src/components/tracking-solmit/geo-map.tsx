'use client'

import 'leaflet/dist/leaflet.css'

import { useEffect, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from 'react-leaflet'
import type { LatLngBoundsExpression } from 'leaflet'

import type { MapPoint } from '@/lib/tracking-solmit/types'

export type MapFocus = 'world' | 'peru'

const PERU_BOUNDS: LatLngBoundsExpression = [
  [-18.4, -81.4],
  [-0.03, -68.6],
]
const DEFAULT_CENTER: [number, number] = [-9.2, -75]

function FitView({ points, focus }: { points: MapPoint[]; focus: MapFocus }) {
  const map = useMap()
  useEffect(() => {
    if (focus === 'peru' || points.length === 0) {
      map.fitBounds(PERU_BOUNDS, { padding: [12, 12] })
      return
    }
    if (points.length === 1) {
      map.setView([points[0].lat, points[0].lng], points[0].kind === 'region' ? 6 : 4)
      return
    }
    const lats = points.map((p) => p.lat)
    const lngs = points.map((p) => p.lng)
    map.fitBounds(
      [
        [Math.min(...lats), Math.min(...lngs)],
        [Math.max(...lats), Math.max(...lngs)],
      ],
      { padding: [36, 36], maxZoom: 6 },
    )
  }, [map, points, focus])
  return null
}

export default function GeoMap({ points, focus }: { points: MapPoint[]; focus: MapFocus }) {
  const t = useTranslations('TrackingSolmit.geo')
  const max = Math.max(1, ...points.map((p) => p.users))
  const visible = useMemo(
    () => (focus === 'peru' ? points.filter((p) => p.kind === 'region') : points),
    [points, focus],
  )

  return (
    <div className="ts-map h-full w-full">
      <MapContainer
        center={DEFAULT_CENTER}
        zoom={4}
        minZoom={2}
        maxZoom={10}
        scrollWheelZoom={false}
        worldCopyJump
        className="h-full w-full rounded-lg"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitView points={visible} focus={focus} />
        {visible.map((p) => (
          <CircleMarker
            key={p.id}
            center={[p.lat, p.lng]}
            radius={6 + 20 * Math.sqrt(p.users / max)}
            pathOptions={{ className: 'ts-bubble', weight: 2, fillOpacity: 0.45 }}
          >
            <Tooltip direction="top" offset={[0, -4]}>
              <span className="font-medium">{p.label}</span>
              <br />
              {t('visitors', { count: p.users })}
            </Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  )
}
