import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Request, Response, NextFunction } from 'express';
import { all, newId, one, run } from './db';
import type { User } from '../shared/types';

export const COOKIE = 'qk_session';
const SESSION_DAYS = 30;
const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [, saltB64, hashB64] = stored.split('$');
  if (!saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scryptAsync(password, Buffer.from(saltB64, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* ignore malformed cookie */
    }
  }
  return out;
}

export async function createSession(res: Response, req: Request, userId: string) {
  const token = randomBytes(32).toString('base64url');
  const expires = Date.now() + SESSION_DAYS * 86400_000;
  await run('INSERT INTO auth_sessions (token, user_id, expires_at) VALUES (?, ?, ?)', sha256(token), userId, expires);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    maxAge: SESSION_DAYS * 86400_000,
    path: '/',
  });
}

export async function destroySession(req: Request, res: Response) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) await run('DELETE FROM auth_sessions WHERE token = ?', sha256(token));
  res.clearCookie(COOKIE, { path: '/' });
}

/** Sign the user out everywhere, optionally keeping the current browser signed in. */
export async function destroyOtherSessions(userId: string, keepCookieToken?: string) {
  if (keepCookieToken) await run('DELETE FROM auth_sessions WHERE user_id = ? AND token != ?', userId, sha256(keepCookieToken));
  else await run('DELETE FROM auth_sessions WHERE user_id = ?', userId);
}

export function rowToUser(row: any): User {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    email: row.email ?? null,
    isAdmin: !!row.is_admin,
    tz: row.tz ?? null,
  };
}

export async function userFromToken(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const row = await one(
    `SELECT u.*, s.expires_at FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`,
    sha256(token),
  );
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    await run('DELETE FROM auth_sessions WHERE token = ?', sha256(token));
    return null;
  }
  return rowToUser(row);
}

export function userFromCookieHeader(header: string | undefined) {
  return userFromToken(parseCookies(header)[COOKIE]);
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  if (!req.path.startsWith('/api')) return next();
  try {
    const user = await userFromCookieHeader(req.headers.cookie);
    if (user) req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
  next();
}

const ADMIN_NAMES = (process.env.ADMIN_USERNAMES || '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

export async function createUser(username: string, displayName: string, password: string, email: string | null): Promise<User> {
  const id = newId();
  // The very first account (the site owner) is the admin, as is anyone listed in ADMIN_USERNAMES.
  const first = !(await one('SELECT 1 FROM users LIMIT 1'));
  const isAdmin = first || ADMIN_NAMES.includes(username.toLowerCase());
  await run(
    'INSERT INTO users (id, username, display_name, email, pass_hash, is_admin) VALUES (?, ?, ?, ?, ?, ?)',
    id, username, displayName, email, await hashPassword(password), isAdmin,
  );
  return { id, username, displayName, email, isAdmin };
}

/** Promote anyone in ADMIN_USERNAMES on start-up. */
export async function syncAdmins() {
  if (!ADMIN_NAMES.length) return;
  const rows = await all('SELECT id, username FROM users WHERE is_admin = false');
  for (const r of rows) if (ADMIN_NAMES.includes(String(r.username).toLowerCase())) await run('UPDATE users SET is_admin = true WHERE id = ?', r.id);
}

// Small in-memory rate limiter for sensitive endpoints.
const attempts = new Map<string, { count: number; reset: number }>();
export function rateLimit(key: string, max = 20, windowMs = 10 * 60_000) {
  const t = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.reset < t) {
    attempts.set(key, { count: 1, reset: t + windowMs });
    if (attempts.size > 10_000) for (const [k, v] of attempts) if (v.reset < t) attempts.delete(k);
    return true;
  }
  entry.count++;
  return entry.count <= max;
}
