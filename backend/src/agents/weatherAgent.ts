import { getDb } from '../database/db.ts';
import { findThresholdRule } from '../detection/disasterEngine.ts';
import { fetchWeatherForLocation } from '../services/weatherService.ts';
import { SeverityLevel, WeatherAgentOutput } from '../../../shared/types/index.ts';

export async function runWeatherAgent(params: {
  location: string;
  latitude: number;
  longitude: number;
  forceRefresh?: boolean;
}): Promise<WeatherAgentOutput> {
  const db = getDb();
  const rule = findThresholdRule(params.latitude, params.longitude);

  // Pull latest valid rain gauge reading in DB (within 2 hours) if available
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const rainSensor = db
    .prepare(
      `SELECT value, timestamp, is_demo, sensor_id FROM sensor_readings
       WHERE sensor_type = 'RAIN_GAUGE' AND validation_status = 'VALID' AND timestamp >= ?
       ORDER BY timestamp DESC LIMIT 1`
    )
    .get(twoHoursAgo) as
    | { value: number; timestamp: string; is_demo: number; sensor_id: string }
    | undefined;

  const weatherRecord = await fetchWeatherForLocation({
    location: params.location || rule.locationName,
    latitude: params.latitude,
    longitude: params.longitude,
    forceRefresh: params.forceRefresh,
  });

  const rainfallMm = rainSensor ? Math.max(rainSensor.value, weatherRecord.rainfallMm) : weatherRecord.rainfallMm;
  const sourceLabel = rainSensor
    ? `${rainSensor.is_demo ? 'DEMO_SENSOR' : 'SENSOR'}:${rainSensor.sensor_id} + ${weatherRecord.source}`
    : weatherRecord.source;

  let riskLevel = SeverityLevel.LOW;
  let riskReason = `Rainfall (${rainfallMm} mm) is below moderate threshold (${rule.rainfallModerateMm} mm) for ${rule.locationName}.`;

  if (rainfallMm >= rule.rainfallCriticalMm) {
    riskLevel = SeverityLevel.CRITICAL;
    riskReason = `Extreme rainfall (${rainfallMm} mm) exceeds critical threshold (${rule.rainfallCriticalMm} mm). High flash-flood potential.`;
  } else if (rainfallMm >= rule.rainfallHighMm) {
    riskLevel = SeverityLevel.HIGH;
    riskReason = `Heavy rainfall (${rainfallMm} mm) exceeds high-risk threshold (${rule.rainfallHighMm} mm). Surface runoff escalating.`;
  } else if (rainfallMm >= rule.rainfallModerateMm) {
    riskLevel = SeverityLevel.MODERATE;
    riskReason = `Moderate rainfall (${rainfallMm} mm) exceeds watch threshold (${rule.rainfallModerateMm} mm). Continue gauge monitoring.`;
  }

  return {
    agent: 'weather_agent',
    location: params.location || rule.locationName,
    rainfall_mm: Number(rainfallMm.toFixed(1)),
    weather_condition: weatherRecord.weatherCondition,
    risk_level: riskLevel,
    risk_reason: riskReason,
    timestamp: new Date().toISOString(),
    source: sourceLabel,
  };
}
