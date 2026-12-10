import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './backend/src/config/env.ts';
import { getDb } from './backend/src/database/db.ts';
import { apiRouter } from './backend/src/routes/api.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function createServer() {
  getDb(); // Initialize SQLite schema and baseline demo data

  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '0');
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use('/api', apiRouter);

  // Centralized error sanitizer
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled server error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  });

  if (config.nodeEnv === 'development') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (config.nodeEnv === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createServer().then((app) => {
    app.listen(config.port, '0.0.0.0', () => {
      console.log(`Let-resQ server running on http://0.0.0.0:${config.port}`);
    });
  });
}
