import Anthropic from '@anthropic-ai/sdk';
import { fail } from './http';
import { models, openaiEnabled, postJson, withModels } from './openai';

/**
 * Writing with AI. Uses Claude when ANTHROPIC_API_KEY is set, otherwise OpenAI when
 * OPENAI_API_KEY is set, so one key is enough for every AI helper on the site.
 */
export const writerEnabled = () => !!process.env.ANTHROPIC_API_KEY || openaiEnabled();
export const writerName = () => (process.env.ANTHROPIC_API_KEY ? 'claude' : openaiEnabled() ? 'openai' : null);
export const NO_WRITER = 'AI writing is not set up yet. Add an OPENAI_API_KEY (or ANTHROPIC_API_KEY) variable on the server (Railway → Variables) to turn it on.';

export interface WriteOpts {
  /** JSON schema the answer must follow. The answer is then a JSON string. */
  schema?: Record<string, unknown>;
  maxTokens?: number;
}

export async function write(system: string, prompt: string, opts: WriteOpts = {}): Promise<string> {
  if (process.env.ANTHROPIC_API_KEY) return viaClaude(system, prompt, opts);
  if (openaiEnabled()) return viaOpenAI(system, prompt, opts);
  return fail(503, NO_WRITER);
}

// ---------- Claude ----------

const CLAUDE_MODEL = () => process.env.AI_MODEL || 'claude-opus-5-5';
let client: Anthropic | null = null;

async function viaClaude(system: string, prompt: string, opts: WriteOpts): Promise<string> {
  client ??= new Anthropic();
  let res: Anthropic.Beta.BetaMessage;
  try {
    res = await client.beta.messages.create({
      model: CLAUDE_MODEL(),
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
  if (res!.stop_reason === 'refusal') fail(422, 'The AI declined to write that one. Try rewording the notes.');
  const text = res!.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
  if (!text) fail(502, 'The AI came back empty-handed. Try again.');
  if (res!.stop_reason === 'max_tokens' && opts.schema) fail(502, 'The AI ran out of room. Try shorter notes.');
  return text;
}

// ---------- OpenAI (Responses API) ----------

const TEXT_MODELS = () => models('OPENAI_TEXT_MODEL', ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-astra', 'gpt-5.2', 'gpt-5', 'gpt-4.1']);

async function viaOpenAI(system: string, prompt: string, opts: WriteOpts): Promise<string> {
  const { res } = await withModels('text', TEXT_MODELS(), 'writing', (model) =>
    postJson('/responses', {
      model,
      instructions: system,
      input: prompt,
      // Newer models think before answering and that counts towards this limit, so leave room.
      max_output_tokens: Math.max(16_000, (opts.maxTokens ?? 8000) * 2),
      ...(opts.schema ? { text: { format: { type: 'json_schema', name: 'answer', schema: opts.schema, strict: true } } } : {}),
    }, 300_000));
  const json: any = await res.json().catch(() => null);
  const parts: any[] = (json?.output ?? []).filter((o: any) => o?.type === 'message').flatMap((o: any) => o.content ?? []);
  if (parts.some((p) => p?.type === 'refusal')) fail(422, 'The AI declined to write that one. Try rewording the notes.');
  const text = (typeof json?.output_text === 'string' ? json.output_text : parts.filter((p) => p?.type === 'output_text').map((p) => p.text).join('')).trim();
  if (json?.status === 'incomplete' && opts.schema) fail(502, 'The AI ran out of room. Try shorter notes.');
  if (!text) fail(502, 'The AI came back empty-handed. Try again.');
  return text;
}

/** Parse a JSON answer from write() with a schema. */
export function parseAnswer<T>(text: string): T {
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return fail(502, 'The AI answered in a strange format. Try again.');
  }
}
