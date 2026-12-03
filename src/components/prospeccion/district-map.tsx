"use client";

import "leaflet/dist/leaflet.css";
import "@/components/tracking-solmit/tracking-solmit.css";

import { Fragment, useEffect } from "react";
import { useTranslations } from "next-intl";
import { CircleMarker, MapContainer, TileLayer, Tooltip, useMap } from "react-leaflet";

import type { DistrictStat } from "@/lib/prospecting/district-stats";

export type MapMetric = "found" | "interested";

const LIMA_CENTER: [number, number] = [-12.05, -77.04];

// Plain colors in pathOptions: react-leaflet applies them with setStyle, but
// ignores a pathOptions.className (the bubbles stayed Leaflet's default blue).
const FOUND_COLOR = "#7c3aed"; // the app's primary violet
const INTERESTED_COLOR = "#10b981";
const EMPTY_COLOR = "#94a3b8";

function FitView({ points }: { points: DistrictStat[] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 0) {
      map.setView(LIMA_CENTER, 10);
      return;
    }
    if (points.length === 1) {
      map.setView([points[0]!.lat!, points[0]!.lng!], 13);
      return;
    }
    const lats = points.map((p) => p.lat!);
    const lngs = points.map((p) => p.lng!);
    map.fitBounds(
      [
        [Math.min(...lats), Math.min(...lngs)],
        [Math.max(...lats), Math.max(...lngs)],
      ],
      { padding: [40, 40], maxZoom: 14 },
    );
  }, [map, points]);
  return null;
}

/**
 * One bubble per district, sized by businesses found or by interested ones.
 * Interested ones are green: their own bubbles in "Interesados", and a green
 * bubble inside the district's in "Encontrados".
 */
export default function DistrictMap({ stats, metric }: { stats: DistrictStat[]; metric: MapMetric }) {
  const t = useTranslations("Prospeccion.results.map");
  const points = stats.filter((s) => s.lat !== null && s.lng !== null);
  const max = Math.max(1, ...points.map((p) => p[metric]));
  const radius = (value: number) => (value === 0 ? 4 : 6 + 22 * Math.sqrt(value / max));
  const bubble = metric === "interested" ? INTERESTED_COLOR : FOUND_COLOR;

  return (
    <div className="ts-map h-full w-full">
      <MapContainer center={LIMA_CENTER} zoom={10} minZoom={4} maxZoom={16} scrollWheelZoom={false} className="h-full w-full rounded-lg">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitView points={points} />
        {points.map((p) => {
          const tooltip = (
            <Tooltip direction="top" offset={[0, -4]}>
              <span className="font-medium">{p.district}</span>
              <br />
              {t("tooltip", { found: p.found, sent: p.sent, replied: p.replied, interested: p.interested })}
            </Tooltip>
          );
          return (
            <Fragment key={p.ubigeo}>
              <CircleMarker
                center={[p.lat!, p.lng!]}
                radius={radius(p[metric])}
                pathOptions={{
                  color: p[metric] === 0 ? EMPTY_COLOR : bubble,
                  fillColor: p[metric] === 0 ? EMPTY_COLOR : bubble,
                  weight: 2,
                  fillOpacity: p[metric] === 0 ? 0.15 : 0.45,
                }}
              >
                {tooltip}
              </CircleMarker>
              {metric === "found" && p.interested > 0 && (
                <CircleMarker
                  center={[p.lat!, p.lng!]}
                  radius={Math.max(5, radius(p.found) * Math.sqrt(p.interested / p.found))}
                  pathOptions={{ color: INTERESTED_COLOR, fillColor: INTERESTED_COLOR, weight: 2, fillOpacity: 0.8 }}
                >
                  {tooltip}
                </CircleMarker>
              )}
            </Fragment>
          );
        })}
      </MapContainer>
    </div>
  );
}
