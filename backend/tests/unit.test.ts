import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { resetDbForTesting, getDb } from '../src/database/db.ts';
import {
  calculatePriorityScore,
  ingestAndEvaluateSensor,
  normalizeSensorMeasurement,
} from '../src/detection/disasterEngine.ts';
import { validateSensorPayload, validateIncidentInput, sanitizeText } from '../src/validation/validators.ts';
import { runRouteAgent } from '../src/agents/routeAgent.ts';
import { runSupplyAgent } from '../src/agents/supplyAgent.ts';
import { runVehicleAgent } from '../src/agents/vehicleAgent.ts';
import { runCoordinatorOrchestration, reviewApprovalDecision } from '../src/agents/coordinatorAgent.ts';
import {
  ApprovalStatus,
  IncidentStatus,
  RouteVerificationStatus,
  SeverityLevel,
  ValidationStatus,
} from '../../shared/types/index.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'letresq-unit-'));

function freshTestDb(name: string) {
  const dbPath = path.join(tmpDir, `${name}-${Date.now()}.db`);
  return resetDbForTesting(dbPath);
}

describe('Let-resQ Unit Tests — Validation, Detection, and Multi-Agent Logic', () => {
  beforeEach(() => {
    freshTestDb('unit');
  });

  it('normalizes rainfall and water level units accurately', () => {
    const rainCm = normalizeSensorMeasurement('RAIN_GAUGE', 5.2, 'cm');
    assert.equal(rainCm.unitValid, true);
    assert.equal(rainCm.normalizedUnit, 'mm');
    assert.equal(rainCm.normalizedValue, 52);

    const rainIn = normalizeSensorMeasurement('RAIN_GAUGE', 2, 'inches');
    assert.equal(rainIn.unitValid, true);
    assert.equal(rainIn.normalizedValue, 50.8);

    const waterFt = normalizeSensorMeasurement('WATER_LEVEL', 10, 'ft');
    assert.equal(waterFt.unitValid, true);
    assert.equal(waterFt.normalizedUnit, 'm');
    assert.equal(waterFt.normalizedValue, 3.048);

    const badUnit = normalizeSensorMeasurement('WATER_LEVEL', 5, 'kilograms');
    assert.equal(badUnit.unitValid, false);
  });

  it('sanitizes text and rejects invalid sensor or incident inputs', () => {
    assert.equal(sanitizeText('  <b>Alert</b> zone  ', 50), 'bAlert/b zone');

    const badLat = validateSensorPayload({
      sensor_id: 'S-1',
      sensor_type: 'RAIN_GAUGE',
      value: 20,
      unit: 'mm',
      latitude: 120,
      longitude: 78,
      timestamp: new Date().toISOString(),
    });
    assert.equal(badLat.ok, false);

    const shortIncident = validateIncidentInput({
      title: 'Hi',
      description: 'Short',
      latitude: 17.38,
      longitude: 78.48,
    });
    assert.equal(shortIncident.ok, false);
  });

  it('rejects out-of-range, stale, and duplicate sensor telemetry safely', () => {
    const nowIso = new Date().toISOString();

    const outOfRange = ingestAndEvaluateSensor({
      sensor_id: 'RAIN-OOR',
      sensor_type: 'RAIN_GAUGE',
      value: 950, // exceeds 500 mm sanity limit
      unit: 'mm',
      latitude: 17.385,
      longitude: 78.4867,
      timestamp: nowIso,
      is_demo: true,
    });
    assert.equal(outOfRange.reading.validationStatus, ValidationStatus.OUT_OF_RANGE);
    assert.equal(outOfRange.detectionTriggered, false);

    const staleTime = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const stale = ingestAndEvaluateSensor({
      sensor_id: 'STREAM-STALE',
      sensor_type: 'WATER_LEVEL',
      value: 4.5,
      unit: 'm',
      latitude: 17.385,
      longitude: 78.4867,
      timestamp: staleTime,
      is_demo: true,
    });
    assert.equal(stale.reading.validationStatus, ValidationStatus.STALE_TIMESTAMP);
    assert.equal(stale.detectionTriggered, false);

    const first = ingestAndEvaluateSensor({
      sensor_id: 'RAIN-DUP-1',
      sensor_type: 'RAIN_GAUGE',
      value: 15,
      unit: 'mm',
      latitude: 17.385,
      longitude: 78.4867,
      timestamp: nowIso,
      is_demo: true,
    });
    assert.equal(first.reading.validationStatus, ValidationStatus.VALID);

    const duplicate = ingestAndEvaluateSensor({
      sensor_id: 'RAIN-DUP-1',
      sensor_type: 'RAIN_GAUGE',
      value: 15,
      unit: 'mm',
      latitude: 17.385,
      longitude: 78.4867,
      timestamp: nowIso,
      is_demo: true,
    });
    assert.equal(duplicate.reading.validationStatus, ValidationStatus.DUPLICATE);
    assert.equal(duplicate.detectionTriggered, false);
  });

  it('triggers multi-source correlation escalation when rainfall + rising stream coincide', () => {
    const nowIso = new Date().toISOString();
    ingestAndEvaluateSensor({
      sensor_id: 'RAIN-CORR-1',
      sensor_type: 'RAIN_GAUGE',
      location_name: 'Musi Basin / Hyderabad Central',
      value: 35,
      unit: 'mm',
      latitude: 17.385,
      longitude: 78.4867,
      timestamp: nowIso,
      is_demo: true,
    });

    const water = ingestAndEvaluateSensor({
      sensor_id: 'STREAM-CORR-1',
      sensor_type: 'WATER_LEVEL',
      location_name: 'Musi Basin / Hyderabad Central',
      value: 3.1, // Warning threshold is 2.8m; combined with rain escalates to CRITICAL
      unit: 'm',
      latitude: 17.385,
      longitude: 78.4867,
      timestamp: new Date(Date.now() + 1000).toISOString(),
      is_demo: true,
    });

    assert.equal(water.detectionTriggered, true);
    assert.ok(water.generatedIncident);
    assert.equal(water.generatedIncident.severity, SeverityLevel.CRITICAL);
    assert.ok(water.generatedIncident.confidence >= 0.85);
    assert.match(water.reason, /Corroborated by recent RAIN_GAUGE/);
  });

  it('never assumes zero risk when affected count is missing in Priority Score', () => {
    const score = calculatePriorityScore({
      severity: SeverityLevel.HIGH,
      confidence: 0.8,
      affectedEstimate: null,
      minutesSinceReport: 5,
    });
    assert.equal(score.verifiedImpactWeight, 10);
    assert.ok(score.missingDataFlags.some((f) => f.includes('conservative baseline')));
    assert.ok(score.totalScore >= 70);
  });

  it('Route Agent detects hazard intersections and never marks unverified routes as safe', async () => {
    const route = await runRouteAgent({
      incidentId: 'INC-DEMO-001',
      originName: 'Central Emergency Dispatch Hub',
      originCoords: { lat: 17.4126, lng: 78.4583 },
      destinationName: 'East Relief Corridor',
      destinationCoords: { lat: 17.3688, lng: 78.5247 }, // passes right near HAZ-DEMO-01 / 02
      isDemo: true,
    });

    assert.equal(route.route_status, RouteVerificationStatus.HAZARD_DETECTED);
    assert.ok(route.hazards.length >= 1);
    assert.ok(route.recommended_route.length >= 3);

    // Route with no nearby hazards still stays PENDING_VERIFICATION (not VERIFIED_CLEAR)
    const distantRoute = await runRouteAgent({
      originName: 'North Outpost',
      originCoords: { lat: 17.6, lng: 78.6 },
      destinationName: 'North Sector',
      destinationCoords: { lat: 17.62, lng: 78.62 },
      isDemo: true,
    });
    assert.notEqual(distantRoute.route_status, RouteVerificationStatus.VERIFIED_CLEAR);
    assert.equal(distantRoute.route_status, RouteVerificationStatus.PENDING_VERIFICATION);
  });

  it('Supply Agent computes accurate shortages without negative inventory', () => {
    const supply = runSupplyAgent({
      incidentId: 'INC-DEMO-001',
      severity: SeverityLevel.CRITICAL,
      affectedEstimate: 600,
    });
    assert.equal(supply.agent, 'supply_agent');
    assert.ok(supply.required_resources.length >= 4);
    const med = supply.required_resources.find((r) => r.resource.includes('Medical'));
    assert.ok(med);
    assert.ok(med.required_quantity > med.available_quantity);
    assert.equal(med.shortage, med.required_quantity - med.available_quantity);
    assert.equal(supply.priority, SeverityLevel.CRITICAL);
  });

  it('Vehicle Agent avoids assigning vehicles already IN_TRANSIT and Coordinator prevents double-allocation', async () => {
    const vehPreview = runVehicleAgent({
      incidentId: 'INC-DEMO-001',
      severity: SeverityLevel.CRITICAL,
      routeStatus: RouteVerificationStatus.HAZARD_DETECTED,
    });
    // VEH-004 is seeded IN_TRANSIT; agent must pick an AVAILABLE standby unit
    assert.notEqual(vehPreview.vehicle_id, 'VEH-004');
    assert.equal(vehPreview.availability, 'AVAILABLE');

    const { approval, plan } = await runCoordinatorOrchestration({
      incidentId: 'INC-DEMO-001',
      requestedBy: 'unit-test@letresq.local',
      skipGemini: true,
    });

    assert.equal(approval.approvalStatus, ApprovalStatus.PENDING);
    assert.equal(plan.requiresHumanApproval, true);

    const approved = reviewApprovalDecision({
      approvalId: approval.id,
      reviewerId: 'USR-TEST-ADMIN',
      reviewerEmail: 'admin@letresq.local',
      decision: 'APPROVED',
      reason: 'Unit test authorization',
    });
    assert.equal(approved.approvalStatus, ApprovalStatus.APPROVED);

    // Re-reviewing an already approved request must throw
    assert.throws(() =>
      reviewApprovalDecision({
        approvalId: approval.id,
        reviewerId: 'USR-TEST-ADMIN',
        reviewerEmail: 'admin@letresq.local',
        decision: 'APPROVED',
        reason: 'Duplicate attempt',
      })
    );

    const db = getDb();
    const assignedVeh = db
      .prepare('SELECT availability, assigned_incident_id FROM vehicles WHERE id = ?')
      .get(plan.vehicleAssessment.vehicle_id) as { availability: string; assigned_incident_id: string };
    assert.equal(assignedVeh.availability, 'IN_TRANSIT');
    assert.equal(assignedVeh.assigned_incident_id, 'INC-DEMO-001');

    const inc = db
      .prepare('SELECT status FROM incidents WHERE id = ?')
      .get('INC-DEMO-001') as { status: IncidentStatus };
    assert.equal(inc.status, IncidentStatus.APPROVED_IN_PROGRESS);
  });
});
