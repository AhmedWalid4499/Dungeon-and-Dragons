import { Router } from 'express';
import { all, newId, now, one, parseJson, run } from './db';
import { emitTo, rooms } from './realtime';
import { addFeed, fail, h, requireDm, requireMember, str } from './http';
import { pushTo } from './push';
import type { Handout } from '../shared/types';

/** Handouts: letters, maps, portraits… the DM prepares them and reveals them to everyone or to one player. */
export const handouts = Router();

const MAX_HANDOUTS = 300;

const toHandout = (r: any): Handout => ({
  id: r.id,
  title: r.title,
  body: r.body,
  imageId: r.image_id ?? null,
  sharedWith: parseJson<'all' | string[]>(r.shared_with, []),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const canSee = (h: Handout, userId: string) => h.sharedWith === 'all' || h.sharedWith.includes(userId);
const recipientsOf = (sw: 'all' | string[], players: string[]) => (sw === 'all' ? players : sw.filter((u) => players.includes(u)));

async function players(campaignId: string) {
  return (await all(`SELECT user_id FROM members WHERE campaign_id = ? AND role = 'player'`, campaignId)).map((r) => r.user_id as string);
}

async function cleanShared(campaignId: string, v: unknown): Promise<'all' | string[]> {
  if (v === 'all') return 'all';
  if (!Array.isArray(v)) return [];
  const ps = await players(campaignId);
  return [...new Set(v.map((x) => str(x, 40)))].filter((u) => ps.includes(u));
}

async function cleanImage(campaignId: string, v: unknown) {
  const id = str(v, 40);
  if (!id) return null;
  const img = await one('SELECT id FROM images WHERE id = ? AND campaign_id = ?', id, campaignId);
  if (!img) fail(400, 'That image was not found. Try uploading it again.');
  return id;
}

async function dropImageIfUnused(campaignId: string, imageId: string | null) {
  if (!imageId) return;
  const still = await one('SELECT 1 FROM handouts WHERE campaign_id = ? AND image_id = ?', campaignId, imageId);
  if (!still) await run(`DELETE FROM images WHERE id = ? AND campaign_id = ? AND kind = 'handout'`, imageId, campaignId);
}

/** Tell everyone who can now see the handout (and who just lost it). */
async function announce(campaignId: string, dmId: string, before: Handout | null, after: Handout | null) {
  const ps = await players(campaignId);
  const had = new Set(before ? recipientsOf(before.sharedWith, ps) : []);
  const has = after ? recipientsOf(after.sharedWith, ps) : [];
  const fresh = has.filter((u) => !had.has(u));
  emitTo(rooms.dm(campaignId), 'handouts:changed', { campaignId });
  for (const u of new Set([...had, ...has])) emitTo(rooms.user(u), 'handouts:changed', { campaignId });
  if (after && fresh.length) {
    emitTo(fresh.map((u) => rooms.user(u)), 'handout:shared', { campaignId, handout: after });
    if (after.sharedWith === 'all' && before?.sharedWith !== 'all') {
      await addFeed(campaignId, dmId, 'system', { text: `📜 The DM shared a handout with the party: “${after.title}”` });
    }
    const camp = await one('SELECT name FROM campaigns WHERE id = ?', campaignId);
    await pushTo(fresh, { title: `📜 New handout${camp ? ` in ${camp.name}` : ''}`, body: after.title, url: `/c/${campaignId}/handouts`, tag: `handout-${after.id}` });
  }
}

handouts.get(
  '/campaigns/:id/handouts',
  h(async (req) => {
    const m = await requireMember(req);
    const rows = (await all('SELECT * FROM handouts WHERE campaign_id = ? ORDER BY created_at DESC', m.campaign_id)).map(toHandout);
    if (m.role === 'dm') return rows;
    // Players only see handouts shared with them, and not who else has them.
    return rows.filter((x) => canSee(x, m.user_id)).map((x) => ({ ...x, sharedWith: x.sharedWith === 'all' ? 'all' : [m.user_id] }));
  }),
);

handouts.post(
  '/campaigns/:id/handouts',
  h(async (req) => {
    const m = await requireDm(req);
    const count = await one('SELECT COUNT(*)::int AS n FROM handouts WHERE campaign_id = ?', m.campaign_id);
    if (count.n >= MAX_HANDOUTS) fail(400, `Up to ${MAX_HANDOUTS} handouts per campaign.`);
    const title = str(req.body?.title, 120);
    if (!title) fail(400, 'Give the handout a title.');
    const id = newId();
    const ts = now();
    const shared = await cleanShared(m.campaign_id, req.body?.sharedWith);
    await run(
      'INSERT INTO handouts (id, campaign_id, title, body, image_id, shared_with, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, m.campaign_id, title, str(req.body?.body, 20_000), await cleanImage(m.campaign_id, req.body?.imageId), JSON.stringify(shared), ts, ts,
    );
    const created = toHandout(await one('SELECT * FROM handouts WHERE id = ?', id));
    await announce(m.campaign_id, m.user_id, null, created);
    return created;
  }),
);

handouts.patch(
  '/campaigns/:id/handouts/:hid',
  h(async (req) => {
    const m = await requireDm(req);
    const row = await one('SELECT * FROM handouts WHERE id = ? AND campaign_id = ?', String(req.params.hid), m.campaign_id);
    if (!row) fail(404, 'Handout not found.');
    const before = toHandout(row);
    const title = req.body?.title !== undefined ? str(req.body.title, 120) : before.title;
    if (!title) fail(400, 'Give the handout a title.');
    const body = req.body?.body !== undefined ? str(req.body.body, 20_000) : before.body;
    const imageId = req.body?.imageId !== undefined ? await cleanImage(m.campaign_id, req.body.imageId) : before.imageId;
    const shared = req.body?.sharedWith !== undefined ? await cleanShared(m.campaign_id, req.body.sharedWith) : before.sharedWith;
    await run('UPDATE handouts SET title = ?, body = ?, image_id = ?, shared_with = ?, updated_at = ? WHERE id = ?',
      title, body, imageId, JSON.stringify(shared), now(), before.id);
    if (before.imageId !== imageId) await dropImageIfUnused(m.campaign_id, before.imageId);
    const after = toHandout(await one('SELECT * FROM handouts WHERE id = ?', before.id));
    await announce(m.campaign_id, m.user_id, before, after);
    return after;
  }),
);

handouts.delete(
  '/campaigns/:id/handouts/:hid',
  h(async (req) => {
    const m = await requireDm(req);
    const row = await one('SELECT * FROM handouts WHERE id = ? AND campaign_id = ?', String(req.params.hid), m.campaign_id);
    if (!row) fail(404, 'Handout not found.');
    await run('DELETE FROM handouts WHERE id = ?', row.id);
    await dropImageIfUnused(m.campaign_id, row.image_id);
    await announce(m.campaign_id, m.user_id, toHandout(row), null);
    return { ok: true };
  }),
);
