import crypto from 'node:crypto';
import path from 'node:path';

const ephemeralAuthSecret = crypto.randomBytes(32).toString('hex');

export const config = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  authSecret: process.env.AUTH_SECRET || ephemeralAuthSecret,
  adminPasscode: process.env.ADMIN_PASSCODE || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  googleMapsApiKey: process.env.VITE_GOOGLE_MAPS_API_KEY || '',
  dbPath: process.env.LETRESQ_DB_PATH || path.resolve(process.cwd(), 'data', 'letresq.db'),
  staleSensorThresholdMs: 30 * 60 * 1000, // 30 minutes
  weatherCacheTtlMs: 10 * 60 * 1000, // 10 minutes
};

export interface LocationDetectionRule {
  locationKey: string;
  locationName: string;
  latitude: number;
  longitude: number;
  rainfallModerateMm: number;
  rainfallHighMm: number;
  rainfallCriticalMm: number;
  waterLevelWarningM: number;
  waterLevelCriticalM: number;
}

// Configurable per-location thresholds (never hardcoded as universal physical constants)
export const LOCATION_THRESHOLDS: LocationDetectionRule[] = [
  {
    locationKey: 'hyderabad-musi',
    locationName: 'Musi Basin / Hyderabad Central',
    latitude: 17.385,
    longitude: 78.4867,
    rainfallModerateMm: 25,
    rainfallHighMm: 50,
    rainfallCriticalMm: 85,
    waterLevelWarningM: 2.8,
    waterLevelCriticalM: 4.2,
  },
  {
    locationKey: 'hyderabad-hussainsagar',
    locationName: 'Hussain Sagar Overflow Channel',
    latitude: 17.4239,
    longitude: 78.4738,
    rainfallModerateMm: 20,
    rainfallHighMm: 45,
    rainfallCriticalMm: 75,
    waterLevelWarningM: 2.5,
    waterLevelCriticalM: 3.8,
  },
  {
    locationKey: 'default-monitored',
    locationName: 'General Monitored Corridor',
    latitude: 17.4065,
    longitude: 78.4772,
    rainfallModerateMm: 30,
    rainfallHighMm: 55,
    rainfallCriticalMm: 90,
    waterLevelWarningM: 3.0,
    waterLevelCriticalM: 4.5,
  },
];

export const RESCUE_BASES = [
  {
    id: 'BASE-01',
    name: 'Central Emergency Dispatch Hub',
    latitude: 17.4126,
    longitude: 78.4583,
  },
  {
    id: 'BASE-02',
    name: 'East Relief Logistics Depot',
    latitude: 17.3688,
    longitude: 78.5247,
  },
];
