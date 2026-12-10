import crypto from 'node:crypto';
import { getDb } from '../database/db.ts';
import { rowToIncident } from '../detection/disasterEngine.ts';
import {
  AgentExecutionRecord,
  AgentName,
  AgentStatus,
  ApprovalRecord,
  ApprovalStatus,
  Incident,
  IncidentStatus,
  ResponsePlan,
  RouteVerificationStatus,
  SeverityLevel,
} from '../../../shared/types/index.ts';
import { runWeatherAgent } from './weatherAgent.ts';
import { runRouteAgent } from './routeAgent.ts';
import { runSupplyAgent } from './supplyAgent.ts';
import { runVehicleAgent } from './vehicleAgent.ts';
import { generateCoordinatorSummary } from '../services/geminiService.ts';
import { broadcastEvent, createNotification } from '../services/notificationService.ts';
import { recordAuditLog } from '../services/auditService.ts';

function recordExecution(params: {
  incidentId: string | null;
  agentName: AgentName;
  task: string;
  inputJson: unknown;
  outputJson: unknown;
  status: AgentStatus;
  executionTimeMs: number;
  error?: string | null;
}): AgentExecutionRecord {
  const db = getDb();
  const id = `EXE-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const createdAt = new Date().toISOString();

  db.prepare(`
    INSERT INTO agent_executions
      (id, incident_id, agent_name, task, input_json, output_json, status, execution_time_ms, error, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.incidentId,
    params.agentName,
    params.task,
    JSON.stringify(params.inputJson),
    JSON.stringify(params.outputJson),
    params.status,
    params.executionTimeMs,
    params.error ?? null,
    createdAt
  );

  const record: AgentExecutionRecord = {
    id,
    incidentId: params.incidentId,
    agentName: params.agentName,
    task: params.task,
    inputJson: params.inputJson,
    outputJson: params.outputJson,
    status: params.status,
    executionTimeMs: params.executionTimeMs,
    error: params.error ?? null,
    createdAt,
  };

  broadcastEvent('agent_execution', record);
  return record;
}

export async function runCoordinatorOrchestration(params: {
  incidentId: string;
  requestedBy: string;
  skipGemini?: boolean;
}): Promise<{
  plan: ResponsePlan;
  approval: ApprovalRecord;
  executions: AgentExecutionRecord[];
}> {
  const db = getDb();
  const row = db.prepare('SELECT * FROM incidents WHERE id = ?').get(params.incidentId) as
    | Record<string, unknown>
    | undefined;

  if (!row) {
    throw new Error(`Incident ${params.incidentId} not found.`);
  }

  const incident: Incident = rowToIncident(row, false);
  const executions: AgentExecutionRecord[] = [];
  const coordStart = Date.now();

  // 1. Weather Agent
  const wStart = Date.now();
  const weatherOutput = await runWeatherAgent({
    location: incident.locationName,
    latitude: incident.latitude,
    longitude: incident.longitude,
  });
  executions.push(
    recordExecution({
      incidentId: incident.id,
      agentName: AgentName.WEATHER,
      task: `Assess rainfall & weather hazards for ${incident.locationName}`,
      inputJson: { location: incident.locationName, lat: incident.latitude, lng: incident.longitude },
      outputJson: weatherOutput,
      status: AgentStatus.COMPLETED,
      executionTimeMs: Math.max(1, Date.now() - wStart),
    })
  );

  // 2. Route Agent
  const rStart = Date.now();
  const routeOutput = await runRouteAgent({
    incidentId: incident.id,
    destinationName: incident.locationName,
    destinationCoords: { lat: incident.latitude, lng: incident.longitude },
    isDemo: incident.isDemo,
  });
  executions.push(
    recordExecution({
      incidentId: incident.id,
      agentName: AgentName.ROUTE,
      task: `Evaluate safe corridor to ${incident.locationName}`,
      inputJson: { destination: incident.locationName, lat: incident.latitude, lng: incident.longitude },
      outputJson: routeOutput,
      status: AgentStatus.COMPLETED,
      executionTimeMs: Math.max(1, Date.now() - rStart),
    })
  );

  // 3. Supply Agent
  const sStart = Date.now();
  const supplyOutput = runSupplyAgent({
    incidentId: incident.id,
    severity: incident.severity,
    affectedEstimate: incident.affectedEstimate,
  });
  executions.push(
    recordExecution({
      incidentId: incident.id,
      agentName: AgentName.SUPPLY,
      task: `Calculate relief requirements & shortages for ${incident.id}`,
      inputJson: { incidentId: incident.id, severity: incident.severity, affectedEstimate: incident.affectedEstimate },
      outputJson: supplyOutput,
      status: AgentStatus.COMPLETED,
      executionTimeMs: Math.max(1, Date.now() - sStart),
    })
  );

  // 4. Vehicle Agent
  const vStart = Date.now();
  const vehicleOutput = runVehicleAgent({
    incidentId: incident.id,
    severity: incident.severity,
    routeStatus: routeOutput.route_status,
  });
  executions.push(
    recordExecution({
      incidentId: incident.id,
      agentName: AgentName.VEHICLE,
      task: `Match available fleet unit for ${incident.id}`,
      inputJson: { incidentId: incident.id, routeStatus: routeOutput.route_status },
      outputJson: vehicleOutput,
      status: AgentStatus.COMPLETED,
      executionTimeMs: Math.max(1, Date.now() - vStart),
    })
  );

  const unresolvedInformation: string[] = [...(incident.priorityBreakdown.missingDataFlags ?? [])];
  if (routeOutput.route_status !== RouteVerificationStatus.VERIFIED_CLEAR) {
    unresolvedInformation.push(routeOutput.safety_note);
  }
  const shortages = supplyOutput.required_resources.filter((r) => r.shortage > 0);
  if (shortages.length > 0) {
    unresolvedInformation.push(
      `Supply shortages detected for: ${shortages.map((s) => `${s.resource} (-${s.shortage} ${s.unit})`).join(', ')}`
    );
  }

  const recommendedActions: string[] = [
    `Review Weather Agent classification (${weatherOutput.risk_level}: ${weatherOutput.rainfall_mm} mm).`,
    routeOutput.hazards.length > 0
      ? `Avoid ${routeOutput.hazards.map((h) => h.title).join(', ')}; verify detour corridor (${routeOutput.distance_km} km, ~${routeOutput.estimated_minutes} min).`
      : `Confirm corridor clearance from ${routeOutput.origin} to ${routeOutput.destination} (${routeOutput.distance_km} km).`,
    shortages.length > 0
      ? `Allocate available stock and issue replenishment order for ${shortages.map((s) => s.resource).join(', ')}.`
      : 'Stage required relief kits from available warehouse inventory.',
    vehicleOutput.vehicle_id !== 'NONE_AVAILABLE'
      ? `Authorize dispatch of ${vehicleOutput.callsign} (${vehicleOutput.vehicle_type}) upon human verification.`
      : 'Request mutual-aid vehicle dispatch (no standby units available).',
  ];

  const summaryResult = params.skipGemini
    ? {
        summary: `Coordinator Plan for ${incident.title}: Weather ${weatherOutput.risk_level}, Route ${routeOutput.route_status}, ${shortages.length} supply shortage(s), Candidate Vehicle ${vehicleOutput.callsign}. Awaiting administrator approval.`,
        aiEnhanced: false,
      }
    : await generateCoordinatorSummary({
        incidentTitle: incident.title,
        locationName: incident.locationName,
        severity: incident.severity,
        weatherRisk: `${weatherOutput.risk_level} (${weatherOutput.rainfall_mm} mm)`,
        routeStatus: routeOutput.route_status,
        shortageCount: shortages.length,
        selectedVehicle: `${vehicleOutput.callsign} (${vehicleOutput.vehicle_type})`,
        missingInfo: unresolvedInformation,
      });

  const plan: ResponsePlan = {
    incidentId: incident.id,
    affectedLocation: incident.locationName,
    severity: incident.severity,
    confidence: incident.confidence,
    priorityScore: incident.priorityScore,
    weatherSummary: weatherOutput,
    routeAssessment: routeOutput,
    supplyAssessment: supplyOutput,
    vehicleAssessment: vehicleOutput,
    recommendedActions,
    unresolvedInformation,
    humanSummary: summaryResult.summary,
    requiresHumanApproval: true,
    generatedAt: new Date().toISOString(),
    aiEnhanced: summaryResult.aiEnhanced,
  };

  executions.push(
    recordExecution({
      incidentId: incident.id,
      agentName: AgentName.COORDINATOR,
      task: `Synthesize multi-agent response plan for ${incident.id}`,
      inputJson: { incidentId: incident.id },
      outputJson: plan,
      status: AgentStatus.NEEDS_APPROVAL,
      executionTimeMs: Math.max(1, Date.now() - coordStart),
    })
  );

  // Create Human Approval Gate Record
  const approvalId = `APR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const createdAt = new Date().toISOString();
  const proposedAction = `Dispatch ${vehicleOutput.callsign} via ${routeOutput.origin} -> ${routeOutput.destination} and allocate relief supplies`;

  db.prepare(`
    INSERT INTO approvals
      (id, incident_id, proposed_action, plan_json, requested_by, reviewed_by, approval_status, review_reason, is_demo, created_at, reviewed_at)
    VALUES (?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, NULL)
  `).run(
    approvalId,
    incident.id,
    proposedAction,
    JSON.stringify(plan),
    params.requestedBy,
    ApprovalStatus.PENDING,
    incident.isDemo ? 1 : 0,
    createdAt
  );

  db.prepare('UPDATE incidents SET status = ?, updated_at = ? WHERE id = ?').run(
    IncidentStatus.AWAITING_APPROVAL,
    createdAt,
    incident.id
  );

  const approval: ApprovalRecord = {
    id: approvalId,
    incidentId: incident.id,
    proposedAction,
    plan,
    requestedBy: params.requestedBy,
    reviewedBy: null,
    approvalStatus: ApprovalStatus.PENDING,
    reviewReason: null,
    isDemo: incident.isDemo,
    createdAt,
    reviewedAt: null,
  };

  createNotification({
    targetRole: 'ADMIN',
    incidentId: incident.id,
    title: 'Response Plan Awaiting Administrator Approval',
    message: `${incident.title}: ${proposedAction}`,
    notificationType: 'APPROVAL_REQUEST',
    isDemo: incident.isDemo,
  });

  if (shortages.length > 0) {
    createNotification({
      targetRole: 'LOGISTICS_MANAGER',
      incidentId: incident.id,
      title: 'Relief Supply Shortage Flagged',
      message: `${shortages.map((s) => `${s.resource} short by ${s.shortage} ${s.unit}`).join('; ')}`,
      notificationType: 'SUPPLY_SHORTAGE',
      isDemo: incident.isDemo,
    });
  }

  if (routeOutput.route_status === RouteVerificationStatus.HAZARD_DETECTED) {
    createNotification({
      targetRole: 'RESPONDER',
      incidentId: incident.id,
      title: 'Route Hazard Reported Near Destination',
      message: routeOutput.safety_note,
      notificationType: 'ROUTE_HAZARD',
      isDemo: incident.isDemo,
    });
  }

  broadcastEvent('approval_created', approval);
  return { plan, approval, executions };
}

export function reviewApprovalDecision(params: {
  approvalId: string;
  reviewerId: string;
  reviewerEmail: string;
  decision: 'APPROVED' | 'REJECTED';
  reason: string;
}): ApprovalRecord {
  const db = getDb();
  const row = db.prepare('SELECT * FROM approvals WHERE id = ?').get(params.approvalId) as
    | {
        id: string;
        incident_id: string;
        proposed_action: string;
        plan_json: string;
        requested_by: string;
        approval_status: ApprovalStatus;
        is_demo: number;
        created_at: string;
      }
    | undefined;

  if (!row) {
    throw new Error('Approval request not found.');
  }
  if (row.approval_status !== ApprovalStatus.PENDING) {
    throw new Error(`Approval ${row.id} has already been ${row.approval_status.toLowerCase()}.`);
  }

  const plan = JSON.parse(row.plan_json) as ResponsePlan;
  const reviewedAt = new Date().toISOString();

  if (params.decision === 'APPROVED') {
    // 1. Allocate supplies safely (never double-allocate beyond available stock)
    for (const reqItem of plan.supplyAssessment.required_resources) {
      if (reqItem.resourceId === 'UNSTOCKED') continue;
      const resRow = db
        .prepare('SELECT quantity, reserved_quantity FROM resources WHERE id = ?')
        .get(reqItem.resourceId) as { quantity: number; reserved_quantity: number } | undefined;
      if (!resRow) continue;
      const available = Math.max(0, resRow.quantity - resRow.reserved_quantity);
      const allocateQty = Math.min(available, reqItem.required_quantity);
      if (allocateQty > 0) {
        db.prepare(
          'UPDATE resources SET reserved_quantity = reserved_quantity + ?, updated_at = ? WHERE id = ?'
        ).run(allocateQty, reviewedAt, reqItem.resourceId);

        db.prepare(
          'INSERT INTO inventory_logs (id, resource_id, delta, reason, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(
          `INV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          reqItem.resourceId,
          -allocateQty,
          `Allocated to ${row.incident_id} via approval ${row.id}`,
          params.reviewerId,
          reviewedAt
        );
      }
    }

    // 2. Assign vehicle only if still AVAILABLE (prevent double allocation)
    const vehId = plan.vehicleAssessment.vehicle_id;
    if (vehId && vehId !== 'NONE_AVAILABLE') {
      const vehUpdate = db
        .prepare(
          `UPDATE vehicles
           SET availability = 'IN_TRANSIT',
               assigned_incident_id = ?,
               dispatch_status = 'DISPATCHED',
               delivery_status = 'Dispatched after Admin approval',
               updated_at = ?
           WHERE id = ? AND availability = 'AVAILABLE'`
        )
        .run(row.incident_id, reviewedAt, vehId);

      if (vehUpdate.changes > 0) {
        createNotification({
          targetRole: 'RESPONDER',
          incidentId: row.incident_id,
          title: 'Approved Vehicle Assignment Created',
          message: `Unit ${plan.vehicleAssessment.callsign} dispatched to ${plan.affectedLocation}.`,
          notificationType: 'VEHICLE_UPDATE',
          isDemo: row.is_demo === 1,
        });
      }
    }

    // 3. Update Incident status
    db.prepare('UPDATE incidents SET status = ?, updated_at = ? WHERE id = ?').run(
      IncidentStatus.APPROVED_IN_PROGRESS,
      reviewedAt,
      row.incident_id
    );

    recordExecution({
      incidentId: row.incident_id,
      agentName: AgentName.COORDINATOR,
      task: `Execute human-approved plan ${row.id}`,
      inputJson: { approvalId: row.id, approvedBy: params.reviewerEmail },
      outputJson: { status: 'DISPATCHED', vehicleId: vehId },
      status: AgentStatus.COMPLETED,
      executionTimeMs: 12,
    });
  } else {
    db.prepare('UPDATE incidents SET status = ?, updated_at = ? WHERE id = ?').run(
      IncidentStatus.PENDING_VERIFICATION,
      reviewedAt,
      row.incident_id
    );
  }

  db.prepare(
    'UPDATE approvals SET approval_status = ?, reviewed_by = ?, review_reason = ?, reviewed_at = ? WHERE id = ?'
  ).run(params.decision, params.reviewerEmail, params.reason, reviewedAt, row.id);

  recordAuditLog({
    userId: params.reviewerId,
    userEmail: params.reviewerEmail,
    action: `APPROVAL_${params.decision}`,
    entityType: 'approval',
    entityId: row.id,
    details: { incidentId: row.incident_id, reason: params.reason },
  });

  const updated: ApprovalRecord = {
    id: row.id,
    incidentId: row.incident_id,
    proposedAction: row.proposed_action,
    plan,
    requestedBy: row.requested_by,
    reviewedBy: params.reviewerEmail,
    approvalStatus:
      params.decision === 'APPROVED' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
    reviewReason: params.reason,
    isDemo: row.is_demo === 1,
    createdAt: row.created_at,
    reviewedAt,
  };

  broadcastEvent('approval_updated', updated);
  return updated;
}

export function getLatestAgentStatuses(): Array<{
  agentName: AgentName;
  displayName: string;
  purpose: string;
  status: AgentStatus;
  latestTask: string;
  latestOutput: unknown;
  lastExecutionTime: string | null;
  executionTimeMs: number;
  error: string | null;
}> {
  const db = getDb();
  const defs: Array<{ agentName: AgentName; displayName: string; purpose: string }> = [
    {
      agentName: AgentName.WEATHER,
      displayName: 'Weather Agent',
      purpose: 'Monitors rainfall intensity, weather feeds, and flood-related meteorological threats.',
    },
    {
      agentName: AgentName.ROUTE,
      displayName: 'Route Agent',
      purpose: 'Evaluates road closures, flood hazards, and detour safety verification status.',
    },
    {
      agentName: AgentName.SUPPLY,
      displayName: 'Supply Agent',
      purpose: 'Tracks food, drinking water, medical kits, and calculates relief shortages.',
    },
    {
      agentName: AgentName.VEHICLE,
      displayName: 'Vehicle Agent',
      purpose: 'Coordinates fleet availability, capacity matching, dispatch, and delivery status.',
    },
    {
      agentName: AgentName.COORDINATOR,
      displayName: 'AI Coordinator / Assistant',
      purpose: 'Central orchestrator synthesizing multi-agent plans and grounding operator Q&A.',
    },
  ];

  return defs.map((def) => {
    const row = db
      .prepare(
        'SELECT * FROM agent_executions WHERE agent_name = ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(def.agentName) as
      | {
          task: string;
          output_json: string;
          status: AgentStatus;
          execution_time_ms: number;
          error: string | null;
          created_at: string;
        }
      | undefined;

    return {
      agentName: def.agentName,
      displayName: def.displayName,
      purpose: def.purpose,
      status: row?.status ?? AgentStatus.IDLE,
      latestTask: row?.task ?? 'Awaiting coordinator task assignment',
      latestOutput: row ? JSON.parse(row.output_json || '{}') : null,
      lastExecutionTime: row?.created_at ?? null,
      executionTimeMs: row?.execution_time_ms ?? 0,
      error: row?.error ?? null,
    };
  });
}

export function buildGroundingSnapshot(role: string): Record<string, unknown> {
  const db = getDb();
  const incidents = db
    .prepare('SELECT id, title, severity, status, location_name, priority_score, is_demo, updated_at FROM incidents ORDER BY priority_score DESC LIMIT 10')
    .all();
  const resources = db
    .prepare('SELECT resource_name, quantity, reserved_quantity, unit, min_threshold, storage_location, is_demo FROM resources')
    .all();
  const vehicles = db
    .prepare('SELECT id, callsign, vehicle_type, availability, dispatch_status, assigned_incident_id, is_demo FROM vehicles')
    .all();
  const hazards = db
    .prepare('SELECT id, title, hazard_type, active, is_demo FROM road_hazards WHERE active = 1')
    .all();
  const weather = db
    .prepare('SELECT location, rainfall_mm, weather_condition, source, is_demo, timestamp FROM weather_records ORDER BY timestamp DESC LIMIT 3')
    .all();
  const pendingApprovals =
    role === 'ADMIN' || role === 'RESPONDER'
      ? db
          .prepare("SELECT id, incident_id, proposed_action, approval_status, is_demo FROM approvals WHERE approval_status = 'PENDING'")
          .all()
      : [];

  return {
    incidents,
    resources,
    vehicles,
    activeRoadHazards: hazards,
    recentWeather: weather,
    pendingApprovals,
  };
}
