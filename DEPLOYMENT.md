# Let-resQ Deployment & Operations Guide (`DEPLOYMENT.md`)

## Build & Production Startup

1. Build the production frontend bundle (`dist/`):
   ```bash
   npm run build
   ```
2. Start the production Express server on port `3000`:
   ```bash
   NODE_ENV=production npm start
   ```
   `server.ts` serves static assets from `dist/` and mounts all backend routes under `/api/*`.

## Required Production Environment Variables

Configure these in your hosting environment / Secrets manager (never commit `.env`):

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | Optional (default `3000`) | Listening HTTP port (`server.ts` binds `0.0.0.0:3000`). |
| `NODE_ENV` | Recommended (`production`) | Enables static `dist/` serving instead of Vite dev middleware. |
| `AUTH_SECRET` | Recommended in Prod | Persistent 32+ byte secret for HMAC session signing across restarts. |
| `ADMIN_PASSCODE` | Optional | Managed environment passcode for Admin authentication; disables self-serve first-run admin bootstrap. |
| `GEMINI_API_KEY` | Optional | Enables server-side Gemini coordinator synthesis and grounded assistant responses. |
| `VITE_GOOGLE_MAPS_API_KEY` | Optional | Enables interactive Google Maps JavaScript & Routes API rendering (apply HTTP referrer restrictions in Google Cloud). |
| `LETRESQ_DB_PATH` | Optional | Custom filesystem path for the SQLite database (defaults to `data/letresq.db`). |

## Google Maps API Key Restrictions Checklist
Before deploying to a public domain, configure **HTTP referrer restrictions** and **API restrictions** (`Maps JavaScript API`, `Routes API`) on your browser API key in Google Cloud Console:
- Documentation: https://docs.cloud.google.com/api-keys/docs/add-restrictions-api-keys
