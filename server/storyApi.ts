import { Router } from 'express';
import { all, newId, now, one, parseJson, run, tx } from './db';
import { emitTo, rooms } from './realtime';
import { fail, h, requireDm, requireMember, str } from './http';
import { write, parseAnswer } from './llm';
import { campaignContext, limit } from './aiApi';
import { sharedDiary } from './journalApi';
import { sceneNotes, scenesAfter } from './sceneApi';
import { createHash } from 'node:crypto';
import { docx, epub, fileName, type Book } from './books';
import { TRIMS, coverSize, isTrim, printCover, printInterior, type Paper, type PrintOptions, type Trim } from './printBook';
import { rateLimit } from './auth';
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
    const sceneId = str(req.body?.sceneId, 40);
    const scene = sceneId ? await sceneNotes(m.campaign_id, sceneId) : null;
    if (scene && scene.posts < 2) fail(400, 'That scene needs a few more lines before it can become a chapter.');
    const sid = scene ? scene.sessionId : sessionId || existing?.session_id;
    if (!sid && !scene) fail(400, 'Pick the session this chapter is about.');
    const notes = scene
      ? { data: { ...(sid ? (await sessionNotes(m.campaign_id, sid)).data : {}), title: scene.title, half: true } as Record<string, any>, text: scene.text }
      : await sessionNotes(m.campaign_id, sid!);
    if (notes.text.replace(/\s/g, '').length < 30) fail(400, 'That session has hardly any notes yet. Fill in "What happened" in the session log first.');
    const between = !scene && sid ? await scenesAfter(m.campaign_id, sid) : [];

    const camp = await one('SELECT details FROM campaigns WHERE id = ?', m.campaign_id);
    const details = parseJson<CampaignDetails>(camp.details, {});
    const diary = scene || !sid ? [] : await sharedDiary(m.campaign_id, sid);
    const rec = scene || !sid ? null : await one(`SELECT transcript FROM recordings WHERE campaign_id = ? AND session_id = ? AND transcript <> '' ORDER BY created_at DESC LIMIT 1`, m.campaign_id, sid);
    const previous = await one(`SELECT title, body FROM chapters WHERE campaign_id = ? ${existing ? 'AND position < ?' : ''} ORDER BY position DESC LIMIT 1`,
      ...(existing ? [m.campaign_id, existing.position] : [m.campaign_id]));
    const cast = await castNotes(m.campaign_id, `${notes.text}\n${diary.map((d) => d.body).join('\n')}`);

    const prompt = [
      await campaignContext(m.campaign_id),
      `<writing_style>\n${details.storyStyle || DEFAULT_STYLE}\n</writing_style>`,
      scene
        ? `<between_sessions_scene>\nThis happened between game nights, played out in writing. Each line is who spoke or wrote, then what they said or did.\n${notes.text.slice(0, 20_000)}\n</between_sessions_scene>`
        : `<session_notes>\n${notes.text}\n</session_notes>`,
      between.length && `<after_the_session>\nThese scenes happened after this session, before the next one. Weave them in briefly near the end of the chapter, as quieter moments:\n${between.map((b) => b.text).join('\n\n')}\n</after_the_session>`,
      cast && `<people_and_places>\n${cast}\n</people_and_places>`,
      diary.length && `<player_diaries>\n${diary.map((d) => `${d.characterName || d.userName} wrote${d.title ? ` ("${d.title}")` : ''}:\n${d.body.slice(0, 4000)}`).join('\n\n')}\n</player_diaries>`,
      rec?.transcript && `<table_transcript>\nA rough automatic transcript of what was said at the table (may contain mistakes and out-of-game chatter; use it only for flavour and dialogue that fits the notes):\n${String(rec.transcript).slice(-20_000)}\n</table_transcript>`,
      previous?.body && `<previous_chapter title="${String(previous.title).replace(/"/g, '')}">\n…${String(previous.body).slice(-2500)}\n</previous_chapter>\nPick up naturally from where the previous chapter left off.`,
      existing?.body && `<current_draft>\n${String(existing.body).slice(0, 12_000)}\n</current_draft>\nRewrite this chapter, keeping what works.`,
      extra && `<dm_wishes>\n${extra}\n</dm_wishes>`,
      scene ? `Write this scene as a short interlude chapter of ${length === LENGTHS.long ? LENGTHS.medium : LENGTHS.short}, keeping the best lines of dialogue.` : `Write this session as a chapter of ${length}.`,
    ].filter(Boolean).join('\n\n');

    const text = await write(SYSTEM, prompt, { schema: CHAPTER_SCHEMA as unknown as Record<string, unknown>, maxTokens: 9000 });
    const out = parseAnswer<{ title: string; body: string }>(text);
    const title = str(out.title, 160).replace(/^chapter\s+\w+\s*[:.\-–—]\s*/i, '') || notes.data.title || 'Untitled chapter';
    const body = String(out.body ?? '').slice(0, MAX_BODY).trim();
    if (body.length < 200) fail(502, 'The AI wrote too little. Try again.');

    let id = existing?.id;
    if (existing) {
      await run('UPDATE chapters SET title = ?, body = ?, session_id = ?, updated_at = ? WHERE id = ?', title, body, sid ?? null, now(), id);
    } else {
      id = newId();
      // Keep chapters in session order where we can.
      const num = (Number(notes.data.number) || 0) + (notes.data.half ? 0.5 : 0);
      const later = num ? await all(`SELECT c.id, c.position, r.data FROM chapters c LEFT JOIN records r ON r.id = c.session_id WHERE c.campaign_id = ? ORDER BY c.position`, m.campaign_id) : [];
      const after = later.find((c) => (Number(parseJson<any>(c.data, {}).number) || 0) > num);
      const position = after ? Number(after.position) : await nextPosition(m.campaign_id);
      await tx(async () => {
        if (after) await run('UPDATE chapters SET position = position + 1 WHERE campaign_id = ? AND position >= ?', m.campaign_id, position);
        await run('INSERT INTO chapters (id, campaign_id, session_id, position, title, body, published) VALUES (?, ?, ?, ?, ?, ?, false)', id, m.campaign_id, sid ?? null, position, title, body);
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

// ---------- printed book (print-on-demand paperback) ----------

interface PrintJob { book: Book; opts: PrintOptions; details: CampaignDetails }

async function printJob(req: any): Promise<PrintJob> {
  const m = await requireMember(req);
  const includeDrafts = m.role === 'dm' && req.query.drafts === '1';
  const book = await buildBook(m.campaign_id, includeDrafts);
  const c = await one('SELECT details FROM campaigns WHERE id = ?', m.campaign_id);
  const details = parseJson<CampaignDetails>(c.details, {});
  const people = await all(
    `SELECT u.display_name, m.role, (ch.data::json)->>'name' AS character FROM members m JOIN users u ON u.id = m.user_id
       LEFT JOIN characters ch ON ch.id = m.character_id WHERE m.campaign_id = ? ORDER BY m.role, m.joined_at`, m.campaign_id,
  );
  const trim: Trim = isTrim(req.query.trim) ? req.query.trim : isTrim(details.printTrim) ? details.printTrim : '6x9';
  const paper: Paper = req.query.paper === 'white' || req.query.paper === 'cream' ? req.query.paper : details.printPaper === 'white' ? 'white' : 'cream';
  return {
    book,
    details,
    opts: {
      trim,
      paper,
      blurb: details.storyBlurb,
      people: people.map((p) => (p.role === 'dm' ? `${p.display_name} (storyteller)` : p.character ? `${p.character} (${p.display_name})` : p.display_name)),
    },
  };
}

// Laying out a long book takes a few seconds, so remember the last few results.
const printCache = new Map<string, { at: number; bytes: Uint8Array; pages: number }>();
async function interiorFor(job: PrintJob) {
  const key = createHash('sha1').update(JSON.stringify({ t: job.book.title, s: job.book.subtitle, a: job.book.author, c: job.book.chapters, trim: job.opts.trim })).digest('hex');
  const hit = printCache.get(key);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit;
  const out = { at: Date.now(), ...(await printInterior(job.book, job.opts)) };
  printCache.set(key, out);
  while (printCache.size > 6) printCache.delete(printCache.keys().next().value!);
  return out;
}

function sendPdf(res: any, bytes: Uint8Array, name: string) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(Buffer.from(bytes));
}

const printLimit = (userId: string) => {
  if (!rateLimit(`print:${userId}`, 30, 60 * 60_000)) fail(429, 'That is a lot of printing! Try again in a little while.');
};

/** Page count, spine and cover size, and anything worth knowing before ordering. */
story.get(
  '/campaigns/:id/storybook-print',
  h(async (req) => {
    const job = await printJob(req);
    printLimit(req.user!.id);
    const { pages } = await interiorFor(job);
    const size = coverSize(job.opts.trim, job.opts.paper, pages);
    const notes: string[] = [];
    const words = job.book.chapters.reduce((n, c) => n + (c.body.trim() ? c.body.trim().split(/\s+/).length : 0), 0);
    if (words < 6000) notes.push('Printers need at least 24 pages, so short books get a few blank pages at the end.');
    if (!job.book.cover) notes.push('No cover picture is chosen, so the front cover is plain. Pick one in Book settings.');
    else if (!/^image\/(jpeg|png)$/.test(job.book.cover.mime)) notes.push('The cover picture is in a format the printer file can’t use, so the front cover is plain. Pick a different picture.');
    else notes.push('Gallery pictures are a little under print sharpness (about 170 dots per inch at this size). They print fine, just slightly soft; Amazon may mention it when you upload.');
    if (!job.opts.blurb) notes.push('The back cover has no blurb yet. Add one in Book settings (the AI can write it).');
    if (!size.spineText) notes.push('Books under 80 pages are too thin for writing on the spine, so the spine is plain.');
    if (pages > 700) notes.push('Very long books can be too thick for some printers (Amazon allows up to about 800 pages).');
    return {
      pages, words, trim: job.opts.trim, trimLabel: TRIMS[job.opts.trim].label, paper: job.opts.paper,
      cover: { width: Math.round(size.widthIn * 1000) / 1000, height: size.heightIn, spine: Math.round(size.spineIn * 1000) / 1000 },
      notes,
    };
  }),
);

story.get(
  '/campaigns/:id/storybook-interior.pdf',
  h(async (req, res) => {
    const job = await printJob(req);
    printLimit(req.user!.id);
    const { bytes } = await interiorFor(job);
    sendPdf(res, bytes, fileName(`${job.book.title} - inside pages ${job.opts.trim}`, 'pdf'));
  }),
);

story.get(
  '/campaigns/:id/storybook-cover.pdf',
  h(async (req, res) => {
    const job = await printJob(req);
    printLimit(req.user!.id);
    const { pages } = await interiorFor(job);
    sendPdf(res, await printCover(job.book, job.opts, pages), fileName(`${job.book.title} - cover ${job.opts.trim} ${job.opts.paper} ${pages}pp`, 'pdf'));
  }),
);

const BLURB_SYSTEM = `You write the back-cover blurb for a novel that a group of friends made from their Dungeons & Dragons campaign. Write 80 to 140 words: an enticing hook in the present tense that introduces the heroes and the trouble they face, without spoiling the ending. Warm and witty, like a cosy fantasy novel. Plain text, one to three short paragraphs, no headings, no quotes around it.`;

story.post(
  '/campaigns/:id/storybook/blurb',
  h(async (req) => {
    const m = await requireDm(req);
    limit(m.user_id);
    const chapters = await chaptersFor(m.campaign_id, true);
    if (!chapters.length) fail(400, 'Write a chapter first.');
    // The start of the story plus a little of each chapter gives the AI the shape of the book.
    const excerpt = chapters.map((c, i) => `Chapter ${i + 1}: ${c.title}\n${c.body.slice(0, i === 0 ? 3000 : 700)}`).join('\n\n').slice(0, 24_000);
    const prompt = `${await campaignContext(m.campaign_id)}\n\n<book>\n${excerpt}\n</book>\n\nWrite the back-cover blurb.`;
    const blurb = (await write(BLURB_SYSTEM, prompt, { maxTokens: 800 })).trim().replace(/^["“]|["”]$/g, '').slice(0, 1500);
    return { blurb };
  }),
);
