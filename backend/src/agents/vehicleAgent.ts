import { getDb } from '../database/db.ts';
import {
  RouteVerificationStatus,
  SeverityLevel,
  VehicleAgentOutput,
} from '../../../shared/types/index.ts';

export function runVehicleAgent(params: {
  incidentId: string;
  severity: SeverityLevel;
  routeStatus: RouteVerificationStatus;
  preferredVehicleId?: string;
}): VehicleAgentOutput {
  const db = getDb();
  const vehicles = db.prepare('SELECT * FROM vehicles ORDER BY id ASC').all() as Array<{
    id: string;
    callsign: string;
    vehicle_type: string;
    capacity: number;
    availability: string;
    assigned_incident_id: string | null;
    dispatch_status: string;
    delivery_status: string;
  }>;

  const available = vehicles.filter((v) => v.availability === 'AVAILABLE');
  let chosen = params.preferredVehicleId
    ? available.find((v) => v.id === params.preferredVehicleId)
    : undefined;

  if (!chosen) {
    if (params.severity === SeverityLevel.CRITICAL) {
      chosen =
        available.find((v) => v.vehicle_type === 'Rescue Vehicle' || v.vehicle_type === 'Ambulance') ??
        available[0];
    } else {
      chosen =
        available.find((v) => v.vehicle_type === 'Relief Truck' || v.vehicle_type === 'Water Tanker') ??
        available[0];
    }
  }

  if (!chosen) {
    return {
      agent: 'vehicle_agent',
      vehicle_id: 'NONE_AVAILABLE',
      callsign: 'NO_STANDBY_UNIT',
      vehicle_type: 'Unassigned',
      availability: 'UNAVAILABLE',
      assigned_incident: params.incidentId,
      route_status: params.routeStatus,
      delivery_status: 'NOT_DISPATCHED',
      candidate_vehicles: vehicles.map((v) => ({
        id: v.id,
        callsign: v.callsign,
        vehicleType: v.vehicle_type,
        capacity: v.capacity,
        availability: v.availability,
      })),
      recommendation: 'No standby vehicles currently available. Escalate mutual-aid transport request.',
    };
  }

  const routeNote =
    params.routeStatus === RouteVerificationStatus.HAZARD_DETECTED
      ? 'Use Route Agent detour and await administrator dispatch approval.'
      : 'Route safety verification pending; hold dispatch until human approval.';

  return {
    agent: 'vehicle_agent',
    vehicle_id: chosen.id,
    callsign: chosen.callsign,
    vehicle_type: chosen.vehicle_type,
    availability: chosen.availability,
    assigned_incident: params.incidentId,
    route_status: params.routeStatus,
    delivery_status: chosen.dispatch_status,
    candidate_vehicles: available.map((v) => ({
      id: v.id,
      callsign: v.callsign,
      vehicleType: v.vehicle_type,
      capacity: v.capacity,
      availability: v.availability,
    })),
    recommendation: `Assign ${chosen.callsign} (${chosen.vehicle_type}, capacity ${chosen.capacity}). ${routeNote}`,
  };
}
