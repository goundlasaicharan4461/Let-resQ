# Let-resQ Security Architecture (`SECURITY.md`)

## Implemented Safeguards

1. **Server-Side API Key & Secret Isolation**
   - `GEMINI_API_KEY` is accessed strictly on the Express backend (`backend/src/config/env.ts` and `geminiService.ts`) and never exposed to the React bundle or client API responses.
   - `AUTH_SECRET` defaults to an ephemeral CSPRNG secret (`crypto.randomBytes(32)`) if omitted from environment variables so no hardcoded secret is committed.
   - All client-accessible endpoints never serialize real credentials or keys.

2. **Authentication, Password Hashing & Session Handling**
   - Passwords are hashed using `crypto.scryptSync` with per-user 16-byte random salts and verified with `crypto.timingSafeEqual`.
   - API tokens are HMAC-SHA256 signed payloads with 12-hour expiration (`signAuthToken` / `verifyAuthToken`).
   - On the client (`src/lib/api.ts`), session tokens remain strictly in JavaScript memory (never `localStorage`).
   - First-run admin claiming (`POST /api/auth/setup-admin`) is automatically locked after the first non-demo Admin account exists or when `ADMIN_PASSCODE` is set in environment secrets.
   - Self-registration (`POST /api/auth/register`) strictly enforces the least-privilege `PUBLIC_USER` role.

3. **Role-Based Access Control (RBAC) & Data Minimization**
   - Protected routes enforce server-side checks via `requireAuth` and `requireRole(...)`.
   - `PUBLIC_USER` sessions cannot access `/api/approvals`, `/api/audit-logs`, `/api/users`, `/api/sensors/ingest`, `/api/demo/*`, or approve dispatches.
   - Reporter private contact details (`reportedByContact`) are stripped server-side when returned to non-privileged `PUBLIC_USER` accounts.

4. **Database & Input Safety**
   - All SQLite queries use parameterized prepared statements (`db.prepare(...).run/get/all(...)`) — zero string concatenation with untrusted inputs.
   - User text inputs undergo length clamping and tag stripping (`sanitizeText`), plus latitude/longitude bounds checks (`isValidLatLng`) and sensor physical plausibility checks (`OUT_OF_RANGE`, `STALE_TIMESTAMP`, `DUPLICATE`).
   - `server.ts` applies baseline defensive headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, sanitized 500 error responses) and rate limiting on `/api/auth/*` and `/api/assistant`.

5. **Auditability & Dependency Hygiene**
   - All privilege transitions, incident actions, supply edits, vehicle dispatches, approvals, and demo resets are written to `audit_logs`.
   - `bun audit` verified 0 vulnerabilities across 265 workspace packages.
