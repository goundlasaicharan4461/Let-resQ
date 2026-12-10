import crypto from 'node:crypto';
import { config } from '../config/env.ts';
import { getDb } from '../database/db.ts';
import { WeatherRecord } from '../../../shared/types/index.ts';

interface WeatherCacheEntry {
  record: WeatherRecord;
  expiresAt: number;
}

const weatherCache = new Map<string, WeatherCacheEntry>();

function mapWmoWeatherCode(code: number): string {
  if (code === 0) return 'Clear Sky';
  if (code <= 3) return 'Partly Cloudy';
  if (code <= 48) return 'Fog / Low Visibility';
  if (code <= 57) return 'Drizzle';
  if (code <= 65) return 'Moderate to Heavy Rain';
  if (code <= 82) return 'Rain Showers / Squalls';
  if (code >= 95) return 'Thunderstorm Warning';
  return 'Overcast Conditions';
}

export async function fetchWeatherForLocation(params: {
  location: string;
  latitude: number;
  longitude: number;
  forceRefresh?: boolean;
}): Promise<WeatherRecord> {
  const cacheKey = `${params.latitude.toFixed(2)},${params.longitude.toFixed(2)}`;
  const cached = weatherCache.get(cacheKey);
  if (!params.forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.record;
  }

  const db = getDb();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
      String(params.latitude)
    )}&longitude=${encodeURIComponent(
      String(params.longitude)
    )}&current=temperature_2m,precipitation,rain,weather_code,wind_speed_10m`;

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (res.ok) {
      const json = (await res.json()) as {
        current?: {
          temperature_2m?: number;
          precipitation?: number;
          rain?: number;
          weather_code?: number;
          wind_speed_10m?: number;
        };
      };
      if (json.current) {
        const rainfallMm = Number(json.current.rain ?? json.current.precipitation ?? 0);
        const temperatureC = Number(json.current.temperature_2m ?? 26);
        const windKph = Number(json.current.wind_speed_10m ?? 12);
        const weatherCondition = mapWmoWeatherCode(Number(json.current.weather_code ?? 0));
        const record: WeatherRecord = {
          id: `WTH-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          location: params.location,
          latitude: params.latitude,
          longitude: params.longitude,
          rainfallMm,
          temperatureC,
          weatherCondition,
          windKph,
          source: 'LIVE_OPEN_METEO',
          isDemo: false,
          timestamp: new Date().toISOString(),
        };
        persistWeatherRecord(db, record);
        weatherCache.set(cacheKey, {
          record,
          expiresAt: Date.now() + config.weatherCacheTtlMs,
        });
        return record;
      }
    }
  } catch {
    // Network restricted or upstream unavailable — fall through to latest stored or demo fallback
  }

  // Fallback to latest database weather record or clearly labeled demo fallback
  const latest = db
    .prepare('SELECT * FROM weather_records ORDER BY timestamp DESC LIMIT 1')
    .get() as
    | {
        id: string;
        location: string;
        latitude: number;
        longitude: number;
        rainfall_mm: number;
        temperature_c: number;
        weather_condition: string;
        wind_kph: number;
        source: WeatherRecord['source'];
        is_demo: number;
        timestamp: string;
      }
    | undefined;

  if (latest) {
    const fallback: WeatherRecord = {
      id: latest.id,
      location: latest.location,
      latitude: latest.latitude,
      longitude: latest.longitude,
      rainfallMm: latest.rainfall_mm,
      temperatureC: latest.temperature_c,
      weatherCondition: latest.weather_condition,
      windKph: latest.wind_kph,
      source: latest.source,
      isDemo: latest.is_demo === 1,
      timestamp: latest.timestamp,
    };
    weatherCache.set(cacheKey, {
      record: fallback,
      expiresAt: Date.now() + 60_000,
    });
    return fallback;
  }

  return {
    id: 'WTH-FALLBACK',
    location: params.location,
    latitude: params.latitude,
    longitude: params.longitude,
    rainfallMm: 0,
    temperatureC: 27,
    weatherCondition: 'Demo Baseline (Live Feed Unavailable)',
    windKph: 10,
    source: 'DEMO_FALLBACK',
    isDemo: true,
    timestamp: new Date().toISOString(),
  };
}

export function persistWeatherRecord(db: ReturnType<typeof getDb>, record: WeatherRecord): void {
  db.prepare(`
    INSERT INTO weather_records
      (id, location, latitude, longitude, rainfall_mm, temperature_c, weather_condition, wind_kph, source, is_demo, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    record.id,
    record.location,
    record.latitude,
    record.longitude,
    record.rainfallMm,
    record.temperatureC,
    record.weatherCondition,
    record.windKph,
    record.source,
    record.isDemo ? 1 : 0,
    record.timestamp
  );
}

export function listWeatherRecords(limit = 20): WeatherRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM weather_records ORDER BY timestamp DESC LIMIT ?')
    .all(Math.min(Math.max(limit, 1), 100)) as Array<{
    id: string;
    location: string;
    latitude: number;
    longitude: number;
    rainfall_mm: number;
    temperature_c: number;
    weather_condition: string;
    wind_kph: number;
    source: WeatherRecord['source'];
    is_demo: number;
    timestamp: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    location: r.location,
    latitude: r.latitude,
    longitude: r.longitude,
    rainfallMm: r.rainfall_mm,
    temperatureC: r.temperature_c,
    weatherCondition: r.weather_condition,
    windKph: r.wind_kph,
    source: r.source,
    isDemo: r.is_demo === 1,
    timestamp: r.timestamp,
  }));
}
