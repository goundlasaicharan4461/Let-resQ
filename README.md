# Let-resQ — Intelligence for Humanity

> *When every second matters, resQ responds.*

Let-resQ is a multi-agent AI-assisted disaster intelligence, emergency coordination, and relief logistics platform. It converts raw weather telemetry, hydrological sensors, and citizen incident reports into prioritized emergency workflows—always keeping human responders in control of final dispatch and resource allocation decisions.

## Core Capabilities

- **Public Mission Showcase & Research Brief**: Faithful dark-mode editorial landing experience (`src/components/LandingPage.tsx`) explaining system architecture, AI agents, and the 10-step coordination loop without fake telemetry.
- **Role-Based Command Workspace**: Operational portal supporting four distinct roles (`PUBLIC_USER`, `RESPONDER`, `LOGISTICS_MANAGER`, `ADMIN`) with explicit `[DEMO]` banners and zero-fake-data policies.
- **Deterministic Disaster Detection Engine**: Unit normalization (`cm`/`in` → `mm`, `cm`/`ft` → `m`), bounds & stale-timestamp validation, duplicate telemetry filtering, configurable per-location thresholds, multi-source correlation escalation, and explainable Priority Scoring.
- **Five Coordinated AI Agents + Human Approval Gate**:
  1. `weather_agent` — Rainfall intensity & Open-Meteo meteorological threat evaluation.
  2. `route_agent` — Road hazard proximity detection, detour waypoint routing, and strict safety status (`HAZARD_DETECTED`, `PENDING_VERIFICATION`, `INCOMPLETE_DATA`).
  3. `supply_agent` — Relief inventory matching and shortage calculation without negative stock.
  4. `vehicle_agent` — Fleet availability matching and standby preservation.
  5. `coordinator_agent` — Synthesizes all 4 specialist outputs via `@google/genai` (with deterministic fallback) into an actionable plan held behind an Admin approval gate.
- **Google Maps Platform & Server-Sent Events (SSE)**: Interactive tactical map using `@vis.gl/react-google-maps` (`AdvancedMarker`, `Pin`, `InfoWindow`, `Route.computeRoutes`) alongside real-time SSE alert delivery.

## Quick Start

### 1. Prerequisites
- Node.js 22+ (uses built-in `node:sqlite`)
- `npm` or `bun`

### 2. Environment Setup
Copy `.env.example` to `.env` (or configure via AI Studio Secrets):

```bash
cp .env.example .env
```

Required / optional environment variables:
- `GEMINI_API_KEY` — Server-side key for Google Gemini coordinator summaries & assistant queries (falls back to structured deterministic summaries if unavailable).
- `VITE_GOOGLE_MAPS_API_KEY` — Client-side key for Google Maps Platform (`@vis.gl/react-google-maps`).
- `AUTH_SECRET` — HMAC secret for signing session tokens (ephemeral CSPRNG fallback generated in dev if omitted).
- `ADMIN_PASSCODE` — Optional environment-managed administrator passcode.

### 3. Install & Run

```bash
npm install
npm run dev
```

The server listens on `http://0.0.0.0:3000`.

### 4. Verification & Tests

```bash
npm test       # Runs backend unit + API integration + E2E workflow tests
npm run lint   # Runs TypeScript type checking (tsc --noEmit)
npm run build  # Builds production frontend assets into dist/
```

## Disclaimer & Safety Boundary

Let-resQ is a **decision-support and coordination system**, not a substitute for municipal emergency services (`112`, `911`, or local disaster management authorities). Every automated agent recommendation that assigns fleet vehicles or reserves relief inventory requires explicit human administrator approval.
