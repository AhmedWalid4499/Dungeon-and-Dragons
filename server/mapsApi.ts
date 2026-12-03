import express, { Router } from 'express';
import { all, newId, now, one, parseJson, run, tx } from './db';
import { emitTo, rooms } from './realtime';
import { fail, h, isObj, membership, requireDm, requireMember, str, type MemberRow } from './http';
import type { BattleMap, CombatSide, CombatState, GeneratedMapStyle, MapBackground, MapToken } from '../shared/types';

export const maps = Router();

const MAX_MAPS = 40;
const MAX_TOKENS = 300;
const MAX_CELLS = 120;
const MAX_IMAGE = 15 * 1024 * 1024;
export const MAX_IMAGES_TOTAL = 150 * 1024 * 1024;
const STYLES: GeneratedMapStyle[] = ['dungeon', 'cavern', 'forest', 'tavern'];

type MapData = Omit<BattleMap, 'id' | 'name' | 'isActive' | 'createdAt' | 'updatedAt'>;

const int = (v: unknown, min: number, max: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : dflt;
};

function cleanBackground(b: unknown): MapBackground {
  if (!isObj(b)) return { kind: 'none' };
  if (b.kind === 'image' && typeof b.imageId === 'string') return { kind: 'image', imageId: str(b.imageId, 40) };
  if (b.kind === 'url') {
    const url = str(b.url, 2000);
    if (!/^https?:\/\/[^\s]+$/i.test(url)) fail(400, 'Map link must start with http:// or https://');
    return { kind: 'url', url };
  }
  if (b.kind === 'generated') {
    const style = STYLES.find((s) => s === b.style) ?? 'dungeon';
    return { kind: 'generated', style, seed: int(b.seed, 0, 2 ** 31 - 1, 1) };
  }
  return { kind: 'none' };
}

function cleanToken(t: any, existing?: MapToken): MapToken {
  const base = existing ?? ({ id: newId(), name: 'Token', x: 0, y: 0, size: 1, color: '#d4a23a' } as MapToken);
  const out: MapToken = { ...base };
  if (t?.name !== undefined) out.name = str(t.name, 60) || 'Token';
  if (t?.x !== undefined) out.x = int(t.x, -10, 500, base.x);
  if (t?.y !== undefined) out.y = int(t.y, -10, 500, base.y);
  if (t?.size !== undefined) out.size = int(t.size, 1, 6, 1);
  if (t?.color !== undefined) out.color = /^#[0-9a-fA-F]{3,8}$/.test(String(t.color)) ? String(t.color) : base.color;
  if (t?.icon !== undefined) out.icon = str(t.icon, 8) || undefined;
  if (t?.characterId !== undefined) out.characterId = str(t.characterId, 40) || undefined;
  if (t?.combatantId !== undefined) out.combatantId = str(t.combatantId, 40) || undefined;
  if (t?.hidden !== undefined) out.hidden = !!t.hidden;
  if (t?.side !== undefined) out.side = (['party', 'enemy', 'ally'] as const).find((s) => s === t.side);
  return out;
}

function defaults(): MapData {
  return {
    background: { kind: 'none' },
    cols: 24,
    rows: 18,
    cellPx: 70,
    offsetX: 0,
    offsetY: 0,
    showGrid: true,
    gridOpacity: 0.35,
    feetPerCell: 5,
    tokens: [],
    fog: { enabled: false, revealed: '' },
  };
}

function applySettings(d: MapData, body: any) {
  if (body.background !== undefined) d.background = cleanBackground(body.background);
  if (body.cols !== undefined) d.cols = int(body.cols, 4, MAX_CELLS, d.cols);
  if (body.rows !== undefined) d.rows = int(body.rows, 4, MAX_CELLS, d.rows);
  if (body.cellPx !== undefined) d.cellPx = int(body.cellPx, 10, 400, d.cellPx);
  if (body.offsetX !== undefined) d.offsetX = int(body.offsetX, -400, 400, d.offsetX);
  if (body.offsetY !== undefined) d.offsetY = int(body.offsetY, -400, 400, d.offsetY);
  if (body.showGrid !== undefined) d.showGrid = !!body.showGrid;
  if (body.gridOpacity !== undefined) d.gridOpacity = Math.max(0, Math.min(1, Number(body.gridOpacity) || 0));
  if (body.feetPerCell !== undefined) d.feetPerCell = int(body.feetPerCell, 1, 100, 5);
  if (isObj(body.fog)) {
    const revealed = typeof body.fog.revealed === 'string' ? body.fog.revealed : d.fog.revealed;
    if (revealed.length > 20_000 || !/^[A-Za-z0-9+/=]*$/.test(revealed)) fail(400, 'Invalid fog data.');
    d.fog = { enabled: body.fog.enabled !== undefined ? !!body.fog.enabled : d.fog.enabled, revealed };
  }
}

function view(row: any, activeId: string | null, forPlayer: boolean): BattleMap {
  const d = { ...defaults(), ...parseJson<MapData>(row.data, defaults()) };
  return {
    id: row.id,
    name: row.name,
    ...d,
    tokens: forPlayer ? d.tokens.filter((t) => !t.hidden) : d.tokens,
    isActive: row.id === activeId,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function activeMapId(campaignId: string): Promise<string | null> {
  return (await one('SELECT active_map_id FROM campaigns WHERE id = ?', campaignId))?.active_map_id ?? null;
}

function notify(campaignId: string, mapId: string) {
  emitTo(rooms.all(campaignId), 'map:changed', { campaignId, mapId });
}

/** Load a map row with a row lock, apply a change, and save it. */
async function mutate(campaignId: string, mapId: string, fn: (d: MapData, row: any) => void | Promise<void>) {
  return tx(async () => {
    const row = await one('SELECT * FROM maps WHERE id = ? AND campaign_id = ? FOR UPDATE', mapId, campaignId);
    if (!row) fail(404, 'Map not found.');
    const d = { ...defaults(), ...parseJson<MapData>(row.data, defaults()) };
    await fn(d, row);
    const ts = now();
    await run('UPDATE maps SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify(d), ts, mapId);
    return { ...row, data: JSON.stringify(d), updated_at: ts };
  });
}

/** Players can only see the active map. */
async function requireMapAccess(m: MemberRow, mapId: string) {
  if (m.role === 'dm') return;
  if ((await activeMapId(m.campaign_id)) !== mapId) fail(404, 'Map not found.');
}

// ---------- maps ----------

maps.get(
  '/campaigns/:id/maps',
  h(async (req) => {
    const m = await requireMember(req);
    const active = await activeMapId(m.campaign_id);
    if (m.role === 'dm') {
      const rows = await all('SELECT * FROM maps WHERE campaign_id = ? ORDER BY created_at', m.campaign_id);
      return rows.map((r) => view(r, active, false));
    }
    if (!active) return [];
    const row = await one('SELECT * FROM maps WHERE id = ? AND campaign_id = ?', active, m.campaign_id);
    return row ? [view(row, active, true)] : [];
  }),
);

maps.post(
  '/campaigns/:id/maps',
  h(async (req) => {
    const m = await requireDm(req);
    const count = await one('SELECT COUNT(*)::int AS n FROM maps WHERE campaign_id = ?', m.campaign_id);
    if (count.n >= MAX_MAPS) fail(400, `You can keep up to ${MAX_MAPS} maps per campaign. Delete one first.`);
    const name = str(req.body?.name, 80) || 'New map';
    const d = defaults();
    applySettings(d, req.body ?? {});
    const id = newId();
    await run('INSERT INTO maps (id, campaign_id, name, data) VALUES (?, ?, ?, ?)', id, m.campaign_id, name, JSON.stringify(d));
    if (req.body?.activate) {
      await run('UPDATE campaigns SET active_map_id = ? WHERE id = ?', id, m.campaign_id);
      emitTo(rooms.all(m.campaign_id), 'campaign:changed', { campaignId: m.campaign_id });
    }
    notify(m.campaign_id, id);
    const row = await one('SELECT * FROM maps WHERE id = ?', id);
    return view(row, await activeMapId(m.campaign_id), false);
  }),
);

maps.patch(
  '/campaigns/:id/maps/:mid',
  h(async (req) => {
    const m = await requireDm(req);
    const mid = String(req.params.mid);
    const row = await mutate(m.campaign_id, mid, async (d, r) => {
      applySettings(d, req.body ?? {});
      const name = str(req.body?.name, 80);
      if (name) await run('UPDATE maps SET name = ? WHERE id = ?', name, r.id);
      d.tokens = d.tokens.filter((t) => t.x < d.cols + 2 && t.y < d.rows + 2);
    });
    if (req.body?.background !== undefined) await cleanupImages(m.campaign_id);
    notify(m.campaign_id, mid);
    return view({ ...row, name: str(req.body?.name, 80) || row.name }, await activeMapId(m.campaign_id), false);
  }),
);

maps.delete(
  '/campaigns/:id/maps/:mid',
  h(async (req) => {
    const m = await requireDm(req);
    const mid = String(req.params.mid);
    await run('DELETE FROM maps WHERE id = ? AND campaign_id = ?', mid, m.campaign_id);
    await cleanupImages(m.campaign_id);
    if ((await activeMapId(m.campaign_id)) === mid) {
      await run('UPDATE campaigns SET active_map_id = NULL WHERE id = ?', m.campaign_id);
      emitTo(rooms.all(m.campaign_id), 'campaign:changed', { campaignId: m.campaign_id });
    }
    notify(m.campaign_id, mid);
  }),
);

/** Show a map to the players (or hide all maps). */
maps.post(
  '/campaigns/:id/maps/:mid/activate',
  h(async (req) => {
    const m = await requireDm(req);
    const mid = String(req.params.mid);
    const active = req.body?.active !== false;
    if (active && !(await one('SELECT 1 FROM maps WHERE id = ? AND campaign_id = ?', mid, m.campaign_id))) fail(404, 'Map not found.');
    await run('UPDATE campaigns SET active_map_id = ? WHERE id = ?', active ? mid : null, m.campaign_id);
    emitTo(rooms.all(m.campaign_id), 'campaign:changed', { campaignId: m.campaign_id });
    notify(m.campaign_id, mid);
    return { activeMapId: active ? mid : null };
  }),
);

// ---------- tokens ----------

function canMoveToken(m: MemberRow, t: MapToken) {
  return m.role === 'dm' || (!!m.character_id && t.characterId === m.character_id);
}

function emitToken(campaignId: string, mapId: string, token: MapToken, removed = false) {
  const payload = { campaignId, mapId, token, removed };
  emitTo(rooms.dm(campaignId), 'map:token', payload);
  emitTo(rooms.players(campaignId), 'map:token', token.hidden ? { ...payload, removed: true } : payload);
}

maps.post(
  '/campaigns/:id/maps/:mid/tokens',
  h(async (req) => {
    const m = await requireMember(req);
    const mid = String(req.params.mid);
    await requireMapAccess(m, mid);
    const input: any[] = Array.isArray(req.body?.tokens) ? req.body.tokens : [req.body];
    if (!input.length || input.length > 60) fail(400, 'Add between 1 and 60 tokens at a time.');
    let added: MapToken[] = [];
    await mutate(m.campaign_id, mid, (d) => {
      if (d.tokens.length + input.length > MAX_TOKENS) fail(400, `A map can hold up to ${MAX_TOKENS} tokens.`);
      added = input.map((t) => cleanToken(t));
      if (m.role !== 'dm') {
        // Players may only place their own character, once.
        if (added.length !== 1 || !m.character_id) fail(403, 'Only the DM can add tokens.');
        if (d.tokens.some((t) => t.characterId === m.character_id)) fail(409, 'Your token is already on the map.');
        added[0] = { ...added[0], characterId: m.character_id!, side: 'party', hidden: false, combatantId: undefined };
      }
      d.tokens.push(...added);
    });
    for (const t of added) emitToken(m.campaign_id, mid, t);
    return added;
  }),
);

maps.patch(
  '/campaigns/:id/maps/:mid/tokens/:tid',
  h(async (req) => {
    const m = await requireMember(req);
    const mid = String(req.params.mid);
    const tid = String(req.params.tid);
    await requireMapAccess(m, mid);
    let updated: MapToken | undefined;
    let wasHidden = false;
    await mutate(m.campaign_id, mid, (d) => {
      const i = d.tokens.findIndex((t) => t.id === tid);
      if (i < 0) fail(404, 'Token not found.');
      const cur = d.tokens[i];
      if (!canMoveToken(m, cur) || (m.role !== 'dm' && cur.hidden)) fail(403, 'You can only move your own token.');
      wasHidden = !!cur.hidden;
      const patch = m.role === 'dm' ? req.body : { x: req.body?.x, y: req.body?.y };
      updated = cleanToken(patch, cur);
      updated.x = Math.max(0, Math.min(d.cols - updated.size, updated.x));
      updated.y = Math.max(0, Math.min(d.rows - updated.size, updated.y));
      d.tokens[i] = updated;
    });
    emitToken(m.campaign_id, mid, updated!);
    // A token that was just revealed needs a full refresh for players.
    if (wasHidden && !updated!.hidden) notify(m.campaign_id, mid);
    return updated;
  }),
);

maps.delete(
  '/campaigns/:id/maps/:mid/tokens/:tid',
  h(async (req) => {
    const m = await requireDm(req);
    const mid = String(req.params.mid);
    let removed: MapToken | undefined;
    await mutate(m.campaign_id, mid, (d) => {
      removed = d.tokens.find((t) => t.id === String(req.params.tid));
      d.tokens = d.tokens.filter((t) => t.id !== String(req.params.tid));
    });
    if (removed) emitToken(m.campaign_id, mid, removed, true);
  }),
);

/** Place a token for every combatant in the initiative tracker that isn't on the map yet. */
maps.post(
  '/campaigns/:id/maps/:mid/sync-combat',
  h(async (req) => {
    const m = await requireDm(req);
    const mid = String(req.params.mid);
    const crow = await one('SELECT combat FROM campaigns WHERE id = ?', m.campaign_id);
    const combat = parseJson<CombatState>(crow?.combat, { active: false, round: 1, currentId: null, combatants: [] });
    const chars = combat.combatants.filter((c) => c.characterId).map((c) => c.characterId!) as string[];
    const charRows = chars.length ? await all('SELECT id, data FROM characters WHERE id = ANY(?)', chars) : [];
    const charData = new Map(charRows.map((r) => [r.id, parseJson<any>(r.data, {})]));
    let placed = 0;
    await mutate(m.campaign_id, mid, (d) => {
      const occupied = new Set<string>();
      const mark = (x: number, y: number, size: number) => {
        for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) occupied.add(`${x + i},${y + j}`);
      };
      const free = (x: number, y: number, size: number) => {
        if (x < 0 || y < 0 || x + size > d.cols || y + size > d.rows) return false;
        for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) if (occupied.has(`${x + i},${y + j}`)) return false;
        return true;
      };
      for (const t of d.tokens) mark(t.x, t.y, t.size || 1);
      const has = (c: (typeof combat.combatants)[number]) =>
        d.tokens.some((t) => t.combatantId === c.id || (c.characterId && t.characterId === c.characterId));
      // Party starts on the left edge, enemies on the right; fill columns inwards.
      const findSpot = (side: CombatSide, size: number) => {
        const cols = Array.from({ length: d.cols }, (_, i) => (side === 'enemy' ? d.cols - 1 - i : i));
        const startY = side === 'ally' ? Math.floor(d.rows / 2) : 1;
        for (const x0 of cols) {
          const x = side === 'enemy' ? x0 - size + 1 : x0;
          for (let k = 0; k < d.rows; k++) {
            const y = (startY + k) % d.rows;
            if (free(x, y, size)) return { x, y };
          }
        }
        return { x: 0, y: 0 };
      };
      for (const c of combat.combatants) {
        if (has(c)) {
          // Link existing character tokens to their combatant.
          const t = d.tokens.find((t) => c.characterId && t.characterId === c.characterId);
          if (t) t.combatantId = c.id;
          continue;
        }
        if (d.tokens.length >= MAX_TOKENS) break;
        const size = Math.max(1, Math.min(4, c.size ?? 1));
        const spot = findSpot(c.side, size);
        mark(spot.x, spot.y, size);
        const ch = c.characterId ? charData.get(c.characterId) : undefined;
        d.tokens.push({
          id: newId(),
          name: ch?.name || c.name,
          x: spot.x,
          y: spot.y,
          size,
          color: ch?.color || c.color || (c.side === 'enemy' ? '#c2410c' : c.side === 'ally' ? '#0ea5e9' : '#d4a23a'),
          icon: ch?.icon || c.icon,
          characterId: c.characterId,
          combatantId: c.id,
          hidden: c.hidden,
          side: c.side,
        });
        placed++;
      }
    });
    notify(m.campaign_id, mid);
    return { placed };
  }),
);

// ---------- uploaded images (map backgrounds) ----------

export function sniffImage(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

maps.post(
  '/campaigns/:id/images',
  express.raw({ type: () => true, limit: MAX_IMAGE }),
  h(async (req) => {
    const m = await requireDm(req);
    const kind = req.query.kind === 'handout' ? 'handout' : 'map';
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const mime = sniffImage(buf);
    if (!mime) fail(400, 'Upload a PNG, JPG, WEBP or GIF image.');
    const used = await one('SELECT COALESCE(SUM(size), 0)::bigint AS n FROM images WHERE campaign_id = ?', m.campaign_id);
    if (Number(used.n) + buf.length > MAX_IMAGES_TOTAL) fail(400, 'This campaign is out of image space (150 MB). Delete some old maps or handouts first.');
    const id = newId();
    await run('INSERT INTO images (id, campaign_id, mime, bytes, size, kind, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?)', id, m.campaign_id, mime, buf, buf.length, kind, m.user_id);
    return { id, size: buf.length };
  }),
);

// Character portraits belong to a user, not a campaign (characters move between campaigns).
const MAX_PORTRAIT = 2 * 1024 * 1024;
maps.post(
  '/images/portrait',
  express.raw({ type: () => true, limit: MAX_PORTRAIT }),
  h(async (req) => {
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const mime = sniffImage(buf);
    if (!mime) fail(400, 'Upload a PNG, JPG, WEBP or GIF image.');
    const used = await one(`SELECT COUNT(*)::int AS n, COALESCE(SUM(size), 0)::bigint AS b FROM images WHERE owner_id = ? AND kind = 'portrait'`, req.user!.id);
    if (used.n >= 60 || Number(used.b) + buf.length > 30 * 1024 * 1024) fail(400, 'You have uploaded a lot of portraits. Remove some characters first.');
    const id = newId();
    await run(`INSERT INTO images (id, campaign_id, mime, bytes, size, kind, owner_id) VALUES (?, NULL, ?, ?, ?, 'portrait', ?)`, id, mime, buf, buf.length, req.user!.id);
    return { id, size: buf.length };
  }),
);

async function canSeeImage(img: { id: string; campaign_id: string | null; kind: string; owner_id: string | null }, userId: string) {
  if (img.kind === 'portrait') return true; // portraits are not secret
  if (!img.campaign_id) return img.owner_id === userId;
  const m = await membership(img.campaign_id, userId);
  if (!m) return false;
  if (m.role === 'dm') return true;
  // Gallery pictures made as handouts stay with the DM (sharing happens through a handout copy).
  if (img.kind === 'art') return !(await one(`SELECT 1 FROM art WHERE image_id = ? AND kind = 'handout'`, img.id));
  if (img.kind !== 'handout') return true;
  // Handout images stay hidden until the handout is shared with this player.
  const rows = await all('SELECT shared_with FROM handouts WHERE campaign_id = ? AND image_id = ?', img.campaign_id, img.id);
  return rows.some((r) => {
    const sw = parseJson<'all' | string[]>(r.shared_with, []);
    return sw === 'all' || (Array.isArray(sw) && sw.includes(userId));
  });
}

maps.get('/images/:imgId', async (req, res) => {
  try {
    const img = await one('SELECT id, campaign_id, kind, owner_id, mime, bytes FROM images WHERE id = ?', String(req.params.imgId));
    if (!img || !(await canSeeImage(img, req.user!.id))) return res.status(404).json({ error: 'Not found.' });
    res.setHeader('Content-Type', img.mime);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.end(Buffer.from(img.bytes));
  } catch (e) {
    console.error(e);
    res.status(500).end();
  }
});

/** Remove uploaded images no map uses any more. */
/** Map data from a backup file: validated like any edit, with links to old characters/combatants dropped. */
export function cleanImportedMap(raw: any, imageIds: Map<string, string>): MapData {
  const d = defaults();
  const body = isObj(raw) ? { ...raw } : {};
  if (isObj(body.background) && body.background.kind === 'image') {
    const id = imageIds.get(String(body.background.imageId));
    body.background = id ? { kind: 'image', imageId: id } : { kind: 'none' };
  }
  try {
    applySettings(d, body);
  } catch {
    d.fog = { enabled: false, revealed: '' };
  }
  d.tokens = (Array.isArray(body.tokens) ? body.tokens : []).slice(0, MAX_TOKENS).map((t: any) => {
    const tok = cleanToken(t);
    delete tok.characterId;
    delete tok.combatantId;
    return tok;
  });
  return d;
}

export async function cleanupImages(campaignId: string) {
  const rows = await all('SELECT data FROM maps WHERE campaign_id = ?', campaignId);
  const used = new Set(rows.map((r) => parseJson<any>(r.data, {}).background).filter((b) => b?.kind === 'image').map((b) => b.imageId));
  const imgs = await all(`SELECT id FROM images WHERE campaign_id = ? AND kind = 'map'`, campaignId);
  for (const i of imgs) if (!used.has(i.id)) await run('DELETE FROM images WHERE id = ?', i.id);
}
