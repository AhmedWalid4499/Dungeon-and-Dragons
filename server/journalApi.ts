import { Router } from 'express';
import { all, newId, now, one, run } from './db';
import { rateLimit } from './auth';
import { emitTo, rooms } from './realtime';
import { fail, h, requireMember, str } from './http';
import type { JournalEntry, JournalKind } from '../shared/types';

/**
 * The notebook: everyone at the table (DM included) keeps notes only they can read,
 * and an in-character diary whose entries they can choose to share with the table.
 * Shared diary entries can be woven into Storybook chapters.
 */
export const journal = Router();

const MAX_BODY = 30_000;
const MAX_ENTRIES = 500;

const SELECT = `SELECT j.*, u.display_name, (ch.data::json)->>'name' AS character_name
  FROM journal j JOIN users u ON u.id = j.user_id
  LEFT JOIN members m ON m.campaign_id = j.campaign_id AND m.user_id = j.user_id
  LEFT JOIN characters ch ON ch.id = m.character_id`;

export function toEntry(r: any): JournalEntry {
  return {
    id: r.id,
    userId: r.user_id,
    userName: r.display_name ?? 'Someone',
    characterName: r.character_name || null,
    kind: r.kind,
    title: r.title,
    body: r.body,
    shared: r.kind === 'diary' && !!r.shared,
    sessionId: r.session_id ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Diary entries the whole table can read (used by the Storybook too). */
export async function sharedDiary(campaignId: string, sessionId?: string | null) {
  const rows = await all(`${SELECT} WHERE j.campaign_id = ? AND j.kind = 'diary' AND j.shared = true ${sessionId ? 'AND j.session_id = ?' : ''} ORDER BY j.created_at`,
    ...(sessionId ? [campaignId, sessionId] : [campaignId]));
  return rows.map(toEntry);
}

function clean(body: any, existing?: { kind: JournalKind }) {
  const kind: JournalKind = existing?.kind ?? (body?.kind === 'diary' ? 'diary' : 'note');
  const text = typeof body?.body === 'string' ? body.body.slice(0, MAX_BODY) : '';
  const title = str(body?.title, 140);
  if (!title && !text.trim()) fail(400, 'Write something first.');
  return { kind, title, body: text, shared: kind === 'diary' && body?.shared === true, sessionId: str(body?.sessionId, 40) || null };
}

async function checkSession(campaignId: string, sessionId: string | null) {
  if (!sessionId) return;
  const s = await one(`SELECT 1 FROM records WHERE id = ? AND campaign_id = ? AND kind = 'session'`, sessionId, campaignId);
  if (!s) fail(400, 'That session was not found.');
}

const changed = (campaignId: string, userId: string, wasOrIsShared: boolean) =>
  emitTo(wasOrIsShared ? rooms.all(campaignId) : rooms.user(userId), 'journal:changed', { campaignId });

journal.get(
  '/campaigns/:id/journal',
  h(async (req) => {
    const m = await requireMember(req);
    const mine = await all(`${SELECT} WHERE j.campaign_id = ? AND j.user_id = ? ORDER BY j.updated_at DESC`, m.campaign_id, m.user_id);
    const shared = (await sharedDiary(m.campaign_id)).filter((e) => e.userId !== m.user_id).reverse();
    return { mine: mine.map(toEntry), shared };
  }),
);

journal.post(
  '/campaigns/:id/journal',
  h(async (req) => {
    const m = await requireMember(req);
    if (!rateLimit(`journal:${m.user_id}`, 200, 10 * 60_000)) fail(429, 'Slow down a little and try again in a few minutes.');
    const e = clean(req.body);
    await checkSession(m.campaign_id, e.sessionId);
    const count = await one('SELECT COUNT(*)::int AS n FROM journal WHERE campaign_id = ? AND user_id = ?', m.campaign_id, m.user_id);
    if (count.n >= MAX_ENTRIES) fail(400, `You have ${MAX_ENTRIES} entries in this campaign. Delete some old ones first.`);
    const id = newId();
    await run('INSERT INTO journal (id, campaign_id, user_id, kind, title, body, shared, session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, m.campaign_id, m.user_id, e.kind, e.title, e.body, e.shared, e.sessionId);
    changed(m.campaign_id, m.user_id, e.shared);
    return toEntry(await one(`${SELECT} WHERE j.id = ?`, id));
  }),
);

journal.put(
  '/campaigns/:id/journal/:jid',
  h(async (req) => {
    const m = await requireMember(req);
    if (!rateLimit(`journal:${m.user_id}`, 200, 10 * 60_000)) fail(429, 'Slow down a little and try again in a few minutes.');
    const cur = await one('SELECT * FROM journal WHERE id = ? AND campaign_id = ?', String(req.params.jid), m.campaign_id);
    if (!cur || cur.user_id !== m.user_id) fail(404, 'Entry not found.');
    const e = clean(req.body, cur);
    await checkSession(m.campaign_id, e.sessionId);
    await run('UPDATE journal SET title = ?, body = ?, shared = ?, session_id = ?, updated_at = ? WHERE id = ?', e.title, e.body, e.shared, e.sessionId, now(), cur.id);
    changed(m.campaign_id, m.user_id, e.shared || !!cur.shared);
    return toEntry(await one(`${SELECT} WHERE j.id = ?`, cur.id));
  }),
);

journal.delete(
  '/campaigns/:id/journal/:jid',
  h(async (req) => {
    const m = await requireMember(req);
    const cur = await one('SELECT * FROM journal WHERE id = ? AND campaign_id = ?', String(req.params.jid), m.campaign_id);
    if (!cur || cur.user_id !== m.user_id) fail(404, 'Entry not found.');
    await run('DELETE FROM journal WHERE id = ?', cur.id);
    changed(m.campaign_id, m.user_id, !!cur.shared);
    return { ok: true };
  }),
);
