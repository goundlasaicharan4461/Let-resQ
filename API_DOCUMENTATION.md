# Let-resQ API Documentation

All API routes are mounted under `/api`. Authenticated endpoints expect `Authorization: Bearer <token>`.

## Health & Authentication

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns service health and capability flags (`geminiConfigured`, `googleMapsConfigured`, `databaseConnected`). |
| `GET` | `/api/auth/status` | Public | Returns `{ adminClaimed, envPasscodeActive, demoRolesAvailable }`. |
| `POST` | `/api/auth/setup-admin` | Public (First-run) | Claims the initial Admin account if unclaimed and `ADMIN_PASSCODE` is unset. |
| `POST` | `/api/auth/register` | Public | Registers a new citizen account (`PUBLIC_USER` role enforced). |
| `POST` | `/api/auth/login` | Public | Authenticates email/password or `ADMIN_PASSCODE`. |
| `POST` | `/api/auth/demo-login` | Public | Starts a clearly flagged `[DEMO]` role session (`PUBLIC_USER`, `RESPONDER`, `LOGISTICS_MANAGER`, `ADMIN`). |
| `GET` | `/api/auth/me` | Authenticated | Returns the current `UserProfile`. |

## Operational Telemetry & Incidents

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/dashboard/summary` | Authenticated | Operational KPIs, rescue bases, and configured location thresholds. |
| `GET` | `/api/sensors` | Authenticated | Lists recent sensor telemetry with `validationStatus` and `sensorStatus`. |
| `POST` | `/api/sensors/ingest` | Responder / Logistics / Admin | Ingests telemetry, runs normalization/validation/thresholds, and triggers detection alerts. |
| `POST` | `/api/sensors/manual` | Authenticated | Submits a manual field reading (`MANUAL` status) into detection evaluation. |
| `GET` | `/api/weather` | Authenticated | Fetches Open-Meteo weather (10-min cache + DB fallback) for coordinates. |
| `POST` | `/api/weather/refresh` | Authenticated | Forces a fresh meteorological fetch. |
| `GET` | `/api/disasters/rules` | Authenticated | Lists configurable per-location detection thresholds. |
| `GET` | `/api/incidents` | Authenticated | Lists incidents ordered by priority score (`reportedByContact` redacted for `PUBLIC_USER`). |
| `GET` | `/api/incidents/:id` | Authenticated | Incident detail view (`reportedByContact` redacted for `PUBLIC_USER`). |
| `POST` | `/api/incidents` | Authenticated | Submits citizen/responder report; optionally runs Coordinator orchestration. |
| `PATCH` | `/api/incidents/:id/status` | Responder / Logistics / Admin | Updates incident lifecycle status; setting `RESOLVED` releases assigned vehicles back to `AVAILABLE`. |

## Multi-Agent Coordination, Approvals & Logistics

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/agents` | Authenticated | Returns latest statuses for all 5 AI agents plus recent execution logs. |
| `POST` | `/api/agents/weather` | Authenticated | Runs `weather_agent` for a target location. |
| `POST` | `/api/agents/route` | Authenticated | Runs `route_agent` hazard intersection & detour calculation. |
| `POST` | `/api/agents/supply` | Authenticated | Runs `supply_agent` demand vs inventory shortage calculation. |
| `POST` | `/api/agents/vehicle` | Authenticated | Runs `vehicle_agent` standby unit matching. |
| `POST` | `/api/agents/coordinator` | Responder / Logistics / Admin | Executes full 5-agent workflow and creates a `PENDING` human approval gate. |
| `GET` | `/api/approvals` | Responder / Logistics / Admin | Lists approval queue items and full structured coordinator plans. |
| `POST` | `/api/approvals/:id/review` | **Admin only** | Approves or rejects a plan; `APPROVED` allocates stock & dispatches the matched vehicle atomically. |
| `GET` | `/api/resources` (`/api/inventory`) | Authenticated | Lists relief warehouse resources and `inventory_logs`. |
| `POST` | `/api/resources` | Logistics / Admin | Creates a new relief supply item. |
| `PATCH` | `/api/resources/:id` | Logistics / Admin | Updates stock quantity with delta logging and audit entry. |
| `GET` | `/api/vehicles` (`/api/vehicles/assignments`) | Authenticated | Lists fleet vehicles, availability, dispatch/delivery status, and incident assignment. |
| `PATCH` | `/api/vehicles/:id/dispatch` | Responder / Logistics / Admin | Advances approved dispatch (`EN_ROUTE` or `DELIVERED` release to standby). |
| `GET` | `/api/routes` | Authenticated | Lists evaluated routes and active `road_hazards`. |
| `POST` | `/api/routes/hazards` | Responder / Admin | Reports a flooded road, landslide, or closure for Route Agent avoidance. |

## Notifications, Grounded Assistant, Audit & Demo Controls

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/notifications` | Authenticated | Lists persisted operational notifications. |
| `GET` | `/api/notifications/stream` | Optional Auth | Server-Sent Events (`text/event-stream`) feed for alerts, incidents, and agent updates. |
| `PATCH` | `/api/notifications/:id/read` | Authenticated | Marks a single notification read. |
| `POST` | `/api/notifications/read-all` | Authenticated | Marks all notifications read. |
| `POST` | `/api/assistant` | Authenticated | Grounded Gemini Q&A strictly scoped to authorized DB state. |
| `GET` | `/api/audit-logs` | **Admin only** | Lists immutable operator and approval audit records. |
| `GET` | `/api/users` | **Admin only** | Lists registered user accounts. |
| `PATCH` | `/api/users/:id/role` | **Admin only** | Assigns user RBAC role. |
| `POST` | `/api/demo/scenario/:scenarioId` | Responder / Logistics / Admin | Triggers `heavy-rainfall`, `rising-water`, `relief-shortage`, `route-hazard`, or `full-orchestration`. |
| `POST` | `/api/demo/reset` | Responder / Logistics / Admin | Restores all `is_demo` data back to clean baseline. |
