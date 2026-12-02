import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { attachUser } from './auth';
import { api } from './api';
import { initRealtime } from './realtime';

const app = express();
const server = createServer(app);
const PORT = Number(process.env.PORT) || 3001;
const isProd = process.env.NODE_ENV === 'production';

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(attachUser);
app.use('/api', api);

initRealtime(server);

const dist = resolve('dist');
if (existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: isProd ? '1h' : 0 }));
  app.use('/assets', express.static(resolve(dist, 'assets'), { immutable: true, maxAge: '1y' }));
  app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
} else if (isProd) {
  console.warn('No dist/ folder found. Run "npm run build" first.');
}

server.listen(PORT, () => {
  console.log(`Questkeeper server listening on http://localhost:${PORT}`);
});
