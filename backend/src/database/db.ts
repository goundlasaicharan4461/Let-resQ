import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config/env.ts';
import {
  AgentName,
  AgentStatus,
  IncidentStatus,
  SeverityLevel,
  UserRole,
} from '../../../shared/types/index.ts';

let dbInstance: DatabaseSync | null = null;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dbDir = path.dirname(config.dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  const db = new DatabaseSync(config.dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initializeSchema(db);
  seedInitialDemoData(db);
  dbInstance = db;
  return db;
}

export function resetDbForTesting(customPath?: string): DatabaseSync {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
  if (customPath) {
    config.dbPath = customPath;
  }
  return getDb();
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      incident_type TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      location_name TEXT NOT NULL,
      severity TEXT NOT NULL,
      confidence REAL NOT NULL,
      priority_score INTEGER NOT NULL,
      priority_breakdown_json TEXT NOT NULL,
      status TEXT NOT NULL,
      detection_source TEXT NOT NULL,
      affected_estimate INTEGER,
      is_demo INTEGER NOT NULL DEFAULT 0,
      reported_by_contact TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sensor_readings (
      id TEXT PRIMARY KEY,
      sensor_id TEXT NOT NULL,
      sensor_type TEXT NOT NULL,
      location_name TEXT NOT NULL,
      value REAL NOT NULL,
      unit TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      timestamp TEXT NOT NULL,
      validation_status TEXT NOT NULL,
      sensor_status TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS weather_records (
      id TEXT PRIMARY KEY,
      location TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      rainfall_mm REAL NOT NULL,
      temperature_c REAL NOT NULL,
      weather_condition TEXT NOT NULL,
      wind_kph REAL NOT NULL,
      source TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      timestamp TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resources (
      id TEXT PRIMARY KEY,
      resource_name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      reserved_quantity INTEGER NOT NULL DEFAULT 0,
      unit TEXT NOT NULL,
      min_threshold INTEGER NOT NULL DEFAULT 50,
      storage_location TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inventory_logs (
      id TEXT PRIMARY KEY,
      resource_id TEXT NOT NULL,
      delta INTEGER NOT NULL,
      reason TEXT NOT NULL,
      actor_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      callsign TEXT NOT NULL,
      vehicle_type TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      capacity_unit TEXT NOT NULL,
      availability TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      location_source TEXT NOT NULL,
      assigned_incident_id TEXT,
      dispatch_status TEXT NOT NULL,
      delivery_status TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS road_hazards (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      hazard_type TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      radius_km REAL NOT NULL DEFAULT 1.5,
      active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_executions (
      id TEXT PRIMARY KEY,
      incident_id TEXT,
      agent_name TEXT NOT NULL,
      task TEXT NOT NULL,
      input_json TEXT NOT NULL,
      output_json TEXT NOT NULL,
      status TEXT NOT NULL,
      execution_time_ms INTEGER NOT NULL,
      error TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS routes (
      id TEXT PRIMARY KEY,
      incident_id TEXT,
      origin TEXT NOT NULL,
      destination TEXT NOT NULL,
      distance_km REAL NOT NULL,
      estimated_minutes INTEGER NOT NULL,
      hazards_json TEXT NOT NULL,
      polyline_json TEXT NOT NULL,
      verification_status TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      target_role TEXT,
      incident_id TEXT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      notification_type TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      read_status INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY,
      incident_id TEXT NOT NULL,
      proposed_action TEXT NOT NULL,
      plan_json TEXT NOT NULL,
      requested_by TEXT NOT NULL,
      reviewed_by TEXT,
      approval_status TEXT NOT NULL,
      review_reason TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      user_email TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      timestamp TEXT NOT NULL,
      details_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
    CREATE INDEX IF NOT EXISTS idx_sensors_sensor_id ON sensor_readings(sensor_id, timestamp);
    CREATE INDEX IF NOT EXISTS idx_agent_exec_name ON agent_executions(agent_name, created_at);
    CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at);
    CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(approval_status);
    CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_logs(timestamp);
  `);
}

function seedInitialDemoData(db: DatabaseSync): void {
  const existingSetting = db
    .prepare('SELECT value FROM system_settings WHERE key = ?')
    .get('demo_seeded') as { value: string } | undefined;

  if (existingSetting?.value === 'true') return;

  seedDemoRecords(db);
  db.prepare(
    'INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)'
  ).run('demo_seeded', 'true', new Date().toISOString());
}

export function resetAllDemoData(db: DatabaseSync): void {
  db.exec(`
    DELETE FROM approvals WHERE is_demo = 1;
    DELETE FROM notifications WHERE is_demo = 1;
    DELETE FROM routes WHERE is_demo = 1;
    DELETE FROM road_hazards WHERE is_demo = 1;
    DELETE FROM vehicles WHERE is_demo = 1;
    DELETE FROM inventory_logs WHERE resource_id IN (SELECT id FROM resources WHERE is_demo = 1);
    DELETE FROM resources WHERE is_demo = 1;
    DELETE FROM weather_records WHERE is_demo = 1;
    DELETE FROM sensor_readings WHERE is_demo = 1;
    DELETE FROM incidents WHERE is_demo = 1;
    DELETE FROM agent_executions WHERE incident_id IS NULL OR incident_id LIKE 'INC-DEMO-%';
  `);
  seedDemoRecords(db);
}

function seedDemoRecords(db: DatabaseSync): void {
  const now = Date.now();
  const iso = (offsetMinutes: number) => new Date(now + offsetMinutes * 60_000).toISOString();

  // Demo Resources (clearly flagged is_demo = 1)
  const insertResource = db.prepare(`
    INSERT OR REPLACE INTO resources
      (id, resource_name, category, quantity, reserved_quantity, unit, min_threshold, storage_location, is_demo, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  insertResource.run('RES-FOOD', 'Food Packets', 'Nutrition', 500, 40, 'packets', 150, 'East Relief Logistics Depot', iso(-30));
  insertResource.run('RES-WATER', 'Drinking Water', 'Hydration', 800, 120, 'liters', 250, 'Central Emergency Dispatch Hub', iso(-25));
  insertResource.run('RES-MED', 'Medical Kits', 'Medical', 120, 20, 'kits', 80, 'Central Emergency Dispatch Hub', iso(-20));
  insertResource.run('RES-BLANKET', 'Thermal Blankets', 'Shelter', 250, 0, 'units', 100, 'East Relief Logistics Depot', iso(-15));
  insertResource.run('RES-TARP', 'Emergency Tarpaulins', 'Shelter', 95, 10, 'sheets', 60, 'East Relief Logistics Depot', iso(-10));

  // Demo Vehicles
  const insertVehicle = db.prepare(`
    INSERT OR REPLACE INTO vehicles
      (id, callsign, vehicle_type, capacity, capacity_unit, availability, latitude, longitude, location_source, assigned_incident_id, dispatch_status, delivery_status, is_demo, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  insertVehicle.run('VEH-001', 'RESQ-TRUCK-01', 'Relief Truck', 1200, 'kg', 'AVAILABLE', 17.4126, 78.4583, 'DEMO_SIMULATED', null, 'NOT_DISPATCHED', 'Standby at Central Hub', iso(-15));
  insertVehicle.run('VEH-002', 'RESQ-AMB-02', 'Ambulance', 6, 'patients', 'AVAILABLE', 17.415, 78.461, 'DEMO_SIMULATED', null, 'NOT_DISPATCHED', 'Standby at Central Hub', iso(-12));
  insertVehicle.run('VEH-003', 'RESQ-TANK-03', 'Water Tanker', 5000, 'liters', 'AVAILABLE', 17.3688, 78.5247, 'DEMO_SIMULATED', null, 'NOT_DISPATCHED', 'Standby at East Depot', iso(-10));
  insertVehicle.run('VEH-004', 'RESQ-BOAT-04', 'Rescue Vehicle', 10, 'personnel', 'IN_TRANSIT', 17.381, 78.489, 'DEMO_SIMULATED', 'INC-DEMO-001', 'EN_ROUTE', 'Deploying perimeter markers (Demo)', iso(-8));
  insertVehicle.run('VEH-005', 'RESQ-SUP-05', 'Support Vehicle', 600, 'kg', 'AVAILABLE', 17.372, 78.519, 'DEMO_SIMULATED', null, 'NOT_DISPATCHED', 'Standby at East Depot', iso(-5));

  // Demo Road Hazards
  const insertHazard = db.prepare(`
    INSERT OR REPLACE INTO road_hazards
      (id, title, hazard_type, latitude, longitude, radius_km, active, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?)
  `);
  insertHazard.run('HAZ-DEMO-01', 'Chaderghat Low-Bridge Waterlogging', 'FLOODED_ROAD', 17.3745, 78.4882, 1.1, iso(-45));
  insertHazard.run('HAZ-DEMO-02', 'Moosarambagh Causeway Closure', 'ROAD_CLOSURE', 17.3712, 78.5112, 0.9, iso(-35));

  // Demo Sensor History (6 time points for clean charts)
  const insertSensor = db.prepare(`
    INSERT OR REPLACE INTO sensor_readings
      (id, sensor_id, sensor_type, location_name, value, unit, latitude, longitude, timestamp, validation_status, sensor_status, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'VALID', 'ONLINE', 1, ?)
  `);
  const rainSeries = [8.2, 14.5, 22.0, 31.4, 38.6, 42.1];
  const waterSeries = [1.85, 2.05, 2.3, 2.65, 2.95, 3.18];
  rainSeries.forEach((val, idx) => {
    const mins = -150 + idx * 30;
    insertSensor.run(
      `SEN-DEMO-RAIN-${idx + 1}`,
      'RAIN-001',
      'RAIN_GAUGE',
      'Musi Basin / Hyderabad Central',
      val,
      'mm',
      17.385,
      78.4867,
      iso(mins),
      iso(mins)
    );
  });
  waterSeries.forEach((val, idx) => {
    const mins = -150 + idx * 30;
    insertSensor.run(
      `SEN-DEMO-WATER-${idx + 1}`,
      'STREAM-001',
      'WATER_LEVEL',
      'Musi Basin / Hyderabad Central',
      val,
      'm',
      17.382,
      78.484,
      iso(mins),
      iso(mins)
    );
  });

  // Demo Weather Records
  db.prepare(`
    INSERT OR REPLACE INTO weather_records
      (id, location, latitude, longitude, rainfall_mm, temperature_c, weather_condition, wind_kph, source, is_demo, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'DEMO_FALLBACK', 1, ?)
  `).run('WTH-DEMO-01', 'Musi Basin / Hyderabad Central', 17.385, 78.4867, 42.1, 24.5, 'Heavy Monsoon Squall (Demo)', 28.4, iso(-5));

  // Demo Baseline Incident
  const breakdown = JSON.stringify({
    severityWeight: 35,
    urgencyWeight: 22,
    verifiedImpactWeight: 18,
    timeSensitivityWeight: 10,
    totalScore: 85,
    explanation: 'High rainfall (42.1 mm) paired with stream level 3.18 m crossing warning threshold 2.8 m.',
    missingDataFlags: ['Field visual confirmation pending'],
  });
  db.prepare(`
    INSERT OR REPLACE INTO incidents
      (id, title, description, incident_type, latitude, longitude, location_name, severity, confidence, priority_score, priority_breakdown_json, status, detection_source, affected_estimate, is_demo, reported_by_contact, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
  `).run(
    'INC-DEMO-001',
    'Elevated Stream Level — Musi Low-Lying Corridor (Demo)',
    'Demo telemetry from STREAM-001 (3.18 m) and RAIN-001 (42.1 mm) indicates localized urban flooding risk along low-lying bridge approaches.',
    'FLOOD_WARNING',
    17.385,
    78.4867,
    'Musi Basin / Hyderabad Central',
    SeverityLevel.HIGH,
    0.84,
    85,
    breakdown,
    IncidentStatus.APPROVED_IN_PROGRESS,
    'DEMO_RULE_ENGINE',
    320,
    iso(-40),
    iso(-10)
  );

  // Demo Agent Executions (initial idle/completed baseline)
  const insertExec = db.prepare(`
    INSERT OR REPLACE INTO agent_executions
      (id, incident_id, agent_name, task, input_json, output_json, status, execution_time_ms, error, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
  `);
  insertExec.run(
    'EXE-DEMO-1',
    'INC-DEMO-001',
    AgentName.WEATHER,
    'Evaluate rainfall intensity for Musi Basin',
    JSON.stringify({ location: 'Musi Basin / Hyderabad Central', rainfall_mm: 42.1 }),
    JSON.stringify({
      agent: 'weather_agent',
      location: 'Musi Basin / Hyderabad Central',
      rainfall_mm: 42.1,
      weather_condition: 'Heavy Monsoon Squall (Demo)',
      risk_level: 'HIGH',
      risk_reason: 'Rainfall exceeds 25 mm/hr moderate threshold; runoff escalating.',
      timestamp: iso(-12),
      source: 'DEMO_FALLBACK',
    }),
    AgentStatus.COMPLETED,
    42,
    iso(-12)
  );
  insertExec.run(
    'EXE-DEMO-2',
    'INC-DEMO-001',
    AgentName.ROUTE,
    'Evaluate access corridors from Central Hub',
    JSON.stringify({ origin: 'Central Hub', destination: 'Musi Basin' }),
    JSON.stringify({
      agent: 'route_agent',
      origin: 'Central Emergency Dispatch Hub',
      destination: 'Musi Basin / Hyderabad Central',
      distance_km: 6.4,
      estimated_minutes: 19,
      hazards: [{ id: 'HAZ-DEMO-01', title: 'Chaderghat Low-Bridge Waterlogging' }],
      route_status: 'HAZARD_DETECTED',
    }),
    AgentStatus.COMPLETED,
    58,
    iso(-11)
  );
  insertExec.run(
    'EXE-DEMO-3',
    'INC-DEMO-001',
    AgentName.SUPPLY,
    'Match relief supplies for 320 residents',
    JSON.stringify({ incident_id: 'INC-DEMO-001', affectedEstimate: 320 }),
    JSON.stringify({
      agent: 'supply_agent',
      incident_id: 'INC-DEMO-001',
      priority: 'HIGH',
      recommendation: 'Monitor Medical Kits threshold (100 unreserved vs 120 baseline).',
    }),
    AgentStatus.COMPLETED,
    31,
    iso(-11)
  );
  insertExec.run(
    'EXE-DEMO-4',
    'INC-DEMO-001',
    AgentName.VEHICLE,
    'Assign rescue unit to perimeter watch',
    JSON.stringify({ incident_id: 'INC-DEMO-001' }),
    JSON.stringify({
      agent: 'vehicle_agent',
      vehicle_id: 'VEH-004',
      vehicle_type: 'Rescue Vehicle',
      availability: 'IN_TRANSIT',
      assigned_incident: 'INC-DEMO-001',
      route_status: 'HAZARD_DETECTED',
      delivery_status: 'EN_ROUTE',
    }),
    AgentStatus.COMPLETED,
    29,
    iso(-10)
  );
  insertExec.run(
    'EXE-DEMO-5',
    'INC-DEMO-001',
    AgentName.COORDINATOR,
    'Synthesize multi-agent emergency plan',
    JSON.stringify({ incident_id: 'INC-DEMO-001' }),
    JSON.stringify({
      summary: 'Coordinated flood warning plan approved for Musi Basin (Demo).',
      requiresHumanApproval: false,
    }),
    AgentStatus.COMPLETED,
    115,
    iso(-10)
  );

  // Demo Notification
  db.prepare(`
    INSERT OR REPLACE INTO notifications
      (id, user_id, target_role, incident_id, title, message, notification_type, is_demo, read_status, created_at)
    VALUES (?, NULL, 'ALL', ?, ?, ?, ?, 1, 0, ?)
  `).run(
    'NOTIF-DEMO-01',
    'INC-DEMO-001',
    '[DEMO] Potential Flood Warning — Musi Basin',
    'Demo water-level sensor STREAM-001 recorded 3.18 m alongside 42.1 mm rainfall. Review route hazards near Chaderghat.',
    'DISASTER_ALERT',
    iso(-10)
  );
}

export function isAdminAccountClaimed(db: DatabaseSync): boolean {
  const row = db
    .prepare('SELECT COUNT(*) as cnt FROM users WHERE role = ? AND is_demo = 0')
    .get(UserRole.ADMIN) as { cnt: number };
  return row.cnt > 0;
}
