import Anthropic from '@anthropic-ai/sdk';
import { Router } from 'express';
import { all, one, parseJson } from './db';
import { rateLimit } from './auth';
import { fail, h, requireDm, str } from './http';
import { normalizeCharacter } from '../shared/character';
import type { CampaignDetails } from '../shared/types';

/**
 * AI helpers for the DM, powered by the Claude API.
 * Turned on by setting ANTHROPIC_API_KEY (optionally AI_MODEL to pick another model).
 */
export const ai = Router();

const MODEL = process.env.AI_MODEL || 'claude-opus-5-5';
let client: Anthropic | null = null;
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;
function claude() {
  if (!aiEnabled()) fail(503, 'AI helpers are not set up yet. Add an ANTHROPIC_API_KEY variable on the server (Railway → Variables) to turn them on.');
  client ??= new Anthropic();
  return client;
}

type Out = { text: string };

/** One request to Claude. Falls back to another model automatically if the first one declines. */
async function ask(system: string, prompt: string, opts: { schema?: Record<string, unknown>; maxTokens?: number } = {}): Promise<Out> {
  let res: Anthropic.Beta.BetaMessage;
  try {
    res = await claude().beta.messages.create({
      model: MODEL,
      max_tokens: opts.maxTokens ?? 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', ...(opts.schema ? { format: { type: 'json_schema', schema: opts.schema } } : {}) },
      system,
      messages: [{ role: 'user', content: prompt }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) fail(503, 'The ANTHROPIC_API_KEY on the server was rejected. Check the key in your Railway variables.');
    if (e instanceof Anthropic.RateLimitError) fail(429, 'The AI is busy right now. Try again in a minute.');
    if (e instanceof Anthropic.BadRequestError) { console.error('AI request rejected:', e.message); fail(502, 'The AI could not handle that request.'); }
    if (e instanceof Anthropic.APIError) { console.error('AI error:', e.status, e.message); fail(502, 'The AI service had a problem. Try again shortly.'); }
    throw e;
  }
  if (res.stop_reason === 'refusal') fail(422, 'The AI declined to write that one. Try rewording the notes.');
  const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
  if (!text) fail(502, 'The AI came back empty-handed. Try again.');
  if (res.stop_reason === 'max_tokens' && opts.schema) fail(502, 'The AI ran out of room. Try shorter notes.');
  return { text };
}

function limit(userId: string) {
  if (!rateLimit(`ai:${userId}`, 30, 60 * 60_000)) fail(429, 'That is a lot of AI magic for one hour. Try again a bit later.');
}

async function campaignContext(campaignId: string) {
  const c = await one('SELECT name, details FROM campaigns WHERE id = ?', campaignId);
  const d = parseJson<CampaignDetails>(c.details, {});
  const party = await all(
    `SELECT u.display_name, ch.data FROM members m JOIN users u ON u.id = m.user_id
     LEFT JOIN characters ch ON ch.id = m.character_id WHERE m.campaign_id = ? AND m.role = 'player'`, campaignId,
  );
  const heroes = party.map((p) => {
    if (!p.data) return `- (${p.display_name} has no character yet)`;
    const ch = normalizeCharacter(parseJson(p.data, {}));
    return `- ${ch.name}: level ${ch.level} ${ch.species} ${ch.className} (played by ${p.display_name})`;
  });
  return [
    `Campaign: ${c.name}`,
    d.setting && `Setting: ${d.setting}`,
    d.adventure && `Adventure: ${d.adventure}`,
    d.description && `Pitch: ${d.description}`,
    heroes.length ? `The party:\n${heroes.join('\n')}` : 'The party has not been assembled yet.',
  ].filter(Boolean).join('\n');
}

ai.get('/ai/status', h(async () => ({ enabled: aiEnabled() })));

const RECAP_SYSTEM = `You help a Dungeon Master of a friendly home D&D group (the group is called "Desperate Housewives D&D") by writing "previously on…" recaps that the DM reads aloud or posts for the players.

Write in vivid, warm, second-person-plural storytelling ("you", the party), naming the player characters. Keep it to the facts in the notes; never invent plot events, NPC names or loot that are not there. Leave out anything marked as a DM secret. Aim for the length requested. Plain text paragraphs only: no headings, no bullet lists, no markdown.`;

ai.post(
  '/campaigns/:id/ai/recap',
  h(async (req) => {
    const m = await requireDm(req);
    limit(m.user_id);
    const length = req.body?.length === 'short' ? 'short (about 90 words)' : req.body?.length === 'long' ? 'long (about 350 words)' : 'medium (about 180 words)';
    const tone = str(req.body?.tone, 60) || 'dramatic with a dash of humour';
    let notes = str(req.body?.notes, 12_000);
    const sid = str(req.body?.sessionId, 40);
    if (sid) {
      const row = await one(`SELECT data FROM records WHERE id = ? AND campaign_id = ? AND kind = 'session'`, sid, m.campaign_id);
      if (!row) fail(404, 'Session not found.');
      const s = parseJson<Record<string, any>>(row.data, {});
      // Player-safe fields only: DM notes and absences stay private.
      const fields: [string, string][] = [
        ['Session', [s.number && `#${s.number}`, s.title].filter(Boolean).join(' ')], ['Date', s.date], ['Ended at', s.location],
        ['What happened', s.summary], ['Key events and decisions', s.keyEvents], ['NPCs met', s.npcsMet], ['Loot', s.loot],
        ['Cliffhanger', s.cliffhanger], ['XP', s.xp],
      ];
      const sessionText = fields.filter(([, v]) => v && String(v).trim()).map(([k, v]) => `${k}: ${String(v).trim()}`).join('\n');
      notes = [sessionText, notes && `Extra notes from the DM:\n${notes}`].filter(Boolean).join('\n\n');
    }
    if (notes.replace(/\s/g, '').length < 20) fail(400, 'Add a few notes about what happened first (at least a sentence or two).');
    const ctx = await campaignContext(m.campaign_id);
    const prompt = `${ctx}\n\n<session_notes>\n${notes}\n</session_notes>\n\nWrite a ${length} recap of this session. Tone: ${tone}. End on the cliffhanger or the next hook if there is one.`;
    const { text } = await ask(RECAP_SYSTEM, prompt, { maxTokens: 6000 });
    return { recap: text };
  }),
);

const NPC_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'role', 'location', 'attitude', 'appearance', 'voice', 'known', 'secret', 'hook'],
  properties: {
    name: { type: 'string', description: 'Full name, easy to pronounce at the table' },
    role: { type: 'string', description: 'Who they are, e.g. "Half-orc ferry captain"' },
    location: { type: 'string', description: 'Where the party is likely to meet them' },
    attitude: { type: 'string', enum: ['Friendly', 'Neutral', 'Hostile', 'Unknown'] },
    appearance: { type: 'string', description: 'Two sentences the DM can read aloud' },
    voice: { type: 'string', description: 'Voice, mannerism or catchphrase the DM can perform' },
    known: { type: 'string', description: 'What the party can easily learn about them' },
    secret: { type: 'string', description: 'A secret only the DM knows' },
    hook: { type: 'string', description: 'A way this NPC pulls the party into a scene or quest' },
  },
} as const;

const NPC_SYSTEM = `You help a Dungeon Master of a friendly home D&D 5e group invent memorable non-player characters on the spot. Make each NPC distinct, playable in one minute of table time, and consistent with the campaign details you are given. Avoid clichés where you can, and keep everything suitable for a light-hearted group of friends.`;

ai.post(
  '/campaigns/:id/ai/npc',
  h(async (req) => {
    const m = await requireDm(req);
    limit(m.user_id);
    const brief = str(req.body?.brief, 1000);
    const where = str(req.body?.location, 120);
    const attitude = str(req.body?.attitude, 20);
    const ctx = await campaignContext(m.campaign_id);
    const known = await all(`SELECT data FROM records WHERE campaign_id = ? AND kind = 'npc' ORDER BY created_at DESC LIMIT 40`, m.campaign_id);
    const names = known.map((r) => parseJson<any>(r.data, {}).name).filter(Boolean);
    const prompt = [
      ctx,
      names.length ? `NPCs already in the campaign (do not reuse these names): ${names.join(', ')}` : '',
      `Create one NPC.`,
      brief ? `The DM wants: ${brief}` : 'Surprise the DM with someone the party could meet next.',
      where ? `They are found in or near: ${where}` : '',
      attitude && attitude !== 'Any' ? `Their attitude towards the party: ${attitude}` : '',
    ].filter(Boolean).join('\n\n');
    const { text } = await ask(NPC_SYSTEM, prompt, { schema: NPC_SCHEMA as unknown as Record<string, unknown>, maxTokens: 4000 });
    let npc: Record<string, string>;
    try {
      npc = JSON.parse(text);
    } catch {
      fail(502, 'The AI answered in a strange format. Try again.');
    }
    const clean = Object.fromEntries(Object.keys(NPC_SCHEMA.properties).map((k) => [k, str(npc![k], 2000)]));
    return { npc: clean };
  }),
);
