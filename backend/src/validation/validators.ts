import { SeverityLevel } from '../../../shared/types/index.ts';

export function sanitizeText(value: unknown, maxLength = 500): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[<>]/g, '').trim().slice(0, maxLength);
}

export function isValidEmail(email: unknown): email is string {
  if (typeof email !== 'string') return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && email.length <= 160;
}

export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export interface SensorIngestPayload {
  sensor_id: string;
  sensor_type: 'RAIN_GAUGE' | 'WATER_LEVEL' | 'WEATHER_STATION';
  location_name?: string;
  value: number;
  unit: string;
  latitude: number;
  longitude: number;
  timestamp: string;
  is_demo?: boolean;
  sensor_status?: 'ONLINE' | 'MANUAL';
}

export function validateSensorPayload(body: unknown): {
  ok: boolean;
  error?: string;
  data?: SensorIngestPayload;
} {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const b = body as Record<string, unknown>;
  const sensor_id = sanitizeText(b.sensor_id, 64);
  if (!sensor_id || !/^[A-Za-z0-9_-]{2,64}$/.test(sensor_id)) {
    return { ok: false, error: 'sensor_id must be 2–64 alphanumeric/dash/underscore characters.' };
  }

  const sensor_type = b.sensor_type;
  if (
    sensor_type !== 'RAIN_GAUGE' &&
    sensor_type !== 'WATER_LEVEL' &&
    sensor_type !== 'WEATHER_STATION'
  ) {
    return { ok: false, error: 'sensor_type must be RAIN_GAUGE, WATER_LEVEL, or WEATHER_STATION.' };
  }

  const value = Number(b.value);
  if (!Number.isFinite(value)) {
    return { ok: false, error: 'value must be a finite number.' };
  }

  const unit = sanitizeText(b.unit, 16);
  if (!unit) {
    return { ok: false, error: 'unit is required (e.g., mm, m, cm).' };
  }

  const latitude = Number(b.latitude);
  const longitude = Number(b.longitude);
  if (!isValidLatLng(latitude, longitude)) {
    return { ok: false, error: 'latitude and longitude must be valid geographic coordinates.' };
  }

  const timestamp = typeof b.timestamp === 'string' ? b.timestamp : new Date().toISOString();
  if (Number.isNaN(Date.parse(timestamp))) {
    return { ok: false, error: 'timestamp must be a valid ISO-8601 date string.' };
  }

  return {
    ok: true,
    data: {
      sensor_id,
      sensor_type,
      location_name: sanitizeText(b.location_name || 'Monitored Sector', 120),
      value,
      unit,
      latitude,
      longitude,
      timestamp: new Date(timestamp).toISOString(),
      is_demo: Boolean(b.is_demo),
      sensor_status: b.sensor_status === 'MANUAL' ? 'MANUAL' : 'ONLINE',
    },
  };
}

export function validateIncidentInput(body: unknown): {
  ok: boolean;
  error?: string;
  data?: {
    title: string;
    description: string;
    incident_type: string;
    latitude: number;
    longitude: number;
    location_name: string;
    severity?: SeverityLevel;
    affected_estimate?: number | null;
    contact_info?: string | null;
    is_demo?: boolean;
  };
} {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const b = body as Record<string, unknown>;
  const title = sanitizeText(b.title, 140);
  const description = sanitizeText(b.description, 1500);
  const incident_type = sanitizeText(b.incident_type || 'FLOOD_REPORT', 64).toUpperCase();
  const location_name = sanitizeText(b.location_name || 'Reported Area', 120);
  const latitude = Number(b.latitude);
  const longitude = Number(b.longitude);

  if (title.length < 4) {
    return { ok: false, error: 'title must be at least 4 characters.' };
  }
  if (description.length < 8) {
    return { ok: false, error: 'description must be at least 8 characters.' };
  }
  if (!isValidLatLng(latitude, longitude)) {
    return { ok: false, error: 'Valid latitude and longitude are required.' };
  }

  let severity: SeverityLevel | undefined;
  if (b.severity && Object.values(SeverityLevel).includes(b.severity as SeverityLevel)) {
    severity = b.severity as SeverityLevel;
  }

  let affected_estimate: number | null = null;
  if (b.affected_estimate !== undefined && b.affected_estimate !== null && b.affected_estimate !== '') {
    const num = Number(b.affected_estimate);
    if (!Number.isFinite(num) || num < 0 || num > 5_000_000) {
      return { ok: false, error: 'affected_estimate must be between 0 and 5,000,000.' };
    }
    affected_estimate = Math.round(num);
  }

  const contact_info = b.contact_info ? sanitizeText(b.contact_info, 120) : null;

  return {
    ok: true,
    data: {
      title,
      description,
      incident_type,
      latitude,
      longitude,
      location_name,
      severity,
      affected_estimate,
      contact_info,
      is_demo: Boolean(b.is_demo),
    },
  };
}
