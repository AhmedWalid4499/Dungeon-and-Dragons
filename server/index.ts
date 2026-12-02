import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { attachUser, syncAdmins } from './auth';
import { api } from './api';
import { initRealtime } from './realtime';
import { closeDb, initDb, one } from './db';
import { guardStorage } from './storage';
import { mailConfigured } from './mail';
import { startReminders } from './scheduleApi';
import { reportError } from './errors';

const app = express();
const server = createServer(app);
const PORT = Number(process.env.PORT) || 3001;
const isProd = process.env.NODE_ENV === 'production';

app.set('trust proxy', 1);
app.disable('x-powered-by');

// Health check for Railway / load balancers (no auth, no DB writes).
app.get('/api/health', async (_req, res) => {
  try {
    await one('SELECT 1');
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.use(express.json({ limit: '1mb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use(attachUser);
app.use('/api', api);

initRealtime(server);

const dist = resolve('dist');
if (existsSync(dist)) {
  app.use('/assets', express.static(resolve(dist, 'assets'), { immutable: true, maxAge: '1y' }));

  app.use(
    express.static(dist, {
      index: false,
      maxAge: isProd ? '1h' : 0,
      setHeaders: (res, path) => {
        // The service worker and manifest must never be cached for long, or updates get stuck.
        if (/(sw\.js|manifest\.webmanifest)$/.test(path)) res.setHeader('Cache-Control', 'no-cache');
        if (path.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json');
      },
    }),
  );
  app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
} else if (isProd) {
  console.warn('No dist/ folder found. Run "npm run build" first.');
}

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'That file is too large.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request.' });
  console.error(err);
  void reportError({ source: 'server', message: err?.message || String(err), stack: err?.stack, path: `${_req.method} ${_req.originalUrl.split('?')[0]}`, userId: (_req as any).user?.id });
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

process.on('unhandledRejection', (e: any) => {
  console.error('Unhandled rejection:', e);
  void reportError({ source: 'server', message: `Unhandled rejection: ${e?.message || String(e)}`, stack: e?.stack });
});

async function main() {
  const kind = await initDb();
  const storage = guardStorage(kind);
  await syncAdmins();
  startReminders();
  server.listen(PORT, () => {
    console.log(`Desperate Housewives D&D listening on port ${PORT}`);
    console.log(`  database: ${kind === 'postgres' ? 'PostgreSQL (DATABASE_URL)' : 'embedded Postgres in ./data'}${storage.persistent ? '' : '  <-- NOT PERMANENT, see warning above'}`);
    console.log(`  email:    ${mailConfigured() ? 'enabled' : 'not configured (admins can create reset links)'}`);
  });
}

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    server.close();
    closeDb().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}

main().catch((e) => {
  console.error('Failed to start:', e);
  process.exit(1);
});
