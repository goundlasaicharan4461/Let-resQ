# Let-resQ Architecture Overview

## System Topology

Let-resQ runs as a unified full-stack TypeScript application served on port `3000`:

```
+-------------------------------------------------------------------+
|                        Browser Client (SPA)                       |
|  React 19 + Tailwind CSS v4 + @vis.gl/react-google-maps + SSE     |
|  - LandingPage (Public Mission Brief)                             |
|  - AuthModal (Demo Mode Role Switcher / Standard Auth / Bootstrap)|
|  - Workspace (9 Operational Modules, In-Memory Bearer Auth)       |
+---------------------------------+---------------------------------+
                                  | HTTPS / JSON + SSE (/api/*)
                                  v
+-------------------------------------------------------------------+
|                    Express API Server (server.ts)                 |
|  - Auth & RBAC Middleware (HMAC-SHA256 Bearer, Rate Limiting)     |
|  - Deterministic Input Sanitizers & Validators                    |
|  - Disaster Detection Engine (Unit Norm, Rules, Priority Score)   |
|  - Multi-Agent Orchestrator (Weather, Route, Supply, Vehicle, AI) |
|  - Gemini Proxy Service (@google/genai, Server-Side Key Only)     |
|  - Open-Meteo Weather Adapter (10-min Cache + Fallback)           |
|  - Notification & SSE Event Stream Broadcaster                    |
+---------------------------------+---------------------------------+
                                  | node:sqlite (WAL Mode)
                                  v
+-------------------------------------------------------------------+
|                     SQLite Database (data/letresq.db)             |
|  13 Relational Tables: users, incidents, sensor_readings,         |
|  weather_records, resources, inventory_logs, vehicles,            |
|  road_hazards, routes, agent_executions, approvals,               |
|  notifications, audit_logs, system_settings                       |
+-------------------------------------------------------------------+
```

## Design Principles

1. **Deterministic Core + Bounded AI**: Threshold checks, inventory math, hazard intersection, and vehicle double-allocation guards are deterministic TypeScript code backed by SQLite transactions. Gemini AI enhances executive synthesis and grounded Q&A strictly from authorized database snapshots.
2. **Human-in-the-Loop Gate**: Coordinator plans always set `requiresHumanApproval: true` and persist an approval record (`PENDING`) before any vehicle moves to `IN_TRANSIT` or supplies become `reserved_quantity`.
3. **Strict Truthfulness & Demo Isolation**: Seeded demonstration scenarios carry `is_demo = 1` / `[DEMO]` tags, allowing operators to explore and reset scenarios cleanly without altering standard operational state.
4. **In-Memory Client Auth**: Bearer session tokens are stored solely in JavaScript memory (`src/lib/api.ts`), never in `localStorage`.
