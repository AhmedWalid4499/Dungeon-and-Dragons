import express, { Router } from 'express';
import { all, newId, now, one, parseJson, run } from './db';
import { rateLimit } from './auth';
import { emitTo, rooms } from './realtime';
import { addFeed, fail, h, requireDm, requireMember, str } from './http';
import { transcribe } from './openai';
import { write, parseAnswer } from './llm';
import { campaignContext, limit } from './aiApi';
import type { RecordingInfo } from '../shared/types';

/**
 * Session recordings: the DM's device records the table in short chunks, each chunk is
 * turned into text by OpenAI as it arrives, and afterwards the AI turns the transcript
 * into session-log notes. Only the text is kept; the audio is thrown away right after.
 * Everyone at the table sees when a recording is running.
 */
export const recordings = Router();

const MAX_CHUNK = 24 * 1024 * 1024; // OpenAI's limit is 25 MB per file
const MAX_TRANSCRIPT = 400_000;

const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);
const toInfo = (r: any): RecordingInfo => ({
  id: r.id, status: r.status, userId: r.user_id, userName: r.display_name ?? 'The DM', chunks: Number(r.chunks), seconds: Number(r.seconds),
  words: words(r.transcript ?? ''), sessionId: r.session_id ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
});
const SELECT = 'SELECT r.*, u.display_name FROM recordings r LEFT JOIN users u ON u.id = r.user_id';
const changed = (campaignId: string) => emitTo(rooms.all(campaignId), 'recording:changed', { campaignId });

async function find(campaignId: string, rid: string) {
  const r = await one(`${SELECT} WHERE r.id = ? AND r.campaign_id = ?`, rid, campaignId);
  if (!r) fail(404, 'Recording not found.');
  return r;
}

recordings.get(
  '/campaigns/:id/recordings',
  h(async (req) => {
    const m = await requireMember(req);
    // Players only need to know whether a recording is running.
    const rows = await all(`${SELECT} WHERE r.campaign_id = ? ${m.role === 'dm' ? '' : "AND r.status = 'recording'"} ORDER BY r.created_at DESC LIMIT 100`, m.campaign_id);
    return rows.map(toInfo);
  }),
);

recordings.get(
  '/campaigns/:id/recordings/:rid',
  h(async (req) => {
    const m = await requireDm(req);
    const r = await find(m.campaign_id, String(req.params.rid));
    return { ...toInfo(r), transcript: r.transcript };
  }),
);

recordings.post(
  '/campaigns/:id/recordings',
  h(async (req) => {
    const m = await requireDm(req);
    const live = await one(`${SELECT} WHERE r.campaign_id = ? AND r.status = 'recording'`, m.campaign_id);
    if (live) return toInfo(live);
    const id = newId();
    await run('INSERT INTO recordings (id, campaign_id, user_id, session_id) VALUES (?, ?, ?, ?)', id, m.campaign_id, m.user_id, str(req.body?.sessionId, 40) || null);
    await addFeed(m.campaign_id, m.user_id, 'system', { text: '🔴 The DM started recording the session, so the notes can be written for them. Only a text transcript is kept.' });
    changed(m.campaign_id);
    return toInfo(await find(m.campaign_id, id));
  }),
);

recordings.post(
  '/campaigns/:id/recordings/:rid/chunk',
  express.raw({ type: () => true, limit: MAX_CHUNK }),
  h(async (req) => {
    const m = await requireDm(req);
    if (!rateLimit(`rec:${m.user_id}`, 120, 60 * 60_000)) fail(429, 'Too many recording chunks. Try again later.');
    const r = await find(m.campaign_id, String(req.params.rid));
    const audio = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (audio.length < 1000) return { ...toInfo(r), added: 0 }; // silence or an empty chunk
    const mime = String(req.headers['content-type'] || 'audio/webm').split(';')[0];
    if (!/^audio\/|^video\/(webm|mp4)/.test(mime)) fail(400, 'That is not an audio recording.');
    const seconds = Math.max(0, Math.min(1800, Math.round(Number(req.query.seconds) || 0)));
    // Names from the campaign help the transcriber spell them right.
    const names = await all(`SELECT data FROM records WHERE campaign_id = ? AND kind IN ('npc', 'location') ORDER BY updated_at DESC LIMIT 60`, m.campaign_id);
    const hint = names.map((n) => parseJson<any>(n.data, {}).name).filter(Boolean).join(', ');
    const text = await transcribe(audio, mime, hint ? `A Dungeons & Dragons game. Names: ${hint}.` : 'A Dungeons & Dragons game.');
    const stamp = `[${Math.floor(r.seconds / 60)}:${String(r.seconds % 60).padStart(2, '0')}]`;
    const transcript = `${r.transcript}${r.transcript ? '\n\n' : ''}${text ? `${stamp} ${text}` : ''}`.slice(-MAX_TRANSCRIPT);
    await run('UPDATE recordings SET transcript = ?, chunks = chunks + 1, seconds = seconds + ?, updated_at = ? WHERE id = ?', transcript, seconds, now(), r.id);
    changed(m.campaign_id);
    return { ...toInfo(await find(m.campaign_id, r.id)), added: words(text) };
  }),
);

recordings.post(
  '/campaigns/:id/recordings/:rid/stop',
  h(async (req) => {
    const m = await requireDm(req);
    const r = await find(m.campaign_id, String(req.params.rid));
    if (r.status === 'recording') {
      await run(`UPDATE recordings SET status = 'done', updated_at = ? WHERE id = ?`, now(), r.id);
      await addFeed(m.campaign_id, m.user_id, 'system', { text: '⏹️ The session recording has stopped.' });
    }
    changed(m.campaign_id);
    return toInfo(await find(m.campaign_id, r.id));
  }),
);

recordings.patch(
  '/campaigns/:id/recordings/:rid',
  h(async (req) => {
    const m = await requireDm(req);
    const r = await find(m.campaign_id, String(req.params.rid));
    const sessionId = str(req.body?.sessionId, 40) || null;
    if (sessionId && !(await one(`SELECT 1 FROM records WHERE id = ? AND campaign_id = ? AND kind = 'session'`, sessionId, m.campaign_id))) fail(400, 'Session not found.');
    const transcript = typeof req.body?.transcript === 'string' ? req.body.transcript.slice(0, MAX_TRANSCRIPT) : r.transcript;
    await run('UPDATE recordings SET session_id = ?, transcript = ?, updated_at = ? WHERE id = ?', sessionId, transcript, now(), r.id);
    changed(m.campaign_id);
    return toInfo(await find(m.campaign_id, r.id));
  }),
);

recordings.delete(
  '/campaigns/:id/recordings/:rid',
  h(async (req) => {
    const m = await requireDm(req);
    const r = await find(m.campaign_id, String(req.params.rid));
    await run('DELETE FROM recordings WHERE id = ?', r.id);
    if (r.status === 'recording') await addFeed(m.campaign_id, m.user_id, 'system', { text: '⏹️ The session recording has stopped.' });
    changed(m.campaign_id);
    return { ok: true };
  }),
);

// ---------- transcript → session notes ----------

const NOTES_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'location', 'summary', 'keyEvents', 'npcsMet', 'loot', 'cliffhanger', 'xp'],
  properties: {
    title: { type: 'string', description: 'A short, fun session title' },
    location: { type: 'string', description: 'Where the party was when the session ended, or empty' },
    summary: { type: 'string', description: 'What happened, as 2 to 5 short paragraphs in past tense' },
    keyEvents: { type: 'string', description: 'Key events and decisions, one per line starting with "- "' },
    npcsMet: { type: 'string', description: 'Comma-separated names of the NPCs met or talked to, or empty' },
    loot: { type: 'string', description: 'Comma-separated treasure, items and gold gained, or empty' },
    cliffhanger: { type: 'string', description: 'How the session ended and what hook is left open, or empty' },
    xp: { type: 'string', description: 'XP or milestone mentioned at the table, or empty' },
  },
} as const;

const NOTES_SYSTEM = `You keep the session log for a home Dungeons & Dragons group. You are given a rough automatic transcript of everything said at the table: in-character talk, rules chatter, jokes, snack orders and side conversations, with no speaker names and some mistakes.

Write the session notes from it:
- Only include what actually happened in the game story. Ignore out-of-game chatter, rules discussions and dice talk (but do note big outcomes, like a character falling or a boss defeated).
- Use the player characters' names (from the party list) rather than the players' real names.
- Do not invent anything that is not in the transcript. If something is unclear, leave it out.
- Keep it friendly and readable. Plain text only, no markdown headings.`;

recordings.post(
  '/campaigns/:id/recordings/:rid/notes',
  h(async (req) => {
    const m = await requireDm(req);
    limit(m.user_id);
    const r = await find(m.campaign_id, String(req.params.rid));
    if (words(r.transcript) < 40) fail(400, 'The transcript is too short to write notes from yet.');
    const text = String(r.transcript).length > 300_000 ? `…${String(r.transcript).slice(-300_000)}` : r.transcript;
    const prompt = `${await campaignContext(m.campaign_id)}\n\n<transcript>\n${text}\n</transcript>\n\nWrite the session notes.`;
    const out = parseAnswer<Record<string, string>>(await write(NOTES_SYSTEM, prompt, { schema: NOTES_SCHEMA as unknown as Record<string, unknown>, maxTokens: 6000 }));
    const notes = Object.fromEntries(Object.keys(NOTES_SCHEMA.properties).map((k) => [k, str(out[k], 8000)]));
    return { notes };
  }),
);
