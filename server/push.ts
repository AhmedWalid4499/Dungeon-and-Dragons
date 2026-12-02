import { Router } from 'express';
import { all, one, run } from './db';
import { fail, h, isObj, str } from './http';
import { requireUser } from './auth';

/**
 * Web push notifications ("It's your turn!", new handouts, whispers, session reminders).
 *
 * Keys come from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY if set; otherwise a key pair
 * is generated once and stored in the database so it survives restarts.
 */

export interface Notice {
  title: string;
  body: string;
  /** Path inside the app to open when the notification is tapped. */
  url: string;
  tag?: string;
}

let ready: Promise<{ wp: typeof import('web-push'); publicKey: string } | null> | null = null;

function setup() {
  ready ??= (async () => {
    try {
      const wp = (await import('web-push')).default as unknown as typeof import('web-push');
      let publicKey = process.env.VAPID_PUBLIC_KEY || '';
      let privateKey = process.env.VAPID_PRIVATE_KEY || '';
      if (!publicKey || !privateKey) {
        const row = await one(`SELECT value FROM settings WHERE key = 'vapid'`);
        if (row) ({ publicKey, privateKey } = JSON.parse(row.value));
        else {
          ({ publicKey, privateKey } = wp.generateVAPIDKeys());
          await run(`INSERT INTO settings (key, value) VALUES ('vapid', ?) ON CONFLICT (key) DO NOTHING`, JSON.stringify({ publicKey, privateKey }));
          // Another server may have won the race; use whatever is stored.
          ({ publicKey, privateKey } = JSON.parse((await one(`SELECT value FROM settings WHERE key = 'vapid'`)).value));
        }
      }
      const contact = process.env.VAPID_SUBJECT || process.env.APP_URL || 'https://example.com';
      wp.setVapidDetails(contact.startsWith('http') || contact.startsWith('mailto:') ? contact : `mailto:${contact}`, publicKey, privateKey);
      return { wp, publicKey };
    } catch (e: any) {
      console.error('Push notifications unavailable:', e?.message || e);
      return null;
    }
  })();
  return ready;
}

/** Send a notification to every device these users enabled. Never throws. */
export async function pushTo(userIds: string[], notice: Notice) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return 0;
  try {
    const subs = await all('SELECT endpoint, keys FROM push_subs WHERE user_id = ANY(?)', ids);
    if (!subs.length) return 0;
    const p = await setup();
    if (!p) return 0;
    const payload = JSON.stringify({ ...notice, tag: notice.tag ?? notice.url });
    const results = await Promise.allSettled(
      subs.map((s) => p.wp.sendNotification({ endpoint: s.endpoint, keys: JSON.parse(s.keys) }, payload, { TTL: 3600, urgency: 'high', timeout: 10_000 })),
    );
    let ok = 0;
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (r.status === 'fulfilled') ok++;
      else if ([404, 410].includes((r.reason as any)?.statusCode)) await run('DELETE FROM push_subs WHERE endpoint = ?', subs[i].endpoint);
    }
    return ok;
  } catch (e: any) {
    console.error('Push failed:', e?.message || e);
    return 0;
  }
}

export const push = Router();

push.get(
  '/push/key',
  h(async () => {
    const p = await setup();
    return { publicKey: p?.publicKey ?? null };
  }),
);

push.post(
  '/push/subscribe',
  requireUser,
  h(async (req) => {
    const sub = req.body?.subscription;
    const endpoint = str(sub?.endpoint, 1000);
    if (!/^https:\/\//.test(endpoint) || !isObj(sub?.keys) || !str(sub.keys.p256dh, 200) || !str(sub.keys.auth, 100)) fail(400, 'Invalid subscription.');
    const count = await one('SELECT COUNT(*)::int AS n FROM push_subs WHERE user_id = ?', req.user!.id);
    if (count.n >= 20) await run('DELETE FROM push_subs WHERE endpoint IN (SELECT endpoint FROM push_subs WHERE user_id = ? ORDER BY created_at LIMIT 1)', req.user!.id);
    await run(
      `INSERT INTO push_subs (endpoint, user_id, keys) VALUES (?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, keys = EXCLUDED.keys`,
      endpoint, req.user!.id, JSON.stringify({ p256dh: str(sub.keys.p256dh, 200), auth: str(sub.keys.auth, 100) }),
    );
    return { ok: true };
  }),
);

push.post(
  '/push/unsubscribe',
  requireUser,
  h(async (req) => {
    await run('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?', str(req.body?.endpoint, 1000), req.user!.id);
    return { ok: true };
  }),
);

push.post(
  '/push/test',
  requireUser,
  h(async (req) => {
    const n = await pushTo([req.user!.id], { title: 'Desperate Housewives D&D', body: 'Notifications are working! 🎲', url: '/account', tag: 'test' });
    return { sent: n };
  }),
);
