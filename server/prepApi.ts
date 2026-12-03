import { Router } from 'express';
import { readFile } from 'node:fs/promises';
import { all, newId, now, one, parseJson, run } from './db';
import { emitTo, rooms } from './realtime';
import { fail, h, requireDm, str } from './http';
import { rateLimit } from './auth';
import { write, parseAnswer } from './llm';
import { campaignContext, limit } from './aiApi';
import { normalizeCharacter } from '../shared/character';
import { VOICES, VOICE_IDS } from '../shared/voices';
import { difficultyOf, partyBudget, type Difficulty } from '../shared/encounters';
import type { SessionPrep, SrdMonster } from '../shared/types';

/**
 * "Prep my next session": the AI reads where the story stands (last sessions, cliffhanger,
 * open quests and plot threads, NPCs) and suggests a plan for the next game: three scenes,
 * a balanced encounter built from real SRD monsters, two new NPCs with voices, and a
 * handout. Plans are drafts; the DM keeps the parts they like (see the client).
 */
export const prep = Router();

const KEEP_PLANS = 30;
const changed = (campaignId: string) => emitTo(rooms.dm(campaignId), 'prep:changed', { campaignId });

// ---------- monsters ----------

let monsters: Promise<SrdMonster[]> | null = null;
function srdMonsters() {
  monsters ??= readFile(new URL('../client/src/data/srd-monsters.json', import.meta.url), 'utf8')
    .then((t) => JSON.parse(t) as SrdMonster[])
    .catch((e) => { console.warn('Monster list not found; session plans will skip monster suggestions.', e?.message); return []; });
  return monsters;
}

const TARGET: Record<string, Difficulty[]> = { easy: ['Easy'], medium: ['Medium'], hard: ['Hard'] };
const ORDER: Difficulty[] = ['None', 'Trivial', 'Easy', 'Medium', 'Hard', 'Deadly'];

/** Match the AI's monster names to SRD monsters and nudge the numbers until the fight hits the wanted difficulty. */
export function balance(picks: { name: string; count: number }[], list: SrdMonster[], levels: number[], want: 'easy' | 'medium' | 'hard') {
  const byName = new Map(list.map((m) => [m.name.toLowerCase(), m]));
  const find = (n: string) => byName.get(n.toLowerCase().trim()) ?? byName.get(n.toLowerCase().replace(/s$/, '').trim());
  const entries = picks
    .map((p) => ({ m: find(p.name), qty: Math.max(1, Math.min(12, Math.round(p.count) || 1)) }))
    .filter((e): e is { m: SrdMonster; qty: number } => !!e.m)
    .reduce<{ m: SrdMonster; qty: number }[]>((acc, e) => { const x = acc.find((a) => a.m.id === e.m.id); if (x) x.qty += e.qty; else acc.push(e); return acc; }, []);
  const budget = partyBudget(levels.length ? levels : [1, 1, 1, 1]);
  const xpOf = () => entries.reduce((n, e) => n + e.m.xp * e.qty, 0);
  const goal = TARGET[want] ?? TARGET.medium;
  for (let i = 0; i < 20 && entries.length; i++) {
    const d = difficultyOf(xpOf(), budget);
    if (goal.includes(d)) break;
    const tooHard = ORDER.indexOf(d) > ORDER.indexOf(goal[0]);
    // Add or remove the cheapest creature, so steps are small.
    const cheap = [...entries].sort((a, b) => a.m.xp - b.m.xp)[0];
    if (tooHard) {
      const most = [...entries].sort((a, b) => b.m.xp * b.qty - a.m.xp * a.qty)[0];
      if (most.qty > 1) most.qty--;
      else if (entries.length > 1) entries.splice(entries.indexOf(most), 1);
      else break;
    } else if (cheap.qty < 12) cheap.qty++;
    else break;
  }
  const xp = xpOf();
  return { monsters: entries.map((e) => ({ id: e.m.id, name: e.m.name, cr: e.m.cr, qty: e.qty, xp: e.m.xp })), xp, difficulty: difficultyOf(xp, budget) };
}

// ---------- the plan ----------

const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'premise', 'scenes', 'encounter', 'npcs', 'handout', 'loot', 'tips'],
  properties: {
    title: { type: 'string', description: 'A fun working title for the session' },
    premise: { type: 'string', description: 'Two or three sentences: what this session is about and how it follows on from last time' },
    scenes: {
      type: 'array', minItems: 3, maxItems: 3,
      items: {
        type: 'object', additionalProperties: false,
        required: ['title', 'goal', 'setup', 'beats', 'ifStuck'],
        properties: {
          title: { type: 'string' },
          goal: { type: 'string', description: 'What this scene is for, in one sentence' },
          setup: { type: 'string', description: 'What the players see and hear when it starts: 2 to 4 sentences the DM can read or paraphrase' },
          beats: { type: 'string', description: 'What can happen, one idea per line starting with "- "' },
          ifStuck: { type: 'string', description: 'A nudge if the players stall' },
        },
      },
    },
    encounter: {
      type: 'object', additionalProperties: false,
      required: ['name', 'scene', 'setup', 'monsters', 'tactics', 'twist'],
      properties: {
        name: { type: 'string' },
        scene: { type: 'integer', description: 'Which scene (1, 2 or 3) the fight happens in' },
        setup: { type: 'string', description: 'Where and why the fight happens, and the terrain' },
        monsters: {
          type: 'array', minItems: 1, maxItems: 4,
          items: { type: 'object', additionalProperties: false, required: ['name', 'count'], properties: { name: { type: 'string', description: 'Exactly as written in the monster list' }, count: { type: 'integer' } } },
        },
        tactics: { type: 'string', description: 'How the monsters fight, in plain words' },
        twist: { type: 'string', description: 'Something that changes mid-fight, or a way out if it goes badly' },
      },
    },
    npcs: {
      type: 'array', minItems: 2, maxItems: 2,
      items: {
        type: 'object', additionalProperties: false,
        required: ['name', 'role', 'look', 'personality', 'voiceStyle', 'voice', 'attitude', 'wants', 'secret', 'scene'],
        properties: {
          name: { type: 'string' },
          role: { type: 'string', description: 'Who they are, in a few words' },
          look: { type: 'string', description: 'One or two sentences of appearance' },
          personality: { type: 'string' },
          voiceStyle: { type: 'string', description: 'How they sound, e.g. "Gruff old dwarf, slow and gravelly"' },
          voice: { type: 'string', enum: VOICE_IDS, description: 'The AI voice that best fits them' },
          attitude: { type: 'string', enum: ['Friendly', 'Neutral', 'Hostile', 'Unknown'] },
          wants: { type: 'string' },
          secret: { type: 'string' },
          scene: { type: 'integer', description: 'Which scene (1, 2 or 3) they appear in' },
        },
      },
    },
    handout: {
      type: 'object', additionalProperties: false,
      required: ['title', 'text', 'picture'],
      properties: {
        title: { type: 'string' },
        text: { type: 'string', description: 'The words written on it (a letter, a notice, a page from a diary…), 40 to 150 words' },
        picture: { type: 'string', description: 'How the handout looks, as a picture description for an illustrator' },
      },
    },
    loot: { type: 'string', description: 'Rewards that fit the party level, comma-separated' },
    tips: { type: 'string', description: 'Two or three short tips for running this session well with this group' },
  },
} as const;

const SYSTEM = `You are a seasoned co-Dungeon Master helping the DM of a friendly home D&D group (the 2024 rules, SRD 5.2) prepare their next session. The group calls themselves "Desperate Housewives D&D": they enjoy drama, mystery, banter and suburban-style intrigue as much as combat.

Plan a session of about three hours that picks up naturally from the last cliffhanger and moves open quests and plot threads forward. Rules:
- Build on what already exists: use established NPCs, places and threads where they fit. Do not contradict the notes.
- Give every player character a moment to shine (mention them by name in the scene beats).
- The encounter must use only monsters from the monster list you are given, with their exact names.
- The two NPCs must be NEW people, not ones already in the campaign.
- Keep it practical: short, concrete, easy to run from a phone at the table. Plain text, no markdown headings.`;

const LENGTHS: Record<string, string> = { short: 'about two hours', normal: 'about three hours', long: 'a long session of four to five hours' };

prep.post(
  '/campaigns/:id/prep',
  h(async (req) => {
    const m = await requireDm(req);
    limit(m.user_id);
    const wishes = str(req.body?.wishes, 1500);
    const difficulty = (['easy', 'medium', 'hard'].includes(req.body?.difficulty) ? req.body.difficulty : 'medium') as 'easy' | 'medium' | 'hard';
    const length = LENGTHS[String(req.body?.length)] ?? LENGTHS.normal;
    const records = await all('SELECT kind, data FROM records WHERE campaign_id = ? ORDER BY created_at', m.campaign_id);
    const of = (k: string) => records.filter((r) => r.kind === k).map((r) => parseJson<Record<string, any>>(r.data, {}));
    const sessions = of('session').sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)).slice(-3);
    const quests = of('quest').filter((q) => !['Completed', 'Failed', 'Abandoned'].includes(q.status));
    const threads = of('thread').filter((t) => !['Resolved', 'Dropped'].includes(t.status));
    const npcs = of('npc').slice(-40);
    const places = of('location').slice(-30);

    const party = await all(`SELECT ch.data FROM members m JOIN characters ch ON ch.id = m.character_id WHERE m.campaign_id = ? AND m.role = 'player'`, m.campaign_id);
    const levels = party.map((p) => normalizeCharacter(parseJson(p.data, {})).level);
    const avg = levels.length ? levels.reduce((a, b) => a + b, 0) / levels.length : 1;
    const list = await srdMonsters();
    const maxCr = Math.max(1, Math.round(avg + 3));
    const candidates = list.filter((x) => x.crNum <= maxCr && x.crNum >= Math.max(0, avg / 4 - 1)).map((x) => `${x.name} (CR ${x.cr}, ${x.type})`);

    const line = (label: string, v: unknown) => (v && String(v).trim() ? `${label}: ${String(v).trim()}` : '');
    const prompt = [
      await campaignContext(m.campaign_id),
      sessions.length
        ? `<recent_sessions>\n${sessions.map((s) => [`Session ${s.number ?? '?'}${s.title ? `: ${s.title}` : ''}`, line('What happened', s.summary), line('Key events', s.keyEvents), line('Ended at', s.location), line('Cliffhanger', s.cliffhanger), line('DM notes for next time', s.dmNotes)].filter(Boolean).join('\n')).join('\n\n')}\n</recent_sessions>`
        : 'This will be the very first session.',
      quests.length && `<open_quests>\n${quests.map((q) => [`- ${q.title ?? 'Quest'} (${q.status ?? 'Active'})`, q.givenBy && `given by ${q.givenBy}`, q.notes && `: ${String(q.notes).slice(0, 300)}`, q.dmNotes && ` [DM: ${String(q.dmNotes).slice(0, 300)}]`].filter(Boolean).join(' ')).join('\n')}\n</open_quests>`,
      threads.length && `<plot_threads>\n${threads.map((t) => `- ${t.thread ?? ''}${t.linkedTo ? ` (linked to ${t.linkedTo})` : ''}${t.payoff ? `. Payoff idea: ${String(t.payoff).slice(0, 300)}` : ''}`).join('\n')}\n</plot_threads>`,
      npcs.length && `<known_npcs>\n${npcs.map((n) => `- ${n.name ?? '?'}${n.role ? `, ${n.role}` : ''}${n.location ? ` (${n.location})` : ''}${n.attitude ? `, ${n.attitude}` : ''}${n.status && n.status !== 'Alive' ? `, ${n.status}` : ''}`).join('\n')}\n</known_npcs>`,
      places.length && `<places>\n${places.map((p) => `- ${p.name ?? '?'}${p.type ? ` (${p.type})` : ''}`).join('\n')}\n</places>`,
      candidates.length && `<monster_list>\n${candidates.join('\n')}\n</monster_list>`,
      `<voices>\n${VOICES.map((v) => `${v.id}: ${v.group.toLowerCase()}, ${v.hint.toLowerCase()}`).join('\n')}\n</voices>`,
      `The DM wants ${length} of play and a ${difficulty} fight.`,
      wishes && `<dm_wishes>\n${wishes}\n</dm_wishes>`,
      'Plan the next session.',
    ].filter(Boolean).join('\n\n');

    const out = parseAnswer<any>(await write(SYSTEM, prompt, { schema: PLAN_SCHEMA as unknown as Record<string, unknown>, maxTokens: 9000 }));
    const s = (v: unknown, n = 3000) => str(v, n);
    const enc = out.encounter ?? {};
    const balanced = balance(Array.isArray(enc.monsters) ? enc.monsters.map((x: any) => ({ name: s(x?.name, 80), count: Number(x?.count) || 1 })) : [], list, levels, difficulty);
    const plan: SessionPrep['plan'] = {
      title: s(out.title, 160) || 'Next session',
      premise: s(out.premise),
      scenes: (Array.isArray(out.scenes) ? out.scenes : []).slice(0, 3).map((x: any) => ({ title: s(x?.title, 160), goal: s(x?.goal), setup: s(x?.setup), beats: s(x?.beats), ifStuck: s(x?.ifStuck) })),
      encounter: {
        name: s(enc.name, 160) || 'The fight', scene: Math.max(1, Math.min(3, Number(enc.scene) || 2)), setup: s(enc.setup), tactics: s(enc.tactics), twist: s(enc.twist),
        ...balanced,
      },
      npcs: (Array.isArray(out.npcs) ? out.npcs : []).slice(0, 2).map((x: any) => ({
        name: s(x?.name, 80), role: s(x?.role, 200), look: s(x?.look, 600), personality: s(x?.personality, 600), voiceStyle: s(x?.voiceStyle, 300),
        voice: VOICE_IDS.includes(x?.voice) ? x.voice : 'alloy', attitude: ['Friendly', 'Neutral', 'Hostile', 'Unknown'].includes(x?.attitude) ? x.attitude : 'Unknown',
        wants: s(x?.wants, 600), secret: s(x?.secret, 600), scene: Math.max(1, Math.min(3, Number(x?.scene) || 1)),
      })),
      handout: { title: s(out.handout?.title, 120) || 'A handout', text: s(out.handout?.text, 4000), picture: s(out.handout?.picture, 1500) },
      loot: s(out.loot, 1000),
      tips: s(out.tips, 2000),
    };
    const id = newId();
    const nextNumber = sessions.length ? (Number(sessions.at(-1)!.number) || sessions.length) + 1 : 1;
    await run('INSERT INTO preps (id, campaign_id, user_id, session_number, wishes, data) VALUES (?, ?, ?, ?, ?, ?)',
      id, m.campaign_id, m.user_id, nextNumber, wishes, JSON.stringify({ plan, kept: {} }));
    await run(`DELETE FROM preps WHERE campaign_id = ? AND id NOT IN (SELECT id FROM preps WHERE campaign_id = ? ORDER BY created_at DESC LIMIT ${KEEP_PLANS})`, m.campaign_id, m.campaign_id);
    changed(m.campaign_id);
    return toPrep(await one('SELECT * FROM preps WHERE id = ?', id));
  }),
);

function toPrep(r: any): SessionPrep {
  const d = parseJson<{ plan: SessionPrep['plan']; kept: Record<string, string> }>(r.data, { plan: null as any, kept: {} });
  return { id: r.id, sessionNumber: Number(r.session_number) || null, wishes: r.wishes ?? '', plan: d.plan, kept: d.kept ?? {}, createdAt: r.created_at, updatedAt: r.updated_at };
}

prep.get(
  '/campaigns/:id/preps',
  h(async (req) => {
    const m = await requireDm(req);
    return (await all('SELECT * FROM preps WHERE campaign_id = ? ORDER BY created_at DESC', m.campaign_id)).map(toPrep);
  }),
);

/** Remember which parts the DM kept (so the buttons show "Kept"), or edit the plan's text. */
prep.patch(
  '/campaigns/:id/preps/:pid',
  h(async (req) => {
    const m = await requireDm(req);
    const r = await one('SELECT * FROM preps WHERE id = ? AND campaign_id = ?', String(req.params.pid), m.campaign_id);
    if (!r) fail(404, 'Plan not found.');
    const cur = toPrep(r);
    const kept = { ...cur.kept };
    if (req.body?.kept && typeof req.body.kept === 'object') {
      for (const [k, v] of Object.entries(req.body.kept).slice(0, 20)) if (/^[a-z0-9-]{1,30}$/.test(k)) kept[k] = str(v, 60);
    }
    let plan = cur.plan;
    if (req.body?.plan && typeof req.body.plan === 'object') {
      const text = JSON.stringify(req.body.plan);
      if (text.length > 60_000) fail(413, 'That plan is too long.');
      plan = { ...cur.plan, ...req.body.plan, encounter: cur.plan.encounter };
    }
    await run('UPDATE preps SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify({ plan, kept }), now(), r.id);
    changed(m.campaign_id);
    return toPrep(await one('SELECT * FROM preps WHERE id = ?', r.id));
  }),
);

prep.delete(
  '/campaigns/:id/preps/:pid',
  h(async (req) => {
    const m = await requireDm(req);
    await run('DELETE FROM preps WHERE id = ? AND campaign_id = ?', String(req.params.pid), m.campaign_id);
    changed(m.campaign_id);
    return { ok: true };
  }),
);

// ---------- "Ask": the DM's table helper ----------

const ASK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answer', 'speaker', 'line', 'voice'],
  properties: {
    answer: { type: 'string', description: 'The answer for the DM. Short: two to five sentences, or a short list.' },
    speaker: { type: 'string', description: 'If the DM asked what a character would say, that character’s name. Otherwise empty.' },
    line: { type: 'string', description: 'If the DM asked what a character would say, the exact words, in character, ready to read out. Otherwise empty.' },
    voice: { type: 'string', description: 'If there is a line, how it should sound (e.g. "Gossiping neighbour, sweet but sly"). Otherwise empty.' },
  },
} as const;

const ASK_SYSTEM = `You are a quick, friendly co-Dungeon Master sitting next to the DM during a live Dungeons & Dragons game (2024 rules, SRD 5.2).
The DM is in the middle of play, so answer FAST and SHORT: the answer first, no preamble.
- Rules questions: give the rule plainly, with the numbers the DM needs (DCs, dice, ranges). If the rules are unclear, say what most tables do.
- Names: give five fitting options for the setting.
- "What would X say?": answer in character as X, using what the notes say about them; put the spoken words in "line" and name X in "speaker".
- Ideas ("what's in the chest?", "what happens if…"): give two or three concrete options that fit the campaign.
Use the campaign notes. Never contradict them. Plain text, no markdown headings.`;

prep.post(
  '/campaigns/:id/ask',
  h(async (req) => {
    const m = await requireDm(req);
    const question = str(req.body?.question, 600);
    if (question.length < 2) fail(400, 'Ask a question first.');
    if (!rateLimit(`ask:${m.user_id}`, 80, 60 * 60_000)) fail(429, 'That is a lot of questions this hour. Try again soon.');
    const records = await all('SELECT kind, data FROM records WHERE campaign_id = ? ORDER BY created_at', m.campaign_id);
    const of = (k: string) => records.filter((r) => r.kind === k).map((r) => parseJson<Record<string, any>>(r.data, {}));
    const cut = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
    const npcs = of('npc').slice(-60);
    const sessions = of('session').sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)).slice(-2);
    const quests = of('quest').filter((q) => !['Completed', 'Failed', 'Abandoned'].includes(q.status)).slice(-15);
    const places = of('location').slice(-30);
    const chat = await all(`SELECT f.data, u.display_name AS name FROM feed f LEFT JOIN users u ON u.id = f.user_id WHERE f.campaign_id = ? AND f.type = 'chat' AND f.visibility = 'all' ORDER BY f.id DESC LIMIT 12`, m.campaign_id);
    const prompt = [
      await campaignContext(m.campaign_id),
      npcs.length && `<npcs>\n${npcs.map((n) => [`- ${n.name ?? '?'}`, n.role && `(${cut(n.role, 80)})`, n.attitude && `attitude ${n.attitude}`, n.voice && `voice: ${cut(n.voice, 120)}`, n.known && `known: ${cut(n.known, 300)}`, n.secrets && `secret: ${cut(n.secrets, 300)}`].filter(Boolean).join(' ')).join('\n')}\n</npcs>`,
      sessions.length && `<recent_sessions>\n${sessions.map((s) => `Session ${s.number ?? '?'}: ${cut(s.summary, 1200)}${s.cliffhanger ? ` Cliffhanger: ${cut(s.cliffhanger, 300)}` : ''}`).join('\n')}\n</recent_sessions>`,
      quests.length && `<open_quests>\n${quests.map((q) => `- ${q.title ?? 'Quest'}: ${cut(q.notes, 200)}`).join('\n')}\n</open_quests>`,
      places.length && `<places>\n${places.map((p) => `- ${p.name ?? '?'}${p.type ? ` (${p.type})` : ''}`).join('\n')}\n</places>`,
      chat.length && `<recent_table_chat>\n${chat.reverse().map((c) => { const d = parseJson<any>(c.data, {}); return `${d.characterName || c.name || '?'}: ${cut(d.text, 200)}`; }).join('\n')}\n</recent_table_chat>`,
      `<voices>\n${VOICE_STYLES_HINT}\n</voices>`,
      `The DM asks: ${question}`,
    ].filter(Boolean).join('\n\n');
    const out = parseAnswer<any>(await write(ASK_SYSTEM, prompt, { schema: ASK_SCHEMA as unknown as Record<string, unknown>, maxTokens: 900 }));
    const speaker = str(out.speaker, 80);
    const npc = speaker ? npcs.find((n) => String(n.name ?? '').toLowerCase() === speaker.toLowerCase()) : undefined;
    return {
      answer: str(out.answer, 3000),
      speaker,
      line: str(out.line, 800),
      voiceStyle: str(npc?.voice, 300) || str(out.voice, 300),
    };
  }),
);

const VOICE_STYLES_HINT = 'Describe how a line should sound in a few words, like "Gruff old dwarf, slow and gravelly".';
