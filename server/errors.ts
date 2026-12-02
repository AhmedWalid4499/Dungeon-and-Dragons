import { createHash } from 'node:crypto';
import { all, one, run } from './db';
import { brandedEmail, esc, mailConfigured, sendMail } from './mail';
import { siteUrl } from './http';

/**
 * Error alerts: every unexpected server or browser error is stored (grouped by fingerprint),
 * shown to site admins on the Account page, and emailed to them (throttled).
 */
const ALERT_EVERY_MS = 6 * 60 * 60_000; // same error: at most one email per 6 hours
const MAX_ALERTS_PER_DAY = 12;
const MAX_ROWS = 500;
let alertsToday = 0;
let alertDay = new Date().toDateString();

export interface ErrorReport {
  source: 'server' | 'client';
  message: string;
  stack?: string;
  path?: string;
  userId?: string | null;
}

const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n);

function fingerprint(r: ErrorReport) {
  // Group by message (numbers/ids stripped) and the first stack frame, so one bug = one row.
  const msg = r.message.replace(/[0-9a-f]{8,}|\d+/gi, '#');
  const frame = (r.stack || '').split('\n').find((l) => /\bat\b|@/.test(l))?.replace(/:\d+:\d+/g, '').trim() ?? '';
  return createHash('sha1').update(`${r.source}|${msg}|${frame}`).digest('hex').slice(0, 20);
}

export async function reportError(r: ErrorReport) {
  try {
    const rep = { ...r, message: clip(r.message, 500) || 'Unknown error', stack: clip(r.stack, 4000), path: clip(r.path, 300) };
    const fp = fingerprint(rep);
    const t = Date.now();
    const existing = await one('SELECT count, alerted_at FROM error_log WHERE fingerprint = ?', fp);
    if (existing) {
      await run('UPDATE error_log SET count = count + 1, last_seen = ?, path = ?, user_id = ? WHERE fingerprint = ?', t, rep.path, rep.userId ?? null, fp);
    } else {
      await run(
        'INSERT INTO error_log (fingerprint, source, message, stack, path, user_id, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        fp, rep.source, rep.message, rep.stack, rep.path, rep.userId ?? null, t, t,
      );
      const n = await one('SELECT COUNT(*)::int AS n FROM error_log');
      if (n.n > MAX_ROWS) await run('DELETE FROM error_log WHERE fingerprint IN (SELECT fingerprint FROM error_log ORDER BY last_seen ASC LIMIT ?)', n.n - MAX_ROWS);
    }
    if (t - Number(existing?.alerted_at ?? 0) > ALERT_EVERY_MS) await alertAdmins(fp, rep, (existing?.count ?? 0) + 1);
  } catch (e) {
    console.error('Could not record error:', e);
  }
}

async function alertAdmins(fp: string, r: ErrorReport, count: number) {
  if (!mailConfigured()) return;
  const today = new Date().toDateString();
  if (today !== alertDay) { alertDay = today; alertsToday = 0; }
  if (alertsToday >= MAX_ALERTS_PER_DAY) return;
  // Claim the alert first so parallel errors don't send duplicates.
  const claimed = await one('UPDATE error_log SET alerted_at = ? WHERE fingerprint = ? AND alerted_at < ? RETURNING fingerprint', Date.now(), fp, Date.now() - ALERT_EVERY_MS);
  if (!claimed) return;
  const admins = await all('SELECT email, display_name FROM users WHERE is_admin = true AND email IS NOT NULL');
  if (!admins.length) return;
  alertsToday++;
  const where = r.source === 'client' ? 'in someone’s browser' : 'on the server';
  for (const a of admins) {
    await sendMail(brandedEmail(a.email, `⚠️ Site error: ${r.message.slice(0, 70)}`, {
      greeting: `Hi ${esc(a.display_name)},`,
      paragraphs: [
        `Something went wrong ${where}${r.path ? ` at <code>${esc(r.path)}</code>` : ''}${count > 1 ? ` (seen ${count} times so far)` : ''}:`,
        `<b>${esc(r.message)}</b>`,
        r.stack ? `<pre style="white-space:pre-wrap;font-size:11px;background:#f4f1ea;padding:8px;border-radius:6px">${esc(r.stack.split('\n').slice(0, 8).join('\n'))}</pre>` : '',
        'You will get at most one email per error every 6 hours. The full list is on your Account page under <b>Site errors</b>.',
      ].filter(Boolean),
      button: { label: 'Open site errors', url: `${siteUrl()}/account#errors` },
    }));
  }
}

export async function listErrors() {
  const rows = await all('SELECT * FROM error_log ORDER BY last_seen DESC LIMIT 100');
  return rows.map((r) => ({
    id: r.fingerprint, source: r.source, message: r.message, stack: r.stack, path: r.path,
    count: r.count, firstSeen: Number(r.first_seen), lastSeen: Number(r.last_seen),
  }));
}

export async function clearErrors(id?: string) {
  if (id) await run('DELETE FROM error_log WHERE fingerprint = ?', id);
  else await run('DELETE FROM error_log');
}
