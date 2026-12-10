export enum UserRole {
  PUBLIC_USER = 'PUBLIC_USER',
  RESPONDER = 'RESPONDER',
  LOGISTICS_MANAGER = 'LOGISTICS_MANAGER',
  ADMIN = 'ADMIN',
}

export enum SeverityLevel {
  LOW = 'LOW',
  MODERATE = 'MODERATE',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL',
}

export enum IncidentStatus {
  DETECTED = 'DETECTED',
  PENDING_VERIFICATION = 'PENDING_VERIFICATION',
  AWAITING_APPROVAL = 'AWAITING_APPROVAL',
  APPROVED_IN_PROGRESS = 'APPROVED_IN_PROGRESS',
  RESOLVED = 'RESOLVED',
  DISMISSED = 'DISMISSED',
}

export enum AgentName {
  WEATHER = 'weather_agent',
  ROUTE = 'route_agent',
  SUPPLY = 'supply_agent',
  VEHICLE = 'vehicle_agent',
  COORDINATOR = 'coordinator_agent',
}

export enum AgentStatus {
  IDLE = 'IDLE',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  NEEDS_APPROVAL = 'NEEDS_APPROVAL',
  ERROR = 'ERROR',
}

export enum RouteVerificationStatus {
  PENDING_VERIFICATION = 'PENDING_VERIFICATION',
  HAZARD_DETECTED = 'HAZARD_DETECTED',
  VERIFIED_CLEAR = 'VERIFIED_CLEAR',
  INCOMPLETE_DATA = 'INCOMPLETE_DATA',
}

export enum ApprovalStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export enum SensorStatus {
  ONLINE = 'ONLINE',
  OFFLINE = 'OFFLINE',
  INVALID = 'INVALID',
  STALE = 'STALE',
  MANUAL = 'MANUAL',
}

export enum ValidationStatus {
  VALID = 'VALID',
  INVALID_FORMAT = 'INVALID_FORMAT',
  OUT_OF_RANGE = 'OUT_OF_RANGE',
  STALE_TIMESTAMP = 'STALE_TIMESTAMP',
  DUPLICATE = 'DUPLICATE',
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isDemo?: boolean;
  createdAt: string;
}

export interface PriorityBreakdown {
  severityWeight: number;
  urgencyWeight: number;
  verifiedImpactWeight: number;
  timeSensitivityWeight: number;
  totalScore: number;
  explanation: string;
  missingDataFlags: string[];
}

export interface Incident {
  id: string;
  title: string;
  description: string;
  incidentType: string;
  latitude: number;
  longitude: number;
  locationName: string;
  severity: SeverityLevel;
  confidence: number;
  priorityScore: number;
  priorityBreakdown: PriorityBreakdown;
  status: IncidentStatus;
  detectionSource: string;
  affectedEstimate?: number | null;
  isDemo: boolean;
  reportedByContact?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SensorReading {
  id: string;
  sensorId: string;
  sensorType: 'RAIN_GAUGE' | 'WATER_LEVEL' | 'WEATHER_STATION';
  locationName: string;
  value: number;
  unit: string;
  latitude: number;
  longitude: number;
  timestamp: string;
  validationStatus: ValidationStatus;
  sensorStatus: SensorStatus;
  isDemo: boolean;
  createdAt: string;
}

export interface WeatherRecord {
  id: string;
  location: string;
  latitude: number;
  longitude: number;
  rainfallMm: number;
  temperatureC: number;
  weatherCondition: string;
  windKph: number;
  source: 'LIVE_OPEN_METEO' | 'SENSOR_AGGREGATE' | 'DEMO_FALLBACK' | 'MANUAL';
  isDemo: boolean;
  timestamp: string;
}

export interface ResourceItem {
  id: string;
  resourceName: string;
  category: string;
  quantity: number;
  reservedQuantity: number;
  unit: string;
  minThreshold: number;
  storageLocation: string;
  isDemo: boolean;
  updatedAt: string;
}

export interface VehicleItem {
  id: string;
  callsign: string;
  vehicleType: 'Ambulance' | 'Rescue Vehicle' | 'Relief Truck' | 'Water Tanker' | 'Support Vehicle';
  capacity: number;
  capacityUnit: string;
  availability: 'AVAILABLE' | 'ASSIGNED' | 'IN_TRANSIT' | 'MAINTENANCE';
  latitude: number;
  longitude: number;
  locationSource: 'DEMO_SIMULATED' | 'MANUAL_UPDATE' | 'UNAVAILABLE';
  assignedIncidentId: string | null;
  dispatchStatus: 'NOT_DISPATCHED' | 'AWAITING_APPROVAL' | 'DISPATCHED' | 'EN_ROUTE' | 'DELIVERED';
  deliveryStatus: string;
  isDemo: boolean;
  updatedAt: string;
}

export interface RoadHazard {
  id: string;
  title: string;
  hazardType: 'FLOODED_ROAD' | 'ROAD_CLOSURE' | 'LANDSLIDE' | 'BRIDGE_DAMAGE';
  latitude: number;
  longitude: number;
  radiusKm: number;
  active: boolean;
  isDemo: boolean;
  createdAt: string;
}

export interface WeatherAgentOutput {
  agent: 'weather_agent';
  location: string;
  rainfall_mm: number;
  weather_condition: string;
  risk_level: SeverityLevel;
  risk_reason: string;
  timestamp: string;
  source: string;
}

export interface RouteAgentOutput {
  agent: 'route_agent';
  origin: string;
  destination: string;
  originCoords: { lat: number; lng: number };
  destinationCoords: { lat: number; lng: number };
  recommended_route: Array<{ step: string; lat: number; lng: number }>;
  distance_km: number;
  estimated_minutes: number;
  hazards: Array<{ id: string; title: string; hazardType: string; distanceToPathKm: number }>;
  route_status: RouteVerificationStatus;
  safety_note: string;
}

export interface SupplyRequirement {
  resourceId: string;
  resource: string;
  required_quantity: number;
  available_quantity: number;
  shortage: number;
  unit: string;
}

export interface SupplyAgentOutput {
  agent: 'supply_agent';
  incident_id: string;
  required_resources: SupplyRequirement[];
  recommendation: string;
  priority: SeverityLevel;
}

export interface VehicleAgentOutput {
  agent: 'vehicle_agent';
  vehicle_id: string;
  callsign: string;
  vehicle_type: string;
  availability: string;
  assigned_incident: string;
  route_status: string;
  delivery_status: string;
  candidate_vehicles: Array<{
    id: string;
    callsign: string;
    vehicleType: string;
    capacity: number;
    availability: string;
  }>;
  recommendation: string;
}

export interface ResponsePlan {
  incidentId: string;
  affectedLocation: string;
  severity: SeverityLevel;
  confidence: number;
  priorityScore: number;
  weatherSummary: WeatherAgentOutput;
  routeAssessment: RouteAgentOutput;
  supplyAssessment: SupplyAgentOutput;
  vehicleAssessment: VehicleAgentOutput;
  recommendedActions: string[];
  unresolvedInformation: string[];
  humanSummary: string;
  requiresHumanApproval: boolean;
  generatedAt: string;
  aiEnhanced: boolean;
}

export interface AgentExecutionRecord {
  id: string;
  incidentId: string | null;
  agentName: AgentName;
  task: string;
  inputJson: unknown;
  outputJson: unknown;
  status: AgentStatus;
  executionTimeMs: number;
  error: string | null;
  createdAt: string;
}

export interface ApprovalRecord {
  id: string;
  incidentId: string;
  proposedAction: string;
  plan: ResponsePlan;
  requestedBy: string;
  reviewedBy: string | null;
  approvalStatus: ApprovalStatus;
  reviewReason: string | null;
  isDemo: boolean;
  createdAt: string;
  reviewedAt: string | null;
}

export interface NotificationItem {
  id: string;
  userId: string | null;
  targetRole: string | null;
  incidentId: string | null;
  title: string;
  message: string;
  notificationType:
    | 'DISASTER_ALERT'
    | 'INCIDENT_REPORT'
    | 'WEATHER_WARNING'
    | 'SUPPLY_SHORTAGE'
    | 'ROUTE_HAZARD'
    | 'VEHICLE_UPDATE'
    | 'APPROVAL_REQUEST'
    | 'RESOLUTION';
  isDemo: boolean;
  readStatus: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  userId: string | null;
  userEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  timestamp: string;
  details: Record<string, unknown>;
}
