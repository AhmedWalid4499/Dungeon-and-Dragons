import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes, randomInt } from 'node:crypto';

/**
 * Database layer. Uses PostgreSQL when DATABASE_URL is set (e.g. on Railway),
 * otherwise an embedded Postgres (PGlite) stored in ./data so the app runs
 * locally with zero setup. Both speak the same SQL dialect.
 *
 * Queries use `?` placeholders, which are converted to `$1, $2, …`.
 */

interface Driver {
  query(sql: string, params: unknown[]): Promise<{ rows: any[]; rowCount: number }>;
  transaction<T>(fn: (run: Driver['query']) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  kind: 'postgres' | 'pglite';
}

const txContext = new AsyncLocalStorage<Driver['query']>();
let driver: Driver | null = null;

function toPositional(sql: string) {
  let n = 0;
  let out = '';
  let quote: string | null = null;
  for (const ch of sql) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '?') {
      out += `$${++n}`;
      continue;
    }
    out += ch;
  }
  return out;
}

async function postgresDriver(url: string): Promise<Driver> {
  const pg = (await import('pg')).default;
  pg.types.setTypeParser(20, (v: string) => Number(v)); // int8 → number
  const local = /localhost|127\.0\.0\.1|\.railway\.internal/.test(url);
  let ssl: false | { rejectUnauthorized: boolean } =
    process.env.DATABASE_SSL === 'false' || (local && process.env.DATABASE_SSL !== 'true') ? false : { rejectUnauthorized: false };
  const make = () => new pg.Pool({ connectionString: url, ssl, max: Number(process.env.DATABASE_POOL) || 10 });
  let pool = make();
  try {
    await pool.query('SELECT 1');
  } catch (e: any) {
    // Some servers (e.g. private networks) don't offer SSL: retry without it.
    if (ssl && /does not support SSL/i.test(String(e?.message))) {
      await pool.end().catch(() => {});
      ssl = false;
      pool = make();
      await pool.query('SELECT 1');
    } else throw e;
  }
  pool.on('error', (e) => console.error('Postgres pool error:', e.message));
  const query = async (sql: string, params: unknown[]) => {
    const r = await pool.query(sql, params as any[]);
    return { rows: r.rows, rowCount: r.rowCount ?? 0 };
  };
  return {
    kind: 'postgres',
    query,
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(async (sql, params) => {
          const r = await client.query(sql, params as any[]);
          return { rows: r.rows, rowCount: r.rowCount ?? 0 };
        });
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function pgliteDriver(dir: string): Promise<Driver> {
  const { PGlite } = await import('@electric-sql/pglite');
  mkdirSync(dir, { recursive: true });
  const db = new PGlite(dir, { parsers: { 20: (v: string) => Number(v) } });
  await db.waitReady;
  const wrap = (r: any) => ({ rows: r.rows, rowCount: r.affectedRows ?? r.rows.length });
  return {
    kind: 'pglite',
    query: async (sql, params) => wrap(await db.query(sql, params as any[])),
    transaction: (fn) => db.transaction((t) => fn(async (sql, params) => wrap(await t.query(sql, params as any[])))),
    close: () => db.close(),
  };
}

function current() {
  if (!driver) throw new Error('Database not initialised. Call initDb() first.');
  return txContext.getStore() ?? driver.query;
}

/** All rows. */
export async function all<T = any>(sql: string, ...params: unknown[]): Promise<T[]> {
  return (await current()(toPositional(sql), params)).rows as T[];
}
/** First row or undefined. */
export async function one<T = any>(sql: string, ...params: unknown[]): Promise<T | undefined> {
  return (await current()(toPositional(sql), params)).rows[0] as T | undefined;
}
/** Run a statement; returns the number of affected rows. */
export async function run(sql: string, ...params: unknown[]): Promise<number> {
  return (await current()(toPositional(sql), params)).rowCount;
}

/** Run a function inside a transaction. Queries made with all/one/run inside it join the transaction. */
export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  if (txContext.getStore()) return fn();
  return driver!.transaction((query) => txContext.run(query, fn));
}

const TS = `to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  email TEXT,
  pass_hash TEXT NOT NULL,
  is_admin BOOLEAN NOT NULL DEFAULT false,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users (lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS auth_sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions (user_id);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL,
  used BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  dm_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  details TEXT NOT NULL DEFAULT '{}',
  combat TEXT NOT NULL DEFAULT '{"active":false,"round":1,"currentId":null,"combatants":[]}',
  active_map_id TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);

CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS characters_owner ON characters (owner_id);

CREATE TABLE IF NOT EXISTS members (
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('dm','player')),
  character_id TEXT REFERENCES characters(id) ON DELETE SET NULL,
  dm_notes TEXT NOT NULL DEFAULT '{}',
  joined_at TEXT NOT NULL DEFAULT ${TS},
  PRIMARY KEY (campaign_id, user_id)
);
CREATE INDEX IF NOT EXISTS members_user ON members (user_id);

CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS records_campaign ON records (campaign_id, kind);

CREATE TABLE IF NOT EXISTS feed (
  id SERIAL PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'all',
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS feed_campaign ON feed (campaign_id, id);

CREATE TABLE IF NOT EXISTS maps (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS maps_campaign ON maps (campaign_id);

CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS images_campaign ON images (campaign_id);

ALTER TABLE users ADD COLUMN IF NOT EXISTS tz TEXT;

CREATE TABLE IF NOT EXISTS schedule_options (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  starts_at BIGINT NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 240,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'proposed',
  reminder_sent BOOLEAN NOT NULL DEFAULT false,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS schedule_campaign ON schedule_options (campaign_id, starts_at);

CREATE TABLE IF NOT EXISTS rsvps (
  option_id TEXT NOT NULL REFERENCES schedule_options(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer TEXT NOT NULL CHECK (answer IN ('yes','no','maybe')),
  updated_at TEXT NOT NULL DEFAULT ${TS},
  PRIMARY KEY (option_id, user_id)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  keys TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs (user_id);

ALTER TABLE feed ADD COLUMN IF NOT EXISTS to_user TEXT;
ALTER TABLE images ALTER COLUMN campaign_id DROP NOT NULL;
ALTER TABLE images ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'map';
ALTER TABLE images ADD COLUMN IF NOT EXISTS owner_id TEXT;
CREATE INDEX IF NOT EXISTS images_owner ON images (owner_id);

CREATE TABLE IF NOT EXISTS handouts (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  image_id TEXT,
  shared_with TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS handouts_campaign ON handouts (campaign_id);

CREATE TABLE IF NOT EXISTS error_log (
  fingerprint TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  count INTEGER NOT NULL DEFAULT 1,
  first_seen BIGINT NOT NULL,
  last_seen BIGINT NOT NULL,
  alerted_at BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS error_log_seen ON error_log (last_seen);

CREATE TABLE IF NOT EXISTS homebrew (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  shared BOOLEAN NOT NULL DEFAULT true,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS homebrew_owner ON homebrew (owner_id);

CREATE TABLE IF NOT EXISTS voice_clips (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS voice_clips_campaign ON voice_clips (campaign_id, created_at);

CREATE TABLE IF NOT EXISTS journal (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  shared BOOLEAN NOT NULL DEFAULT false,
  session_id TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS journal_campaign ON journal (campaign_id, user_id);

CREATE TABLE IF NOT EXISTS chapters (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  session_id TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  published BOOLEAN NOT NULL DEFAULT false,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS chapters_campaign ON chapters (campaign_id, position);

CREATE TABLE IF NOT EXISTS art (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  image_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  prompt TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS art_campaign ON art (campaign_id, created_at);

CREATE TABLE IF NOT EXISTS recordings (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'recording',
  transcript TEXT NOT NULL DEFAULT '',
  chunks INTEGER NOT NULL DEFAULT 0,
  seconds INTEGER NOT NULL DEFAULT 0,
  session_id TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS recordings_campaign ON recordings (campaign_id, created_at);

ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS ambience TEXT;

CREATE TABLE IF NOT EXISTS preps (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  session_number INTEGER,
  wishes TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS preps_campaign ON preps (campaign_id, created_at);

CREATE TABLE IF NOT EXISTS scenes (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'scene',
  title TEXT NOT NULL,
  setting TEXT NOT NULL DEFAULT '',
  participants TEXT NOT NULL DEFAULT '"all"',
  status TEXT NOT NULL DEFAULT 'open',
  session_id TEXT,
  created_at TEXT NOT NULL DEFAULT ${TS},
  updated_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS scenes_campaign ON scenes (campaign_id, updated_at);

CREATE TABLE IF NOT EXISTS scene_posts (
  id TEXT PRIMARY KEY,
  scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  speaker TEXT NOT NULL DEFAULT '',
  npc BOOLEAN NOT NULL DEFAULT false,
  body TEXT NOT NULL,
  voice TEXT,
  audio_mime TEXT,
  audio BYTEA,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS scene_posts_scene ON scene_posts (scene_id, created_at);

CREATE TABLE IF NOT EXISTS wrapped (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${TS}
);
CREATE INDEX IF NOT EXISTS wrapped_campaign ON wrapped (campaign_id, created_at);
`;

export async function initDb() {
  if (driver) return driver.kind;
  const url = process.env.DATABASE_URL;
  if (url) {
    driver = await postgresDriver(url);
  } else {
    const dir = resolve(process.env.DATA_DIR || 'data', 'pglite');
    driver = await pgliteDriver(dir);
  }
  // Serialise schema setup across multiple instances starting at once.
  await driver.transaction(async (q) => {
    await q('SELECT pg_advisory_xact_lock(424242)', []);
    for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await q(stmt, []);
  });
  return driver.kind;
}

export async function closeDb() {
  await driver?.close();
  driver = null;
}

export const newId = () => randomBytes(12).toString('base64url');
export const now = () => new Date().toISOString();

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export async function newJoinCode(): Promise<string> {
  for (;;) {
    let code = '';
    for (let i = 0; i < 6; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    if (!(await one('SELECT 1 FROM campaigns WHERE code = ?', code))) return code;
  }
}

export function parseJson<T>(s: unknown, fallback: T): T {
  if (typeof s !== 'string') return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
