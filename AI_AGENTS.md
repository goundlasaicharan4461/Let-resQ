# Let-resQ Multi-Agent Architecture (`AI_AGENTS.md`)

Let-resQ implements **5 specialized, contract-driven AI agents** managed through a central Coordinator orchestrator. Every execution is logged into `agent_executions` with timing, inputs, outputs, and error state.

## 1. Weather Agent (`weather_agent`)
- **File**: `backend/src/agents/weatherAgent.ts`
- **Role**: Evaluates live Open-Meteo precipitation & wind conditions (with 10-minute cache and SQLite fallback) against configurable severity bands (`LOW`, `MODERATE`, `HIGH`, `CRITICAL`).
- **Contract Output**: `{ agent: 'weather_agent', location, rainfall_mm, weather_condition, wind_kph, risk_level, risk_reason, timestamp, source }`.

## 2. Route Agent (`route_agent`)
- **File**: `backend/src/agents/routeAgent.ts`
- **Role**: Computes access corridors from the nearest rescue depot to the incident coordinates, measures perpendicular distance from each active hazard in `road_hazards` to the path, generates detour waypoints when hazards intersect, and persists evaluated routes into `routes`.
- **Safety Rule**: **Never marks unverified corridors as clear.** Statuses are strictly `HAZARD_DETECTED`, `PENDING_VERIFICATION`, `INCOMPLETE_DATA`, or `VERIFIED_CLEAR` (only upon field verification).

## 3. Supply Agent (`supply_agent`)
- **File**: `backend/src/agents/supplyAgent.ts`
- **Role**: Estimates relief requirements (Drinking Water, Food Packets, Medical Kits, Thermal Blankets) scaled by `affectedEstimate` or severity tier, compares against `quantity - reserved_quantity` in `resources`, and flags exact shortages.

## 4. Vehicle Agent (`vehicle_agent`)
- **File**: `backend/src/agents/vehicleAgent.ts`
- **Role**: Inspects the fleet table (`vehicles`), filters strictly for `availability = 'AVAILABLE'` standby units matched to incident severity (e.g., Rescue/Ambulance for `CRITICAL`, Relief Truck/Water Tanker for `HIGH`/`MODERATE`), and prepares candidate assignments without committing dispatch until approved.

## 5. AI Coordinator / Assistant (`coordinator_agent`)
- **File**: `backend/src/agents/coordinatorAgent.ts`
- **Role**:
  1. Invokes Weather, Route, Supply, and Vehicle agents sequentially and persists each `AgentExecutionRecord`.
  2. Sends a structured operational summary prompt to Gemini (`@google/genai`, server-side only) with an automatic deterministic summary fallback if Gemini is unconfigured or transiently unavailable.
  3. Always sets `requiresHumanApproval: true` and writes a `PENDING` record in `approvals`, moving the incident to `AWAITING_APPROVAL`.
  4. Executes `reviewApprovalDecision`: only an `ADMIN` approval atomically reserves supplies (`UPDATE resources`) and moves an `AVAILABLE` vehicle to `IN_TRANSIT` (`WHERE availability = 'AVAILABLE'`), preventing double-allocation.
  5. Powers `/api/assistant` strictly grounded in the requesting role's authorized database snapshot.
