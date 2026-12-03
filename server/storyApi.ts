import { Router } from 'express';
import { all, newId, now, one, parseJson, run, tx } from './db';
import { emitTo, rooms } from './realtime';
import { fail, h, requireDm, requireMember, str } from './http';
import { write, parseAnswer } from './llm';
import { campaignContext, limit } from './aiApi';
import { sharedDiary } from './journalApi';
import { docx, epub, fileName, type Book } from './books';
import type { CampaignDetails, Chapter } from '../shared/types';

/**
 * The Storybook: each session retold as a short story chapter by the AI, edited by the
 * DM, and downloadable as an EPUB or Word file. Players see chapters once published.
 */
export const story = Router();

const MAX_CHAPTERS = 300;
const MAX_BODY = 60_000;
export const DEFAULT_STYLE = 'A warm, witty fantasy novel in the third person, past tense. Vivid but easy to read, with real dialogue, small human moments and a wink of suburban drama, like Desperate Housewives in a fantasy world.';

const toChapter = (r: any): Chapter => ({
  id: r.id, sessionId: r.session_id ?? null, position: Number(r.position), title: r.title, body: r.body,
  published: !!r.published, createdAt: r.created_at, updatedAt: r.updated_at,
});

const changed = (campaignId: string) => emitTo(rooms.all(campaignId), 'chapters:changed', { campaignId });

async function chaptersFor(campaignId: string, includeDrafts: boolean) {
  const rows = await all(`SELECT * FROM chapters WHERE campaign_id = ? ${includeDrafts ? '' : 'AND published = true'} ORDER BY position, created_at`, campaignId);
  return rows.map(toChapter);
}

story.get(
  '/campaigns/:id/chapters',
  h(async (req) => {
    const m = await requireMember(req);
    return chaptersFor(m.campaign_id, m.role === 'dm');
  }),
);

function cleanChapter(body: any) {
  return {
    title: str(body?.title, 160),
    body: typeof body?.body === 'string' ? body.body.slice(0, MAX_BODY) : '',
    published: body?.published === true,
    sessionId: str(body?.sessionId, 40) || null,
  };
}

async function nextPosition(campaignId: string) {
  const r = await one('SELECT COALESCE(MAX(position), 0)::int AS n FROM chapters WHERE campaign_id = ?', campaignId);
  return Number(r.n) + 1;
}

async function checkCount(campaignId: string) {
  const r = await one('SELECT COUNT(*)::int AS n FROM chapters WHERE campaign_id = ?', campaignId);
  if (r.n >= MAX_CHAPTERS) fail(400, `The Storybook already has ${MAX_CHAPTERS} chapters.`);
}

story.post(
  '/campaigns/:id/chapters',
  h(async (req) => {
    const m = await requireDm(req);
    await checkCount(m.campaign_id);
    const c = cleanChapter(req.body);
    const id = newId();
    await run('INSERT INTO chapters (id, campaign_id, session_id, position, title, body, published) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, m.campaign_id, c.sessionId, await nextPosition(m.campaign_id), c.title || 'New chapter', c.body, c.published);
    changed(m.campaign_id);
    return toChapter(await one('SELECT * FROM chapters WHERE id = ?', id));
  }),
);

story.put(
  '/campaigns/:id/chapters/:cid',
  h(async (req) => {
    const m = await requireDm(req);
    const cur = await one('SELECT * FROM chapters WHERE id = ? AND campaign_id = ?', String(req.params.cid), m.campaign_id);
    if (!cur) fail(404, 'Chapter not found.');
    const c = cleanChapter({ ...toChapter(cur), ...req.body });
    await run('UPDATE chapters SET title = ?, body = ?, published = ?, session_id = ?, updated_at = ? WHERE id = ?', c.title, c.body, c.published, c.sessionId, now(), cur.id);
    changed(m.campaign_id);
    return toChapter(await one('SELECT * FROM chapters WHERE id = ?', cur.id));
  }),
);

story.delete(
  '/campaigns/:id/chapters/:cid',
  h(async (req) => {
    const m = await requireDm(req);
    await run('DELETE FROM chapters WHERE id = ? AND campaign_id = ?', String(req.params.cid), m.campaign_id);
    changed(m.campaign_id);
    return { ok: true };
  }),
);

story.post(
  '/campaigns/:id/chapters/order',
  h(async (req) => {
    const m = await requireDm(req);
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map((x: unknown) => str(x, 40)).slice(0, MAX_CHAPTERS) : [];
    await tx(async () => {
      for (const [i, id] of ids.entries()) await run('UPDATE chapters SET position = ? WHERE id = ? AND campaign_id = ?', i + 1, id, m.campaign_id);
    });
    changed(m.campaign_id);
    return chaptersFor(m.campaign_id, true);
  }),
);

// ---------- writing a chapter with AI ----------

const CHAPTER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'body'],
  properties: {
    title: { type: 'string', description: 'A short, evocative chapter title (no "Chapter N:" prefix)' },
    body: { type: 'string', description: 'The chapter text: paragraphs separated by a blank line. *Italics* allowed. "* * *" on its own line for a scene break. No headings.' },
  },
} as const;

const SYSTEM = `You are a novelist helping a group of friends turn their home Dungeons & Dragons campaign into a book they can keep. The group calls themselves "Desperate Housewives D&D".

You retell one game session as one chapter of a novel. Rules:
- Stay faithful to what happened in the notes: the same events, in the same order, with the same outcome. You may add sensory detail, inner thoughts, small bits of dialogue and connective tissue, but never invent major plot events, new named characters, deaths, loot or twists that are not in the notes.
- Write the player characters as the heroes of the story, by their character names. Never mention dice, rolls, hit points, spell slots, turns, players or the DM: it is a novel, not a game report.
- If players shared diary entries, weave in their characters' feelings and point of view.
- Keep it suitable for a friendly group: no graphic gore or explicit content.
- Plain prose only: paragraphs separated by blank lines, no headings, no bullet lists, no markdown other than *italics*.`;

const LENGTHS: Record<string, string> = { short: 'about 800 words', medium: 'about 1,500 words', long: 'about 2,500 words' };

async function sessionNotes(campaignId: string, sessionId: string) {
  const row = await one(`SELECT data FROM records WHERE id = ? AND campaign_id = ? AND kind = 'session'`, sessionId, campaignId);
  if (!row) fail(404, 'Session not found.');
  const s = parseJson<Record<string, any>>(row!.data, {});
  const fields: [string, unknown][] = [
    ['Session', [s.number && `#${s.number}`, s.title].filter(Boolean).join(' ')], ['Date', s.date], ['Where it ended', s.location],
    ['What happened', s.summary], ['Key events and decisions', s.keyEvents], ['NPCs met', s.npcsMet], ['Loot', s.loot],
    ['Cliffhanger', s.cliffhanger], ['Read-aloud recap', s.recap],
  ];
  return { data: s, text: fields.filter(([, v]) => v && String(v).trim()).map(([k, v]) => `${k}: ${String(v).trim()}`).join('\n') };
}

/** Short descriptions of NPCs and places mentioned in the notes, so the AI describes them consistently. */
async function castNotes(campaignId: string, text: string) {
  const rows = await all(`SELECT kind, data FROM records WHERE campaign_id = ? AND kind IN ('npc', 'location')`, campaignId);
  const lower = text.toLowerCase();
  const lines: string[] = [];
  for (const r of rows) {
    const d = parseJson<Record<string, any>>(r.data, {});
    const name = String(d.name ?? '').trim();
    if (!name || !lower.includes(name.toLowerCase())) continue;
    // Player-safe fields only (no DM secrets).
    const bits = r.kind === 'npc' ? [d.role, d.voice, d.known] : [d.type, d.region, d.happened];
    lines.push(`- ${name}: ${bits.filter(Boolean).map(String).join('. ').slice(0, 400)}`);
    if (lines.length >= 25) break;
  }
  return lines.join('\n');
}

story.post(
  '/campaigns/:id/chapters/write',
  h(async (req) => {
    const m = await requireDm(req);
    limit(m.user_id);
    const sessionId = str(req.body?.sessionId, 40);
    const chapterId = str(req.body?.chapterId, 40);
    const extra = str(req.body?.instructions, 1500);
    const length = LENGTHS[String(req.body?.length)] ?? LENGTHS.medium;
    let existing: any = null;
    if (chapterId) {
      existing = await one('SELECT * FROM chapters WHERE id = ? AND campaign_id = ?', chapterId, m.campaign_id);
      if (!existing) fail(404, 'Chapter not found.');
    } else {
      await checkCount(m.campaign_id);
    }
    const sid = sessionId || existing?.session_id;
    if (!sid) fail(400, 'Pick the session this chapter is about.');
    const notes = await sessionNotes(m.campaign_id, sid);
    if (notes.text.replace(/\s/g, '').length < 30) fail(400, 'That session has hardly any notes yet. Fill in "What happened" in the session log first.');

    const camp = await one('SELECT details FROM campaigns WHERE id = ?', m.campaign_id);
    const details = parseJson<CampaignDetails>(camp.details, {});
    const diary = await sharedDiary(m.campaign_id, sid);
    const rec = await one(`SELECT transcript FROM recordings WHERE campaign_id = ? AND session_id = ? AND transcript <> '' ORDER BY created_at DESC LIMIT 1`, m.campaign_id, sid);
    const previous = await one(`SELECT title, body FROM chapters WHERE campaign_id = ? ${existing ? 'AND position < ?' : ''} ORDER BY position DESC LIMIT 1`,
      ...(existing ? [m.campaign_id, existing.position] : [m.campaign_id]));
    const cast = await castNotes(m.campaign_id, `${notes.text}\n${diary.map((d) => d.body).join('\n')}`);

    const prompt = [
      await campaignContext(m.campaign_id),
      `<writing_style>\n${details.storyStyle || DEFAULT_STYLE}\n</writing_style>`,
      `<session_notes>\n${notes.text}\n</session_notes>`,
      cast && `<people_and_places>\n${cast}\n</people_and_places>`,
      diary.length && `<player_diaries>\n${diary.map((d) => `${d.characterName || d.userName} wrote${d.title ? ` ("${d.title}")` : ''}:\n${d.body.slice(0, 4000)}`).join('\n\n')}\n</player_diaries>`,
      rec?.transcript && `<table_transcript>\nA rough automatic transcript of what was said at the table (may contain mistakes and out-of-game chatter; use it only for flavour and dialogue that fits the notes):\n${String(rec.transcript).slice(-20_000)}\n</table_transcript>`,
      previous?.body && `<previous_chapter title="${String(previous.title).replace(/"/g, '')}">\n…${String(previous.body).slice(-2500)}\n</previous_chapter>\nPick up naturally from where the previous chapter left off.`,
      existing?.body && `<current_draft>\n${String(existing.body).slice(0, 12_000)}\n</current_draft>\nRewrite this chapter, keeping what works.`,
      extra && `<dm_wishes>\n${extra}\n</dm_wishes>`,
      `Write this session as a chapter of ${length}.`,
    ].filter(Boolean).join('\n\n');

    const text = await write(SYSTEM, prompt, { schema: CHAPTER_SCHEMA as unknown as Record<string, unknown>, maxTokens: 9000 });
    const out = parseAnswer<{ title: string; body: string }>(text);
    const title = str(out.title, 160).replace(/^chapter\s+\w+\s*[:.\-–—]\s*/i, '') || notes.data.title || 'Untitled chapter';
    const body = String(out.body ?? '').slice(0, MAX_BODY).trim();
    if (body.length < 200) fail(502, 'The AI wrote too little. Try again.');

    let id = existing?.id;
    if (existing) {
      await run('UPDATE chapters SET title = ?, body = ?, session_id = ?, updated_at = ? WHERE id = ?', title, body, sid, now(), id);
    } else {
      id = newId();
      // Keep chapters in session order where we can.
      const num = Number(notes.data.number) || 0;
      const later = num ? await all(`SELECT c.id, c.position, r.data FROM chapters c LEFT JOIN records r ON r.id = c.session_id WHERE c.campaign_id = ? ORDER BY c.position`, m.campaign_id) : [];
      const after = later.find((c) => (Number(parseJson<any>(c.data, {}).number) || 0) > num);
      const position = after ? Number(after.position) : await nextPosition(m.campaign_id);
      await tx(async () => {
        if (after) await run('UPDATE chapters SET position = position + 1 WHERE campaign_id = ? AND position >= ?', m.campaign_id, position);
        await run('INSERT INTO chapters (id, campaign_id, session_id, position, title, body, published) VALUES (?, ?, ?, ?, ?, ?, false)', id, m.campaign_id, sid, position, title, body);
      });
    }
    changed(m.campaign_id);
    return toChapter(await one('SELECT * FROM chapters WHERE id = ?', id));
  }),
);

// ---------- downloads ----------

async function buildBook(campaignId: string, includeDrafts: boolean): Promise<Book> {
  const c = await one(`SELECT c.name, c.details, u.display_name FROM campaigns c JOIN users u ON u.id = c.dm_id WHERE c.id = ?`, campaignId);
  const d = parseJson<CampaignDetails>(c.details, {});
  const chapters = await chaptersFor(campaignId, includeDrafts);
  if (!chapters.length) fail(400, includeDrafts ? 'Write a chapter first.' : 'No chapters have been published yet.');
  const players = await all(`SELECT u.display_name FROM members m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? AND m.role = 'player' ORDER BY m.joined_at`, campaignId);
  let cover: Book['cover'] = null;
  if (d.storyCover) {
    const img = await one(`SELECT i.mime, i.bytes FROM art a JOIN images i ON i.id = a.image_id WHERE a.id = ? AND a.campaign_id = ?`, d.storyCover, campaignId);
    if (img && /^image\/(jpeg|png|gif|webp)$/.test(img.mime)) cover = { bytes: Buffer.from(img.bytes), mime: img.mime };
  }
  return {
    title: d.storyTitle || `The Tale of ${c.name}`,
    subtitle: d.storyTitle ? c.name : undefined,
    author: [c.display_name, ...players.map((p) => p.display_name)].filter(Boolean).join(', '),
    chapters: chapters.map((ch) => ({ title: ch.title, body: ch.body })),
    cover,
  };
}

for (const [ext, make, mime] of [
  ['epub', epub, 'application/epub+zip'],
  ['docx', docx, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
] as const) {
  story.get(
    `/campaigns/:id/storybook.${ext}`,
    h(async (req, res) => {
      const m = await requireMember(req);
      const book = await buildBook(m.campaign_id, m.role === 'dm' && req.query.drafts === '1');
      const bytes = make(book);
      const name = fileName(book.title, ext);
      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
      res.setHeader('Cache-Control', 'no-store');
      res.end(bytes);
    }),
  );
}
