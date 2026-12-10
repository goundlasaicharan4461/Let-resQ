import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { AlertTriangle, MapPin, Navigation, ShieldAlert } from 'lucide-react';
import {
  Incident,
  RoadHazard,
  RouteAgentOutput,
  VehicleItem,
} from '../../shared/types/index.ts';

interface RescueBase {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
}

interface EmergencyMapProps {
  incidents: Incident[];
  hazards: RoadHazard[];
  vehicles: VehicleItem[];
  rescueBases: RescueBase[];
  activeRoute: RouteAgentOutput | null;
  quotaExceeded: boolean;
  onSelectIncident?: (incident: Incident) => void;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

const RoutePolylineLayer: React.FC<{
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  hasHazards: boolean;
}> = ({ originLat, originLng, destLat, destLng, hasHazards }) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);

  useEffect(() => {
    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      return;
    }

    const requestKey = `${originLat},${originLng}->${destLat},${destLng}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    const reuse = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reuse && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };
      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (!routes || routes.length === 0) return;

        const route = routes[0];
        const newPolylines = route.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: hasHazards ? '#ffad75' : '#46e0bd',
            strokeOpacity: 0.9,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;
        if (route.viewport) {
          map.fitBounds(route.viewport);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originLat, originLng, destLat, destLng, hasHazards]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

interface SelectedPinInfo {
  id: string;
  category: string;
  title: string;
  subtitle: string;
  position: { lat: number; lng: number };
}

export const EmergencyMap: React.FC<EmergencyMapProps> = ({
  incidents,
  hazards,
  vehicles,
  rescueBases,
  activeRoute,
  quotaExceeded,
  onSelectIncident,
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const [selectedPin, setSelectedPin] = useState<SelectedPinInfo | null>(null);
  const [useFallbackView, setUseFallbackView] = useState(false);

  const canRenderGoogleMaps = Boolean(apiKey) && !quotaExceeded && !useFallbackView;

  const handleIncidentClick = useCallback(
    (inc: Incident) => {
      setSelectedPin({
        id: inc.id,
        category: `${inc.severity} · ${inc.isDemo ? 'DEMO' : 'LIVE'}`,
        title: inc.title,
        subtitle: `${inc.locationName} · Priority ${inc.priorityScore}/100 · ${inc.status}`,
        position: { lat: inc.latitude, lng: inc.longitude },
      });
      onSelectIncident?.(inc);
    },
    [onSelectIncident]
  );

  // Tactical SVG Fallback Coordinate Grid when Google Maps is unconfigured or quota reached
  const renderTacticalFallback = () => {
    const allPts = [
      ...incidents.map((i) => ({ lat: i.latitude, lng: i.longitude })),
      ...hazards.map((h) => ({ lat: h.latitude, lng: h.longitude })),
      ...rescueBases.map((b) => ({ lat: b.latitude, lng: b.longitude })),
    ];
    const minLat = Math.min(...allPts.map((p) => p.lat), 17.35) - 0.02;
    const maxLat = Math.max(...allPts.map((p) => p.lat), 17.44) + 0.02;
    const minLng = Math.min(...allPts.map((p) => p.lng), 78.44) - 0.02;
    const maxLng = Math.max(...allPts.map((p) => p.lng), 78.54) + 0.02;

    const project = (lat: number, lng: number) => ({
      x: 40 + ((lng - minLng) / Math.max(maxLng - minLng, 0.01)) * 620,
      y: 320 - ((lat - minLat) / Math.max(maxLat - minLat, 0.01)) * 280,
    });

    return (
      <div className="relative h-[430px] w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[#071118]">
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-xs">
          <span className="font-medium text-[var(--orange)]">
            Tactical Grid Fallback View ({quotaExceeded ? 'Google Maps Quota Reached' : 'Offline / Map Preview'})
          </span>
          {apiKey && !quotaExceeded && (
            <button
              type="button"
              onClick={() => setUseFallbackView(false)}
              className="font-semibold text-[var(--teal)] hover:underline cursor-pointer"
            >
              Switch to Google Maps
            </button>
          )}
        </div>

        <svg viewBox="0 0 700 360" className="h-[380px] w-full">
          {[1, 2, 3, 4, 5].map((i) => (
            <line
              key={`h-${i}`}
              x1="30"
              y1={i * 60}
              x2="670"
              y2={i * 60}
              stroke="rgba(173,205,211,0.08)"
            />
          ))}
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <line
              key={`v-${i}`}
              x1={i * 100}
              y1="20"
              x2={i * 100}
              y2="340"
              stroke="rgba(173,205,211,0.08)"
            />
          ))}

          {activeRoute && activeRoute.recommended_route.length > 1 && (
            <polyline
              fill="none"
              stroke={activeRoute.hazards.length > 0 ? '#ffad75' : '#46e0bd'}
              strokeWidth="3"
              strokeDasharray="6 4"
              points={activeRoute.recommended_route
                .map((pt) => {
                  const p = project(pt.lat, pt.lng);
                  return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                })
                .join(' ')}
            />
          )}

          {hazards
            .filter((h) => h.active)
            .map((h) => {
              const p = project(h.latitude, h.longitude);
              return (
                <g
                  key={h.id}
                  onClick={() =>
                    setSelectedPin({
                      id: h.id,
                      category: h.hazardType,
                      title: h.title,
                      subtitle: `Radius ${h.radiusKm} km`,
                      position: { lat: h.latitude, lng: h.longitude },
                    })
                  }
                  className="cursor-pointer"
                >
                  <circle cx={p.x} cy={p.y} r="18" fill="rgba(255,173,117,0.16)" stroke="#ffad75" />
                  <circle cx={p.x} cy={p.y} r="5" fill="#ffad75" />
                </g>
              );
            })}

          {rescueBases.map((b) => {
            const p = project(b.latitude, b.longitude);
            return (
              <g key={b.id}>
                <rect x={p.x - 6} y={p.y - 6} width="12" height="12" rx="3" fill="#46e0bd" />
                <text x={p.x + 10} y={p.y + 4} fill="#8da5aa" fontSize="10">
                  {b.name}
                </text>
              </g>
            );
          })}

          {incidents.map((inc) => {
            const p = project(inc.latitude, inc.longitude);
            return (
              <g key={inc.id} onClick={() => handleIncidentClick(inc)} className="cursor-pointer">
                <circle cx={p.x} cy={p.y} r="8" fill="#ff6877" stroke="#08131b" strokeWidth="2" />
                <text x={p.x + 12} y={p.y + 4} fill="#edf8f6" fontSize="10" fontWeight="600">
                  {inc.id}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--muted)]">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-[var(--red)]" aria-hidden="true" />
            Incidents ({incidents.length})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-[var(--orange)]" aria-hidden="true" />
            Road Hazards ({hazards.filter((h) => h.active).length})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5 text-[var(--teal)]" aria-hidden="true" />
            Rescue Bases ({rescueBases.length})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Navigation className="h-3.5 w-3.5 text-[#7dd3fc]" aria-hidden="true" />
            Fleet Units ({vehicles.length})
          </span>
        </div>

        {apiKey && !quotaExceeded && (
          <button
            type="button"
            onClick={() => setUseFallbackView((v) => !v)}
            className="text-xs font-medium text-[var(--teal)] hover:underline cursor-pointer"
          >
            {useFallbackView ? 'Use Google Maps' : 'Use Tactical Grid View'}
          </button>
        )}
      </div>

      {canRenderGoogleMaps ? (
        <div className="h-[430px] w-full overflow-hidden rounded-xl border border-[var(--border)]">
          <APIProvider apiKey={apiKey!} language="en" region="IN">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={{ lat: 17.392, lng: 78.486 }}
              defaultZoom={12}
              gestureHandling="greedy"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              {/* Incidents */}
              {incidents.map((inc) => (
                <AdvancedMarker
                  key={inc.id}
                  position={{ lat: inc.latitude, lng: inc.longitude }}
                  onClick={() => handleIncidentClick(inc)}
                >
                  <Pin background="#ff6877" borderColor="#08131b" glyphColor="#08131b" />
                </AdvancedMarker>
              ))}

              {/* Road Hazards */}
              {hazards
                .filter((h) => h.active)
                .map((haz) => (
                  <AdvancedMarker
                    key={haz.id}
                    position={{ lat: haz.latitude, lng: haz.longitude }}
                    onClick={() =>
                      setSelectedPin({
                        id: haz.id,
                        category: haz.hazardType,
                        title: haz.title,
                        subtitle: `Hazard zone radius ${haz.radiusKm} km`,
                        position: { lat: haz.latitude, lng: haz.longitude },
                      })
                    }
                  >
                    <Pin background="#ffad75" borderColor="#08131b" glyphColor="#08131b" />
                  </AdvancedMarker>
                ))}

              {/* Rescue Bases */}
              {rescueBases.map((base) => (
                <AdvancedMarker
                  key={base.id}
                  position={{ lat: base.latitude, lng: base.longitude }}
                  onClick={() =>
                    setSelectedPin({
                      id: base.id,
                      category: 'RESCUE BASE',
                      title: base.name,
                      subtitle: 'Dispatch & relief staging depot',
                      position: { lat: base.latitude, lng: base.longitude },
                    })
                  }
                >
                  <Pin background="#46e0bd" borderColor="#08131b" glyphColor="#08131b" />
                </AdvancedMarker>
              ))}

              {/* Vehicles */}
              {vehicles.map((veh) => (
                <AdvancedMarker
                  key={veh.id}
                  position={{ lat: veh.latitude, lng: veh.longitude }}
                  onClick={() =>
                    setSelectedPin({
                      id: veh.id,
                      category: `${veh.vehicleType} · ${veh.locationSource}`,
                      title: veh.callsign,
                      subtitle: `${veh.availability} · ${veh.deliveryStatus}`,
                      position: { lat: veh.latitude, lng: veh.longitude },
                    })
                  }
                >
                  <Pin background="#38bdf8" borderColor="#08131b" glyphColor="#08131b" />
                </AdvancedMarker>
              ))}

              {/* Active Route via Routes API */}
              {activeRoute && (
                <RoutePolylineLayer
                  originLat={activeRoute.originCoords.lat}
                  originLng={activeRoute.originCoords.lng}
                  destLat={activeRoute.destinationCoords.lat}
                  destLng={activeRoute.destinationCoords.lng}
                  hasHazards={activeRoute.hazards.length > 0}
                />
              )}

              {selectedPin && (
                <InfoWindow
                  position={selectedPin.position}
                  onCloseClick={() => setSelectedPin(null)}
                >
                  <div className="min-w-[180px] p-1 text-slate-900">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {selectedPin.category}
                    </p>
                    <p className="mt-0.5 text-sm font-bold">{selectedPin.title}</p>
                    <p className="mt-1 text-xs text-slate-600">{selectedPin.subtitle}</p>
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>
          </APIProvider>
        </div>
      ) : (
        renderTacticalFallback()
      )}

      {selectedPin && (
        <div className="resq-card rounded-xl p-4 text-xs">
          <div className="flex items-center justify-between gap-4">
            <div>
              <span className="font-semibold text-[var(--teal)]">{selectedPin.category}</span>
              <h4 className="mt-0.5 font-display text-sm font-semibold text-[var(--text)]">
                {selectedPin.title}
              </h4>
              <p className="mt-0.5 text-[var(--muted)]">{selectedPin.subtitle}</p>
            </div>
            <span className="font-mono-tabular text-[var(--muted)]">
              {selectedPin.position.lat.toFixed(4)}, {selectedPin.position.lng.toFixed(4)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
