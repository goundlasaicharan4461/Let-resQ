# Let-resQ Testing Strategy & Verification (`TESTING.md`)

## Test Suites

Tests run natively via `tsx --test` using Node's built-in `node:test` and `node:assert/strict` runners against isolated temporary SQLite databases.

```bash
npm test
```

### 1. Unit Tests (`backend/tests/unit.test.ts` — 8 tests)
- Sensor unit normalization (`cm` / `inches` → `mm`, `cm` / `ft` → `m`, invalid unit detection).
- Text sanitization & geographic/payload validation bounds checks.
- Sensor quality gates: `OUT_OF_RANGE`, `STALE_TIMESTAMP`, and `DUPLICATE` rejection.
- Deterministic threshold evaluation & multi-source correlation escalation (rain + stream water level).
- Explainable Priority Score calculation preserving non-zero uncertainty baseline when impact count is missing.
- Route Agent hazard corridor intersection, detour waypoint generation, and strict refusal to mark unverified corridors safe.
- Supply Agent inventory math and shortage detection.
- Vehicle Agent standby unit filtering & Coordinator `reviewApprovalDecision` double-allocation protection.

### 2. Integration & End-to-End API Tests (`backend/tests/integration_e2e.test.ts` — 4 tests)
- **RBAC & Privacy Boundaries**: Verifies `PUBLIC_USER` receives `403` on `/api/approvals`, `/api/audit-logs`, `/api/sensors/ingest` and receives `reportedByContact: null`, while `RESPONDER` receives full contact details.
- **Admin Bootstrap & Auth Security**: Verifies one-time `/api/auth/setup-admin`, conflict `409` on repeat claim, `401` on invalid credentials, and `200` on valid password login.
- **Full 10-Step Emergency Coordination E2E Flow**: Ingests critical water telemetry → generates incident → executes 5-agent Coordinator workflow → creates `PENDING` approval → Admin approves plan → verifies vehicle transitions to `IN_TRANSIT` → marks incident `RESOLVED` → verifies vehicle releases back to `AVAILABLE` and audit logs record all transitions.
- **Controlled Demo Scenarios & Reset**: Triggers all 5 scenarios (`heavy-rainfall`, `rising-water`, `relief-shortage`, `route-hazard`, `full-orchestration`), resets baseline via `/api/demo/reset`, and verifies `/api/health`.

## Latest Recorded Execution
- **Suite Status**: 2 suites, 12 tests run, **12 passed, 0 failed**.
- **Dependency Audit (`bun audit`)**: 265 packages checked, **0 vulnerabilities found**.
