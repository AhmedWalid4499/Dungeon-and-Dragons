import { Router } from 'express';
import { all, newId, now, one, parseJson, run } from './db';
import { emitTo, rooms } from './realtime';
import { fail, h, requireMember, str } from './http';
import { rateLimit } from './auth';
import { pushTo } from './push';
import { speak } from './voiceApi';
import type { Scene, ScenePost } from '../shared/types';

/**
 * Between-session scenes: letters, shopping trips and secret meetings played out in
 * writing between game nights. The DM (or a player) opens a scene with some or all of
 * the party; the DM speaks as NPCs (optionally with an AI voice); players answer as
 * their characters. The DM sees every scene; players only see scenes they are in.
 * Scenes linked to a session can be woven into that session's Storybook chapter.
 */
export const scenes = Router();

const MAX_SCENES = 300;
const MAX_POSTS = 500;
const MAX_BODY = 4000;

type Member = Awaited<ReturnType<typeof requireMember>>;

function parseParticipants(v: unknown): 'all' | string[] {
  const p = parseJson<unknown>(String(v ?? '"all"'), 'all');
  return Array.isArray(p) ? p.map(String) : 'all';
}
const canSee = (m: Member, row: any) => {
  if (m.role === 'dm') return true;
  const p = parseParticipants(row.participants);
  return p === 'all' || p.includes(m.user_id);
};
const canManage = (m: Member, row: any) => m.role === 'dm' || row.created_by === m.user_id;

async function cleanParticipants(campaignId: string, v: unknown, self: string): Promise<'all' | string[]> {
  if (v === 'all' || v == null) return 'all';
  if (!Array.isArray(v)) fail(400, 'Choose who is in this scene.');
  const players = new Set((await all(`SELECT user_id FROM members WHERE campaign_id = ? AND role = 'player'`, campaignId)).map((r) => r.user_id));
  const ids = [...new Set((v as unknown[]).map((x) => String(x)))].filter((id) => players.has(id) || id === self);
  return ids;
}

/** Everyone who should hear about a change: the DM room plus each participant (or every player). */
async function notify(campaignId: string, row: any, sceneId: string) {
  const p = parseParticipants(row.participants);
  const payload = { campaignId, sceneId };
  if (p === 'all') emitTo(rooms.all(campaignId), 'scenes:changed', payload);
  else {
    emitTo(rooms.dm(campaignId), 'scenes:changed', payload);
    for (const u of p) emitTo(rooms.user(u), 'scenes:changed', payload);
  }
}
async function audience(campaignId: string, row: any): Promise<string[]> {
  const members = await all('SELECT user_id, role FROM members WHERE campaign_id = ?', campaignId);
  const p = parseParticipants(row.participants);
  return members.filter((x) => x.role === 'dm' || p === 'all' || p.includes(x.user_id)).map((x) => x.user_id);
}

async function sceneRow(m: Member, sid: string) {
  const row = await one('SELECT * FROM scenes WHERE id = ? AND campaign_id = ?', sid, m.campaign_id);
  if (!row || !canSee(m, row)) fail(404, 'Scene not found.');
  return row;
}

function toScene(r: any, stats?: { n: number; last?: any }): Scene {
  return {
    id: r.id, kind: r.kind === 'letter' ? 'letter' : 'scene', title: r.title, setting: r.setting ?? '',
    participants: parseParticipants(r.participants), status: r.status === 'closed' ? 'closed' : 'open', sessionId: r.session_id ?? null,
    createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
    postCount: stats?.n ?? 0,
    lastPost: stats?.last ? { speaker: stats.last.speaker || stats.last.user_name || '', body: String(stats.last.body).slice(0, 160), createdAt: stats.last.created_at } : null,
  };
}
const toPost = (r: any): ScenePost => ({
  id: r.id, userId: r.user_id, userName: r.user_name ?? '', speaker: r.speaker ?? '', npc: !!r.npc, body: r.body,
  voice: r.voice ?? null, hasAudio: !!r.has_audio, createdAt: r.created_at,
});

const POST_SELECT = `SELECT p.id, p.user_id, p.speaker, p.npc, p.body, p.voice, p.created_at, (p.audio IS NOT NULL) AS has_audio, u.display_name AS user_name
  FROM scene_posts p LEFT JOIN users u ON u.id = p.user_id`;

scenes.get(
  '/campaigns/:id/scenes',
  h(async (req) => {
    const m = await requireMember(req);
    const rows = (await all('SELECT * FROM scenes WHERE campaign_id = ? ORDER BY updated_at DESC', m.campaign_id)).filter((r) => canSee(m, r));
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const marks = ids.map(() => '?').join(', ');
    const counts = await all(`SELECT scene_id, COUNT(*)::int AS n FROM scene_posts WHERE scene_id IN (${marks}) GROUP BY scene_id`, ...ids);
    const lasts = await all(
      `SELECT p.scene_id, p.speaker, p.body, p.created_at, u.display_name AS user_name FROM scene_posts p LEFT JOIN users u ON u.id = p.user_id
       WHERE p.id IN (SELECT DISTINCT ON (scene_id) id FROM scene_posts WHERE scene_id IN (${marks}) ORDER BY scene_id, created_at DESC, id DESC)`, ...ids);
    const n = new Map(counts.map((c) => [c.scene_id, Number(c.n)]));
    const last = new Map(lasts.map((l) => [l.scene_id, l]));
    return rows.map((r) => toScene(r, { n: n.get(r.id) ?? 0, last: last.get(r.id) }));
  }),
);

scenes.post(
  '/campaigns/:id/scenes',
  h(async (req) => {
    const m = await requireMember(req);
    if (!rateLimit(`scene-new:${m.user_id}`, 20, 60 * 60_000)) fail(429, 'That is a lot of new scenes. Try again later.');
    const count = await one('SELECT COUNT(*)::int AS n FROM scenes WHERE campaign_id = ?', m.campaign_id);
    if (count.n >= MAX_SCENES) fail(400, `Up to ${MAX_SCENES} scenes per campaign. Delete some old ones first.`);
    const title = str(req.body?.title, 120);
    if (!title) fail(400, 'Give the scene a name.');
    const kind = req.body?.kind === 'letter' ? 'letter' : 'scene';
    let participants = await cleanParticipants(m.campaign_id, req.body?.participants, m.user_id);
    // A player's private scene always includes themselves (and the DM sees everything anyway).
    if (m.role !== 'dm' && participants !== 'all' && !participants.includes(m.user_id)) participants = [...participants, m.user_id];
    const sessionId = await cleanSession(m.campaign_id, req.body?.sessionId);
    const id = newId();
    await run('INSERT INTO scenes (id, campaign_id, created_by, kind, title, setting, participants, session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, m.campaign_id, m.user_id, kind, title, str(req.body?.setting, 1500), JSON.stringify(participants), sessionId);
    const row = await one('SELECT * FROM scenes WHERE id = ?', id);
    await notify(m.campaign_id, row, id);
    const who = await audience(m.campaign_id, row);
    void pushTo(who.filter((u) => u !== m.user_id), {
      title: kind === 'letter' ? `✉️ A letter: ${title}` : `🎭 New scene: ${title}`,
      body: str(req.body?.setting, 140) || 'Something is happening between sessions.',
      url: `/c/${m.campaign_id}/scenes/${id}`, tag: `scene-${id}`,
    });
    return toScene(row);
  }),
);

async function cleanSession(campaignId: string, v: unknown): Promise<string | null> {
  const id = str(v, 40);
  if (!id) return null;
  const r = await one(`SELECT id FROM records WHERE id = ? AND campaign_id = ? AND kind = 'session'`, id, campaignId);
  return r ? r.id : null;
}

scenes.patch(
  '/campaigns/:id/scenes/:sid',
  h(async (req) => {
    const m = await requireMember(req);
    const row = await sceneRow(m, String(req.params.sid));
    if (!canManage(m, row)) fail(403, 'Only the DM or whoever started this scene can change it.');
    const b = req.body ?? {};
    const title = b.title !== undefined ? str(b.title, 120) || row.title : row.title;
    const setting = b.setting !== undefined ? str(b.setting, 1500) : row.setting;
    const status = b.status === 'closed' ? 'closed' : b.status === 'open' ? 'open' : row.status;
    let participants = b.participants !== undefined ? await cleanParticipants(m.campaign_id, b.participants, m.user_id) : parseParticipants(row.participants);
    if (m.role !== 'dm' && participants !== 'all' && !participants.includes(m.user_id)) participants = [...participants, m.user_id];
    const sessionId = b.sessionId !== undefined ? await cleanSession(m.campaign_id, b.sessionId) : row.session_id;
    await run('UPDATE scenes SET title = ?, setting = ?, status = ?, participants = ?, session_id = ?, updated_at = ? WHERE id = ?',
      title, setting, status, JSON.stringify(participants), sessionId, now(), row.id);
    const next = await one('SELECT * FROM scenes WHERE id = ?', row.id);
    await notify(m.campaign_id, row, row.id); // old audience (someone may have been removed)
    await notify(m.campaign_id, next, row.id);
    return toScene(next);
  }),
);

scenes.delete(
  '/campaigns/:id/scenes/:sid',
  h(async (req) => {
    const m = await requireMember(req);
    const row = await sceneRow(m, String(req.params.sid));
    if (!canManage(m, row)) fail(403, 'Only the DM or whoever started this scene can delete it.');
    await run('DELETE FROM scenes WHERE id = ?', row.id);
    await notify(m.campaign_id, row, row.id);
    return { ok: true };
  }),
);

scenes.get(
  '/campaigns/:id/scenes/:sid',
  h(async (req) => {
    const m = await requireMember(req);
    const row = await sceneRow(m, String(req.params.sid));
    const posts = (await all(`${POST_SELECT} WHERE p.scene_id = ? ORDER BY p.created_at, p.id`, row.id)).map(toPost);
    return { scene: toScene(row, { n: posts.length }), posts };
  }),
);

scenes.post(
  '/campaigns/:id/scenes/:sid/posts',
  h(async (req) => {
    const m = await requireMember(req);
    const row = await sceneRow(m, String(req.params.sid));
    if (row.status === 'closed' && m.role !== 'dm') fail(400, 'This scene has ended.');
    if (!rateLimit(`scene-post:${m.user_id}`, 60, 10 * 60_000)) fail(429, 'Slow down a little!');
    const body = str(req.body?.body, MAX_BODY + 10);
    if (!body) fail(400, 'Write something first.');
    if (body.length > MAX_BODY) fail(400, `Keep each post under ${MAX_BODY} characters.`);
    const count = await one('SELECT COUNT(*)::int AS n FROM scene_posts WHERE scene_id = ?', row.id);
    if (count.n >= MAX_POSTS) fail(400, 'This scene is full. Start a new one to carry on.');
    const npc = m.role === 'dm' && !!req.body?.npc;
    let speaker = str(req.body?.speaker, 60);
    if (!npc && m.role !== 'dm') {
      // Players speak as their own character.
      const ch = await one('SELECT ch.data FROM members mm JOIN characters ch ON ch.id = mm.character_id WHERE mm.campaign_id = ? AND mm.user_id = ?', m.campaign_id, m.user_id);
      speaker = String(parseJson<any>(ch?.data, {}).name ?? '').slice(0, 60) || speaker;
    }
    let audio: { bytes: Buffer; mime: string } | null = null;
    let voice: string | null = null;
    if (req.body?.voice) {
      const out = await speak(m.user_id, m.campaign_id, { text: body.slice(0, 800), voice: req.body.voice, style: req.body.style, speaker });
      audio = out.audio;
      voice = out.voiceId;
    }
    const id = newId();
    await run('INSERT INTO scene_posts (id, scene_id, user_id, speaker, npc, body, voice, audio_mime, audio) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, row.id, m.user_id, speaker, npc, body, voice, audio?.mime ?? null, audio?.bytes ?? null);
    await run('UPDATE scenes SET updated_at = ? WHERE id = ?', now(), row.id);
    await notify(m.campaign_id, row, row.id);
    const who = await audience(m.campaign_id, row);
    void pushTo(who.filter((u) => u !== m.user_id), {
      title: `${row.kind === 'letter' ? '✉️' : '🎭'} ${speaker || 'Someone'} in “${row.title}”`, body: body.slice(0, 140),
      url: `/c/${m.campaign_id}/scenes/${row.id}`, tag: `scene-${row.id}`,
    });
    return toPost(await one(`${POST_SELECT} WHERE p.id = ?`, id));
  }),
);

scenes.delete(
  '/campaigns/:id/scenes/:sid/posts/:pid',
  h(async (req) => {
    const m = await requireMember(req);
    const row = await sceneRow(m, String(req.params.sid));
    const post = await one('SELECT id, user_id FROM scene_posts WHERE id = ? AND scene_id = ?', String(req.params.pid), row.id);
    if (!post || (post.user_id !== m.user_id && m.role !== 'dm')) fail(404, 'Post not found.');
    await run('DELETE FROM scene_posts WHERE id = ?', post.id);
    await notify(m.campaign_id, row, row.id);
    return { ok: true };
  }),
);

scenes.get(
  '/campaigns/:id/scenes/:sid/posts/:pid/audio',
  h(async (req, res) => {
    const m = await requireMember(req);
    const row = await sceneRow(m, String(req.params.sid));
    const post = await one('SELECT audio, audio_mime FROM scene_posts WHERE id = ? AND scene_id = ?', String(req.params.pid), row.id);
    if (!post?.audio) fail(404, 'No voice for this line.');
    res.setHeader('Content-Type', post.audio_mime || 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.end(Buffer.from(post.audio));
  }),
);

/** The scene written out as plain notes, for the Storybook. */
export async function sceneNotes(campaignId: string, sceneId: string) {
  const row = await one('SELECT * FROM scenes WHERE id = ? AND campaign_id = ?', sceneId, campaignId);
  if (!row) fail(404, 'Scene not found.');
  const posts = await all(`${POST_SELECT} WHERE p.scene_id = ? ORDER BY p.created_at, p.id`, row.id);
  const text = [
    `${row.kind === 'letter' ? 'Letters' : 'Scene'}: ${row.title}`,
    row.setting && `Setting: ${row.setting}`,
    ...posts.map((p) => `${p.speaker || p.user_name || 'Someone'}: ${p.body}`),
  ].filter(Boolean).join('\n');
  return { title: row.title as string, kind: row.kind as string, sessionId: (row.session_id ?? null) as string | null, text, posts: posts.length };
}

/** Scenes that happened after a given session (for weaving into its chapter). */
export async function scenesAfter(campaignId: string, sessionId: string) {
  const rows = await all('SELECT id FROM scenes WHERE campaign_id = ? AND session_id = ? ORDER BY created_at', campaignId, sessionId);
  const out: { title: string; text: string }[] = [];
  for (const r of rows) {
    const s = await sceneNotes(campaignId, r.id);
    if (s.posts) out.push({ title: s.title, text: s.text.slice(0, 6000) });
  }
  return out;
}
