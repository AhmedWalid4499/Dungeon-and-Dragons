import { Router, type Request, type Response } from 'express';
import { randomInt } from 'node:crypto';
import { db, newId, newJoinCode, now, parseJson, tx } from './db';
import { createSession, createUser, destroySession, rateLimit, requireUser, verifyPassword } from './auth';
import { emitTo, evict, presence, rooms } from './realtime';
import { seedSampleCampaign } from './seed';
import { roll as rollDice, type RollMode } from '../shared/dice';
import { normalizeCharacter, summarize, initiativeOf } from '../shared/character';
import type {
  Campaign, CampaignDetails, CampaignListItem, CampaignRecord, Character, CharacterData, CombatState,
  Combatant, FeedItem, Member, MemberDmNotes, RecordKind, Role,
} from '../shared/types';

export const api = Router();

// ---------- helpers ----------

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
const fail = (status: number, message: string): never => {
  throw new HttpError(status, message);
};

type Handler = (req: Request, res: Response) => unknown;
const h = (fn: Handler) => async (req: Request, res: Response) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e: any) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    console.error(e);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  }
};

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const jsonSize = (v: unknown) => JSON.stringify(v ?? null).length;

interface MemberRow {
  campaign_id: string;
  user_id: string;
  role: Role;
  character_id: string | null;
  dm_notes: string;
}

function membership(campaignId: string, userId: string): MemberRow | undefined {
  return db.prepare('SELECT * FROM members WHERE campaign_id = ? AND user_id = ?').get(campaignId, userId) as any;
}

function requireMember(req: Request): MemberRow {
  const m = membership(String(req.params.id), req.user!.id);
  if (!m) fail(404, 'Campaign not found, or you are not a member.');
  return m!;
}

function requireDm(req: Request): MemberRow {
  const m = requireMember(req);
  if (m.role !== 'dm') fail(403, 'Only the Dungeon Master can do that.');
  return m;
}

function touchCampaign(id: string) {
  db.prepare('UPDATE campaigns SET updated_at = ? WHERE id = ?').run(now(), id);
}

function loadCharacterData(id: string): CharacterData | null {
  const row = db.prepare('SELECT data FROM characters WHERE id = ?').get(id) as any;
  return row ? normalizeCharacter(parseJson(row.data, {})) : null;
}

// ---------- auth ----------

api.post(
  '/auth/register',
  h((req, res) => {
    if (!rateLimit(`reg:${req.ip}`, 10)) fail(429, 'Too many attempts. Try again in a few minutes.');
    const username = str(req.body?.username, 24);
    const displayName = str(req.body?.displayName, 40) || username;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username)) fail(400, 'Username must be 3-24 letters, numbers, dots, dashes or underscores.');
    if (password.length < 6) fail(400, 'Password must be at least 6 characters.');
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) fail(409, 'That username is taken.');
    const user = createUser(username, displayName, password);
    createSession(res, req, user.id);
    return { user };
  }),
);

api.post(
  '/auth/login',
  h((req, res) => {
    if (!rateLimit(`login:${req.ip}`, 30)) fail(429, 'Too many attempts. Try again in a few minutes.');
    const username = str(req.body?.username, 24);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as any;
    if (!row || !verifyPassword(password, row.pass_hash)) fail(401, 'Wrong username or password.');
    createSession(res, req, row.id);
    return { user: { id: row.id, username: row.username, displayName: row.display_name } };
  }),
);

api.post(
  '/auth/logout',
  h((req, res) => {
    destroySession(req, res);
  }),
);

api.get('/auth/me', (req, res) => {
  res.json({ user: req.user ?? null });
});

api.patch(
  '/auth/me',
  requireUser,
  h((req) => {
    const displayName = str(req.body?.displayName, 40);
    if (!displayName) fail(400, 'Display name is required.');
    db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, req.user!.id);
    return { user: { ...req.user!, displayName } };
  }),
);

api.use(requireUser);

// ---------- campaigns ----------

function memberList(campaignId: string, includeDmNotes: boolean): Member[] {
  const rows = db
    .prepare(
      `SELECT m.*, u.display_name, u.username, ch.data AS char_data FROM members m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN characters ch ON ch.id = m.character_id
       WHERE m.campaign_id = ? ORDER BY m.role = 'dm' DESC, m.joined_at`,
    )
    .all(campaignId) as any[];
  return rows.map((r) => ({
    userId: r.user_id,
    displayName: r.display_name,
    username: r.username,
    role: r.role,
    joinedAt: r.joined_at,
    character: r.character_id && r.char_data ? summarize(r.character_id, normalizeCharacter(parseJson(r.char_data, {}))) : null,
    ...(includeDmNotes ? { dmNotes: parseJson<MemberDmNotes>(r.dm_notes, {}) } : {}),
  }));
}

function campaignView(campaignId: string, viewer: MemberRow): Campaign {
  const c = db
    .prepare('SELECT c.*, u.display_name AS dm_name FROM campaigns c JOIN users u ON u.id = c.dm_id WHERE c.id = ?')
    .get(campaignId) as any;
  if (!c) fail(404, 'Campaign not found.');
  return {
    id: c.id,
    name: c.name,
    code: c.code,
    dmId: c.dm_id,
    dmName: c.dm_name,
    details: parseJson<CampaignDetails>(c.details, {}),
    role: viewer.role,
    members: memberList(campaignId, viewer.role === 'dm'),
    createdAt: c.created_at,
  };
}

function cleanDetails(input: unknown): CampaignDetails {
  const d = isObj(input) ? input : {};
  return {
    setting: str(d.setting, 120),
    adventure: str(d.adventure, 120),
    startDate: str(d.startDate, 30),
    nextSession: str(d.nextSession, 30),
    usualTime: str(d.usualTime, 80),
    description: str(d.description, 2000),
    theme: str(d.theme, 20),
  };
}

function addFeed(campaignId: string, userId: string, type: FeedItem['type'], data: FeedItem['data'], visibility: 'all' | 'dm' = 'all') {
  const info = db
    .prepare('INSERT INTO feed (campaign_id, user_id, type, visibility, data) VALUES (?, ?, ?, ?, ?)')
    .run(campaignId, userId, type, visibility, JSON.stringify(data));
  const user = db.prepare('SELECT display_name FROM users WHERE id = ?').get(userId) as any;
  const item: FeedItem = {
    id: Number(info.lastInsertRowid),
    campaignId,
    userId,
    userName: user?.display_name ?? 'Someone',
    type,
    visibility,
    data,
    createdAt: now(),
  };
  if (visibility === 'all') emitTo(rooms.all(campaignId), 'feed:new', item);
  else emitTo([rooms.dm(campaignId), rooms.user(userId)], 'feed:new', item);
  return item;
}

api.get(
  '/campaigns',
  h((req) => {
    const rows = db
      .prepare(
        `SELECT c.*, m.role, m.character_id, u.display_name AS dm_name, ch.data AS char_data,
          (SELECT COUNT(*) FROM members mm WHERE mm.campaign_id = c.id) AS member_count,
          (SELECT COUNT(*) FROM records r WHERE r.campaign_id = c.id AND r.kind = 'session') AS session_count
         FROM members m
         JOIN campaigns c ON c.id = m.campaign_id
         JOIN users u ON u.id = c.dm_id
         LEFT JOIN characters ch ON ch.id = m.character_id
         WHERE m.user_id = ? ORDER BY c.updated_at DESC`,
      )
      .all(req.user!.id) as any[];
    const list: CampaignListItem[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      role: r.role,
      dmName: r.dm_name,
      code: r.code,
      memberCount: r.member_count,
      details: parseJson(r.details, {}),
      myCharacter: r.character_id && r.char_data ? summarize(r.character_id, normalizeCharacter(parseJson(r.char_data, {}))) : null,
      sessionCount: r.session_count,
      updatedAt: r.updated_at,
    }));
    return list;
  }),
);

api.post(
  '/campaigns',
  h((req) => {
    const name = str(req.body?.name, 80);
    if (!name) fail(400, 'Give your campaign a name.');
    const id = newId();
    const code = newJoinCode();
    tx(() => {
      db.prepare('INSERT INTO campaigns (id, name, code, dm_id, details) VALUES (?, ?, ?, ?, ?)').run(
        id, name, code, req.user!.id, JSON.stringify(cleanDetails(req.body?.details)),
      );
      db.prepare("INSERT INTO members (campaign_id, user_id, role) VALUES (?, ?, 'dm')").run(id, req.user!.id);
      if (req.body?.sample) seedSampleCampaign(id);
    });
    return { id, code };
  }),
);

api.post(
  '/campaigns/join',
  h((req) => {
    if (!rateLimit(`join:${req.user!.id}`, 30)) fail(429, 'Too many attempts. Try again in a few minutes.');
    const code = str(req.body?.code, 20).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const c = db.prepare('SELECT id, name FROM campaigns WHERE code = ?').get(code) as any;
    if (!c) fail(404, "No campaign uses that code. Check it with your DM.");
    if (membership(c.id, req.user!.id)) return { id: c.id, already: true };
    db.prepare("INSERT INTO members (campaign_id, user_id, role) VALUES (?, ?, 'player')").run(c.id, req.user!.id);
    touchCampaign(c.id);
    emitTo(rooms.all(c.id), 'members:changed', { campaignId: c.id });
    addFeed(c.id, req.user!.id, 'system', { text: `${req.user!.displayName} joined the party.` });
    return { id: c.id };
  }),
);

api.get(
  '/campaigns/:id',
  h((req) => campaignView(String(req.params.id), requireMember(req))),
);

api.patch(
  '/campaigns/:id',
  h((req) => {
    const m = requireDm(req);
    const name = str(req.body?.name, 80);
    if (req.body?.name !== undefined && !name) fail(400, 'Campaign name cannot be empty.');
    const cur = db.prepare('SELECT name, details FROM campaigns WHERE id = ?').get(m.campaign_id) as any;
    const details = req.body?.details ? cleanDetails({ ...parseJson(cur.details, {}), ...req.body.details }) : parseJson(cur.details, {});
    db.prepare('UPDATE campaigns SET name = ?, details = ?, updated_at = ? WHERE id = ?').run(
      name || cur.name, JSON.stringify(details), now(), m.campaign_id,
    );
    emitTo(rooms.all(m.campaign_id), 'campaign:changed', { campaignId: m.campaign_id });
    return campaignView(m.campaign_id, m);
  }),
);

api.post(
  '/campaigns/:id/code',
  h((req) => {
    const m = requireDm(req);
    const code = newJoinCode();
    db.prepare('UPDATE campaigns SET code = ? WHERE id = ?').run(code, m.campaign_id);
    emitTo(rooms.all(m.campaign_id), 'campaign:changed', { campaignId: m.campaign_id });
    return { code };
  }),
);

api.delete(
  '/campaigns/:id',
  h((req) => {
    const m = requireDm(req);
    emitTo(rooms.all(m.campaign_id), 'campaign:deleted', { campaignId: m.campaign_id });
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(m.campaign_id);
  }),
);

api.post(
  '/campaigns/:id/leave',
  h(async (req) => {
    const m = requireMember(req);
    if (m.role === 'dm') fail(400, 'The DM cannot leave. Delete the campaign instead.');
    db.prepare('DELETE FROM members WHERE campaign_id = ? AND user_id = ?').run(m.campaign_id, m.user_id);
    await evict(m.campaign_id, m.user_id);
    emitTo(rooms.all(m.campaign_id), 'members:changed', { campaignId: m.campaign_id });
    addFeed(m.campaign_id, m.user_id, 'system', { text: `${req.user!.displayName} left the party.` });
  }),
);

api.delete(
  '/campaigns/:id/members/:userId',
  h(async (req) => {
    const m = requireDm(req);
    const target = String(req.params.userId);
    if (target === req.user!.id) fail(400, "You can't remove yourself.");
    db.prepare("DELETE FROM members WHERE campaign_id = ? AND user_id = ? AND role = 'player'").run(m.campaign_id, target);
    emitTo(rooms.user(target), 'campaign:removed', { campaignId: m.campaign_id });
    await evict(m.campaign_id, target);
    emitTo(rooms.all(m.campaign_id), 'members:changed', { campaignId: m.campaign_id });
  }),
);

api.patch(
  '/campaigns/:id/members/:userId/notes',
  h((req) => {
    const m = requireDm(req);
    const notes: MemberDmNotes = {
      status: (['Active', 'Absent', 'Retired', 'Dead'] as const).find((s) => s === req.body?.status) ?? 'Active',
      hooks: str(req.body?.hooks, 2000),
      goal: str(req.body?.goal, 2000),
      secret: str(req.body?.secret, 2000),
      notes: str(req.body?.notes, 4000),
    };
    db.prepare('UPDATE members SET dm_notes = ? WHERE campaign_id = ? AND user_id = ?').run(
      JSON.stringify(notes), m.campaign_id, String(req.params.userId),
    );
    emitTo(rooms.dm(m.campaign_id), 'members:changed', { campaignId: m.campaign_id });
    return notes;
  }),
);

api.put(
  '/campaigns/:id/my-character',
  h((req) => {
    const m = requireMember(req);
    const characterId = req.body?.characterId ? String(req.body.characterId) : null;
    if (characterId) {
      const ch = db.prepare('SELECT owner_id FROM characters WHERE id = ?').get(characterId) as any;
      if (!ch || ch.owner_id !== req.user!.id) fail(404, 'Character not found.');
      const elsewhere = db
        .prepare('SELECT c.name FROM members m JOIN campaigns c ON c.id = m.campaign_id WHERE m.character_id = ? AND m.campaign_id != ?')
        .get(characterId, m.campaign_id) as any;
      if (elsewhere) fail(409, `That character is already adventuring in "${elsewhere.name}".`);
    }
    db.prepare('UPDATE members SET character_id = ? WHERE campaign_id = ? AND user_id = ?').run(characterId, m.campaign_id, m.user_id);
    emitTo(rooms.all(m.campaign_id), 'members:changed', { campaignId: m.campaign_id });
    if (characterId) {
      const d = loadCharacterData(characterId)!;
      addFeed(m.campaign_id, m.user_id, 'system', {
        text: `${req.user!.displayName} brought ${d.name || 'a new hero'} (${d.species} ${d.className} ${d.level}) to the table.`,
      });
    }
  }),
);

// ---------- records (sessions, quests, NPCs, locations, loot, plot threads) ----------

const KINDS: RecordKind[] = ['session', 'quest', 'npc', 'location', 'loot', 'thread'];
const DM_ONLY_FIELDS: Record<RecordKind, string[]> = {
  session: ['dmNotes'],
  quest: ['dmNotes'],
  npc: ['secrets'],
  location: ['secrets'],
  loot: ['dmNotes'],
  thread: [],
};

function recordFor(row: any, role: Role): CampaignRecord | null {
  const kind = row.kind as RecordKind;
  const data = parseJson<Record<string, any>>(row.data, {});
  if (role !== 'dm') {
    if (kind === 'thread') return null;
    if (data.revealed === false) return null;
    for (const f of DM_ONLY_FIELDS[kind]) delete data[f];
  }
  return { id: row.id, kind, data, createdAt: row.created_at, updatedAt: row.updated_at };
}

function cleanRecordData(input: unknown) {
  if (!isObj(input)) fail(400, 'Invalid record.');
  if (jsonSize(input) > 50_000) fail(413, 'That entry is too long.');
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(input as object)) {
    if (!/^[a-zA-Z0-9_]{1,40}$/.test(k)) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 10_000);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean' || v === null) out[k] = v;
  }
  return out;
}

api.get(
  '/campaigns/:id/records',
  h((req) => {
    const m = requireMember(req);
    const rows = db.prepare('SELECT * FROM records WHERE campaign_id = ? ORDER BY created_at').all(m.campaign_id) as any[];
    return rows.map((r) => recordFor(r, m.role)).filter(Boolean);
  }),
);

function notifyRecords(campaignId: string, kind: RecordKind) {
  touchCampaign(campaignId);
  emitTo(rooms.all(campaignId), 'records:changed', { campaignId, kind });
}

api.post(
  '/campaigns/:id/records',
  h((req) => {
    const m = requireDm(req);
    const kind = req.body?.kind as RecordKind;
    if (!KINDS.includes(kind)) fail(400, 'Unknown record type.');
    const data = cleanRecordData(req.body?.data);
    const id = newId();
    const ts = now();
    db.prepare('INSERT INTO records (id, campaign_id, kind, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id, m.campaign_id, kind, JSON.stringify(data), ts, ts,
    );
    notifyRecords(m.campaign_id, kind);
    return { id, kind, data, createdAt: ts, updatedAt: ts } satisfies CampaignRecord;
  }),
);

api.patch(
  '/campaigns/:id/records/:rid',
  h((req) => {
    const m = requireDm(req);
    const row = db.prepare('SELECT * FROM records WHERE id = ? AND campaign_id = ?').get(String(req.params.rid), m.campaign_id) as any;
    if (!row) fail(404, 'Entry not found.');
    const data = { ...parseJson<Record<string, any>>(row.data, {}), ...cleanRecordData(req.body?.data) };
    const ts = now();
    db.prepare('UPDATE records SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), ts, row.id);
    notifyRecords(m.campaign_id, row.kind);
    return { id: row.id, kind: row.kind, data, createdAt: row.created_at, updatedAt: ts } satisfies CampaignRecord;
  }),
);

api.delete(
  '/campaigns/:id/records/:rid',
  h((req) => {
    const m = requireDm(req);
    const row = db.prepare('SELECT kind FROM records WHERE id = ? AND campaign_id = ?').get(String(req.params.rid), m.campaign_id) as any;
    if (!row) fail(404, 'Entry not found.');
    db.prepare('DELETE FROM records WHERE id = ?').run(String(req.params.rid));
    notifyRecords(m.campaign_id, row.kind);
  }),
);

// ---------- feed: dice and chat ----------

api.get(
  '/campaigns/:id/feed',
  h((req) => {
    const m = requireMember(req);
    const rows = db
      .prepare(
        `SELECT f.*, u.display_name FROM feed f LEFT JOIN users u ON u.id = f.user_id
         WHERE f.campaign_id = ? AND (f.visibility = 'all' OR ? = 'dm' OR f.user_id = ?)
         ORDER BY f.id DESC LIMIT 80`,
      )
      .all(m.campaign_id, m.role, m.user_id) as any[];
    return rows.reverse().map(
      (r): FeedItem => ({
        id: r.id,
        campaignId: r.campaign_id,
        userId: r.user_id,
        userName: r.display_name ?? 'Someone',
        type: r.type,
        visibility: r.visibility,
        data: parseJson(r.data, {}),
        createdAt: r.created_at,
      }),
    );
  }),
);

const secureRng = (sides: number) => randomInt(1, sides + 1);

api.post(
  '/campaigns/:id/roll',
  h((req) => {
    const m = requireMember(req);
    if (!rateLimit(`roll:${m.user_id}`, 120, 60_000)) fail(429, 'Easy there! Too many rolls at once.');
    const mode = (['normal', 'advantage', 'disadvantage'] as RollMode[]).find((x) => x === req.body?.mode) ?? 'normal';
    const result = rollDice(str(req.body?.expr, 60), mode, secureRng);
    if (!result) fail(400, "That doesn't look like dice notation. Try 1d20+5 or 2d6.");
    return addFeed(
      m.campaign_id,
      m.user_id,
      'roll',
      { roll: result!, label: str(req.body?.label, 80), characterName: str(req.body?.characterName, 60) },
      req.body?.private ? 'dm' : 'all',
    );
  }),
);

api.post(
  '/campaigns/:id/chat',
  h((req) => {
    const m = requireMember(req);
    if (!rateLimit(`chat:${m.user_id}`, 60, 60_000)) fail(429, 'Slow down a little!');
    const text = str(req.body?.text, 1000);
    if (!text) fail(400, 'Message is empty.');
    return addFeed(m.campaign_id, m.user_id, 'chat', { text, characterName: str(req.body?.characterName, 60) }, req.body?.private ? 'dm' : 'all');
  }),
);

api.get(
  '/campaigns/:id/presence',
  h(async (req) => {
    requireMember(req);
    return { online: await presence(String(req.params.id)) };
  }),
);

// ---------- combat ----------

function loadCombat(campaignId: string): CombatState {
  const row = db.prepare('SELECT combat FROM campaigns WHERE id = ?').get(campaignId) as any;
  return parseJson<CombatState>(row?.combat, { active: false, round: 1, currentId: null, combatants: [] });
}

function enrich(state: CombatState): CombatState {
  return {
    ...state,
    combatants: state.combatants.map((c) => {
      if (!c.characterId) return c;
      const d = loadCharacterData(c.characterId);
      if (!d) return c;
      return { ...c, name: d.name || c.name, hp: d.hp, maxHp: d.maxHp, tempHp: d.tempHp, ac: d.ac, conditions: d.conditions, color: d.color, icon: d.icon, initBonus: initiativeOf(d) };
    }),
  };
}

function forPlayers(state: CombatState): CombatState {
  return {
    ...state,
    combatants: state.combatants
      .filter((c) => !c.hidden)
      .map((c) => {
        if (c.side === 'party') return { ...c, notes: undefined };
        const hp = c.hp ?? 0;
        const max = c.maxHp ?? 0;
        const status: Combatant['status'] = max > 0 && hp <= 0 ? 'down' : max > 0 && hp <= max / 2 ? 'bloodied' : 'healthy';
        return { id: c.id, name: c.name, side: c.side, initiative: c.initiative, initBonus: c.initBonus, conditions: c.conditions, status, color: c.color, icon: c.icon };
      }),
  };
}

export function broadcastCombat(campaignId: string) {
  const state = enrich(loadCombat(campaignId));
  emitTo(rooms.dm(campaignId), 'combat:update', { campaignId, state });
  emitTo(rooms.players(campaignId), 'combat:update', { campaignId, state: forPlayers(state) });
}

api.get(
  '/campaigns/:id/combat',
  h((req) => {
    const m = requireMember(req);
    const state = enrich(loadCombat(m.campaign_id));
    return m.role === 'dm' ? state : forPlayers(state);
  }),
);

function cleanCombatant(c: any): Combatant {
  const num = (v: any) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined);
  const side = (['party', 'enemy', 'ally'] as const).find((s) => s === c?.side) ?? 'enemy';
  return {
    id: str(c?.id, 40) || newId(),
    name: str(c?.name, 60) || 'Unknown',
    side,
    characterId: c?.characterId ? str(c.characterId, 40) : undefined,
    initiative: num(c?.initiative) ?? null,
    initBonus: num(c?.initBonus) ?? 0,
    ac: num(c?.ac),
    maxHp: num(c?.maxHp),
    hp: num(c?.hp),
    tempHp: num(c?.tempHp),
    conditions: Array.isArray(c?.conditions) ? c.conditions.map((x: any) => str(x, 40)).filter(Boolean).slice(0, 20) : [],
    hidden: !!c?.hidden,
    notes: str(c?.notes, 500),
    color: str(c?.color, 20) || undefined,
    icon: str(c?.icon, 8) || undefined,
  };
}

api.put(
  '/campaigns/:id/combat',
  h((req) => {
    const m = requireDm(req);
    const body = req.body;
    if (!isObj(body) || !Array.isArray(body.combatants)) fail(400, 'Invalid combat state.');
    if (body.combatants.length > 60) fail(400, 'Too many combatants (max 60).');
    const prev = loadCombat(m.campaign_id);
    const state: CombatState = {
      active: !!body.active,
      round: Math.max(1, Math.min(9999, Number(body.round) || 1)),
      currentId: body.currentId ? str(body.currentId, 40) : null,
      combatants: body.combatants.map(cleanCombatant),
      updatedAt: now(),
    };
    db.prepare('UPDATE campaigns SET combat = ? WHERE id = ?').run(JSON.stringify(state), m.campaign_id);
    if (state.active && !prev.active) addFeed(m.campaign_id, m.user_id, 'system', { text: '⚔️ Roll for initiative! Combat has begun.' });
    if (!state.active && prev.active) addFeed(m.campaign_id, m.user_id, 'system', { text: `🕊️ Combat ended after ${prev.round} round${prev.round === 1 ? '' : 's'}.` });
    broadcastCombat(m.campaign_id);
    return enrich(state);
  }),
);

// Players roll their own initiative, which is placed in the tracker.
api.post(
  '/campaigns/:id/combat/initiative',
  h((req) => {
    const m = requireMember(req);
    if (!m.character_id) fail(400, 'Pick a character for this campaign first.');
    const d = loadCharacterData(m.character_id!)!;
    const bonus = initiativeOf(d);
    const mode = (['normal', 'advantage', 'disadvantage'] as RollMode[]).find((x) => x === req.body?.mode) ?? 'normal';
    const result = rollDice(`1d20${bonus >= 0 ? '+' : ''}${bonus}`, mode, secureRng)!;
    const state = loadCombat(m.campaign_id);
    const existing = state.combatants.find((c) => c.characterId === m.character_id);
    if (existing) existing.initiative = result.total;
    else
      state.combatants.push({
        id: newId(), name: d.name, side: 'party', characterId: m.character_id!, initiative: result.total,
        initBonus: bonus, conditions: [],
      });
    db.prepare('UPDATE campaigns SET combat = ? WHERE id = ?').run(JSON.stringify(state), m.campaign_id);
    addFeed(m.campaign_id, m.user_id, 'roll', { roll: result, label: 'Initiative', characterName: d.name });
    broadcastCombat(m.campaign_id);
    return { total: result.total };
  }),
);

// ---------- characters ----------

interface CharRow {
  id: string;
  owner_id: string;
  data: string;
  created_at: string;
  updated_at: string;
}

function characterCampaign(id: string): { campaign_id: string; name: string; user_id: string } | undefined {
  return db
    .prepare('SELECT m.campaign_id, m.user_id, c.name FROM members m JOIN campaigns c ON c.id = m.campaign_id WHERE m.character_id = ?')
    .get(id) as any;
}

function characterAccess(id: string, userId: string): { row: CharRow; canEdit: boolean; campaign?: ReturnType<typeof characterCampaign> } {
  const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(id) as CharRow | undefined;
  if (!row) fail(404, 'Character not found.');
  const campaign = characterCampaign(id);
  if (row!.owner_id === userId) return { row: row!, canEdit: true, campaign };
  if (campaign) {
    const viewer = membership(campaign.campaign_id, userId);
    if (viewer?.role === 'dm') return { row: row!, canEdit: true, campaign };
    if (viewer) return { row: row!, canEdit: false, campaign };
  }
  return fail(404, 'Character not found.');
}

function characterView(row: CharRow, canEdit: boolean): Character {
  const camp = characterCampaign(row.id);
  const owner = db.prepare('SELECT display_name FROM users WHERE id = ?').get(row.owner_id) as any;
  return {
    id: row.id,
    ownerId: row.owner_id,
    ownerName: owner?.display_name,
    campaignId: camp?.campaign_id ?? null,
    campaignName: camp?.name ?? null,
    data: normalizeCharacter(parseJson(row.data, {})),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    canEdit,
  };
}

function notifyCharacter(id: string, ownerId: string) {
  const camp = characterCampaign(id);
  const targets = [rooms.user(ownerId)];
  if (camp) targets.push(rooms.all(camp.campaign_id));
  emitTo(targets, 'character:changed', { id, campaignId: camp?.campaign_id });
  if (camp) {
    const state = loadCombat(camp.campaign_id);
    if (state.combatants.some((c) => c.characterId === id)) broadcastCombat(camp.campaign_id);
  }
}

function validateCharacterPatch(input: unknown): Partial<CharacterData> {
  if (!isObj(input)) fail(400, 'Invalid character.');
  if (jsonSize(input) > 200_000) fail(413, 'Character sheet is too large.');
  const out = { ...(input as Partial<CharacterData>) };
  for (const k of ['level', 'maxHp', 'hp', 'tempHp', 'ac', 'speed', 'exhaustion', 'hitDiceUsed'] as const) {
    if (k in out && (typeof out[k] !== 'number' || !Number.isFinite(out[k] as number))) delete out[k];
  }
  if (typeof out.level === 'number') out.level = Math.max(1, Math.min(20, Math.round(out.level)));
  if (typeof out.name === 'string') out.name = out.name.slice(0, 60);
  return out;
}

api.get(
  '/characters',
  h((req) => {
    const rows = db.prepare('SELECT * FROM characters WHERE owner_id = ? ORDER BY updated_at DESC').all(req.user!.id) as any[];
    return rows.map((r) => characterView(r, true));
  }),
);

api.post(
  '/characters',
  h((req) => {
    const data = normalizeCharacter(validateCharacterPatch(req.body?.data));
    if (!data.name.trim()) fail(400, 'Your character needs a name.');
    const count = (db.prepare('SELECT COUNT(*) AS n FROM characters WHERE owner_id = ?').get(req.user!.id) as any).n;
    if (count >= 50) fail(400, 'You have reached the limit of 50 characters.');
    const id = newId();
    db.prepare('INSERT INTO characters (id, owner_id, data) VALUES (?, ?, ?)').run(id, req.user!.id, JSON.stringify(data));
    const campaignId = req.body?.campaignId ? String(req.body.campaignId) : null;
    if (campaignId) {
      const m = membership(campaignId, req.user!.id);
      if (m && m.role === 'player' && !m.character_id) {
        db.prepare('UPDATE members SET character_id = ? WHERE campaign_id = ? AND user_id = ?').run(id, campaignId, req.user!.id);
        emitTo(rooms.all(campaignId), 'members:changed', { campaignId });
        addFeed(campaignId, req.user!.id, 'system', {
          text: `${req.user!.displayName} brought ${data.name} (${data.species} ${data.className} ${data.level}) to the table.`,
        });
      }
    }
    return characterView(db.prepare('SELECT * FROM characters WHERE id = ?').get(id) as any, true);
  }),
);

api.get(
  '/characters/:cid',
  h((req) => {
    const { row, canEdit } = characterAccess(String(req.params.cid), req.user!.id);
    return characterView(row, canEdit);
  }),
);

api.patch(
  '/characters/:cid',
  h((req) => {
    const { row, canEdit } = characterAccess(String(req.params.cid), req.user!.id);
    if (!canEdit) fail(403, "You can't edit this character.");
    const patch = validateCharacterPatch(req.body?.data);
    const data = normalizeCharacter({ ...parseJson(row.data, {}), ...patch });
    db.prepare('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), now(), row.id);
    notifyCharacter(row.id, row.owner_id);
    return characterView({ ...row, data: JSON.stringify(data), updated_at: now() }, true);
  }),
);

// Apply damage / healing / temp HP atomically (used by sheets and the combat tracker).
api.post(
  '/characters/:cid/hp',
  h((req) => {
    const { row, canEdit } = characterAccess(String(req.params.cid), req.user!.id);
    if (!canEdit) fail(403, "You can't edit this character.");
    const amount = Math.max(0, Math.min(9999, Math.round(Number(req.body?.amount) || 0)));
    const type = req.body?.type as 'damage' | 'heal' | 'temp';
    const d = normalizeCharacter(parseJson(row.data, {}));
    if (type === 'damage') {
      const absorbed = Math.min(d.tempHp, amount);
      d.tempHp -= absorbed;
      d.hp = Math.max(0, d.hp - (amount - absorbed));
    } else if (type === 'heal') {
      if (d.hp === 0 && amount > 0) d.deathSaves = { successes: 0, failures: 0 };
      d.hp = Math.min(d.maxHp, d.hp + amount);
    } else if (type === 'temp') {
      d.tempHp = Math.max(d.tempHp, amount);
    } else fail(400, 'Unknown HP change.');
    db.prepare('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(d), now(), row.id);
    notifyCharacter(row.id, row.owner_id);
    return characterView({ ...row, data: JSON.stringify(d) }, true);
  }),
);

api.delete(
  '/characters/:cid',
  h((req) => {
    const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(String(req.params.cid)) as any;
    if (!row || row.owner_id !== req.user!.id) fail(404, 'Character not found.');
    const camp = characterCampaign(row.id);
    db.prepare('DELETE FROM characters WHERE id = ?').run(row.id);
    if (camp) emitTo(rooms.all(camp.campaign_id), 'members:changed', { campaignId: camp.campaign_id });
  }),
);

api.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
