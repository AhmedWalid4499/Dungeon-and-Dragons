import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Starts the real server on a free port. Uses DATABASE_URL when set (CI runs a Postgres service),
 * otherwise the embedded Postgres (PGlite) in a throwaway folder.
 */
export async function startServer(extraEnv: NodeJS.ProcessEnv = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'dhd-test-'));
  const port = 4300 + Math.floor(Math.random() * 600);
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), DATA_DIR: dataDir, NODE_ENV: 'test' };
  for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_VOICE_ENGINE', 'RESEND_API_KEY', 'SMTP_URL', 'SMTP_HOST', 'ADMIN_USERNAMES']) delete env[k];
  Object.assign(env, extraEnv);
  const proc: ChildProcess = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'server/index.ts'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout!.on('data', (d) => (log += d));
  proc.stderr!.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (proc.exitCode !== null) throw new Error(`Server exited early:\n${log}`);
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) break;
    } catch { /* not up yet */ }
    if (Date.now() > deadline) throw new Error(`Server did not start:\n${log}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  return {
    base,
    log: () => log,
    async stop() {
      proc.kill('SIGTERM');
      await new Promise((r) => proc.once('exit', r));
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** A tiny API client that keeps its own session cookie, like one browser. */
export class Client {
  cookie = '';
  constructor(private base: string) {}

  async req<T = any>(method: string, path: string, body?: unknown, raw?: { data: Buffer | string; type: string }): Promise<{ status: number; data: T }> {
    const headers: Record<string, string> = {};
    if (this.cookie) headers.cookie = this.cookie;
    let payload: BodyInit | undefined;
    if (raw) { headers['content-type'] = raw.type; payload = raw.data as any; }
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(`${this.base}/api${path}`, { method, headers, body: payload });
    const set = r.headers.getSetCookie?.() ?? [];
    if (set.length) this.cookie = set.map((c) => c.split(';')[0]).join('; ');
    const text = await r.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, data };
  }
  get<T = any>(p: string) { return this.req<T>('GET', p); }
  post<T = any>(p: string, b: unknown = {}) { return this.req<T>('POST', p, b); }
  patch<T = any>(p: string, b: unknown = {}) { return this.req<T>('PATCH', p, b); }
  put<T = any>(p: string, b: unknown = {}) { return this.req<T>('PUT', p, b); }
  del<T = any>(p: string) { return this.req<T>('DELETE', p); }

  async register(name: string) {
    const username = `${name}${Math.random().toString(36).slice(2, 7)}`;
    const r = await this.post('/auth/register', { username, password: 'correct horse battery', displayName: name });
    if (r.status !== 200) throw new Error(`register failed: ${JSON.stringify(r.data)}`);
    return r.data.user as { id: string; username: string };
  }
}
