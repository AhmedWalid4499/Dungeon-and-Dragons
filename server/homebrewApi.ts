import { Router } from 'express';
import { all, newId, now, one, parseJson, run } from './db';
import { rateLimit } from './auth';
import { emitTo, rooms } from './realtime';
import { fail, h, isObj } from './http';
import { HOMEBREW_KINDS, type HomebrewEntry, type HomebrewKind } from '../shared/types';

/**
 * Homebrew: spells, items, monsters, species, classes, backgrounds and feats
 * that players and DMs write themselves.
 *
 * Each entry belongs to the person who made it. "Shared" entries are visible
 * to everyone who plays in a campaign with its author (so the DM can read a
 * player's homebrew spell, and players can pick the DM's homebrew species).
 * Unshared entries are only visible to their author: handy for secret monsters.
 */
export const homebrew = Router();

const MAX_PER_USER = 1000;
const MAX_BYTES = 60_000;

/** Deep-copy untrusted JSON, keeping only plain values, with size limits. */
function cleanValue(v: unknown, depth: number): unknown {
  if (typeof v === 'string') return v.slice(0, 10_000);
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'boolean' || v === null) return v;
  if (depth >= 6) return undefined;
  if (Array.isArray(v)) return v.slice(0, 200).map((x) => cleanValue(x, depth + 1)).filter((x) => x !== undefined);
  if (isObj(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (!/^[a-zA-Z0-9_]{1,40}$/.test(k)) continue;
      const c = cleanValue(x, depth + 1);
      if (c !== undefined) out[k] = c;
    }
    return out;
  }
  return undefined;
}

function cleanEntry(body: any): { kind: HomebrewKind; name: string; shared: boolean; data: Record<string, unknown> } {
  const kind = body?.kind as HomebrewKind;
  if (!HOMEBREW_KINDS.includes(kind)) fail(400, 'Unknown kind of homebrew.');
  if (!isObj(body?.data)) fail(400, 'Missing homebrew details.');
  if (JSON.stringify(body.data).length > MAX_BYTES) fail(413, 'That homebrew entry is too long.');
  const data = cleanValue(body.data, 0) as Record<string, unknown>;
  const name = typeof data.name === 'string' ? data.name.trim().slice(0, 80) : '';
  if (!name) fail(400, 'Give it a name.');
  data.name = name;
  delete data.id;
  delete data.homebrew;
  return { kind, name, shared: body?.shared !== false, data };
}

function toEntry(r: any): HomebrewEntry {
  return {
    id: r.id,
    kind: r.kind,
    ownerId: r.owner_id,
    ownerName: r.display_name ?? 'Someone',
    shared: !!r.shared,
    data: { ...parseJson<Record<string, unknown>>(r.data, {}), name: r.name },
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function loadEntry(id: string) {
  return one('SELECT h.*, u.display_name FROM homebrew h JOIN users u ON u.id = h.owner_id WHERE h.id = ?', id);
}

/** Tell the author and everyone who plays with them that the homebrew list changed. */
async function announce(ownerId: string) {
  const camps = await all<{ campaign_id: string }>('SELECT campaign_id FROM members WHERE user_id = ?', ownerId);
  emitTo([rooms.user(ownerId), ...camps.map((c) => rooms.all(c.campaign_id))], 'homebrew:changed');
}

homebrew.get('/homebrew', h(async (req) => {
  const me = req.user!.id;
  const rows = await all(
    `SELECT h.*, u.display_name FROM homebrew h JOIN users u ON u.id = h.owner_id
     WHERE h.owner_id = ?
        OR (h.shared AND h.owner_id IN (
              SELECT m2.user_id FROM members m1 JOIN members m2 ON m2.campaign_id = m1.campaign_id WHERE m1.user_id = ?))
     ORDER BY h.kind, lower(h.name)`,
    me, me,
  );
  return rows.map(toEntry);
}));

homebrew.post('/homebrew', h(async (req) => {
  const me = req.user!.id;
  if (!rateLimit(`homebrew:${me}`, 120, 10 * 60_000)) fail(429, 'Slow down a little, then try again.');
  const e = cleanEntry(req.body);
  const count = await one<{ n: number }>('SELECT COUNT(*)::int AS n FROM homebrew WHERE owner_id = ?', me);
  if (Number(count?.n ?? 0) >= MAX_PER_USER) fail(400, `You can keep up to ${MAX_PER_USER} homebrew entries. Delete some old ones first.`);
  const id = `hb-${newId()}`;
  const t = now();
  await run(
    'INSERT INTO homebrew (id, owner_id, kind, name, shared, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, me, e.kind, e.name, e.shared, JSON.stringify(e.data), t, t,
  );
  await announce(me);
  return toEntry(await loadEntry(id));
}));

homebrew.put('/homebrew/:hbId', h(async (req) => {
  const me = req.user!.id;
  const row = await loadEntry(String(req.params.hbId));
  if (!row || row.owner_id !== me) fail(404, 'Homebrew not found, or it is not yours to edit.');
  const e = cleanEntry({ ...req.body, kind: row.kind });
  await run('UPDATE homebrew SET name = ?, shared = ?, data = ?, updated_at = ? WHERE id = ?', e.name, e.shared, JSON.stringify(e.data), now(), row.id);
  await announce(me);
  return toEntry(await loadEntry(row.id));
}));

homebrew.delete('/homebrew/:hbId', h(async (req) => {
  const me = req.user!.id;
  const row = await one('SELECT id, owner_id FROM homebrew WHERE id = ?', String(req.params.hbId));
  if (!row || row.owner_id !== me) fail(404, 'Homebrew not found, or it is not yours to delete.');
  await run('DELETE FROM homebrew WHERE id = ?', row.id);
  await announce(me);
  return { ok: true };
}));
