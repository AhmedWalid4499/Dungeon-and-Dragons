import { Router } from 'express';
import { randomInt } from 'node:crypto';
import { all, newId, newJoinCode, now, one, parseJson, run, tx } from './db';
import { rateLimit, requireUser } from './auth';
import { emitTo, evict, presence, rooms } from './realtime';
import { addFeed, cleanDetails, cleanRecordData, fail, h, isObj, jsonSize, membership, requireDm, requireMember, str, touchCampaign, type MemberRow } from './http';
import { account } from './accountApi';
import { maps } from './mapsApi';
import { schedule } from './scheduleApi';
import { handouts } from './handoutsApi';
import { backup } from './backupApi';
import { ai } from './aiApi';
import { homebrew } from './homebrewApi';
import { voice } from './voiceApi';
import { journal } from './journalApi';
import { story } from './storyApi';
import { art } from './artApi';
import { recordings } from './recordApi';
import { prep } from './prepApi';
import { scenes } from './sceneApi';
import { wrapped } from './wrappedApi';
import { push, pushTo } from './push';
import { seedSampleCampaign } from './seed';
import { roll as rollDice, type RollMode } from '../shared/dice';
import { normalizeCharacter, summarize, initiativeOf } from '../shared/character';
import type {
  Campaign, CampaignDetails, CampaignListItem, CampaignRecord, Character, CharacterData, CombatState,
  Combatant, FeedItem, Member, MemberDmNotes, RecordKind, Role,
  Ambience,
} from '../shared/types';

export const api = Router();
api.use(account);
api.use(push);

async function loadCharacterData(id: string): Promise<CharacterData | null> {
  const row = await one('SELECT data FROM characters WHERE id = ?', id);
  return row ? normalizeCharacter(parseJson(row.data, {})) : null;
}

api.use(requireUser);

// ---------- campaigns ----------

async function memberList(campaignId: string, includeDmNotes: boolean): Promise<Member[]> {
  const rows = await all(
    `SELECT m.*, u.display_name, u.username, ch.data AS char_data FROM members m
     JOIN users u ON u.id = m.user_id
     LEFT JOIN characters ch ON ch.id = m.character_id
     WHERE m.campaign_id = ? ORDER BY m.role = 'dm' DESC, m.joined_at`,
    campaignId,
  );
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

async function campaignView(campaignId: string, viewer: MemberRow): Promise<Campaign> {
  const c = await one('SELECT c.*, u.display_name AS dm_name FROM campaigns c JOIN users u ON u.id = c.dm_id WHERE c.id = ?', campaignId);
  if (!c) fail(404, 'Campaign not found.');
  return {
    id: c.id,
    name: c.name,
    code: c.code,
    dmId: c.dm_id,
    dmName: c.dm_name,
    details: parseJson<CampaignDetails>(c.details, {}),
    role: viewer.role,
    members: await memberList(campaignId, viewer.role === 'dm'),
    activeMapId: c.active_map_id ?? null,
    ambience: parseJson<Ambience | null>(c.ambience, null),
    createdAt: c.created_at,
  };
}


api.get(
  '/campaigns',
  h(async (req) => {
    const rows = await all(
      `SELECT c.*, m.role, m.character_id, u.display_name AS dm_name, ch.data AS char_data,
        (SELECT COUNT(*)::int FROM members mm WHERE mm.campaign_id = c.id) AS member_count,
        (SELECT COUNT(*)::int FROM records r WHERE r.campaign_id = c.id AND r.kind = 'session') AS session_count
       FROM members m
       JOIN campaigns c ON c.id = m.campaign_id
       JOIN users u ON u.id = c.dm_id
       LEFT JOIN characters ch ON ch.id = m.character_id
       WHERE m.user_id = ? ORDER BY c.updated_at DESC`,
      req.user!.id,
    );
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
  h(async (req) => {
    const name = str(req.body?.name, 80);
    if (!name) fail(400, 'Give your campaign a name.');
    const count = await one('SELECT COUNT(*)::int AS n FROM campaigns WHERE dm_id = ?', req.user!.id);
    if (count.n >= 30) fail(400, 'You can run up to 30 campaigns at once. Delete an old one first.');
    const id = newId();
    const code = await newJoinCode();
    await tx(async () => {
      await run('INSERT INTO campaigns (id, name, code, dm_id, details) VALUES (?, ?, ?, ?, ?)',
        id, name, code, req.user!.id, JSON.stringify(cleanDetails(req.body?.details)));
      await run("INSERT INTO members (campaign_id, user_id, role) VALUES (?, ?, 'dm')", id, req.user!.id);
      if (req.body?.sample) await seedSampleCampaign(id);
    });
    return { id, code };
  }),
);

api.post(
  '/campaigns/join',
  h(async (req) => {
    if (!rateLimit(`join:${req.user!.id}`, 30)) fail(429, 'Too many attempts. Try again in a few minutes.');
    const code = str(req.body?.code, 20).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const c = await one('SELECT id, name FROM campaigns WHERE code = ?', code);
    if (!c) fail(404, 'No campaign uses that code. Check it with your DM.');
    if (await membership(c.id, req.user!.id)) return { id: c.id, already: true };
    await run("INSERT INTO members (campaign_id, user_id, role) VALUES (?, ?, 'player') ON CONFLICT DO NOTHING", c.id, req.user!.id);
    await touchCampaign(c.id);
    emitTo(rooms.all(c.id), 'members:changed', { campaignId: c.id });
    await addFeed(c.id, req.user!.id, 'system', { text: `${req.user!.displayName} joined the party.` });
    return { id: c.id };
  }),
);

api.get(
  '/campaigns/:id',
  h(async (req) => campaignView(String(req.params.id), await requireMember(req))),
);

api.patch(
  '/campaigns/:id',
  h(async (req) => {
    const m = await requireDm(req);
    const name = str(req.body?.name, 80);
    if (req.body?.name !== undefined && !name) fail(400, 'Campaign name cannot be empty.');
    const cur = await one('SELECT name, details FROM campaigns WHERE id = ?', m.campaign_id);
    const details = req.body?.details ? cleanDetails({ ...parseJson(cur.details, {}), ...req.body.details }) : parseJson(cur.details, {});
    await run('UPDATE campaigns SET name = ?, details = ?, updated_at = ? WHERE id = ?', name || cur.name, JSON.stringify(details), now(), m.campaign_id);
    emitTo(rooms.all(m.campaign_id), 'campaign:changed', { campaignId: m.campaign_id });
    return campaignView(m.campaign_id, m);
  }),
);

api.post(
  '/campaigns/:id/code',
  h(async (req) => {
    const m = await requireDm(req);
    const code = await newJoinCode();
    await run('UPDATE campaigns SET code = ? WHERE id = ?', code, m.campaign_id);
    emitTo(rooms.all(m.campaign_id), 'campaign:changed', { campaignId: m.campaign_id });
    return { code };
  }),
);

api.delete(
  '/campaigns/:id',
  h(async (req) => {
    const m = await requireDm(req);
    emitTo(rooms.all(m.campaign_id), 'campaign:deleted', { campaignId: m.campaign_id });
    await run('DELETE FROM campaigns WHERE id = ?', m.campaign_id);
  }),
);

api.post(
  '/campaigns/:id/leave',
  h(async (req) => {
    const m = await requireMember(req);
    if (m.role === 'dm') fail(400, 'The DM cannot leave. Delete the campaign instead.');
    await run('DELETE FROM members WHERE campaign_id = ? AND user_id = ?', m.campaign_id, m.user_id);
    await evict(m.campaign_id, m.user_id);
    emitTo(rooms.all(m.campaign_id), 'members:changed', { campaignId: m.campaign_id });
    await addFeed(m.campaign_id, m.user_id, 'system', { text: `${req.user!.displayName} left the party.` });
  }),
);

api.delete(
  '/campaigns/:id/members/:userId',
  h(async (req) => {
    const m = await requireDm(req);
    const target = String(req.params.userId);
    if (target === req.user!.id) fail(400, "You can't remove yourself.");
    await run("DELETE FROM members WHERE campaign_id = ? AND user_id = ? AND role = 'player'", m.campaign_id, target);
    emitTo(rooms.user(target), 'campaign:removed', { campaignId: m.campaign_id });
    await evict(m.campaign_id, target);
    emitTo(rooms.all(m.campaign_id), 'members:changed', { campaignId: m.campaign_id });
  }),
);

api.patch(
  '/campaigns/:id/members/:userId/notes',
  h(async (req) => {
    const m = await requireDm(req);
    const notes: MemberDmNotes = {
      status: (['Active', 'Absent', 'Retired', 'Dead'] as const).find((s) => s === req.body?.status) ?? 'Active',
      hooks: str(req.body?.hooks, 2000),
      goal: str(req.body?.goal, 2000),
      secret: str(req.body?.secret, 2000),
      notes: str(req.body?.notes, 4000),
    };
    await run('UPDATE members SET dm_notes = ? WHERE campaign_id = ? AND user_id = ?', JSON.stringify(notes), m.campaign_id, String(req.params.userId));
    emitTo(rooms.dm(m.campaign_id), 'members:changed', { campaignId: m.campaign_id });
    return notes;
  }),
);

api.put(
  '/campaigns/:id/my-character',
  h(async (req) => {
    const m = await requireMember(req);
    const characterId = req.body?.characterId ? String(req.body.characterId) : null;
    if (characterId) {
      const ch = await one('SELECT owner_id FROM characters WHERE id = ?', characterId);
      if (!ch || ch.owner_id !== req.user!.id) fail(404, 'Character not found.');
      const elsewhere = await one(
        'SELECT c.name FROM members m JOIN campaigns c ON c.id = m.campaign_id WHERE m.character_id = ? AND m.campaign_id != ?',
        characterId, m.campaign_id,
      );
      if (elsewhere) fail(409, `That character is already adventuring in "${elsewhere.name}".`);
    }
    await run('UPDATE members SET character_id = ? WHERE campaign_id = ? AND user_id = ?', characterId, m.campaign_id, m.user_id);
    emitTo(rooms.all(m.campaign_id), 'members:changed', { campaignId: m.campaign_id });
    if (characterId) {
      const d = (await loadCharacterData(characterId))!;
      await addFeed(m.campaign_id, m.user_id, 'system', {
        text: `${req.user!.displayName} brought ${d.name || 'a new hero'} (${d.species} ${d.className} ${d.level}) to the table.`,
      });
    }
  }),
);

// ---------- records (sessions, quests, NPCs, locations, loot, plot threads) ----------

const KINDS: RecordKind[] = ['session', 'quest', 'npc', 'location', 'loot', 'thread', 'encounter', 'rumor'];
const DM_ONLY_FIELDS: Record<RecordKind, string[]> = {
  session: ['dmNotes'],
  quest: ['dmNotes'],
  npc: ['secrets'],
  location: ['secrets'],
  loot: ['dmNotes'],
  thread: [],
  encounter: [],
  rumor: ['truth'],
};

function recordFor(row: any, role: Role, viewerId?: string): CampaignRecord | null {
  const kind = row.kind as RecordKind;
  const data = parseJson<Record<string, any>>(row.data, {});
  if (role !== 'dm') {
    if (kind === 'thread' || kind === 'encounter') return null;
    if (data.revealed === false) return null;
    for (const f of DM_ONLY_FIELDS[kind]) if (!(kind === 'rumor' && f === 'truth' && data.truthRevealed)) delete data[f];
    // Anonymous gossip stays anonymous.
    if (kind === 'rumor' && data.anonymous && data.authorId !== viewerId) delete data.authorId;
  }
  return { id: row.id, kind, data, createdAt: row.created_at, updatedAt: row.updated_at };
}


api.get(
  '/campaigns/:id/records',
  h(async (req) => {
    const m = await requireMember(req);
    const rows = await all('SELECT * FROM records WHERE campaign_id = ? ORDER BY created_at', m.campaign_id);
    return rows.map((r) => recordFor(r, m.role, m.user_id)).filter(Boolean);
  }),
);

async function notifyRecords(campaignId: string, kind: RecordKind) {
  await touchCampaign(campaignId);
  emitTo(rooms.all(campaignId), 'records:changed', { campaignId, kind });
}

api.post(
  '/campaigns/:id/records',
  h(async (req) => {
    const m = await requireMember(req);
    const kind = req.body?.kind as RecordKind;
    if (!KINDS.includes(kind)) fail(400, 'Unknown record type.');
    if (m.role !== 'dm' && kind !== 'rumor') fail(403, 'Only the Dungeon Master can do that.');
    const data = cleanRecordData(req.body?.data);
    if (kind === 'rumor') {
      if (!str(data.text, 2000)) fail(400, 'Write the rumour first.');
      if (m.role !== 'dm') {
        if (!rateLimit(`rumor:${m.user_id}`, 20, 60_000)) fail(429, 'That is a lot of gossip! Try again in a minute.');
        delete data.truth;
        delete data.truthRevealed;
        delete data.revealed;
      }
      const me = await one('SELECT display_name FROM users WHERE id = ?', m.user_id);
      data.authorId = m.user_id;
      data.authorName = data.anonymous ? '' : (str(data.authorName, 60) || me?.display_name || '');
    }
    const count = await one('SELECT COUNT(*)::int AS n FROM records WHERE campaign_id = ?', m.campaign_id);
    if (count.n >= 5000) fail(400, 'This campaign has reached the limit of 5000 entries.');
    const id = newId();
    const ts = now();
    await run('INSERT INTO records (id, campaign_id, kind, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      id, m.campaign_id, kind, JSON.stringify(data), ts, ts);
    await notifyRecords(m.campaign_id, kind);
    if (kind === 'rumor' && m.role !== 'dm') emitTo(rooms.dm(m.campaign_id), 'rumor:new', { campaignId: m.campaign_id });
    return recordFor({ id, kind, data: JSON.stringify(data), created_at: ts, updated_at: ts }, m.role, m.user_id);
  }),
);

api.patch(
  '/campaigns/:id/records/:rid',
  h(async (req) => {
    const m = await requireMember(req);
    const row = await one('SELECT * FROM records WHERE id = ? AND campaign_id = ?', String(req.params.rid), m.campaign_id);
    if (!row) fail(404, 'Entry not found.');
    const prev = parseJson<Record<string, any>>(row.data, {});
    let patch = cleanRecordData(req.body?.data);
    if (m.role !== 'dm') {
      if (row.kind !== 'rumor' || prev.authorId !== m.user_id) fail(403, 'Only the Dungeon Master can do that.');
      patch = { text: patch.text, source: patch.source };
      for (const k of Object.keys(patch)) if (patch[k] === undefined) delete patch[k];
    }
    if (row.kind === 'rumor') delete patch.authorId;
    const data = { ...prev, ...patch };
    const ts = now();
    await run('UPDATE records SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify(data), ts, row.id);
    await notifyRecords(m.campaign_id, row.kind);
    return recordFor({ ...row, data: JSON.stringify(data), updated_at: ts }, m.role, m.user_id);
  }),
);

api.delete(
  '/campaigns/:id/records/:rid',
  h(async (req) => {
    const m = await requireMember(req);
    const row = await one('SELECT kind, data FROM records WHERE id = ? AND campaign_id = ?', String(req.params.rid), m.campaign_id);
    if (!row) fail(404, 'Entry not found.');
    if (m.role !== 'dm' && (row.kind !== 'rumor' || parseJson<any>(row.data, {}).authorId !== m.user_id)) fail(403, 'Only the Dungeon Master can do that.');
    await run('DELETE FROM records WHERE id = ?', String(req.params.rid));
    await notifyRecords(m.campaign_id, row.kind);
  }),
);

// ---------- feed: dice and chat ----------

api.get(
  '/campaigns/:id/feed',
  h(async (req) => {
    const m = await requireMember(req);
    const rows = await all(
      `SELECT f.*, u.display_name, t.display_name AS to_name FROM feed f
         LEFT JOIN users u ON u.id = f.user_id LEFT JOIN users t ON t.id = f.to_user
       WHERE f.campaign_id = ? AND (
         f.visibility = 'all'
         OR (f.visibility = 'dm' AND (? = 'dm' OR f.user_id = ?))
         OR (f.visibility = 'whisper' AND (f.user_id = ? OR f.to_user = ?)))
       ORDER BY f.id DESC LIMIT 100`,
      m.campaign_id, m.role, m.user_id, m.user_id, m.user_id,
    );
    return rows.reverse().map(
      (r): FeedItem => ({
        id: Number(r.id),
        campaignId: r.campaign_id,
        userId: r.user_id,
        userName: r.display_name ?? 'Someone',
        type: r.type,
        visibility: r.visibility,
        toUserId: r.to_user ?? null,
        toName: r.to_name ?? null,
        data: parseJson(r.data, {}),
        createdAt: r.created_at,
      }),
    );
  }),
);

const secureRng = (sides: number) => randomInt(1, sides + 1);

api.post(
  '/campaigns/:id/roll',
  h(async (req) => {
    const m = await requireMember(req);
    if (!rateLimit(`roll:${m.user_id}`, 120, 60_000)) fail(429, 'Easy there! Too many rolls at once.');
    const mode = (['normal', 'advantage', 'disadvantage'] as RollMode[]).find((x) => x === req.body?.mode) ?? 'normal';
    const result = rollDice(str(req.body?.expr, 60), mode, secureRng);
    if (!result) fail(400, "That doesn't look like dice notation. Try 1d20+5 or 2d6.");
    return addFeed(
      m.campaign_id,
      m.user_id,
      'roll',
      { roll: result!, label: str(req.body?.label, 80), characterName: str(req.body?.characterName, 60) },
      'all', // every dice roll is visible to the whole table
    );
  }),
);

api.post(
  '/campaigns/:id/chat',
  h(async (req) => {
    const m = await requireMember(req);
    if (!rateLimit(`chat:${m.user_id}`, 60, 60_000)) fail(429, 'Slow down a little!');
    const text = str(req.body?.text, 1000);
    if (!text) fail(400, 'Message is empty.');
    const characterName = str(req.body?.characterName, 60);
    const to = str(req.body?.to, 40);
    if (to) {
      // Whispers: the DM can whisper to any player; players can whisper to the DM.
      const target = await membership(m.campaign_id, to);
      if (!target || to === m.user_id) fail(400, 'That person is not in this campaign.');
      if (m.role !== 'dm' && target!.role !== 'dm') fail(403, 'Players can only whisper to the DM.');
      const item = await addFeed(m.campaign_id, m.user_id, 'chat', { text, characterName }, 'whisper', to);
      void pushTo([to], { title: `🤫 Whisper from ${m.role === 'dm' ? 'the DM' : characterName || item.userName}`, body: text.slice(0, 140), url: `/c/${m.campaign_id}`, tag: `whisper-${m.campaign_id}` });
      return item;
    }
    return addFeed(m.campaign_id, m.user_id, 'chat', { text, characterName }, req.body?.private ? 'dm' : 'all');
  }),
);

api.get(
  '/campaigns/:id/presence',
  h(async (req) => {
    await requireMember(req);
    return { online: await presence(String(req.params.id)) };
  }),
);

// ---------- combat ----------

export async function loadCombat(campaignId: string): Promise<CombatState> {
  const row = await one('SELECT combat FROM campaigns WHERE id = ?', campaignId);
  return parseJson<CombatState>(row?.combat, { active: false, round: 1, currentId: null, combatants: [] });
}

async function enrich(state: CombatState): Promise<CombatState> {
  const ids = [...new Set(state.combatants.map((c) => c.characterId).filter(Boolean))] as string[];
  const rows = ids.length ? await all('SELECT id, data FROM characters WHERE id = ANY(?)', ids) : [];
  const byId = new Map(rows.map((r) => [r.id, normalizeCharacter(parseJson(r.data, {}))]));
  return {
    ...state,
    combatants: state.combatants.map((c) => {
      const d = c.characterId ? byId.get(c.characterId) : undefined;
      if (!d) return c;
      return { ...c, name: d.name || c.name, hp: d.hp, maxHp: d.maxHp, tempHp: d.tempHp, ac: d.ac, conditions: d.conditions, color: d.color, icon: d.icon, portrait: d.portrait || undefined, initBonus: initiativeOf(d) };
    }),
  };
}

export function healthStatus(hp: number | undefined, max: number | undefined): Combatant['status'] {
  const h = hp ?? 0;
  const m = max ?? 0;
  return m > 0 && h <= 0 ? 'down' : m > 0 && h <= m / 2 ? 'bloodied' : 'healthy';
}

function forPlayers(state: CombatState): CombatState {
  return {
    ...state,
    combatants: state.combatants
      .filter((c) => !c.hidden)
      .map((c) => {
        if (c.side === 'party') return { ...c, notes: undefined };
        return { id: c.id, name: c.name, side: c.side, initiative: c.initiative, initBonus: c.initBonus, conditions: c.conditions, status: healthStatus(c.hp, c.maxHp), color: c.color, icon: c.icon };
      }),
  };
}

export async function broadcastCombat(campaignId: string) {
  const state = await enrich(await loadCombat(campaignId));
  emitTo(rooms.dm(campaignId), 'combat:update', { campaignId, state });
  emitTo(rooms.players(campaignId), 'combat:update', { campaignId, state: forPlayers(state) });
}

api.get(
  '/campaigns/:id/combat',
  h(async (req) => {
    const m = await requireMember(req);
    const state = await enrich(await loadCombat(m.campaign_id));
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
    monsterId: c?.monsterId ? str(c.monsterId, 60) : undefined,
    size: num(c?.size) ? Math.max(1, Math.min(4, num(c.size)!)) : undefined,
  };
}

api.put(
  '/campaigns/:id/combat',
  h(async (req) => {
    const m = await requireDm(req);
    const body = req.body;
    if (!isObj(body) || !Array.isArray(body.combatants)) fail(400, 'Invalid combat state.');
    if (body.combatants.length > 60) fail(400, 'Too many combatants (max 60).');
    const prev = await loadCombat(m.campaign_id);
    const state: CombatState = {
      active: !!body.active,
      round: Math.max(1, Math.min(9999, Number(body.round) || 1)),
      currentId: body.currentId ? str(body.currentId, 40) : null,
      combatants: body.combatants.map(cleanCombatant),
      updatedAt: now(),
    };
    await run('UPDATE campaigns SET combat = ? WHERE id = ?', JSON.stringify(state), m.campaign_id);
    if (state.active && !prev.active) await addFeed(m.campaign_id, m.user_id, 'system', { text: '⚔️ Roll for initiative! Combat has begun.' });
    if (!state.active && prev.active) await addFeed(m.campaign_id, m.user_id, 'system', { text: `🕊️ Combat ended after ${prev.round} round${prev.round === 1 ? '' : 's'}.` });
    await broadcastCombat(m.campaign_id);
    if (state.active && state.currentId && state.currentId !== prev.currentId) void notifyTurn(m.campaign_id, state);
    return enrich(state);
  }),
);

/** Push "It's your turn!" to the player whose character is up. */
async function notifyTurn(campaignId: string, state: CombatState) {
  const c = state.combatants.find((x) => x.id === state.currentId);
  if (!c?.characterId) return;
  const row = await one('SELECT owner_id, data FROM characters WHERE id = ?', c.characterId);
  if (!row) return;
  const camp = await one('SELECT name FROM campaigns WHERE id = ?', campaignId);
  const name = parseJson<any>(row.data, {}).name || c.name;
  await pushTo([row.owner_id], { title: "⚔️ It's your turn!", body: `${name} is up in round ${state.round} of ${camp?.name ?? 'the fight'}.`, url: `/c/${campaignId}/combat`, tag: `turn-${campaignId}` });
}

// Players roll their own initiative, which is placed in the tracker.
api.post(
  '/campaigns/:id/combat/initiative',
  h(async (req) => {
    const m = await requireMember(req);
    if (!m.character_id) fail(400, 'Pick a character for this campaign first.');
    const d = (await loadCharacterData(m.character_id!))!;
    const bonus = initiativeOf(d);
    const mode = (['normal', 'advantage', 'disadvantage'] as RollMode[]).find((x) => x === req.body?.mode) ?? 'normal';
    const result = rollDice(`1d20${bonus >= 0 ? '+' : ''}${bonus}`, mode, secureRng)!;
    await tx(async () => {
      const row = await one('SELECT combat FROM campaigns WHERE id = ? FOR UPDATE', m.campaign_id);
      const state = parseJson<CombatState>(row?.combat, { active: false, round: 1, currentId: null, combatants: [] });
      const existing = state.combatants.find((c) => c.characterId === m.character_id);
      if (existing) existing.initiative = result.total;
      else
        state.combatants.push({
          id: newId(), name: d.name, side: 'party', characterId: m.character_id!, initiative: result.total,
          initBonus: bonus, conditions: [],
        });
      await run('UPDATE campaigns SET combat = ? WHERE id = ?', JSON.stringify(state), m.campaign_id);
    });
    await addFeed(m.campaign_id, m.user_id, 'roll', { roll: result, label: 'Initiative', characterName: d.name });
    await broadcastCombat(m.campaign_id);
    return { total: result.total };
  }),
);

// ---------- battle maps ----------

api.use(maps);
api.use(schedule);
api.use(backup);
api.use(ai);
api.use(homebrew);
api.use(voice);
api.use(journal);
api.use(story);
api.use(art);
api.use(recordings);
api.use(prep);
api.use(scenes);
api.use(wrapped);
api.use(handouts);

// ---------- characters ----------

interface CharRow {
  id: string;
  owner_id: string;
  data: string;
  created_at: string;
  updated_at: string;
}

function characterCampaign(id: string) {
  return one<{ campaign_id: string; name: string; user_id: string }>(
    'SELECT m.campaign_id, m.user_id, c.name FROM members m JOIN campaigns c ON c.id = m.campaign_id WHERE m.character_id = ?',
    id,
  );
}

async function characterAccess(id: string, userId: string): Promise<{ row: CharRow; canEdit: boolean }> {
  const row = await one<CharRow>('SELECT * FROM characters WHERE id = ?', id);
  if (!row) fail(404, 'Character not found.');
  if (row!.owner_id === userId) return { row: row!, canEdit: true };
  const campaign = await characterCampaign(id);
  if (campaign) {
    const viewer = await membership(campaign.campaign_id, userId);
    if (viewer?.role === 'dm') return { row: row!, canEdit: true };
    if (viewer) return { row: row!, canEdit: false };
  }
  return fail(404, 'Character not found.');
}

async function characterView(row: CharRow, canEdit: boolean): Promise<Character> {
  const camp = await characterCampaign(row.id);
  const owner = await one('SELECT display_name FROM users WHERE id = ?', row.owner_id);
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

async function notifyCharacter(id: string, ownerId: string) {
  const camp = await characterCampaign(id);
  const targets = [rooms.user(ownerId)];
  if (camp) targets.push(rooms.all(camp.campaign_id));
  emitTo(targets, 'character:changed', { id, campaignId: camp?.campaign_id });
  if (camp) {
    const state = await loadCombat(camp.campaign_id);
    if (state.combatants.some((c) => c.characterId === id)) await broadcastCombat(camp.campaign_id);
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
  if ('portrait' in out && typeof out.portrait !== 'string') out.portrait = '';
  return out;
}

/** A portrait must be an uploaded portrait image. */
async function checkPortrait(patch: Partial<CharacterData>) {
  if (!patch.portrait) return;
  const img = await one(`SELECT 1 FROM images WHERE id = ? AND kind = 'portrait'`, String(patch.portrait).slice(0, 40));
  if (!img) fail(400, 'That portrait was not found. Try uploading it again.');
}

/** Delete a portrait image once no character uses it. */
async function dropPortrait(imageId: string | undefined) {
  if (!imageId) return;
  const used = await one(`SELECT 1 FROM characters WHERE (data::json)->>'portrait' = ? LIMIT 1`, imageId);
  if (!used) await run(`DELETE FROM images WHERE id = ? AND kind = 'portrait'`, imageId);
}

api.get(
  '/characters',
  h(async (req) => {
    const rows = await all<CharRow>('SELECT * FROM characters WHERE owner_id = ? ORDER BY updated_at DESC', req.user!.id);
    return Promise.all(rows.map((r) => characterView(r, true)));
  }),
);

api.post(
  '/characters',
  h(async (req) => {
    const data = normalizeCharacter(validateCharacterPatch(req.body?.data));
    if (!data.name.trim()) fail(400, 'Your character needs a name.');
    await checkPortrait(data);
    const count = await one('SELECT COUNT(*)::int AS n FROM characters WHERE owner_id = ?', req.user!.id);
    if (count.n >= 50) fail(400, 'You have reached the limit of 50 characters.');
    const id = newId();
    await run('INSERT INTO characters (id, owner_id, data) VALUES (?, ?, ?)', id, req.user!.id, JSON.stringify(data));
    const campaignId = req.body?.campaignId ? String(req.body.campaignId) : null;
    if (campaignId) {
      const m = await membership(campaignId, req.user!.id);
      if (m && m.role === 'player' && !m.character_id) {
        await run('UPDATE members SET character_id = ? WHERE campaign_id = ? AND user_id = ?', id, campaignId, req.user!.id);
        emitTo(rooms.all(campaignId), 'members:changed', { campaignId });
        await addFeed(campaignId, req.user!.id, 'system', {
          text: `${req.user!.displayName} brought ${data.name} (${data.species} ${data.className} ${data.level}) to the table.`,
        });
      }
    }
    return characterView((await one<CharRow>('SELECT * FROM characters WHERE id = ?', id))!, true);
  }),
);

api.get(
  '/characters/:cid',
  h(async (req) => {
    const { row, canEdit } = await characterAccess(String(req.params.cid), req.user!.id);
    return characterView(row, canEdit);
  }),
);

api.patch(
  '/characters/:cid',
  h(async (req) => {
    const { row, canEdit } = await characterAccess(String(req.params.cid), req.user!.id);
    if (!canEdit) fail(403, "You can't edit this character.");
    const patch = validateCharacterPatch(req.body?.data);
    await checkPortrait(patch);
    const ts = now();
    let oldPortrait: string | undefined;
    const data = await tx(async () => {
      const cur = await one('SELECT data FROM characters WHERE id = ? FOR UPDATE', row.id);
      const prev = parseJson<Partial<CharacterData>>(cur?.data, {});
      oldPortrait = prev.portrait;
      const merged = normalizeCharacter({ ...prev, ...patch });
      if (!merged.portrait) delete merged.portrait;
      await run('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify(merged), ts, row.id);
      return merged;
    });
    if (oldPortrait && oldPortrait !== data.portrait) await dropPortrait(oldPortrait);
    await notifyCharacter(row.id, row.owner_id);
    return characterView({ ...row, data: JSON.stringify(data), updated_at: ts }, true);
  }),
);

// Apply damage / healing / temp HP atomically (used by sheets and the combat tracker).
api.post(
  '/characters/:cid/hp',
  h(async (req) => {
    const { row, canEdit } = await characterAccess(String(req.params.cid), req.user!.id);
    if (!canEdit) fail(403, "You can't edit this character.");
    const amount = Math.max(0, Math.min(9999, Math.round(Number(req.body?.amount) || 0)));
    const type = req.body?.type as 'damage' | 'heal' | 'temp';
    if (!['damage', 'heal', 'temp'].includes(type)) fail(400, 'Unknown HP change.');
    const ts = now();
    const d = await tx(async () => {
      const cur = await one('SELECT data FROM characters WHERE id = ? FOR UPDATE', row.id);
      const d = normalizeCharacter(parseJson(cur?.data, {}));
      if (type === 'damage') {
        const absorbed = Math.min(d.tempHp, amount);
        d.tempHp -= absorbed;
        d.hp = Math.max(0, d.hp - (amount - absorbed));
      } else if (type === 'heal') {
        if (d.hp === 0 && amount > 0) d.deathSaves = { successes: 0, failures: 0 };
        d.hp = Math.min(d.maxHp, d.hp + amount);
      } else {
        d.tempHp = Math.max(d.tempHp, amount);
      }
      await run('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify(d), ts, row.id);
      return d;
    });
    await notifyCharacter(row.id, row.owner_id);
    return characterView({ ...row, data: JSON.stringify(d), updated_at: ts }, true);
  }),
);

api.delete(
  '/characters/:cid',
  h(async (req) => {
    const row = await one('SELECT * FROM characters WHERE id = ?', String(req.params.cid));
    if (!row || row.owner_id !== req.user!.id) fail(404, 'Character not found.');
    const camp = await characterCampaign(row.id);
    await run('DELETE FROM characters WHERE id = ?', row.id);
    await dropPortrait(parseJson<any>(row.data, {}).portrait);
    if (camp) emitTo(rooms.all(camp.campaign_id), 'members:changed', { campaignId: camp.campaign_id });
  }),
);

api.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
