import { Router } from 'express';
import { all, newId, one, parseJson, run } from './db';
import { emitTo, rooms } from './realtime';
import { fail, h, requireDm, requireMember, str } from './http';
import { write, parseAnswer, writerEnabled } from './llm';
import { campaignContext, limit } from './aiApi';
import { pushTo } from './push';
import type { Wrapped, WrappedCard } from '../shared/types';

/**
 * Campaign "Wrapped": an end-of-season recap shown as a swipeable story. The numbers
 * (nat 20s, unluckiest roller, gold, favourite NPC…) come straight from the campaign;
 * the AI, when switched on, adds awards and the funniest lines from transcripts and chat.
 */
export const wrapped = Router();

const KEEP = 10;

interface Roller { userId: string; name: string; rolls: number; d20: number; sum: number; crits: number; fumbles: number }

/** The kept d20 of a single-d20 roll, if there is one. */
function naturalD20(roll: any): number | null {
  const d20s = (Array.isArray(roll?.terms) ? roll.terms : []).filter((t: any) => t?.kind === 'dice' && t.sides === 20);
  if (d20s.length !== 1) return null;
  const t = d20s[0];
  const i = Array.isArray(t.kept) ? t.kept.indexOf(true) : -1;
  if (i < 0 || (t.kept as boolean[]).filter(Boolean).length !== 1) return null;
  const v = Number(t.rolls?.[i]);
  return v >= 1 && v <= 20 ? v : null;
}

export async function wrappedStats(campaignId: string, since: string | null) {
  const members = await all(
    `SELECT m.user_id, m.role, u.display_name, ch.data FROM members m JOIN users u ON u.id = m.user_id LEFT JOIN characters ch ON ch.id = m.character_id WHERE m.campaign_id = ?`, campaignId);
  const nameOf = new Map<string, string>(members.map((x) => [x.user_id, x.role === 'dm' ? 'The DM' : String(parseJson<any>(x.data, {}).name || x.display_name)]));
  const players = new Set(members.filter((x) => x.role === 'player').map((x) => x.user_id));
  const after = since ? 'AND created_at >= ?' : '';
  const args = (...a: unknown[]) => (since ? [...a, since] : a);

  const rolls = await all(`SELECT user_id, data FROM feed WHERE campaign_id = ? AND type = 'roll' ${after}`, ...args(campaignId));
  const by = new Map<string, Roller>();
  for (const r of rolls) {
    const d = parseJson<any>(r.data, {});
    const key = r.user_id;
    const p = by.get(key) ?? { userId: key, name: nameOf.get(key) ?? 'Someone', rolls: 0, d20: 0, sum: 0, crits: 0, fumbles: 0 };
    p.rolls++;
    const nat = naturalD20(d.roll);
    if (nat != null) { p.d20++; p.sum += nat; }
    if (d.roll?.natural === 'crit') p.crits++;
    if (d.roll?.natural === 'fumble') p.fumbles++;
    by.set(key, p);
  }
  const rollers = [...by.values()];
  const party = rollers.filter((r) => players.has(r.userId));
  const avg = (r: Roller) => (r.d20 ? r.sum / r.d20 : 0);
  const enough = party.filter((r) => r.d20 >= 10);
  const luckiest = [...party].sort((a, b) => b.crits - a.crits || avg(b) - avg(a))[0];
  const unluckiest = (enough.length ? [...enough].sort((a, b) => avg(a) - avg(b)) : [...party].sort((a, b) => b.fumbles - a.fumbles))[0];
  const dm = rollers.find((r) => !players.has(r.userId));

  const records = await all(`SELECT kind, data, created_at FROM records WHERE campaign_id = ? ${after}`, ...args(campaignId));
  const of = (k: string) => records.filter((r) => r.kind === k).map((r) => parseJson<Record<string, any>>(r.data, {}));
  const sessions = of('session');
  const loot = of('loot');
  const gold = Math.round(loot.reduce((s, l) => s + (Number(l.value) || 0), 0));
  const xp = sessions.reduce((s, x) => s + (Number(x.xp) || 0), 0);
  const quests = of('quest');
  const questsDone = quests.filter((q) => q.status === 'Completed').length;
  const npcs = (await all(`SELECT data FROM records WHERE campaign_id = ? AND kind = 'npc'`, campaignId)).map((r) => parseJson<Record<string, any>>(r.data, {}));
  const newNpcs = of('npc').length;

  // Favourite NPC: the one mentioned most in session notes, chat and scenes.
  const chat = await all(`SELECT f.user_id, f.data FROM feed f WHERE f.campaign_id = ? AND f.type IN ('chat', 'voice') AND f.visibility = 'all' ${since ? 'AND f.created_at >= ?' : ''} ORDER BY f.id DESC LIMIT 3000`, ...args(campaignId));
  const scenePosts = await all(`SELECT p.speaker, p.body FROM scene_posts p JOIN scenes s ON s.id = p.scene_id WHERE s.campaign_id = ? AND s.participants = '"all"' ${since ? 'AND p.created_at >= ?' : ''}`, ...args(campaignId));
  const haystack = [
    ...sessions.map((s) => [s.summary, s.keyEvents, s.npcsMet, s.cliffhanger].filter(Boolean).join(' ')),
    ...chat.map((c) => `${parseJson<any>(c.data, {}).characterName ?? ''} ${parseJson<any>(c.data, {}).text ?? ''}`),
    ...scenePosts.map((p) => `${p.speaker} ${p.body}`),
  ].join('\n').toLowerCase();
  const count = (name: string) => {
    if (name.length < 3) return 0;
    const esc = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return (haystack.match(new RegExp(`\\b${esc}\\b`, 'g')) ?? []).length;
  };
  const npcCounts = npcs.filter((n) => n.name && n.revealed !== false).map((n) => ({ name: String(n.name), role: String(n.role ?? ''), n: count(String(n.name)) })).sort((a, b) => b.n - a.n);
  const favouriteNpc = npcCounts[0]?.n ? npcCounts[0] : null;

  const talk = new Map<string, number>();
  for (const c of chat) talk.set(c.user_id, (talk.get(c.user_id) ?? 0) + 1);
  const chattiest = [...talk.entries()].filter(([u]) => players.has(u)).sort((a, b) => b[1] - a[1])[0];

  const words = (t: unknown) => String(t ?? '').split(/\s+/).filter(Boolean).length;
  const chapters = await all(`SELECT body FROM chapters WHERE campaign_id = ? ${after}`, ...args(campaignId));
  const diaries = await all(`SELECT body FROM journal WHERE campaign_id = ? AND kind = 'diary' AND shared = true ${after}`, ...args(campaignId));
  const rec = await one(`SELECT COALESCE(SUM(seconds), 0)::int AS s FROM recordings WHERE campaign_id = ? ${after}`, ...args(campaignId));
  const art = await all(`SELECT image_id, kind FROM art WHERE campaign_id = ? AND kind <> 'handout' ${after} ORDER BY created_at`, ...args(campaignId));

  return {
    sessions: sessions.length, xp, gold, questsDone, quests: quests.length, newNpcs,
    rolls: rollers.reduce((s, r) => s + r.rolls, 0),
    crits: party.reduce((s, r) => s + r.crits, 0), fumbles: party.reduce((s, r) => s + r.fumbles, 0),
    luckiest: luckiest?.crits ? { name: luckiest.name, crits: luckiest.crits } : null,
    unluckiest: unluckiest && (unluckiest.d20 >= 10 || unluckiest.fumbles) ? { name: unluckiest.name, avg: Math.round(avg(unluckiest) * 10) / 10, fumbles: unluckiest.fumbles, d20: unluckiest.d20 } : null,
    dmCrits: dm?.crits ?? 0,
    favouriteNpc,
    chattiest: chattiest ? { name: nameOf.get(chattiest[0]) ?? 'Someone', messages: chattiest[1] } : null,
    storyWords: chapters.reduce((s, c) => s + words(c.body), 0), diaryWords: diaries.reduce((s, d) => s + words(d.body), 0),
    hoursRecorded: Math.round((Number(rec?.s) || 0) / 360) / 10,
    pictures: art.length,
    images: art.filter((a) => a.kind === 'scene' || a.kind === 'npc' || a.kind === 'portrait').map((a) => a.image_id as string),
    party: party.map((r) => ({ name: r.name, rolls: r.rolls, crits: r.crits, fumbles: r.fumbles, avg: Math.round(avg(r) * 10) / 10 })),
    chatLines: chat.slice(0, 400).reverse().map((c) => { const d = parseJson<any>(c.data, {}); return `${d.characterName || nameOf.get(c.user_id) || '?'}: ${String(d.text ?? '').slice(0, 200)}`; }),
  };
}

const AWARDS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'intro', 'awards', 'quotes', 'outro'],
  properties: {
    title: { type: 'string', description: 'A fun title for this season, like a TV season name' },
    intro: { type: 'string', description: 'One or two warm sentences opening the recap' },
    awards: {
      type: 'array', minItems: 2, maxItems: 4,
      items: {
        type: 'object', additionalProperties: false, required: ['award', 'who', 'why'],
        properties: {
          award: { type: 'string', description: 'A playful superlative, e.g. "Most likely to befriend the villain"' },
          who: { type: 'string', description: 'The character it goes to (exact name)' },
          why: { type: 'string', description: 'One sentence, referencing something that actually happened' },
        },
      },
    },
    quotes: {
      type: 'array', minItems: 0, maxItems: 3,
      items: {
        type: 'object', additionalProperties: false, required: ['who', 'line', 'context'],
        properties: {
          who: { type: 'string' },
          line: { type: 'string', description: 'A real line from the transcripts or chat, lightly cleaned up' },
          context: { type: 'string', description: 'A few words of context' },
        },
      },
    },
    outro: { type: 'string', description: 'One or two sentences to end on, teasing what comes next' },
  },
} as const;

const SYSTEM = `You write a playful end-of-season "Wrapped" recap for a group of friends' Dungeons & Dragons campaign, the kind of thing they'll screenshot and share.
Be warm and funny, never mean. Only use things that really happened in the notes, chat and transcripts you are given; never invent events.
Funny quotes must be real lines from the material, at most lightly trimmed. If nothing is funny, return fewer quotes.
Keep everything short: these are cards on a phone screen.`;

const n = (v: number) => v.toLocaleString('en-GB');

wrapped.post(
  '/campaigns/:id/wrapped',
  h(async (req) => {
    const m = await requireDm(req);
    const since = /^\d{4}-\d{2}-\d{2}/.test(String(req.body?.since ?? '')) ? String(req.body.since).slice(0, 10) : null;
    const s = await wrappedStats(m.campaign_id, since);
    if (!s.sessions && !s.rolls) fail(400, 'There is nothing to recap yet. Play a session or two first!');
    const img = (i: number) => (s.images.length ? s.images[(i * 7) % s.images.length] : null);
    const cards: WrappedCard[] = [];
    let title = str(req.body?.title, 120);

    let ai: any = null;
    if (writerEnabled() && req.body?.ai !== false) {
      const sessions = (await all(`SELECT data FROM records WHERE campaign_id = ? AND kind = 'session' ${since ? 'AND created_at >= ?' : ''}`, ...(since ? [m.campaign_id, since] : [m.campaign_id])))
        .map((r) => parseJson<Record<string, any>>(r.data, {})).sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
      const transcripts = await all(`SELECT transcript FROM recordings WHERE campaign_id = ? AND transcript <> '' ${since ? 'AND created_at >= ?' : ''} ORDER BY created_at DESC LIMIT 6`, ...(since ? [m.campaign_id, since] : [m.campaign_id]));
      const prompt = [
        await campaignContext(m.campaign_id),
        `<stats>\n${JSON.stringify({ ...s, images: undefined, chatLines: undefined })}\n</stats>`,
        sessions.length && `<sessions>\n${sessions.map((x) => `Session ${x.number ?? '?'}${x.title ? ` "${x.title}"` : ''}: ${String(x.summary ?? '').slice(0, 700)}`).join('\n')}\n</sessions>`,
        s.chatLines.length && `<table_chat>\n${s.chatLines.join('\n').slice(-12_000)}\n</table_chat>`,
        transcripts.length && `<transcripts>\n${transcripts.map((t) => String(t.transcript).slice(0, 8000)).join('\n---\n')}\n</transcripts>`,
        'Write the Wrapped recap.',
      ].filter(Boolean).join('\n\n');
      try {
        limit(m.user_id);
        ai = parseAnswer<any>(await write(SYSTEM, prompt, { schema: AWARDS_SCHEMA as unknown as Record<string, unknown>, maxTokens: 2500 }));
      } catch (e) {
        console.warn('Wrapped: AI part skipped:', (e as Error)?.message);
      }
    }
    title ||= str(ai?.title, 120) || 'Our season';

    cards.push({ kind: 'intro', title, body: str(ai?.intro, 400) || `${s.sessions} ${s.sessions === 1 ? 'session' : 'sessions'}. One unforgettable party. Let's look back.`, imageId: img(0) });
    if (s.sessions) cards.push({ kind: 'stat', title: 'Game nights', big: n(s.sessions), body: [s.hoursRecorded >= 1 && `${s.hoursRecorded} hours recorded`, s.xp && `${n(s.xp)} XP earned`].filter(Boolean).join(' · ') || 'and every one of them a story.', imageId: img(1) });
    if (s.rolls) cards.push({ kind: 'stat', title: 'Dice rolled', big: n(s.rolls), body: s.crits + s.fumbles ? `including ${n(s.crits)} natural ${s.crits === 1 ? '20' : '20s'} and ${n(s.fumbles)} natural ${s.fumbles === 1 ? '1' : '1s'} from the party.` : 'Every one of them thrown with hope.' });
    if (s.luckiest) cards.push({ kind: 'award', title: 'Most natural 20s', big: String(s.luckiest.crits), who: s.luckiest.name, body: 'The dice gods have a favourite.', imageId: img(2) });
    if (s.unluckiest) cards.push({ kind: 'award', title: 'Unluckiest roller', who: s.unluckiest.name, big: s.unluckiest.d20 >= 10 ? `${s.unluckiest.avg}` : `${s.unluckiest.fumbles}×1`, body: s.unluckiest.d20 >= 10 ? `average d20 roll (the dice owe you ${(10.5 - s.unluckiest.avg).toFixed(1)} per roll)` : 'natural 1s. Pure heartbreak.' });
    if (s.dmCrits) cards.push({ kind: 'stat', title: 'The DM rolled', big: `${s.dmCrits}`, body: 'natural 20s against you. Sorry, not sorry.' });
    if (s.favouriteNpc) cards.push({ kind: 'npc', title: 'Favourite NPC', who: s.favouriteNpc.name, big: `${s.favouriteNpc.n}`, body: `mentions${s.favouriteNpc.role ? `. ${s.favouriteNpc.role}` : ''}. Everyone’s talking about them.`, imageId: img(3) });
    if (s.gold) cards.push({ kind: 'stat', title: 'Treasure found', big: `${n(s.gold)} gp`, body: s.questsDone ? `and ${s.questsDone} ${s.questsDone === 1 ? 'quest' : 'quests'} completed.` : 'Spend it wisely. (You won’t.)' });
    else if (s.questsDone) cards.push({ kind: 'stat', title: 'Quests completed', big: `${s.questsDone}`, body: `out of ${s.quests} taken on.` });
    if (s.newNpcs) cards.push({ kind: 'stat', title: 'New faces', big: `${s.newNpcs}`, body: 'people met along the way.', imageId: img(4) });
    if (s.chattiest) cards.push({ kind: 'award', title: 'Chattiest at the table', who: s.chattiest.name, big: n(s.chattiest.messages), body: 'messages in the table chat.' });
    if (s.storyWords + s.diaryWords > 0) cards.push({ kind: 'stat', title: 'Words written', big: n(s.storyWords + s.diaryWords), body: [s.storyWords && `${n(s.storyWords)} in the Storybook`, s.diaryWords && `${n(s.diaryWords)} in diaries`].filter(Boolean).join(' · ') });
    if (s.pictures) cards.push({ kind: 'stat', title: 'Pictures painted', big: `${s.pictures}`, body: 'for the art gallery.', imageId: img(5) });
    for (const a of (Array.isArray(ai?.awards) ? ai.awards : []).slice(0, 4)) {
      if (a?.award && a?.who) cards.push({ kind: 'award', title: str(a.award, 120), who: str(a.who, 80), body: str(a.why, 300) });
    }
    for (const q of (Array.isArray(ai?.quotes) ? ai.quotes : []).slice(0, 3)) {
      if (q?.line) cards.push({ kind: 'quote', title: 'Overheard at the table', who: str(q.who, 80), big: str(q.line, 300), body: str(q.context, 200) });
    }
    cards.push({ kind: 'outro', title: 'To be continued…', body: str(ai?.outro, 400) || 'Same time next season?', imageId: img(6) });

    const id = newId();
    await run('INSERT INTO wrapped (id, campaign_id, title, data) VALUES (?, ?, ?, ?)', id, m.campaign_id, title, JSON.stringify({ cards }));
    await run(`DELETE FROM wrapped WHERE campaign_id = ? AND id NOT IN (SELECT id FROM wrapped WHERE campaign_id = ? ORDER BY created_at DESC LIMIT ${KEEP})`, m.campaign_id, m.campaign_id);
    emitTo(rooms.all(m.campaign_id), 'wrapped:changed', { campaignId: m.campaign_id });
    const players = await all(`SELECT user_id FROM members WHERE campaign_id = ? AND role = 'player'`, m.campaign_id);
    void pushTo(players.map((p) => p.user_id), { title: `🎁 ${title}`, body: 'Your campaign Wrapped is ready. Tap to watch it.', url: `/c/${m.campaign_id}/wrapped`, tag: `wrapped-${m.campaign_id}` });
    return toWrapped(await one('SELECT * FROM wrapped WHERE id = ?', id));
  }),
);

const toWrapped = (r: any): Wrapped => ({ id: r.id, title: r.title, cards: parseJson<{ cards: WrappedCard[] }>(r.data, { cards: [] }).cards, createdAt: r.created_at });

wrapped.get(
  '/campaigns/:id/wrapped',
  h(async (req) => {
    const m = await requireMember(req);
    return (await all('SELECT * FROM wrapped WHERE campaign_id = ? ORDER BY created_at DESC', m.campaign_id)).map(toWrapped);
  }),
);

wrapped.delete(
  '/campaigns/:id/wrapped/:wid',
  h(async (req) => {
    const m = await requireDm(req);
    await run('DELETE FROM wrapped WHERE id = ? AND campaign_id = ?', String(req.params.wid), m.campaign_id);
    emitTo(rooms.all(m.campaign_id), 'wrapped:changed', { campaignId: m.campaign_id });
    return { ok: true };
  }),
);
