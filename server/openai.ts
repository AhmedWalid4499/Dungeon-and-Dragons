import { fail } from './http';

/**
 * Small helpers for calling OpenAI (pictures, transcription and, when there is no
 * Claude key, writing). Turned on by OPENAI_API_KEY.
 *
 * OpenAI renames and retires models often, so every feature has a list of models to
 * try in order. The first one OpenAI accepts is remembered until the server restarts.
 * Each list can be overridden with a variable (see README).
 */
export const openaiEnabled = () => !!process.env.OPENAI_API_KEY;
const base = () => (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');

export function models(envVar: string, defaults: string[]) {
  const own = (process.env[envVar] || '').split(',').map((s) => s.trim()).filter(Boolean);
  return [...new Set([...own, ...defaults])];
}

/** Whether OpenAI said "this model does not exist / you can't use it", so the next model is worth trying. */
function modelMissing(status: number, detail: string) {
  if (status === 404) return true;
  return (status === 400 || status === 403) && /model/i.test(detail) && /(not exist|not found|does not have access|unsupported|invalid|not available|deprecated|retired)/i.test(detail);
}

/** Turn an OpenAI error into a message for the person using the site. */
function explain(status: number, what: string): never {
  if (status === 401) fail(503, 'The OPENAI_API_KEY on the server was rejected. Check the key in your Railway variables.');
  if (status === 403) fail(503, `Your OpenAI account is not allowed to use ${what} yet. On platform.openai.com, check the organisation is verified and has billing set up.`);
  if (status === 429) fail(429, 'OpenAI says you are out of credit or sending too much at once. Check your OpenAI billing, or try again in a minute.');
  if (status === 400) fail(502, `OpenAI did not accept that ${what} request. Try rewording it.`);
  return fail(502, `The OpenAI ${what} service had a problem. Try again shortly.`);
}

const working = new Map<string, string>();

/**
 * Send a request to OpenAI, trying each model in turn until one is accepted.
 * `send(model)` makes the request; we return the successful Response.
 */
export async function withModels(key: string, list: string[], what: string, send: (model: string) => Promise<Response>): Promise<{ res: Response; model: string }> {
  if (!openaiEnabled()) fail(503, `${what[0].toUpperCase()}${what.slice(1)} needs an OPENAI_API_KEY variable on the server (Railway → Variables).`);
  const known = working.get(key);
  const order = known ? [known, ...list.filter((m) => m !== known)] : list;
  let lastDetail = '';
  for (const model of order) {
    let res: Response;
    try {
      res = await send(model);
    } catch (e) {
      console.error(`OpenAI ${what}: network error`, e);
      fail(502, `Could not reach OpenAI for ${what}. Try again shortly.`);
    }
    if (res!.ok) {
      working.set(key, model);
      return { res: res!, model };
    }
    lastDetail = (await res!.text().catch(() => '')).slice(0, 500);
    if (modelMissing(res!.status, lastDetail)) {
      if (working.get(key) === model) working.delete(key);
      console.warn(`OpenAI ${what}: model ${model} not available (${res!.status}), trying the next one.`);
      continue;
    }
    console.error(`OpenAI ${what} failed (${model}):`, res!.status, lastDetail);
    explain(res!.status, what);
  }
  console.error(`OpenAI ${what}: none of these models worked: ${order.join(', ')}. Last answer: ${lastDetail}`);
  return fail(502, `None of the OpenAI models for ${what} are available on your account. See the README for how to choose one.`);
}

export const authHeaders = () => ({ Authorization: `Bearer ${process.env.OPENAI_API_KEY}` });

export function postJson(path: string, body: unknown, timeoutMs = 120_000) {
  return fetch(`${base()}${path}`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export function postForm(path: string, form: FormData, timeoutMs = 180_000) {
  return fetch(`${base()}${path}`, { method: 'POST', headers: authHeaders(), body: form, signal: AbortSignal.timeout(timeoutMs) });
}

// ---------- pictures ----------

const IMAGE_MODELS = () => models('OPENAI_IMAGE_MODEL', ['gpt-image-2.5-flare', 'gpt-image-2', 'gpt-image-1.5', 'gpt-image-1']);
export type ImageShape = 'square' | 'portrait' | 'landscape';
const SIZES: Record<ImageShape, string> = { square: '1024x1024', portrait: '1024x1536', landscape: '1536x1024' };

/** Make one picture. Returns the image bytes. */
export async function makeImage(prompt: string, shape: ImageShape): Promise<Buffer> {
  const { res } = await withModels('image', IMAGE_MODELS(), 'picture', (model) =>
    postJson('/images/generations', { model, prompt, n: 1, size: SIZES[shape], output_format: 'jpeg', output_compression: 85 }, 240_000));
  const json: any = await res.json().catch(() => null);
  const b64 = json?.data?.[0]?.b64_json;
  if (typeof b64 === 'string' && b64) return Buffer.from(b64, 'base64');
  const url = json?.data?.[0]?.url;
  if (typeof url === 'string' && /^https:\/\//.test(url)) {
    const img = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (img.ok) return Buffer.from(await img.arrayBuffer());
  }
  return fail(502, 'OpenAI did not send a picture back. Try again.');
}

// ---------- speech to text ----------

const TRANSCRIBE_MODELS = () => models('OPENAI_TRANSCRIBE_MODEL', ['gpt-4o-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1']);

/** Turn a chunk of recorded audio into text. */
export async function transcribe(audio: Buffer, mime: string, hint = ''): Promise<string> {
  const ext = /ogg/.test(mime) ? 'ogg' : /mp4|m4a|aac/.test(mime) ? 'm4a' : /mpeg|mp3/.test(mime) ? 'mp3' : /wav/.test(mime) ? 'wav' : 'webm';
  const { res } = await withModels('transcribe', TRANSCRIBE_MODELS(), 'transcription', (model) => {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio)], { type: mime || 'audio/webm' }), `chunk.${ext}`);
    form.append('model', model);
    form.append('response_format', 'json');
    if (hint) form.append('prompt', hint.slice(0, 800));
    return postForm('/audio/transcriptions', form);
  });
  const json: any = await res.json().catch(() => null);
  return typeof json?.text === 'string' ? json.text.trim() : '';
}
