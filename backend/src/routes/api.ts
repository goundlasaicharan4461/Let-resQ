import crypto from 'node:crypto';
import express from 'express';
import { config, LOCATION_THRESHOLDS, RESCUE_BASES } from '../config/env.ts';
import {
  getDb,
  hashPassword,
  isAdminAccountClaimed,
  resetAllDemoData,
  verifyPassword,
} from '../database/db.ts';
import {
  AuthenticatedRequest,
  createRateLimiter,
  optionalAuth,
  requireAuth,
  requireRole,
  signAuthToken,
} from '../middleware/auth.ts';
import {
  isValidEmail,
  isValidLatLng,
  sanitizeText,
  validateIncidentInput,
  validateSensorPayload,
} from '../validation/validators.ts';
import {
  createIncidentRecord,
  ingestAndEvaluateSensor,
  rowToIncident,
} from '../detection/disasterEngine.ts';
import { runWeatherAgent } from '../agents/weatherAgent.ts';
import { runRouteAgent } from '../agents/routeAgent.ts';
import { runSupplyAgent } from '../agents/supplyAgent.ts';
import { runVehicleAgent } from '../agents/vehicleAgent.ts';
import {
  buildGroundingSnapshot,
  getLatestAgentStatuses,
  reviewApprovalDecision,
  runCoordinatorOrchestration,
} from '../agents/coordinatorAgent.ts';
import { fetchWeatherForLocation, listWeatherRecords } from '../services/weatherService.ts';
import {
  createNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  registerSseClient,
} from '../services/notificationService.ts';
import { listAuditLogs, recordAuditLog } from '../services/auditService.ts';
import { answerEmergencyAssistantQuery, isGeminiConfigured } from '../services/geminiService.ts';
import {
  ApprovalStatus,
  IncidentStatus,
  SeverityLevel,
  UserProfile,
  UserRole,
} from '../../../shared/types/index.ts';

export const apiRouter = express.Router();
const authLimiter = createRateLimiter(60_000, 30);
const assistantLimiter = createRateLimiter(60_000, 20);

function isPrivilegedViewer(role?: UserRole): boolean {
  return role === UserRole.ADMIN || role === UserRole.RESPONDER || role === UserRole.LOGISTICS_MANAGER;
}

// Health & System capabilities
apiRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'let-resq-api',
    timestamp: new Date().toISOString(),
    integrations: {
      geminiConfigured: isGeminiConfigured(),
      googleMapsConfigured: Boolean(config.googleMapsApiKey),
      databaseConnected: true,
    },
  });
});

// Auth status & bootstrap
apiRouter.get('/auth/status', (_req, res) => {
  const db = getDb();
  res.json({
    adminClaimed: isAdminAccountClaimed(db),
    envPasscodeActive: Boolean(config.adminPasscode),
    demoRolesAvailable: Object.values(UserRole),
  });
});

apiRouter.post('/auth/setup-admin', authLimiter, (req, res) => {
  const db = getDb();
  if (config.adminPasscode) {
    res.status(403).json({
      error: 'Administrator passcode is managed via server environment configuration.',
    });
    return;
  }
  if (isAdminAccountClaimed(db)) {
    res.status(409).json({ error: 'Administrator account has already been claimed.' });
    return;
  }

  const name = sanitizeText(req.body?.name || 'Operations Commander', 80);
  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please provide a valid administrator email.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Passcode/password must be at least 8 characters.' });
    return;
  }

  const id = `USR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const createdAt = new Date().toISOString();
  db.prepare(
    'INSERT INTO users (id, name, email, password_hash, role, is_demo, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
  ).run(id, name, email, hashPassword(password), UserRole.ADMIN, createdAt);

  const user: UserProfile = { id, name, email, role: UserRole.ADMIN, isDemo: false, createdAt };
  const token = signAuthToken(user);
  recordAuditLog({
    userId: id,
    userEmail: email,
    action: 'ADMIN_BOOTSTRAP_CLAIMED',
    entityType: 'user',
    entityId: id,
  });

  res.status(201).json({ user, token });
});

apiRouter.post('/auth/register', authLimiter, (req, res) => {
  const db = getDb();
  const name = sanitizeText(req.body?.name, 80);
  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (name.length < 2) {
    res.status(400).json({ error: 'Name must be at least 2 characters.' });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with that email already exists.' });
    return;
  }

  const id = `USR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const createdAt = new Date().toISOString();
  // Self-registration always starts with least-privilege PUBLIC_USER role
  db.prepare(
    'INSERT INTO users (id, name, email, password_hash, role, is_demo, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
  ).run(id, name, email, hashPassword(password), UserRole.PUBLIC_USER, createdAt);

  const user: UserProfile = {
    id,
    name,
    email,
    role: UserRole.PUBLIC_USER,
    isDemo: false,
    createdAt,
  };
  const token = signAuthToken(user);
  recordAuditLog({
    userId: id,
    userEmail: email,
    action: 'USER_REGISTERED',
    entityType: 'user',
    entityId: id,
  });

  res.status(201).json({ user, token });
});

apiRouter.post('/auth/login', authLimiter, (req, res) => {
  const db = getDb();
  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  // Optional env-configured ADMIN_PASSCODE override
  if (config.adminPasscode && password) {
    const pBuf = Buffer.from(password);
    const eBuf = Buffer.from(config.adminPasscode);
    if (pBuf.length === eBuf.length && crypto.timingSafeEqual(pBuf, eBuf)) {
      const adminUser: UserProfile = {
        id: 'USR-ENV-ADMIN',
        name: 'Environment Administrator',
        email: email || 'admin@letresq.org',
        role: UserRole.ADMIN,
        isDemo: false,
        createdAt: new Date().toISOString(),
      };
      const token = signAuthToken(adminUser);
      recordAuditLog({
        userId: adminUser.id,
        userEmail: adminUser.email,
        action: 'ADMIN_ENV_LOGIN',
        entityType: 'auth',
      });
      res.json({ user: adminUser, token });
      return;
    }
  }

  const row = db
    .prepare('SELECT id, name, email, password_hash, role, is_demo, created_at FROM users WHERE email = ?')
    .get(email) as
    | {
        id: string;
        name: string;
        email: string;
        password_hash: string;
        role: UserRole;
        is_demo: number;
        created_at: string;
      }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const user: UserProfile = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    isDemo: row.is_demo === 1,
    createdAt: row.created_at,
  };
  const token = signAuthToken(user);
  recordAuditLog({
    userId: user.id,
    userEmail: user.email,
    action: 'USER_LOGIN',
    entityType: 'auth',
  });
  res.json({ user, token });
});

// Explicitly labeled Hackathon Demo Mode Role Switcher
apiRouter.post('/auth/demo-login', authLimiter, (req, res) => {
  const requestedRole = req.body?.role as UserRole;
  if (!Object.values(UserRole).includes(requestedRole)) {
    res.status(400).json({ error: 'Invalid demo role requested.' });
    return;
  }

  const demoLabels: Record<UserRole, { name: string; email: string }> = {
    [UserRole.PUBLIC_USER]: { name: 'Demo Citizen Reporter', email: 'demo.public@letresq.local' },
    [UserRole.RESPONDER]: { name: 'Demo Field Responder', email: 'demo.responder@letresq.local' },
    [UserRole.LOGISTICS_MANAGER]: { name: 'Demo Logistics Manager', email: 'demo.logistics@letresq.local' },
    [UserRole.ADMIN]: { name: 'Demo Operations Admin', email: 'demo.admin@letresq.local' },
  };

  const info = demoLabels[requestedRole];
  const user: UserProfile = {
    id: `DEMO-${requestedRole}`,
    name: info.name,
    email: info.email,
    role: requestedRole,
    isDemo: true,
    createdAt: new Date().toISOString(),
  };
  const token = signAuthToken(user);
  recordAuditLog({
    userId: user.id,
    userEmail: user.email,
    action: 'DEMO_ROLE_SESSION',
    entityType: 'auth',
    details: { role: requestedRole },
  });
  res.json({ user, token });
});

apiRouter.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

// Users & Role Management (ADMIN only)
apiRouter.get('/users', requireRole(UserRole.ADMIN), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, name, email, role, is_demo, created_at FROM users ORDER BY created_at DESC')
    .all();
  res.json({ users: rows });
});

apiRouter.patch('/users/:id/role', requireRole(UserRole.ADMIN), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const nextRole = req.body?.role as UserRole;
  if (!Object.values(UserRole).includes(nextRole)) {
    res.status(400).json({ error: 'Invalid role specified.' });
    return;
  }
  const info = db.prepare('UPDATE users SET role = ? WHERE id = ?').run(nextRole, req.params.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  recordAuditLog({
    userId: req.user?.id,
    userEmail: req.user?.email,
    action: 'USER_ROLE_UPDATED',
    entityType: 'user',
    entityId: String(req.params.id),
    details: { role: nextRole },
  });
  res.json({ ok: true, id: req.params.id, role: nextRole });
});

// Dashboard Overview Summary
apiRouter.get('/dashboard/summary', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const activeIncidents = (
    db
      .prepare("SELECT COUNT(*) as c FROM incidents WHERE status NOT IN ('RESOLVED', 'DISMISSED')")
      .get() as { c: number }
  ).c;
  const pendingVerification = (
    db
      .prepare("SELECT COUNT(*) as c FROM incidents WHERE status IN ('DETECTED', 'PENDING_VERIFICATION')")
      .get() as { c: number }
  ).c;
  const availableVehicles = (
    db.prepare("SELECT COUNT(*) as c FROM vehicles WHERE availability = 'AVAILABLE'").get() as {
      c: number;
    }
  ).c;
  const totalVehicles = (db.prepare('SELECT COUNT(*) as c FROM vehicles').get() as { c: number }).c;
  const totalResourceUnits = (
    db
      .prepare('SELECT COALESCE(SUM(quantity - reserved_quantity), 0) as c FROM resources')
      .get() as { c: number }
  ).c;
  const lowStockCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM resources WHERE (quantity - reserved_quantity) <= min_threshold')
      .get() as { c: number }
  ).c;
  const pendingApprovals = isPrivilegedViewer(req.user?.role)
    ? (
        db
          .prepare("SELECT COUNT(*) as c FROM approvals WHERE approval_status = 'PENDING'")
          .get() as { c: number }
      ).c
    : 0;
  const completedOps = (
    db.prepare("SELECT COUNT(*) as c FROM incidents WHERE status = 'RESOLVED'").get() as {
      c: number;
    }
  ).c;

  res.json({
    metrics: {
      activeIncidents,
      pendingVerification,
      availableVehicles,
      totalVehicles,
      totalResourceUnits,
      lowStockCount,
      pendingApprovals,
      completedOperations: completedOps,
    },
    rescueBases: RESCUE_BASES,
    detectionRules: LOCATION_THRESHOLDS,
  });
});

// Sensors
apiRouter.get('/sensors', requireAuth, (req, res) => {
  const db = getDb();
  const limit = Math.min(Number(req.query.limit || 60), 200);
  const rows = db
    .prepare('SELECT * FROM sensor_readings ORDER BY timestamp DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;

  res.json({
    sensors: rows.map((r) => ({
      id: r.id,
      sensorId: r.sensor_id,
      sensorType: r.sensor_type,
      locationName: r.location_name,
      value: r.value,
      unit: r.unit,
      latitude: r.latitude,
      longitude: r.longitude,
      timestamp: r.timestamp,
      validationStatus: r.validation_status,
      sensorStatus: r.sensor_status,
      isDemo: Number(r.is_demo) === 1,
      createdAt: r.created_at,
    })),
  });
});

apiRouter.post(
  '/sensors/ingest',
  requireRole(UserRole.RESPONDER, UserRole.LOGISTICS_MANAGER, UserRole.ADMIN),
  (req: AuthenticatedRequest, res) => {
    const parsed = validateSensorPayload(req.body);
    if (!parsed.ok || !parsed.data) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const result = ingestAndEvaluateSensor(parsed.data);
    recordAuditLog({
      userId: req.user?.id,
      userEmail: req.user?.email,
      action: 'SENSOR_INGESTED',
      entityType: 'sensor_reading',
      entityId: result.reading.id,
      details: {
        sensorId: result.reading.sensorId,
        validationStatus: result.reading.validationStatus,
        detectionTriggered: result.detectionTriggered,
      },
    });
    res.status(201).json(result);
  }
);

apiRouter.post('/sensors/manual', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = validateSensorPayload({
    ...req.body,
    sensor_status: 'MANUAL',
  });
  if (!parsed.ok || !parsed.data) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const result = ingestAndEvaluateSensor(parsed.data);
  recordAuditLog({
    userId: req.user?.id,
    userEmail: req.user?.email,
    action: 'SENSOR_MANUAL_ENTRY',
    entityType: 'sensor_reading',
    entityId: result.reading.id,
    details: { detectionTriggered: result.detectionTriggered },
  });
  res.status(201).json(result);
});

// Weather & Disaster rules
apiRouter.get('/weather', requireAuth, async (req, res) => {
  const lat = Number(req.query.lat ?? 17.385);
  const lng = Number(req.query.lng ?? 78.4867);
  const location = sanitizeText(req.query.location || 'Musi Basin / Hyderabad Central', 120);
  if (!isValidLatLng(lat, lng)) {
    res.status(400).json({ error: 'Invalid coordinates.' });
    return;
  }
  const current = await fetchWeatherForLocation({ location, latitude: lat, longitude: lng });
  const history = listWeatherRecords(15);
  res.json({ current, history });
});

apiRouter.post('/weather/refresh', requireAuth, async (req, res) => {
  const lat = Number(req.body?.lat ?? 17.385);
  const lng = Number(req.body?.lng ?? 78.4867);
  const location = sanitizeText(req.body?.location || 'Musi Basin / Hyderabad Central', 120);
  if (!isValidLatLng(lat, lng)) {
    res.status(400).json({ error: 'Invalid coordinates.' });
    return;
  }
  const current = await fetchWeatherForLocation({
    location,
    latitude: lat,
    longitude: lng,
    forceRefresh: true,
  });
  res.json({ current });
});

apiRouter.get('/disasters/rules', requireAuth, (_req, res) => {
  res.json({ rules: LOCATION_THRESHOLDS });
});

// Incidents
apiRouter.get('/incidents', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const limit = Math.min(Number(req.query.limit || 50), 100);
  const includeContact = isPrivilegedViewer(req.user?.role);
  const rows = db
    .prepare('SELECT * FROM incidents ORDER BY priority_score DESC, created_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;

  res.json({
    incidents: rows.map((r) => rowToIncident(r, includeContact)),
  });
});

apiRouter.get('/incidents/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const row = db.prepare('SELECT * FROM incidents WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Incident not found.' });
    return;
  }
  const includeContact = isPrivilegedViewer(req.user?.role);
  res.json({ incident: rowToIncident(row, includeContact) });
});

apiRouter.post('/incidents', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = validateIncidentInput(req.body);
  if (!parsed.ok || !parsed.data) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const d = parsed.data;
  const isDemo = Boolean(d.is_demo || req.user?.isDemo);
  const severity = d.severity ?? SeverityLevel.MODERATE;
  const incident = createIncidentRecord({
    title: isDemo && !d.title.startsWith('[DEMO]') ? `[DEMO] ${d.title}` : d.title,
    description: d.description,
    incidentType: d.incident_type,
    latitude: d.latitude,
    longitude: d.longitude,
    locationName: d.location_name,
    severity,
    confidence: d.severity ? 0.78 : 0.65,
    status: IncidentStatus.PENDING_VERIFICATION,
    detectionSource: `REPORT:${req.user?.role ?? 'USER'}`,
    affectedEstimate: d.affected_estimate,
    isDemo,
    reportedByContact: d.contact_info,
    missingFields: d.affected_estimate ? [] : ['Affected population count unverified'],
  });

  createNotification({
    targetRole: 'RESPONDER',
    incidentId: incident.id,
    title: 'New Emergency Report Submitted',
    message: `${incident.title} — requires verification and coordinator review.`,
    notificationType: 'INCIDENT_REPORT',
    isDemo,
  });

  recordAuditLog({
    userId: req.user?.id,
    userEmail: req.user?.email,
    action: 'INCIDENT_REPORTED',
    entityType: 'incident',
    entityId: incident.id,
    details: { severity: incident.severity, isDemo },
  });

  // Automatically invoke AI Coordinator if requested or for responders
  let orchestration = null;
  if (req.body?.runCoordinator) {
    orchestration = await runCoordinatorOrchestration({
      incidentId: incident.id,
      requestedBy: req.user?.email ?? 'system',
    });
  }

  res.status(201).json({ incident, orchestration });
});

apiRouter.patch(
  '/incidents/:id/status',
  requireRole(UserRole.RESPONDER, UserRole.LOGISTICS_MANAGER, UserRole.ADMIN),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const status = req.body?.status as IncidentStatus;
    if (!Object.values(IncidentStatus).includes(status)) {
      res.status(400).json({ error: 'Invalid incident status.' });
      return;
    }
    const now = new Date().toISOString();
    const info = db
      .prepare('UPDATE incidents SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, now, req.params.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }

    if (status === IncidentStatus.RESOLVED) {
      // Release any vehicles assigned to this incident back to standby
      db.prepare(
        `UPDATE vehicles
         SET availability = 'AVAILABLE', assigned_incident_id = NULL, dispatch_status = 'DELIVERED', delivery_status = 'Operation completed — standby', updated_at = ?
         WHERE assigned_incident_id = ?`
      ).run(now, req.params.id);

      createNotification({
        targetRole: 'ALL',
        incidentId: String(req.params.id),
        title: `Incident ${req.params.id} Resolved`,
        message: 'Operations completed and incident closed by responder command.',
        notificationType: 'RESOLUTION',
      });
    }

    recordAuditLog({
      userId: req.user?.id,
      userEmail: req.user?.email,
      action: 'INCIDENT_STATUS_UPDATED',
      entityType: 'incident',
      entityId: String(req.params.id),
      details: { status },
    });

    res.json({ ok: true, id: req.params.id, status });
  }
);

// AI Agents & Orchestrator
apiRouter.get('/agents', requireAuth, (_req, res) => {
  const db = getDb();
  const statuses = getLatestAgentStatuses();
  const recentExecutions = db
    .prepare('SELECT * FROM agent_executions ORDER BY created_at DESC LIMIT 25')
    .all() as Array<Record<string, unknown>>;

  res.json({
    agents: statuses,
    executions: recentExecutions.map((e) => ({
      id: e.id,
      incidentId: e.incident_id,
      agentName: e.agent_name,
      task: e.task,
      inputJson: JSON.parse(String(e.input_json || '{}')),
      outputJson: JSON.parse(String(e.output_json || '{}')),
      status: e.status,
      executionTimeMs: e.execution_time_ms,
      error: e.error,
      createdAt: e.created_at,
    })),
  });
});

apiRouter.post('/agents/weather', requireAuth, async (req, res) => {
  const lat = Number(req.body?.latitude ?? 17.385);
  const lng = Number(req.body?.longitude ?? 78.4867);
  const location = sanitizeText(req.body?.location || 'Musi Basin / Hyderabad Central', 120);
  if (!isValidLatLng(lat, lng)) {
    res.status(400).json({ error: 'Invalid coordinates.' });
    return;
  }
  const output = await runWeatherAgent({ location, latitude: lat, longitude: lng });
  res.json(output);
});

apiRouter.post('/agents/route', requireAuth, async (req, res) => {
  const destLat = Number(req.body?.destinationCoords?.lat ?? req.body?.latitude ?? 17.385);
  const destLng = Number(req.body?.destinationCoords?.lng ?? req.body?.longitude ?? 78.4867);
  if (!isValidLatLng(destLat, destLng)) {
    res.status(400).json({ error: 'Invalid destination coordinates.' });
    return;
  }
  const output = await runRouteAgent({
    incidentId: sanitizeText(req.body?.incidentId || '', 64) || undefined,
    destinationName: sanitizeText(req.body?.destination || 'Emergency Zone', 120),
    destinationCoords: { lat: destLat, lng: destLng },
    isDemo: Boolean(req.body?.isDemo),
  });
  res.json(output);
});

apiRouter.post('/agents/supply', requireAuth, (req, res) => {
  const incidentId = sanitizeText(req.body?.incidentId || 'INC-DEMO-001', 64);
  const severity = (req.body?.severity as SeverityLevel) || SeverityLevel.HIGH;
  const affectedEstimate = req.body?.affectedEstimate ? Number(req.body.affectedEstimate) : null;
  const output = runSupplyAgent({ incidentId, severity, affectedEstimate });
  res.json(output);
});

apiRouter.post('/agents/vehicle', requireAuth, (req, res) => {
  const incidentId = sanitizeText(req.body?.incidentId || 'INC-DEMO-001', 64);
  const severity = (req.body?.severity as SeverityLevel) || SeverityLevel.HIGH;
  const output = runVehicleAgent({
    incidentId,
    severity,
    routeStatus: req.body?.routeStatus || 'PENDING_VERIFICATION',
  });
  res.json(output);
});

apiRouter.post(
  '/agents/coordinator',
  requireRole(UserRole.RESPONDER, UserRole.LOGISTICS_MANAGER, UserRole.ADMIN),
  async (req: AuthenticatedRequest, res) => {
    const incidentId = sanitizeText(req.body?.incidentId, 64);
    if (!incidentId) {
      res.status(400).json({ error: 'incidentId is required.' });
      return;
    }
    try {
      const result = await runCoordinatorOrchestration({
        incidentId,
        requestedBy: req.user?.email ?? 'operator',
      });
      recordAuditLog({
        userId: req.user?.id,
        userEmail: req.user?.email,
        action: 'COORDINATOR_ORCHESTRATION_RUN',
        entityType: 'incident',
        entityId: incidentId,
        details: { approvalId: result.approval.id },
      });
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Orchestration failed.' });
    }
  }
);

// Resources / Inventory
apiRouter.get(['/resources', '/inventory'], requireAuth, (_req, res) => {
  const db = getDb();
  const resources = db.prepare('SELECT * FROM resources ORDER BY resource_name ASC').all() as Array<
    Record<string, unknown>
  >;
  const logs = db
    .prepare('SELECT * FROM inventory_logs ORDER BY created_at DESC LIMIT 20')
    .all() as Array<Record<string, unknown>>;

  res.json({
    resources: resources.map((r) => ({
      id: r.id,
      resourceName: r.resource_name,
      category: r.category,
      quantity: r.quantity,
      reservedQuantity: r.reserved_quantity,
      unit: r.unit,
      minThreshold: r.min_threshold,
      storageLocation: r.storage_location,
      isDemo: Number(r.is_demo) === 1,
      updatedAt: r.updated_at,
    })),
    logs,
  });
});

apiRouter.post(
  '/resources',
  requireRole(UserRole.LOGISTICS_MANAGER, UserRole.ADMIN),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const resourceName = sanitizeText(req.body?.resourceName, 80);
    const category = sanitizeText(req.body?.category || 'Relief', 40);
    const unit = sanitizeText(req.body?.unit || 'units', 24);
    const storageLocation = sanitizeText(req.body?.storageLocation || 'Central Emergency Dispatch Hub', 120);
    const quantity = Number(req.body?.quantity);
    const minThreshold = Number(req.body?.minThreshold ?? 50);

    if (resourceName.length < 2 || !Number.isFinite(quantity) || quantity < 0) {
      res.status(400).json({ error: 'Valid resourceName and non-negative quantity required.' });
      return;
    }

    const id = `RES-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO resources (id, resource_name, category, quantity, reserved_quantity, unit, min_threshold, storage_location, is_demo, updated_at)
      VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
    `).run(id, resourceName, category, Math.round(quantity), unit, Math.max(0, Math.round(minThreshold)), storageLocation, req.user?.isDemo ? 1 : 0, now);

    db.prepare(
      'INSERT INTO inventory_logs (id, resource_id, delta, reason, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(`INV-${crypto.randomUUID().slice(0, 8)}`, id, Math.round(quantity), 'Initial stock entry', req.user?.id ?? null, now);

    recordAuditLog({
      userId: req.user?.id,
      userEmail: req.user?.email,
      action: 'RESOURCE_CREATED',
      entityType: 'resource',
      entityId: id,
      details: { resourceName, quantity },
    });

    res.status(201).json({ id, resourceName, quantity });
  }
);

apiRouter.patch(
  '/resources/:id',
  requireRole(UserRole.LOGISTICS_MANAGER, UserRole.ADMIN),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM resources WHERE id = ?').get(req.params.id) as
      | { id: string; quantity: number; resource_name: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }

    const quantity = Number(req.body?.quantity);
    if (!Number.isFinite(quantity) || quantity < 0) {
      res.status(400).json({ error: 'quantity must be a non-negative number.' });
      return;
    }

    const newQty = Math.round(quantity);
    const delta = newQty - existing.quantity;
    const reason = sanitizeText(req.body?.reason || 'Manual inventory adjustment', 140);
    const now = new Date().toISOString();

    db.prepare('UPDATE resources SET quantity = ?, updated_at = ? WHERE id = ?').run(
      newQty,
      now,
      req.params.id
    );
    db.prepare(
      'INSERT INTO inventory_logs (id, resource_id, delta, reason, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(`INV-${crypto.randomUUID().slice(0, 8)}`, req.params.id, delta, reason, req.user?.id ?? null, now);

    recordAuditLog({
      userId: req.user?.id,
      userEmail: req.user?.email,
      action: 'RESOURCE_UPDATED',
      entityType: 'resource',
      entityId: String(req.params.id),
      details: { previousQuantity: existing.quantity, newQuantity: newQty, reason },
    });

    res.json({ ok: true, id: req.params.id, quantity: newQty });
  }
);

// Vehicles & Assignments
apiRouter.get(['/vehicles', '/vehicles/assignments'], requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM vehicles ORDER BY id ASC').all() as Array<
    Record<string, unknown>
  >;
  res.json({
    vehicles: rows.map((v) => ({
      id: v.id,
      callsign: v.callsign,
      vehicleType: v.vehicle_type,
      capacity: v.capacity,
      capacityUnit: v.capacity_unit,
      availability: v.availability,
      latitude: v.latitude,
      longitude: v.longitude,
      locationSource: v.location_source,
      assignedIncidentId: v.assigned_incident_id,
      dispatchStatus: v.dispatch_status,
      deliveryStatus: v.delivery_status,
      isDemo: Number(v.is_demo) === 1,
      updatedAt: v.updated_at,
    })),
  });
});

apiRouter.patch(
  '/vehicles/:id/dispatch',
  requireRole(UserRole.RESPONDER, UserRole.LOGISTICS_MANAGER, UserRole.ADMIN),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(req.params.id) as
      | { id: string; callsign: string; availability: string; assigned_incident_id: string | null }
      | undefined;

    if (!vehicle) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }

    const action = sanitizeText(req.body?.action || '', 32).toUpperCase();
    const now = new Date().toISOString();

    if (action === 'DELIVERED' || action === 'COMPLETE') {
      db.prepare(
        `UPDATE vehicles
         SET availability = 'AVAILABLE', assigned_incident_id = NULL, dispatch_status = 'DELIVERED', delivery_status = 'Delivery confirmed — returned to standby', updated_at = ?
         WHERE id = ?`
      ).run(now, vehicle.id);
    } else if (action === 'EN_ROUTE') {
      db.prepare(
        `UPDATE vehicles SET dispatch_status = 'EN_ROUTE', delivery_status = 'En route to destination', updated_at = ? WHERE id = ?`
      ).run(now, vehicle.id);
    } else {
      res.status(400).json({ error: 'action must be EN_ROUTE or DELIVERED (new dispatches require Admin approval).' });
      return;
    }

    recordAuditLog({
      userId: req.user?.id,
      userEmail: req.user?.email,
      action: `VEHICLE_${action}`,
      entityType: 'vehicle',
      entityId: vehicle.id,
    });

    res.json({ ok: true, id: vehicle.id, action });
  }
);

// Routes & Hazards
apiRouter.get('/routes', requireAuth, (_req, res) => {
  const db = getDb();
  const routes = db.prepare('SELECT * FROM routes ORDER BY created_at DESC LIMIT 20').all() as Array<
    Record<string, unknown>
  >;
  const hazards = db.prepare('SELECT * FROM road_hazards ORDER BY created_at DESC').all() as Array<
    Record<string, unknown>
  >;

  res.json({
    routes: routes.map((r) => ({
      id: r.id,
      incidentId: r.incident_id,
      origin: r.origin,
      destination: r.destination,
      distanceKm: r.distance_km,
      estimatedMinutes: r.estimated_minutes,
      hazards: JSON.parse(String(r.hazards_json || '[]')),
      recommendedRoute: JSON.parse(String(r.polyline_json || '[]')),
      verificationStatus: r.verification_status,
      isDemo: Number(r.is_demo) === 1,
      createdAt: r.created_at,
    })),
    hazards: hazards.map((h) => ({
      id: h.id,
      title: h.title,
      hazardType: h.hazard_type,
      latitude: h.latitude,
      longitude: h.longitude,
      radiusKm: h.radius_km,
      active: Number(h.active) === 1,
      isDemo: Number(h.is_demo) === 1,
      createdAt: h.created_at,
    })),
  });
});

apiRouter.post(
  '/routes/hazards',
  requireRole(UserRole.RESPONDER, UserRole.ADMIN),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const title = sanitizeText(req.body?.title, 120);
    const hazardType = sanitizeText(req.body?.hazardType || 'ROAD_CLOSURE', 32).toUpperCase();
    const latitude = Number(req.body?.latitude);
    const longitude = Number(req.body?.longitude);
    const radiusKm = Number(req.body?.radiusKm ?? 1.2);

    if (title.length < 4 || !isValidLatLng(latitude, longitude)) {
      res.status(400).json({ error: 'Valid title, latitude, and longitude are required.' });
      return;
    }

    const id = `HAZ-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const createdAt = new Date().toISOString();
    const isDemo = Boolean(req.body?.isDemo || req.user?.isDemo);

    db.prepare(`
      INSERT INTO road_hazards (id, title, hazard_type, latitude, longitude, radius_km, active, is_demo, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(id, title, hazardType, latitude, longitude, Math.max(0.2, Math.min(20, radiusKm)), isDemo ? 1 : 0, createdAt);

    createNotification({
      targetRole: 'RESPONDER',
      title: 'Road Hazard Reported',
      message: `${title} (${hazardType}) flagged for Route Agent avoidance.`,
      notificationType: 'ROUTE_HAZARD',
      isDemo,
    });

    recordAuditLog({
      userId: req.user?.id,
      userEmail: req.user?.email,
      action: 'ROAD_HAZARD_ADDED',
      entityType: 'road_hazard',
      entityId: id,
    });

    res.status(201).json({ id, title, hazardType, latitude, longitude, radiusKm, isDemo });
  }
);

// Notifications & SSE Stream
apiRouter.get('/notifications', requireAuth, (_req, res) => {
  res.json({ notifications: listNotifications(50) });
});

apiRouter.get('/notifications/stream', optionalAuth, (req: AuthenticatedRequest, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  const unregister = registerSseClient(res);
  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 25_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unregister();
  });
});

apiRouter.patch('/notifications/:id/read', requireAuth, (req, res) => {
  const ok = markNotificationRead(String(req.params.id));
  res.json({ ok });
});

apiRouter.post('/notifications/read-all', requireAuth, (_req, res) => {
  markAllNotificationsRead();
  res.json({ ok: true });
});

// Approvals (Human-in-the-loop gate)
apiRouter.get(
  '/approvals',
  requireRole(UserRole.RESPONDER, UserRole.LOGISTICS_MANAGER, UserRole.ADMIN),
  (_req, res) => {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM approvals ORDER BY created_at DESC LIMIT 30').all() as Array<{
      id: string;
      incident_id: string;
      proposed_action: string;
      plan_json: string;
      requested_by: string;
      reviewed_by: string | null;
      approval_status: ApprovalStatus;
      review_reason: string | null;
      is_demo: number;
      created_at: string;
      reviewed_at: string | null;
    }>;

    res.json({
      approvals: rows.map((r) => ({
        id: r.id,
        incidentId: r.incident_id,
        proposedAction: r.proposed_action,
        plan: JSON.parse(r.plan_json),
        requestedBy: r.requested_by,
        reviewedBy: r.reviewed_by,
        approvalStatus: r.approval_status,
        reviewReason: r.review_reason,
        isDemo: r.is_demo === 1,
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at,
      })),
    });
  }
);

apiRouter.post('/approvals/:id/review', requireRole(UserRole.ADMIN), (req: AuthenticatedRequest, res) => {
  const decision = req.body?.decision;
  const reason = sanitizeText(req.body?.reason || 'Reviewed by Operations Admin', 300);
  if (decision !== 'APPROVED' && decision !== 'REJECTED') {
    res.status(400).json({ error: 'decision must be APPROVED or REJECTED.' });
    return;
  }
  try {
    const updated = reviewApprovalDecision({
      approvalId: String(req.params.id),
      reviewerId: req.user?.id ?? 'ADMIN',
      reviewerEmail: req.user?.email ?? 'admin@letresq.local',
      decision,
      reason,
    });
    res.json({ approval: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Approval review failed.' });
  }
});

// Audit Logs (ADMIN only)
apiRouter.get('/audit-logs', requireRole(UserRole.ADMIN), (req, res) => {
  const limit = Number(req.query.limit || 60);
  res.json({ logs: listAuditLogs(limit) });
});

// AI Assistant (Grounded strictly in authorized DB state)
apiRouter.post('/assistant', requireAuth, assistantLimiter, async (req: AuthenticatedRequest, res) => {
  const question = sanitizeText(req.body?.question, 500);
  if (question.length < 3) {
    res.status(400).json({ error: 'Please enter a valid question.' });
    return;
  }

  const snapshot = buildGroundingSnapshot(req.user?.role ?? UserRole.PUBLIC_USER);
  const aiResult = await answerEmergencyAssistantQuery({
    question,
    role: req.user?.role ?? UserRole.PUBLIC_USER,
    groundingSnapshot: snapshot,
  });

  if (aiResult.usedGemini) {
    res.json({
      answer: aiResult.answer,
      usedGemini: true,
      groundingNotice: 'Grounded strictly in authorized Let-resQ operational records.',
    });
    return;
  }

  // Deterministic structured fallback if GEMINI_API_KEY is missing or unavailable
  const incList = snapshot.incidents as Array<{
    id: string;
    title: string;
    severity: string;
    status: string;
    priority_score: number;
  }>;
  const resList = snapshot.resources as Array<{
    resource_name: string;
    quantity: number;
    reserved_quantity: number;
    min_threshold: number;
    unit: string;
  }>;
  const vehList = snapshot.vehicles as Array<{
    callsign: string;
    vehicle_type: string;
    availability: string;
  }>;
  const lowStock = resList.filter((r) => r.quantity - r.reserved_quantity <= r.min_threshold);
  const availVeh = vehList.filter((v) => v.availability === 'AVAILABLE');

  const fallbackAnswer = [
    `Structured Operational Brief (${aiResult.error ?? 'Deterministic mode'}):`,
    `• Active/Tracked Incidents (${incList.length}): ${incList
      .slice(0, 3)
      .map((i) => `${i.id} [${i.severity}, Score ${i.priority_score}, ${i.status}] — ${i.title}`)
      .join(' | ') || 'None'}`,
    `• Low-Stock Alerts (${lowStock.length}): ${lowStock
      .map((r) => `${r.resource_name}: ${r.quantity - r.reserved_quantity} ${r.unit} available`)
      .join(', ') || 'All tracked supplies above minimum threshold'}`,
    `• Standby Vehicles (${availVeh.length}/${vehList.length}): ${availVeh
      .map((v) => `${v.callsign} (${v.vehicle_type})`)
      .join(', ') || 'None available'}`,
  ].join('\n');

  res.json({
    answer: fallbackAnswer,
    usedGemini: false,
    warning: aiResult.error,
    groundingNotice: 'Structured deterministic database summary (Gemini unavailable).',
  });
});

// Controlled Demonstration Scenarios (Visibly labeled [DEMO])
apiRouter.post(
  '/demo/scenario/:scenarioId',
  requireRole(UserRole.RESPONDER, UserRole.LOGISTICS_MANAGER, UserRole.ADMIN),
  async (req: AuthenticatedRequest, res) => {
    const scenarioId = String(req.params.scenarioId);

    if (scenarioId === 'heavy-rainfall') {
      const ingest = ingestAndEvaluateSensor({
        sensor_id: 'RAIN-DEMO-01',
        sensor_type: 'RAIN_GAUGE',
        location_name: 'Musi Basin / Hyderabad Central',
        value: 68.4,
        unit: 'mm',
        latitude: 17.385,
        longitude: 78.4867,
        timestamp: new Date().toISOString(),
        is_demo: true,
      });
      const weather = await runWeatherAgent({
        location: 'Musi Basin / Hyderabad Central',
        latitude: 17.385,
        longitude: 78.4867,
      });
      res.json({ scenario: scenarioId, ingest, weather });
      return;
    }

    if (scenarioId === 'rising-water') {
      const ingest = ingestAndEvaluateSensor({
        sensor_id: 'STREAM-DEMO-01',
        sensor_type: 'WATER_LEVEL',
        location_name: 'Hussain Sagar Overflow Channel',
        value: 3.95,
        unit: 'm',
        latitude: 17.4239,
        longitude: 78.4738,
        timestamp: new Date().toISOString(),
        is_demo: true,
      });
      res.json({ scenario: scenarioId, ingest });
      return;
    }

    if (scenarioId === 'relief-shortage') {
      const supply = runSupplyAgent({
        incidentId: 'INC-DEMO-001',
        severity: SeverityLevel.CRITICAL,
        affectedEstimate: 650,
      });
      createNotification({
        targetRole: 'LOGISTICS_MANAGER',
        incidentId: 'INC-DEMO-001',
        title: 'Supply Agent Shortage Simulation',
        message: supply.recommendation,
        notificationType: 'SUPPLY_SHORTAGE',
        isDemo: true,
      });
      res.json({ scenario: scenarioId, supply });
      return;
    }

    if (scenarioId === 'route-hazard') {
      const db = getDb();
      const hazId = `HAZ-DEMO-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
      db.prepare(`
        INSERT INTO road_hazards (id, title, hazard_type, latitude, longitude, radius_km, active, is_demo, created_at)
        VALUES (?, ?, 'ROAD_CLOSURE', ?, ?, 1.4, 1, 1, ?)
      `).run(hazId, '[DEMO] Begumpet Underpass Submersion', 17.4362, 78.459, new Date().toISOString());

      const route = await runRouteAgent({
        incidentId: 'INC-DEMO-001',
        destinationName: 'Hussain Sagar Overflow Channel',
        destinationCoords: { lat: 17.4239, lng: 78.4738 },
        isDemo: true,
      });
      res.json({ scenario: scenarioId, hazardId: hazId, route });
      return;
    }

    if (scenarioId === 'full-orchestration') {
      const ingest = ingestAndEvaluateSensor({
        sensor_id: 'STREAM-DEMO-FULL',
        sensor_type: 'WATER_LEVEL',
        location_name: 'Musi Basin / Hyderabad Central',
        value: 4.35,
        unit: 'm',
        latitude: 17.385,
        longitude: 78.4867,
        timestamp: new Date().toISOString(),
        is_demo: true,
      });
      const targetIncidentId = ingest.generatedIncident?.id ?? 'INC-DEMO-001';
      const orchestration = await runCoordinatorOrchestration({
        incidentId: targetIncidentId,
        requestedBy: req.user?.email ?? 'demo-orchestrator',
      });
      res.json({ scenario: scenarioId, ingest, orchestration });
      return;
    }

    res.status(400).json({ error: `Unknown demo scenario: ${scenarioId}` });
  }
);

apiRouter.post(
  '/demo/reset',
  requireRole(UserRole.RESPONDER, UserRole.LOGISTICS_MANAGER, UserRole.ADMIN),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    resetAllDemoData(db);
    recordAuditLog({
      userId: req.user?.id,
      userEmail: req.user?.email,
      action: 'DEMO_STATE_RESET',
      entityType: 'system',
    });
    res.json({ ok: true, message: 'Demo scenario state restored to baseline.' });
  }
);
