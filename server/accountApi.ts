import { clearErrors, listErrors, reportError } from './errors';
import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { all, one, run, tx } from './db';
import {
  COOKIE, createSession, createUser, destroyOtherSessions, destroySession, hashPassword, parseCookies, rateLimit,
  requireUser, rowToUser, sha256, verifyPassword,
} from './auth';
import { fail, h, str, siteUrl } from './http';
import { mailConfigured, resetEmail, sendMail } from './mail';
import { storageStatus } from './storage';

export const account = Router();

const RESET_MINUTES = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function cleanEmail(v: unknown): string | null {
  const e = str(v, 200).toLowerCase();
  if (!e) return null;
  if (!EMAIL_RE.test(e)) fail(400, "That email address doesn't look right.");
  return e;
}

function checkNewPassword(pw: unknown): string {
  const p = typeof pw === 'string' ? pw : '';
  if (p.length < 8) fail(400, 'Password must be at least 8 characters.');
  if (p.length > 200) fail(400, 'Password is too long.');
  return p;
}

async function emailTaken(email: string, exceptUserId?: string) {
  const row = await one('SELECT id FROM users WHERE lower(email) = lower(?)', email);
  return !!row && row.id !== exceptUserId;
}

/** Create a one-hour single-use reset link for a user. */
async function createResetLink(base: string, userId: string) {
  const token = randomBytes(32).toString('base64url');
  await run('DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?', userId, Date.now());
  await run('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(token), userId, Date.now() + RESET_MINUTES * 60_000);
  return `${base}/reset/${token}`;
}

// ---------- sign up / sign in ----------

account.get('/auth/config', (_req, res) => {
  res.json({ emailEnabled: mailConfigured(), storage: storageStatus() });
});

account.post(
  '/auth/register',
  h(async (req, res) => {
    if (!rateLimit(`reg:${req.ip}`, 10)) fail(429, 'Too many attempts. Try again in a few minutes.');
    const username = str(req.body?.username, 24);
    const displayName = str(req.body?.displayName, 40) || username;
    const email = cleanEmail(req.body?.email);
    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username)) fail(400, 'Username must be 3-24 letters, numbers, dots, dashes or underscores.');
    const password = checkNewPassword(req.body?.password);
    if (await one('SELECT 1 FROM users WHERE lower(username) = lower(?)', username)) fail(409, 'That username is taken.');
    if (email && (await emailTaken(email))) fail(409, 'An account already uses that email. Try "Forgot password?" instead.');
    let user;
    try {
      user = await createUser(username, displayName, password, email);
    } catch (e: any) {
      if (e?.code === '23505') fail(409, 'That username or email is already in use.');
      throw e;
    }
    await createSession(res, req, user.id);
    return { user };
  }),
);

account.post(
  '/auth/login',
  h(async (req, res) => {
    if (!rateLimit(`login:${req.ip}`, 30)) fail(429, 'Too many attempts. Try again in a few minutes.');
    const id = str(req.body?.username, 200);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    // Sign in with either username or email.
    const row = await one('SELECT * FROM users WHERE lower(username) = lower(?) OR lower(email) = lower(?) LIMIT 1', id, id);
    if (!row || !(await verifyPassword(password, row.pass_hash))) fail(401, 'Wrong username or password.');
    await createSession(res, req, row.id);
    return { user: rowToUser(row) };
  }),
);

account.post(
  '/auth/logout',
  h(async (req, res) => {
    await destroySession(req, res);
  }),
);

account.get('/auth/me', (req, res) => {
  res.json({ user: req.user ?? null });
});

// ---------- account settings ----------

account.patch(
  '/auth/me',
  requireUser,
  h(async (req) => {
    const me = req.user!;
    const displayName = req.body?.displayName !== undefined ? str(req.body.displayName, 40) : me.displayName;
    if (!displayName) fail(400, 'Display name is required.');
    let email = me.email ?? null;
    if (req.body?.email !== undefined) {
      email = cleanEmail(req.body.email);
      if (email && (await emailTaken(email, me.id))) fail(409, 'Another account already uses that email.');
    }
    await run('UPDATE users SET display_name = ?, email = ? WHERE id = ?', displayName, email, me.id);
    return { user: { ...me, displayName, email } };
  }),
);

// The browser reports its time zone so emails can show local times.
account.post(
  '/auth/tz',
  requireUser,
  h(async (req) => {
    const tz = str(req.body?.tz, 60);
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
    } catch {
      fail(400, 'Unknown time zone.');
    }
    await run('UPDATE users SET tz = ? WHERE id = ?', tz, req.user!.id);
    return { ok: true };
  }),
);

account.post(
  '/auth/password',
  requireUser,
  h(async (req) => {
    if (!rateLimit(`pw:${req.user!.id}`, 10)) fail(429, 'Too many attempts. Try again in a few minutes.');
    const row = await one('SELECT pass_hash FROM users WHERE id = ?', req.user!.id);
    if (!(await verifyPassword(String(req.body?.current ?? ''), row.pass_hash))) fail(400, 'Your current password is not right.');
    const next = checkNewPassword(req.body?.next);
    await run('UPDATE users SET pass_hash = ? WHERE id = ?', await hashPassword(next), req.user!.id);
    // Sign out every other device.
    await destroyOtherSessions(req.user!.id, parseCookies(req.headers.cookie)[COOKIE]);
    return { ok: true };
  }),
);

account.post(
  '/auth/signout-everywhere',
  requireUser,
  h(async (req) => {
    await destroyOtherSessions(req.user!.id, parseCookies(req.headers.cookie)[COOKIE]);
  }),
);

// ---------- forgotten password ----------

account.post(
  '/auth/forgot',
  h(async (req) => {
    if (!rateLimit(`forgot:${req.ip}`, 8)) fail(429, 'Too many attempts. Try again in a few minutes.');
    const id = str(req.body?.identifier, 200);
    if (!id) fail(400, 'Enter your username or email.');
    const emailEnabled = mailConfigured();
    const row = await one('SELECT * FROM users WHERE lower(username) = lower(?) OR lower(email) = lower(?) LIMIT 1', id, id);
    // Always answer the same way so nobody can probe which accounts exist.
    if (row?.email && emailEnabled && rateLimit(`forgot-user:${row.id}`, 3, 30 * 60_000)) {
      const link = await createResetLink(siteUrl(req), row.id);
      const sent = await sendMail(resetEmail(row.email, row.display_name, link));
      if (!sent) console.warn(`Password reset email to user ${row.username} failed to send.`);
    }
    return { ok: true, emailEnabled };
  }),
);

account.get(
  '/auth/reset/:token',
  h(async (req) => {
    const row = await one(
      `SELECT u.username, u.display_name, r.expires_at, r.used FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ?`,
      sha256(String(req.params.token)),
    );
    if (!row || row.used || row.expires_at < Date.now()) fail(410, 'This reset link has expired or was already used. Ask for a new one.');
    return { username: row.username, displayName: row.display_name };
  }),
);

account.post(
  '/auth/reset',
  h(async (req, res) => {
    if (!rateLimit(`reset:${req.ip}`, 20)) fail(429, 'Too many attempts. Try again in a few minutes.');
    const hash = sha256(str(req.body?.token, 200));
    const password = checkNewPassword(req.body?.password);
    const userId = await tx(async () => {
      const r = await one('SELECT * FROM password_resets WHERE token_hash = ? FOR UPDATE', hash);
      if (!r || r.used || r.expires_at < Date.now()) fail(410, 'This reset link has expired or was already used. Ask for a new one.');
      await run('UPDATE password_resets SET used = true WHERE token_hash = ?', hash);
      await run('UPDATE users SET pass_hash = ? WHERE id = ?', await hashPassword(password), r.user_id);
      await destroyOtherSessions(r.user_id);
      return r.user_id as string;
    });
    await createSession(res, req, userId);
    const user = await one('SELECT * FROM users WHERE id = ?', userId);
    return { user: rowToUser(user) };
  }),
);

// ---------- admin (site owner) ----------

function requireAdmin(req: any, res: any, next: any) {
  if (!req.user?.isAdmin) return res.status(403).json({ error: 'Only the site admin can do that.' });
  next();
}

account.get(
  '/admin/users',
  requireUser,
  requireAdmin,
  h(async () => {
    const rows = await all(
      `SELECT u.id, u.username, u.display_name, u.email, u.is_admin, u.created_at,
        (SELECT COUNT(*)::int FROM members m WHERE m.user_id = u.id) AS campaigns,
        (SELECT COUNT(*)::int FROM characters c WHERE c.owner_id = u.id) AS characters
       FROM users u ORDER BY u.created_at DESC`,
    );
    return rows.map((r) => ({
      id: r.id, username: r.username, displayName: r.display_name, email: r.email, isAdmin: r.is_admin,
      createdAt: r.created_at, campaigns: r.campaigns, characters: r.characters,
    }));
  }),
);

account.post(
  '/admin/users/:uid/reset-link',
  requireUser,
  requireAdmin,
  h(async (req) => {
    const target = await one('SELECT id, username FROM users WHERE id = ?', String(req.params.uid));
    if (!target) fail(404, 'User not found.');
    return { url: await createResetLink(siteUrl(req), target.id), minutes: RESET_MINUTES };
  }),
);

account.patch(
  '/admin/users/:uid',
  requireUser,
  requireAdmin,
  h(async (req) => {
    const uid = String(req.params.uid);
    if (uid === req.user!.id) fail(400, "You can't change your own admin status.");
    await run('UPDATE users SET is_admin = ? WHERE id = ?', !!req.body?.isAdmin, uid);
  }),
);

// ---------- error alerts ----------

account.get('/admin/errors', requireUser, requireAdmin, h(async () => listErrors()));
account.delete('/admin/errors', requireUser, requireAdmin, h(async (req) => { await clearErrors(str(req.query.id, 40) || undefined); }));

/** Browser errors reported by the app (window.onerror, failed renders). Signed-out visitors can report too. */
account.post(
  '/client-errors',
  h(async (req) => {
    if (!rateLimit(`client-err:${req.ip}`, 20, 10 * 60_000)) return { ok: true };
    const b = req.body ?? {};
    const message = str(b.message, 500);
    if (!message) return { ok: true };
    // Noise from browser extensions and flaky networks isn't actionable.
    if (/ResizeObserver loop|Script error\.?$|Failed to fetch|Load failed|NetworkError|chrome-extension:|moz-extension:/i.test(`${message} ${b.stack ?? ''}`)) return { ok: true };
    await reportError({ source: 'client', message, stack: str(b.stack, 4000), path: str(b.path, 300), userId: req.user?.id });
    return { ok: true };
  }),
);
