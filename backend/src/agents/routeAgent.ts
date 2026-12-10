import crypto from 'node:crypto';
import { RESCUE_BASES } from '../config/env.ts';
import { getDb } from '../database/db.ts';
import { haversineKm } from '../detection/disasterEngine.ts';
import { RouteAgentOutput, RouteVerificationStatus } from '../../../shared/types/index.ts';

function pointToSegmentDistanceKm(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return haversineKm(px, py, ax, ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return haversineKm(px, py, projX, projY);
}

export async function runRouteAgent(params: {
  incidentId?: string;
  originName?: string;
  originCoords?: { lat: number; lng: number };
  destinationName: string;
  destinationCoords: { lat: number; lng: number };
  isDemo?: boolean;
}): Promise<RouteAgentOutput> {
  const db = getDb();

  // Pick nearest rescue base if origin is not specified
  let originName = params.originName || RESCUE_BASES[0].name;
  let originCoords = params.originCoords || {
    lat: RESCUE_BASES[0].latitude,
    lng: RESCUE_BASES[0].longitude,
  };

  if (!params.originCoords) {
    let bestDist = Number.POSITIVE_INFINITY;
    for (const base of RESCUE_BASES) {
      const d = haversineKm(
        base.latitude,
        base.longitude,
        params.destinationCoords.lat,
        params.destinationCoords.lng
      );
      if (d < bestDist) {
        bestDist = d;
        originName = base.name;
        originCoords = { lat: base.latitude, lng: base.longitude };
      }
    }
  }

  const directKm = Number(
    (
      haversineKm(
        originCoords.lat,
        originCoords.lng,
        params.destinationCoords.lat,
        params.destinationCoords.lng
      ) * 1.28
    ).toFixed(2)
  );

  // Check active road hazards near the corridor
  const activeHazards = db
    .prepare('SELECT id, title, hazard_type, latitude, longitude, radius_km FROM road_hazards WHERE active = 1')
    .all() as Array<{
    id: string;
    title: string;
    hazard_type: string;
    latitude: number;
    longitude: number;
    radius_km: number;
  }>;

  const corridorHazards = activeHazards
    .map((h) => ({
      id: h.id,
      title: h.title,
      hazardType: h.hazard_type,
      latitude: h.latitude,
      longitude: h.longitude,
      radiusKm: h.radius_km,
      distanceToPathKm: Number(
        pointToSegmentDistanceKm(
          h.latitude,
          h.longitude,
          originCoords.lat,
          originCoords.lng,
          params.destinationCoords.lat,
          params.destinationCoords.lng
        ).toFixed(2)
      ),
    }))
    .filter((h) => h.distanceToPathKm <= Math.max(h.radiusKm, 1.5));

  // Build waypoint sequence (detour around hazard centroid if hazards exist)
  const midLat = (originCoords.lat + params.destinationCoords.lat) / 2;
  const midLng = (originCoords.lng + params.destinationCoords.lng) / 2;
  const recommendedRoute: Array<{ step: string; lat: number; lng: number }> = [
    { step: `Depart ${originName}`, lat: originCoords.lat, lng: originCoords.lng },
  ];

  let distanceKm = directKm;
  let routeStatus = RouteVerificationStatus.PENDING_VERIFICATION;
  let safetyNote =
    'Field hazard verification incomplete. Do not treat route as clear without live responder confirmation.';

  if (corridorHazards.length > 0) {
    // Suggest elevated northern/lateral detour waypoint away from hazard
    const hazard = corridorHazards[0];
    const detourLat = midLat + (hazard.latitude <= midLat ? 0.018 : -0.018);
    const detourLng = midLng + (hazard.longitude <= midLng ? 0.015 : -0.015);
    recommendedRoute.push({
      step: `Detour Corridor (Bypassing ${hazard.title})`,
      lat: Number(detourLat.toFixed(5)),
      lng: Number(detourLng.toFixed(5)),
    });
    distanceKm = Number((directKm * 1.24).toFixed(2));
    routeStatus = RouteVerificationStatus.HAZARD_DETECTED;
    safetyNote = `${corridorHazards.length} active road hazard(s) intersect primary corridor. Detour suggested — human verification required before dispatch.`;
  } else if (activeHazards.length > 0) {
    recommendedRoute.push({
      step: 'Primary Arterial Checkpoint',
      lat: Number(midLat.toFixed(5)),
      lng: Number(midLng.toFixed(5)),
    });
    routeStatus = RouteVerificationStatus.PENDING_VERIFICATION;
    safetyNote =
      'No known hazards intersect this corridor in current database, but live field verification remains pending.';
  } else {
    routeStatus = RouteVerificationStatus.INCOMPLETE_DATA;
    safetyNote = 'Road hazard telemetry unavailable; route safety verification is incomplete.';
  }

  recommendedRoute.push({
    step: `Arrive ${params.destinationName}`,
    lat: params.destinationCoords.lat,
    lng: params.destinationCoords.lng,
  });

  const estimatedMinutes = Math.max(6, Math.round((distanceKm / 32) * 60 + corridorHazards.length * 5));

  const output: RouteAgentOutput = {
    agent: 'route_agent',
    origin: originName,
    destination: params.destinationName,
    originCoords,
    destinationCoords: params.destinationCoords,
    recommended_route: recommendedRoute,
    distance_km: distanceKm,
    estimated_minutes: estimatedMinutes,
    hazards: corridorHazards.map((h) => ({
      id: h.id,
      title: h.title,
      hazardType: h.hazardType,
      distanceToPathKm: h.distanceToPathKm,
    })),
    route_status: routeStatus,
    safety_note: safetyNote,
  };

  db.prepare(`
    INSERT INTO routes
      (id, incident_id, origin, destination, distance_km, estimated_minutes, hazards_json, polyline_json, verification_status, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `RTE-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    params.incidentId ?? null,
    originName,
    params.destinationName,
    distanceKm,
    estimatedMinutes,
    JSON.stringify(output.hazards),
    JSON.stringify(recommendedRoute),
    routeStatus,
    params.isDemo ? 1 : 0,
    new Date().toISOString()
  );

  return output;
}
