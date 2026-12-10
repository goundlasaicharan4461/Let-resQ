import crypto from 'node:crypto';
import {
  config,
  LOCATION_THRESHOLDS,
  LocationDetectionRule,
} from '../config/env.ts';
import { getDb } from '../database/db.ts';
import {
  Incident,
  IncidentStatus,
  PriorityBreakdown,
  SensorReading,
  SensorStatus,
  SeverityLevel,
  ValidationStatus,
} from '../../../shared/types/index.ts';
import type { SensorIngestPayload } from '../validation/validators.ts';
import { createNotification, broadcastEvent } from '../services/notificationService.ts';

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function findThresholdRule(lat: number, lng: number): LocationDetectionRule {
  let best = LOCATION_THRESHOLDS[LOCATION_THRESHOLDS.length - 1];
  let minDistance = Number.POSITIVE_INFINITY;
  for (const rule of LOCATION_THRESHOLDS) {
    const dist = haversineKm(lat, lng, rule.latitude, rule.longitude);
    if (dist < minDistance) {
      minDistance = dist;
      best = rule;
    }
  }
  return best;
}

export function normalizeSensorMeasurement(
  sensorType: SensorIngestPayload['sensor_type'],
  value: number,
  unit: string
): { normalizedValue: number; normalizedUnit: string; unitValid: boolean } {
  const u = unit.toLowerCase();
  if (sensorType === 'RAIN_GAUGE') {
    if (u === 'mm' || u === 'mm/hr') return { normalizedValue: value, normalizedUnit: 'mm', unitValid: true };
    if (u === 'cm') return { normalizedValue: Number((value * 10).toFixed(2)), normalizedUnit: 'mm', unitValid: true };
    if (u === 'in' || u === 'inch' || u === 'inches') {
      return { normalizedValue: Number((value * 25.4).toFixed(2)), normalizedUnit: 'mm', unitValid: true };
    }
    return { normalizedValue: value, normalizedUnit: unit, unitValid: false };
  }
  if (sensorType === 'WATER_LEVEL') {
    if (u === 'm' || u === 'meter' || u === 'meters') return { normalizedValue: value, normalizedUnit: 'm', unitValid: true };
    if (u === 'cm') return { normalizedValue: Number((value / 100).toFixed(3)), normalizedUnit: 'm', unitValid: true };
    if (u === 'ft' || u === 'feet') return { normalizedValue: Number((value * 0.3048).toFixed(3)), normalizedUnit: 'm', unitValid: true };
    return { normalizedValue: value, normalizedUnit: unit, unitValid: false };
  }
  return { normalizedValue: value, normalizedUnit: unit, unitValid: true };
}

export function calculatePriorityScore(params: {
  severity: SeverityLevel;
  confidence: number;
  affectedEstimate?: number | null;
  hasConfirmedHazards?: boolean;
  minutesSinceReport?: number;
  missingFields?: string[];
}): PriorityBreakdown {
  const severityWeights: Record<SeverityLevel, number> = {
    [SeverityLevel.LOW]: 15,
    [SeverityLevel.MODERATE]: 25,
    [SeverityLevel.HIGH]: 35,
    [SeverityLevel.CRITICAL]: 45,
  };
  const severityWeight = severityWeights[params.severity];
  const urgencyWeight = params.hasConfirmedHazards
    ? 25
    : params.severity === SeverityLevel.CRITICAL
      ? 25
      : params.severity === SeverityLevel.HIGH
        ? 20
        : 12;

  const missingDataFlags = [...(params.missingFields ?? [])];
  let verifiedImpactWeight = 10; // Baseline uncertainty floor — never assume 0 risk when unknown
  if (typeof params.affectedEstimate === 'number' && params.affectedEstimate > 0) {
    verifiedImpactWeight = Math.min(20, Math.max(8, Math.round(Math.log10(params.affectedEstimate + 1) * 7)));
  } else {
    missingDataFlags.push('Affected population count unverified (conservative baseline applied)');
  }

  const mins = params.minutesSinceReport ?? 0;
  const timeSensitivityWeight = mins < 30 ? 10 : mins < 120 ? 7 : 5;
  const totalScore = Math.min(100, severityWeight + urgencyWeight + verifiedImpactWeight + timeSensitivityWeight);

  return {
    severityWeight,
    urgencyWeight,
    verifiedImpactWeight,
    timeSensitivityWeight,
    totalScore,
    explanation: `Decision-support score (${totalScore}/100): Severity(${severityWeight}) + Urgency(${urgencyWeight}) + Impact(${verifiedImpactWeight}) + Time(${timeSensitivityWeight}) at ${(params.confidence * 100).toFixed(0)}% confidence.`,
    missingDataFlags,
  };
}

export interface IngestResult {
  reading: SensorReading;
  detectionTriggered: boolean;
  reason: string;
  generatedIncident?: Incident;
}

export function ingestAndEvaluateSensor(payload: SensorIngestPayload): IngestResult {
  const db = getDb();
  const { normalizedValue, normalizedUnit, unitValid } = normalizeSensorMeasurement(
    payload.sensor_type,
    payload.value,
    payload.unit
  );

  let validationStatus = ValidationStatus.VALID;
  let sensorStatus: SensorStatus = payload.sensor_status === 'MANUAL' ? SensorStatus.MANUAL : SensorStatus.ONLINE;

  const ageMs = Date.now() - Date.parse(payload.timestamp);
  if (!unitValid) {
    validationStatus = ValidationStatus.INVALID_FORMAT;
    sensorStatus = SensorStatus.INVALID;
  } else if (
    (payload.sensor_type === 'RAIN_GAUGE' && (normalizedValue < 0 || normalizedValue > 500)) ||
    (payload.sensor_type === 'WATER_LEVEL' && (normalizedValue < 0 || normalizedValue > 40))
  ) {
    validationStatus = ValidationStatus.OUT_OF_RANGE;
    sensorStatus = SensorStatus.INVALID;
  } else if (ageMs > config.staleSensorThresholdMs) {
    validationStatus = ValidationStatus.STALE_TIMESTAMP;
    sensorStatus = SensorStatus.STALE;
  } else {
    const dup = db
      .prepare('SELECT id FROM sensor_readings WHERE sensor_id = ? AND timestamp = ? AND value = ? LIMIT 1')
      .get(payload.sensor_id, payload.timestamp, normalizedValue) as { id: string } | undefined;
    if (dup) {
      validationStatus = ValidationStatus.DUPLICATE;
    }
  }

  const id = `SEN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const createdAt = new Date().toISOString();
  const rule = findThresholdRule(payload.latitude, payload.longitude);
  const locationName = payload.location_name || rule.locationName;

  db.prepare(`
    INSERT INTO sensor_readings
      (id, sensor_id, sensor_type, location_name, value, unit, latitude, longitude, timestamp, validation_status, sensor_status, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    payload.sensor_id,
    payload.sensor_type,
    locationName,
    normalizedValue,
    normalizedUnit,
    payload.latitude,
    payload.longitude,
    payload.timestamp,
    validationStatus,
    sensorStatus,
    payload.is_demo ? 1 : 0,
    createdAt
  );

  const reading: SensorReading = {
    id,
    sensorId: payload.sensor_id,
    sensorType: payload.sensor_type,
    locationName,
    value: normalizedValue,
    unit: normalizedUnit,
    latitude: payload.latitude,
    longitude: payload.longitude,
    timestamp: payload.timestamp,
    validationStatus,
    sensorStatus,
    isDemo: Boolean(payload.is_demo),
    createdAt,
  };

  broadcastEvent('sensor_reading', reading);

  if (validationStatus !== ValidationStatus.VALID) {
    return {
      reading,
      detectionTriggered: false,
      reason: `Reading rejected from automated detection (${validationStatus}).`,
    };
  }

  // Deterministic Rule-Based Disaster Detection
  let severity: SeverityLevel | null = null;
  let incidentType = 'ENVIRONMENTAL_ALERT';
  const reasons: string[] = [];
  let confidence = 0.72;

  if (payload.sensor_type === 'WATER_LEVEL') {
    if (normalizedValue >= rule.waterLevelCriticalM) {
      severity = SeverityLevel.CRITICAL;
      incidentType = 'FLASH_FLOOD_CRITICAL';
      reasons.push(
        `Water level ${normalizedValue} ${normalizedUnit} crossed critical threshold (${rule.waterLevelCriticalM} m) at ${rule.locationName}.`
      );
      confidence = 0.85;
    } else if (normalizedValue >= rule.waterLevelWarningM) {
      severity = SeverityLevel.HIGH;
      incidentType = 'FLOOD_WARNING';
      reasons.push(
        `Water level ${normalizedValue} ${normalizedUnit} crossed warning threshold (${rule.waterLevelWarningM} m).`
      );
      confidence = 0.78;
    }
  } else if (payload.sensor_type === 'RAIN_GAUGE') {
    if (normalizedValue >= rule.rainfallCriticalMm) {
      severity = SeverityLevel.CRITICAL;
      incidentType = 'EXTREME_RAINFALL';
      reasons.push(`Rainfall ${normalizedValue} mm crossed critical threshold (${rule.rainfallCriticalMm} mm).`);
      confidence = 0.84;
    } else if (normalizedValue >= rule.rainfallHighMm) {
      severity = SeverityLevel.HIGH;
      incidentType = 'HEAVY_RAINFALL_WARNING';
      reasons.push(`Heavy rainfall ${normalizedValue} mm crossed high threshold (${rule.rainfallHighMm} mm).`);
      confidence = 0.76;
    } else if (normalizedValue >= rule.rainfallModerateMm) {
      severity = SeverityLevel.MODERATE;
      incidentType = 'WEATHER_WATCH';
      reasons.push(`Moderate rainfall ${normalizedValue} mm detected; monitoring drainage.`);
      confidence = 0.68;
    }
  }

  if (!severity) {
    return {
      reading,
      detectionTriggered: false,
      reason: `Reading (${normalizedValue} ${normalizedUnit}) is within normal configured thresholds for ${rule.locationName}.`,
    };
  }

  // Multi-source correlation check within last 2 hours
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const corroboratingType = payload.sensor_type === 'WATER_LEVEL' ? 'RAIN_GAUGE' : 'WATER_LEVEL';
  const secondary = db
    .prepare(
      `SELECT value, unit FROM sensor_readings
       WHERE sensor_type = ? AND validation_status = 'VALID' AND timestamp >= ?
       ORDER BY timestamp DESC LIMIT 1`
    )
    .get(corroboratingType, twoHoursAgo) as { value: number; unit: string } | undefined;

  if (secondary) {
    const correlated =
      (corroboratingType === 'RAIN_GAUGE' && secondary.value >= rule.rainfallModerateMm) ||
      (corroboratingType === 'WATER_LEVEL' && secondary.value >= rule.waterLevelWarningM);
    if (correlated) {
      confidence = Math.min(0.95, Number((confidence + 0.12).toFixed(2)));
      reasons.push(
        `Corroborated by recent ${corroboratingType} reading (${secondary.value} ${secondary.unit}).`
      );
      if (severity === SeverityLevel.HIGH) {
        severity = SeverityLevel.CRITICAL;
      }
    }
  }

  const incident = createIncidentRecord({
    title: `${payload.is_demo ? '[DEMO] ' : ''}${incidentType.replace(/_/g, ' ')} — ${locationName}`,
    description: reasons.join(' '),
    incidentType,
    latitude: payload.latitude,
    longitude: payload.longitude,
    locationName,
    severity,
    confidence,
    status: confidence >= 0.8 ? IncidentStatus.DETECTED : IncidentStatus.PENDING_VERIFICATION,
    detectionSource: `RULE_ENGINE:${payload.sensor_id}`,
    isDemo: Boolean(payload.is_demo),
    missingFields: ['Field responder visual confirmation pending'],
  });

  createNotification({
    targetRole: 'ALL',
    incidentId: incident.id,
    title: `Potential ${severity} Alert: ${locationName}`,
    message: reasons.join(' '),
    notificationType: 'DISASTER_ALERT',
    isDemo: Boolean(payload.is_demo),
  });

  return {
    reading,
    detectionTriggered: true,
    reason: reasons.join(' '),
    generatedIncident: incident,
  };
}

export function createIncidentRecord(params: {
  title: string;
  description: string;
  incidentType: string;
  latitude: number;
  longitude: number;
  locationName: string;
  severity: SeverityLevel;
  confidence: number;
  status: IncidentStatus;
  detectionSource: string;
  affectedEstimate?: number | null;
  isDemo?: boolean;
  reportedByContact?: string | null;
  missingFields?: string[];
}): Incident {
  const db = getDb();
  const now = new Date().toISOString();
  const id = params.isDemo
    ? `INC-DEMO-${crypto.randomUUID().slice(0, 5).toUpperCase()}`
    : `INC-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

  const breakdown = calculatePriorityScore({
    severity: params.severity,
    confidence: params.confidence,
    affectedEstimate: params.affectedEstimate,
    hasConfirmedHazards: params.severity === SeverityLevel.CRITICAL,
    minutesSinceReport: 0,
    missingFields: params.missingFields,
  });

  db.prepare(`
    INSERT INTO incidents
      (id, title, description, incident_type, latitude, longitude, location_name, severity, confidence, priority_score, priority_breakdown_json, status, detection_source, affected_estimate, is_demo, reported_by_contact, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.title,
    params.description,
    params.incidentType,
    params.latitude,
    params.longitude,
    params.locationName,
    params.severity,
    params.confidence,
    breakdown.totalScore,
    JSON.stringify(breakdown),
    params.status,
    params.detectionSource,
    params.affectedEstimate ?? null,
    params.isDemo ? 1 : 0,
    params.reportedByContact ?? null,
    now,
    now
  );

  const incident: Incident = {
    id,
    title: params.title,
    description: params.description,
    incidentType: params.incidentType,
    latitude: params.latitude,
    longitude: params.longitude,
    locationName: params.locationName,
    severity: params.severity,
    confidence: params.confidence,
    priorityScore: breakdown.totalScore,
    priorityBreakdown: breakdown,
    status: params.status,
    detectionSource: params.detectionSource,
    affectedEstimate: params.affectedEstimate ?? null,
    isDemo: Boolean(params.isDemo),
    reportedByContact: params.reportedByContact ?? null,
    createdAt: now,
    updatedAt: now,
  };

  broadcastEvent('incident', incident);
  return incident;
}

export function rowToIncident(r: Record<string, unknown>, includeContact = false): Incident {
  return {
    id: String(r.id),
    title: String(r.title),
    description: String(r.description),
    incidentType: String(r.incident_type),
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    locationName: String(r.location_name),
    severity: r.severity as SeverityLevel,
    confidence: Number(r.confidence),
    priorityScore: Number(r.priority_score),
    priorityBreakdown: JSON.parse(String(r.priority_breakdown_json || '{}')) as PriorityBreakdown,
    status: r.status as IncidentStatus,
    detectionSource: String(r.detection_source),
    affectedEstimate: r.affected_estimate !== null && r.affected_estimate !== undefined ? Number(r.affected_estimate) : null,
    isDemo: Number(r.is_demo) === 1,
    reportedByContact: includeContact ? (r.reported_by_contact ? String(r.reported_by_contact) : null) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}
