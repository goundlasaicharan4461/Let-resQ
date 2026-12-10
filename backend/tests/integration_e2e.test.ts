import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Force test mode & isolated temp SQLite DB before importing server/db
process.env.NODE_ENV = 'test';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'letresq-e2e-'));
process.env.LETRESQ_DB_PATH = path.join(tmpDir, 'e2e.db');

import { createServer } from '../../server.ts';
import { resetDbForTesting } from '../src/database/db.ts';
import { UserRole } from '../../shared/types/index.ts';

let server: http.Server;
let baseUrl = '';

async function apiJson<T = Record<string, unknown>>(
  endpoint: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

describe('Let-resQ Integration & E2E API Workflows', () => {
  before(async () => {
    resetDbForTesting(process.env.LETRESQ_DB_PATH);
    const app = await createServer();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}/api`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it('enforces RBAC boundaries and protects private reporter contact details', async () => {
    const publicLogin = await apiJson<{ user: { role: string }; token: string }>('/auth/demo-login', {
      method: 'POST',
      body: { role: UserRole.PUBLIC_USER },
    });
    assert.equal(publicLogin.status, 200);
    const publicToken = publicLogin.data.token;

    const responderLogin = await apiJson<{ user: { role: string }; token: string }>('/auth/demo-login', {
      method: 'POST',
      body: { role: UserRole.RESPONDER },
    });
    assert.equal(responderLogin.status, 200);
    const responderToken = responderLogin.data.token;

    // Citizen submits incident with sensitive contact info
    const submitRes = await apiJson<{ incident: { id: string; reportedByContact: string | null } }>(
      '/incidents',
      {
        method: 'POST',
        token: publicToken,
        body: {
          title: 'Neighborhood Drain Overflow near Koti',
          description: 'Waist-high stagnant water blocking clinic entrance.',
          incident_type: 'URBAN_FLOODING',
          latitude: 17.386,
          longitude: 78.481,
          location_name: 'Koti Medical Corridor',
          contact_info: '+91-90000-11223',
        },
      }
    );
    assert.equal(submitRes.status, 201);
    const incId = submitRes.data.incident.id;

    // Public user viewing /incidents MUST NOT see reportedByContact
    const publicList = await apiJson<{ incidents: Array<{ id: string; reportedByContact: string | null }> }>(
      '/incidents',
      { token: publicToken }
    );
    const publicTarget = publicList.data.incidents.find((i) => i.id === incId);
    assert.ok(publicTarget);
    assert.equal(publicTarget.reportedByContact, null);

    // Responder viewing /incidents CAN see reportedByContact
    const responderList = await apiJson<{
      incidents: Array<{ id: string; reportedByContact: string | null }>;
    }>('/incidents', { token: responderToken });
    const responderTarget = responderList.data.incidents.find((i) => i.id === incId);
    assert.ok(responderTarget);
    assert.equal(responderTarget.reportedByContact, '+91-90000-11223');

    // Public user blocked from restricted operational endpoints (403)
    const deniedApproval = await apiJson('/approvals', { token: publicToken });
    assert.equal(deniedApproval.status, 403);

    const deniedAudit = await apiJson('/audit-logs', { token: publicToken });
    assert.equal(deniedAudit.status, 403);

    const deniedSensorIngest = await apiJson('/sensors/ingest', {
      method: 'POST',
      token: publicToken,
      body: {
        sensor_id: 'UNAUTH-1',
        sensor_type: 'RAIN_GAUGE',
        value: 50,
        unit: 'mm',
        latitude: 17.38,
        longitude: 78.48,
        timestamp: new Date().toISOString(),
      },
    });
    assert.equal(deniedSensorIngest.status, 403);

    // Responder also blocked from ADMIN-only approval finalization & audit logs
    const deniedAuditResponder = await apiJson('/audit-logs', { token: responderToken });
    assert.equal(deniedAuditResponder.status, 403);
  });

  it('supports Admin first-run bootstrap and strict password login', async () => {
    const statusBefore = await apiJson<{ adminClaimed: boolean }>('/auth/status');
    assert.equal(statusBefore.data.adminClaimed, false);

    const claim = await apiJson<{ user: { role: string }; token: string }>('/auth/setup-admin', {
      method: 'POST',
      body: {
        name: 'Command Lead',
        email: 'commander@letresq.org',
        password: 'StrongPassword#2026',
      },
    });
    assert.equal(claim.status, 201);
    assert.equal(claim.data.user.role, UserRole.ADMIN);

    // Second claim must fail with 409
    const duplicateClaim = await apiJson('/auth/setup-admin', {
      method: 'POST',
      body: {
        name: 'Attacker',
        email: 'other@letresq.org',
        password: 'AnotherPassword#2026',
      },
    });
    assert.equal(duplicateClaim.status, 409);

    // Bad password fails 401
    const badLogin = await apiJson('/auth/login', {
      method: 'POST',
      body: { email: 'commander@letresq.org', password: 'wrong-password' },
    });
    assert.equal(badLogin.status, 401);

    // Correct password succeeds 200
    const goodLogin = await apiJson<{ token: string }>('/auth/login', {
      method: 'POST',
      body: { email: 'commander@letresq.org', password: 'StrongPassword#2026' },
    });
    assert.equal(goodLogin.status, 200);
    assert.ok(goodLogin.data.token);
  });

  it('runs the full 10-step E2E disaster detection -> multi-agent orchestration -> Admin approval -> vehicle dispatch -> resolution flow', async () => {
    const adminRes = await apiJson<{ token: string }>('/auth/demo-login', {
      method: 'POST',
      body: { role: UserRole.ADMIN },
    });
    const adminToken = adminRes.data.token;

    // Step 1-2: Ingest critical rising water level sensor telemetry
    const ingestRes = await apiJson<{
      detectionTriggered: boolean;
      generatedIncident: { id: string; severity: string; status: string };
    }>('/sensors/ingest', {
      method: 'POST',
      token: adminToken,
      body: {
        sensor_id: 'STREAM-E2E-01',
        sensor_type: 'WATER_LEVEL',
        location_name: 'Musi Basin / Hyderabad Central',
        value: 4.4,
        unit: 'm',
        latitude: 17.385,
        longitude: 78.4867,
        timestamp: new Date().toISOString(),
        is_demo: true,
      },
    });
    assert.equal(ingestRes.status, 201);
    assert.equal(ingestRes.data.detectionTriggered, true);
    const incidentId = ingestRes.data.generatedIncident.id;

    // Step 3-6: Run AI Coordinator orchestration (Weather, Route, Supply, Vehicle, Coordinator)
    const coordRes = await apiJson<{
      plan: {
        requiresHumanApproval: boolean;
        vehicleAssessment: { vehicle_id: string; callsign: string };
      };
      approval: { id: string; approvalStatus: string };
      executions: Array<{ agentName: string }>;
    }>('/agents/coordinator', {
      method: 'POST',
      token: adminToken,
      body: { incidentId },
    });
    assert.equal(coordRes.status, 200);
    assert.equal(coordRes.data.executions.length, 5);
    assert.equal(coordRes.data.approval.approvalStatus, 'PENDING');
    assert.equal(coordRes.data.plan.requiresHumanApproval, true);
    const approvalId = coordRes.data.approval.id;
    const assignedVehicleId = coordRes.data.plan.vehicleAssessment.vehicle_id;

    // Step 7: Admin approves dispatch plan
    const reviewRes = await apiJson<{ approval: { approvalStatus: string } }>(
      `/approvals/${approvalId}/review`,
      {
        method: 'POST',
        token: adminToken,
        body: { decision: 'APPROVED', reason: 'E2E verified corridor clearance' },
      }
    );
    assert.equal(reviewRes.status, 200);
    assert.equal(reviewRes.data.approval.approvalStatus, 'APPROVED');

    // Step 8: Verify vehicle moved to IN_TRANSIT
    const vehiclesRes = await apiJson<{
      vehicles: Array<{ id: string; availability: string; assignedIncidentId: string | null }>;
    }>('/vehicles', { token: adminToken });
    const dispatchedVeh = vehiclesRes.data.vehicles.find((v) => v.id === assignedVehicleId);
    assert.ok(dispatchedVeh);
    assert.equal(dispatchedVeh.availability, 'IN_TRANSIT');
    assert.equal(dispatchedVeh.assignedIncidentId, incidentId);

    // Step 9: Mark incident RESOLVED and verify vehicle returns to AVAILABLE standby
    const resolveRes = await apiJson(`/incidents/${incidentId}/status`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'RESOLVED' },
    });
    assert.equal(resolveRes.status, 200);

    const vehiclesAfter = await apiJson<{
      vehicles: Array<{ id: string; availability: string; assignedIncidentId: string | null }>;
    }>('/vehicles', { token: adminToken });
    const releasedVeh = vehiclesAfter.data.vehicles.find((v) => v.id === assignedVehicleId);
    assert.ok(releasedVeh);
    assert.equal(releasedVeh.availability, 'AVAILABLE');
    assert.equal(releasedVeh.assignedIncidentId, null);

    // Step 10: Verify audit logs recorded approval & resolution
    const auditRes = await apiJson<{ logs: Array<{ action: string; entityId: string }> }>(
      '/audit-logs',
      { token: adminToken }
    );
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.data.logs.some((l) => l.action === 'APPROVAL_APPROVED' && l.entityId === approvalId));
    assert.ok(auditRes.data.logs.some((l) => l.action === 'INCIDENT_STATUS_UPDATED' && l.entityId === incidentId));
  });

  it('triggers all demo scenarios and resets demo state cleanly', async () => {
    const adminRes = await apiJson<{ token: string }>('/auth/demo-login', {
      method: 'POST',
      body: { role: UserRole.ADMIN },
    });
    const token = adminRes.data.token;

    for (const scenario of [
      'heavy-rainfall',
      'rising-water',
      'relief-shortage',
      'route-hazard',
      'full-orchestration',
    ]) {
      const res = await apiJson<{ scenario: string }>(`/demo/scenario/${scenario}`, {
        method: 'POST',
        token,
      });
      assert.equal(res.status, 200);
      assert.equal(res.data.scenario, scenario);
    }

    const resetRes = await apiJson<{ ok: boolean }>('/demo/reset', {
      method: 'POST',
      token,
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.data.ok, true);

    const health = await apiJson<{ status: string; integrations: { databaseConnected: boolean } }>('/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.integrations.databaseConnected, true);
  });
});
