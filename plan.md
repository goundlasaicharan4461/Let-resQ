# Let-resQ — Architectural & Implementation Plan

## 1. Project Overview
**Let-resQ** (*Intelligence for Humanity* — *"When every second matters, resQ responds."*) is a full-stack, AI-assisted disaster intelligence, emergency response, and relief logistics platform. It unifies environmental sensor telemetry (rain gauges, water-stream sensors), weather feeds, citizen/responder incident reports, deterministic disaster detection, multi-agent AI orchestration, Google Maps route planning, supply inventory optimization, vehicle dispatch coordination, and human-in-the-loop approval workflows.

## 2. Functional Requirements
1. **Real-Time Disaster Monitoring**: Track rainfall, stream/river water levels, weather conditions, sensor health (`ONLINE`, `OFFLINE`, `STALE`, `INVALID`, `MANUAL`), and time-series trends.
2. **Deterministic Disaster Detection Engine**: Configurable per-location/sensor thresholds, unit validation, stale-timestamp detection, multi-source correlation, and auditable alert reasoning.
3. **Five Specialised AI Agents + Central Orchestrator**:
   - **Weather Agent**: Rainfall intensity & flood-risk assessment.
   - **Route Agent**: Hazard-aware routing with Google Maps Routes API + explicit hazard-verification status (`PENDING_VERIFICATION`, `HAZARD_DETECTED`, `VERIFIED_CLEAR`).
   - **Supply Agent**: Relief resource matching, shortage detection, and priority recommendations.
   - **Vehicle Agent**: Fleet availability, capacity matching, dispatch & delivery tracking.
   - **AI Coordinator / AI Assistant**: Central orchestrator that dispatches tasks to the 4 operational agents, synthesizes structured response plans, triggers human approval gates, and powers the interactive natural-language Emergency Assistant (grounded strictly in authorized application state via Google Gemini).
4. **Human-in-the-Loop Approval Gate**: Authorised responders/admins review, approve, or reject AI-generated response plans before dispatching vehicles or allocating supplies.
5. **Interactive Emergency Map**: Google Maps Platform (`@vis.gl/react-google-maps`, `AdvancedMarkerElement`, `Route.computeRoutes`) displaying incidents, flood zones, road closures, rescue bases, supply depots, vehicles, and recommended routes, with graceful fallback if unavailable.
6. **Supply & Vehicle Management**: Role-gated inventory mutations, double-allocation prevention, and full dispatch lifecycle tracking.
7. **Notifications & Demo Mode**: In-app notification centre (plus browser notifications if permitted) clearly distinguishing `DEMO` vs `LIVE` records, with 5 controlled demo scenarios, a full end-to-end orchestration demo, and a `Reset Demo` action.
8. **Security, RBAC & Audit Logging**: Server-side authentication (`scrypt` + signed Bearer tokens), role-based access (`PUBLIC_USER`, `RESPONDER`, `LOGISTICS_MANAGER`, `ADMIN`), rate limiting, input validation, XSS/SQLi protection, and immutable audit logs.

## 3. Existing Frontend Analysis
Inspection of the repository confirmed a clean Vite + React 19 + Tailwind CSS v4 + Express starter (`index.html`, `src/App.tsx`, `src/index.css`, `src/main.tsx`, `vite.config.ts`). No pre-built HTML landing markup was present in the starter workspace; therefore, the Let-resQ landing page will be implemented faithfully from the exact design specification and tokens provided in the project brief.

## 4. Frontend Preservation Strategy
- **Exact Design Tokens**:
  - `--bg: #08131b`, `--surface: #0e1d27`, `--surface2: #132630`, `--border: rgba(173,205,211,.12)`
  - `--text: #edf8f6`, `--muted: #8da5aa`, `--teal: #46e0bd`, `--teal-dark: #1da98e`, `--orange: #ffad75`, `--red: #ff6877`
  - Typography: `'DM Sans'` (body) and `'Space Grotesk'` (display), loaded via Google Fonts in `index.html`.
- **Public Landing Page Integrity**: Retain all 12 required landing sections (Navigation, Hero, Emergency Intelligence Overview, Our Mission, Mission Points, Connected Intelligence Network Orbit Illustration, Five AI Agent Cards, Workflow, Platform Capabilities, Research Publications, Footer, Mobile Navigation) with explicit `DEMO` labels on preview metrics.
- **Separate Authenticated Command Workspace**: Accessible via `"Launch Command"` / `"Sign In"` without turning the public landing page into a cluttered dashboard.

## 5. Backend Architecture
- **Runtime**: Node.js + Express (`server.ts`) mounting Vite middleware in development and serving static `dist/` assets in production on port `3000`.
- **Modular Structure (`backend/src/`)**:
  - `config/`: Environment config, security constants, location thresholds.
  - `database/`: SQLite (`node:sqlite` `DatabaseSync`) connection, schema migrations, seed/demo reset utilities.
  - `middleware/`: Auth verification, RBAC guards, rate limiter, error sanitizer.
  - `validation/`: Strict request schema validators and sanitizers.
  - `detection/`: Deterministic sensor validator, anomaly & flood detection engine, configurable priority scoring.
  - `agents/`: Independent modules for `weatherAgent`, `routeAgent`, `supplyAgent`, `vehicleAgent`, and `coordinatorAgent`.
  - `orchestration/`: Structured task bus executing agents and recording `agent_executions`.
  - `services/`: Weather service (with Open-Meteo/demo fallback & caching), Gemini AI service (`@google/genai`), notification service (DB + SSE stream), audit service.
  - `routes/`: `/api/auth`, `/api/users`, `/api/sensors`, `/api/weather`, `/api/disasters`, `/api/incidents`, `/api/agents`, `/api/resources`, `/api/inventory`, `/api/vehicles`, `/api/routes`, `/api/notifications`, `/api/approvals`, `/api/audit-logs`, `/api/assistant`, `/api/demo`, `/api/health`.

## 6. Database Schema
SQLite relational schema (`letresq.db`, parameterized prepared statements):
- `users` (`id`, `name`, `email`, `password_hash`, `role`, `created_at`)
- `incidents` (`id`, `title`, `description`, `incident_type`, `latitude`, `longitude`, `location_name`, `severity`, `confidence`, `priority_score`, `priority_breakdown`, `status`, `detection_source`, `is_demo`, `reported_by_contact`, `created_at`, `updated_at`)
- `sensor_readings` (`id`, `sensor_id`, `sensor_type`, `location_name`, `value`, `unit`, `latitude`, `longitude`, `timestamp`, `validation_status`, `sensor_status`, `is_demo`, `created_at`)
- `weather_records` (`id`, `location`, `rainfall_mm`, `temperature_c`, `weather_condition`, `wind_kph`, `source`, `is_demo`, `timestamp`)
- `resources` (`id`, `resource_name`, `category`, `quantity`, `reserved_quantity`, `unit`, `min_threshold`, `storage_location`, `is_demo`, `updated_at`)
- `inventory_logs` (`id`, `resource_id`, `delta`, `reason`, `actor_id`, `created_at`)
- `vehicles` (`id`, `callsign`, `vehicle_type`, `capacity`, `availability`, `latitude`, `longitude`, `location_source`, `assigned_incident_id`, `dispatch_status`, `delivery_status`, `is_demo`, `updated_at`)
- `agent_executions` (`id`, `incident_id`, `agent_name`, `task`, `input_json`, `output_json`, `status`, `execution_time_ms`, `error`, `created_at`)
- `routes` (`id`, `incident_id`, `origin`, `destination`, `distance_km`, `estimated_minutes`, `hazards_json`, `polyline_json`, `verification_status`, `is_demo`, `created_at`)
- `road_hazards` (`id`, `title`, `hazard_type`, `latitude`, `longitude`, `radius_km`, `active`, `is_demo`, `created_at`)
- `notifications` (`id`, `user_id`, `target_role`, `incident_id`, `title`, `message`, `notification_type`, `is_demo`, `read_status`, `created_at`)
- `approvals` (`id`, `incident_id`, `proposed_action`, `plan_json`, `requested_by`, `reviewed_by`, `approval_status`, `review_reason`, `is_demo`, `created_at`, `reviewed_at`)
- `audit_logs` (`id`, `user_id`, `user_email`, `action`, `entity_type`, `entity_id`, `timestamp`, `details_json`)

## 7. AI Agent Architecture
- **Deterministic Core + Gemini Contextual Layer**:
  - Disaster detection, inventory math, vehicle availability checks, and route hazard intersections run via deterministic TypeScript logic.
  - `@google/genai` (`gemini-4-hydrogen` on server only) enriches contextual risk explanations, natural-language incident summaries, and the interactive Emergency AI Assistant, always validating structured outputs and never letting the LLM execute raw DB mutations.

## 8. External API Integrations
- **Open-Meteo Weather API** (optional live weather lookup by coordinates with 10-minute server cache and explicit demo fallback when offline).
- **HTTP/Manual Sensor Ingestion** (`POST /api/sensors/ingest`) supporting hardware payloads and manual UI entry.

## 9. Google Services Integration
- **Google Maps Platform**: Maps JavaScript API (`@vis.gl/react-google-maps`, `AdvancedMarkerElement`) and Routes (`Route.computeRoutes`) using `VITE_GOOGLE_MAPS_API_KEY` with two-tier quota detection and clean interactive SVG/grid fallback if offline.
- **Google Gemini API**: Server-side `@google/genai` SDK (`GEMINI_API_KEY`) for incident summaries, response-plan reasoning, and the AI Assistant.

## 10. Authentication & Authorization
- Server-side `crypto.scryptSync` password hashing with per-user random salt + HMAC-SHA256 signed Bearer tokens held in React memory (never `localStorage`).
- **RBAC Roles**:
  - `PUBLIC_USER`: View public landing page & non-sensitive public alerts; submit emergency reports (contact info masked from other public users).
  - `RESPONDER`: View incidents, sensors, routes, vehicles, notifications; run coordinator assessments; update vehicle dispatch/delivery progress.
  - `LOGISTICS_MANAGER`: Manage supply inventory, resolve shortages, coordinate relief allocations and vehicles.
  - `ADMIN`: Full operational control, human approval/rejection of response plans, demo scenario controls, audit log review, user role inspection.
- First-run admin bootstrap / clearly documented demo role accounts for hackathon evaluation, plus environment-overridable admin credentials.

## 11. Security Architecture
- Parameterized SQLite queries (`DatabaseSync.prepare`).
- Strict input validation & HTML/XSS escaping via React bindings.
- Helmet-style security headers + rate limiting on `/api/auth` and `/api/assistant` + sanitized errors.
- Server-only `GEMINI_API_KEY` and `AUTH_SECRET`; audit logging for all privileged mutations.

## 12. Testing Strategy
- Automated test runner (`node --test` / `tsx --test`) covering:
  - Unit tests: Sensor validation, disaster detection thresholds, priority scoring, route hazard intersection, supply shortage math, vehicle allocation, approval logic.
  - Integration & E2E tests: Auth & RBAC enforcement, incident submission -> detection -> 5-agent orchestration -> response plan -> admin approval -> vehicle dispatch & inventory deduction -> notification & audit log verification.

## 13. Deployment Strategy
- `npm run build` compiles Vite SPA into `dist/`.
- `npm start` runs `tsx server.ts` serving both API routes and static `dist/` on port `3000`.
- Cloud Run ready (`PORT=3000`, stateless HTTP/SSE + configurable DB path).

## 14. Hackathon Evaluation Checklist
1. Code Quality (modular TypeScript, clean separation of concerns)
2. Security (scrypt auth, RBAC, rate limiting, parameterized SQL, audit logs, server-side secrets)
3. Efficiency (weather caching, deduplicated incident detection, bounded queries)
4. Testing (unit, integration, and full E2E API test suite passing)
5. Accessibility (semantic HTML, keyboard focus, reduced-motion, contrast)
6. Alignment (all 5 agents, deterministic detection, human approval, supply/vehicle/route workflows)
7. Google Services (Google Maps Platform + Google Gemini API with fallbacks)

## 15. Development Phases & Completion Criteria
- Phase A: Inspection & `plan.md` (Current)
- Phase B: Landing Page Preservation (`#08131b`, `#46e0bd`, all 12 sections)
- Phase C–F: Backend, DB, Detection Engine, 5 Agents, Workspace Views
- Phase G: Google Maps & Gemini Integration
- Phase H–I: Automated Tests, Build & Lint Verification, Full Documentation Set
