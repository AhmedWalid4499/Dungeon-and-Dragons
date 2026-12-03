import { Router } from 'express';
import WebSocket from 'ws';
import { newId, one, run } from './db';
import { rateLimit } from './auth';
import { reportError } from './errors';
import { addFeed, fail, h, requireMember, str } from './http';
import { MAX_VOICE_TEXT, VOICE_IDS } from '../shared/voices';

/**
 * AI character voices, powered by OpenAI.
 *
 * Turned on by setting OPENAI_API_KEY. OpenAI is retiring its text-to-speech
 * endpoint (/v1/audio/speech) on 6 January 2027 and points people to the
 * Realtime API instead, so we use the Realtime API first and only fall back to
 * the old endpoint while it still exists.
 *
 * Optional settings:
 *   OPENAI_VOICE_ENGINE  auto (default) | realtime | speech
 *   OPENAI_VOICE_MODEL   Realtime model (default gpt-realtime-2.1-mini)
 *   OPENAI_TTS_MODEL     speech endpoint model (default gpt-4o-mini-tts)
 *   OPENAI_BASE_URL      API base (default https://api.openai.com/v1)
 */
export const voice = Router();

export const voiceEnabled = () => !!process.env.OPENAI_API_KEY;
const base = () => (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const engine = () => {
  const e = (process.env.OPENAI_VOICE_ENGINE || 'auto').toLowerCase();
  return e === 'realtime' || e === 'speech' ? e : 'auto';
};
const REALTIME_MODEL = () => process.env.OPENAI_VOICE_MODEL || 'gpt-realtime-2.1-mini';
const SPEECH_MODEL = () => process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts';
const MAX_AUDIO = 12 * 1024 * 1024;
const KEEP_CLIPS = 200;

/** A failure talking to OpenAI, with an HTTP status worth showing to the user. */
class VoiceError extends Error {
  constructor(public status: number, message: string, public detail = '') {
    super(message);
  }
}

function fromStatus(code: number, detail: string): VoiceError {
  if (code === 401 || code === 403) return new VoiceError(503, 'The OPENAI_API_KEY on the server was rejected. Check the key in your Railway variables.', detail);
  if (code === 429) return new VoiceError(429, 'OpenAI says you are out of credit or sending too many lines. Check your OpenAI billing, or try again in a minute.', detail);
  if (code === 400 || code === 404) return new VoiceError(502, 'OpenAI did not accept the voice request.', detail);
  return new VoiceError(502, 'The voice service had a problem. Try again shortly.', detail);
}

function directions(style: string) {
  return [
    'You are a voice actor for a tabletop fantasy game.',
    'Your only job is to perform the line you are given, reading it aloud exactly as written, word for word, in character.',
    'Never add words, never answer, comment on, translate or summarise the line, and never ask questions.',
    'Speak in the same language as the line.',
    `Character direction: ${style || 'natural, expressive delivery'}.`,
  ].join(' ');
}

/** Wrap raw 16-bit mono PCM in a WAV header so browsers can play it. */
function wav(pcm: Buffer, rate = 24000) {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVE', 8);
  head.write('fmt ', 12);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); // PCM
  head.writeUInt16LE(1, 22); // mono
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

type Audio = { bytes: Buffer; mime: string };

/** Speak through the Realtime API: open a session, send the line, collect the audio. */
function viaRealtime(text: string, voiceId: string, style: string): Promise<Audio> {
  const url = `${base().replace(/^http/, 'ws')}/realtime?model=${encodeURIComponent(REALTIME_MODEL())}`;
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (err: VoiceError | null, out?: Audio) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* already closed */ }
      if (err) reject(err);
      else resolve(out!);
    };
    const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` } });
    const timer = setTimeout(() => finish(new VoiceError(504, 'The voice took too long to come back. Try a shorter line.')), 60_000);
    const send = (ev: unknown) => ws.send(JSON.stringify(ev));

    ws.on('unexpected-response', (_req, res) => {
      let body = '';
      res.on('data', (d: Buffer) => { if (body.length < 2000) body += d.toString(); });
      res.on('end', () => finish(fromStatus(res.statusCode ?? 502, body)));
    });
    ws.on('error', (e) => finish(new VoiceError(502, 'Could not reach the voice service.', e.message)));
    ws.on('close', () => finish(new VoiceError(502, 'The voice service hung up early.')));
    ws.on('message', (raw) => {
      let ev: any;
      try { ev = JSON.parse(raw.toString()); } catch { return; }
      switch (ev.type) {
        case 'session.created':
          send({
            type: 'session.update',
            session: {
              type: 'realtime',
              output_modalities: ['audio'],
              instructions: directions(style),
              audio: { output: { voice: voiceId, format: { type: 'audio/pcm', rate: 24000 } } },
            },
          });
          send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `Perform this line:\n\n${text}` }] } });
          send({ type: 'response.create' });
          break;
        case 'response.output_audio.delta':
        case 'response.audio.delta': {
          const b = Buffer.from(String(ev.delta || ''), 'base64');
          size += b.length;
          if (size > MAX_AUDIO) return finish(new VoiceError(413, 'That line came out too long. Try a shorter one.'));
          chunks.push(b);
          break;
        }
        case 'response.done': {
          const status = ev.response?.status;
          if (status && status !== 'completed') return finish(new VoiceError(502, 'The voice could not finish that line.', JSON.stringify(ev.response?.status_details ?? status)));
          if (!size) return finish(new VoiceError(502, 'The voice came back silent. Try again.'));
          finish(null, { bytes: wav(Buffer.concat(chunks)), mime: 'audio/wav' });
          break;
        }
        case 'error': {
          const code = String(ev.error?.code || '');
          const detail = `${code} ${ev.error?.message || ''}`.trim();
          finish(/invalid_api_key|unauthori[sz]ed/i.test(code) ? fromStatus(401, detail) : /rate|quota/i.test(code) ? fromStatus(429, detail) : new VoiceError(502, 'The voice service rejected the line.', detail));
          break;
        }
      }
    });
  });
}

/** Speak through the older /audio/speech endpoint (retired by OpenAI on 6 Jan 2027). */
async function viaSpeech(text: string, voiceId: string, style: string): Promise<Audio> {
  let res: Response;
  try {
    res = await fetch(`${base()}/audio/speech`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: SPEECH_MODEL(), input: text, voice: voiceId, instructions: style || undefined, response_format: 'mp3' }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e: any) {
    throw new VoiceError(502, 'Could not reach the voice service.', e?.message);
  }
  if (!res.ok) throw fromStatus(res.status, (await res.text().catch(() => '')).slice(0, 2000));
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.length) throw new VoiceError(502, 'The voice came back silent. Try again.');
  if (bytes.length > MAX_AUDIO) throw new VoiceError(413, 'That line came out too long. Try a shorter one.');
  return { bytes, mime: res.headers.get('content-type')?.split(';')[0] || 'audio/mpeg' };
}

export async function synthesize(text: string, voiceId: string, style: string): Promise<Audio> {
  const mode = engine();
  if (mode === 'speech') return viaSpeech(text, voiceId, style);
  try {
    return await viaRealtime(text, voiceId, style);
  } catch (e) {
    // A rejected key or empty wallet won't be fixed by the other endpoint.
    if (mode === 'realtime' || (e instanceof VoiceError && (e.status === 503 || e.status === 429))) throw e;
    let out: Audio;
    try {
      out = await viaSpeech(text, voiceId, style);
    } catch {
      throw e;
    }
    // It worked, but only through the endpoint OpenAI switches off on 6 Jan 2027: tell the admins now.
    const why = e instanceof VoiceError ? `${e.message} ${e.detail}` : String((e as Error)?.message ?? e);
    console.warn('AI voice: Realtime API failed, used the old speech endpoint instead:', why);
    void reportError({
      source: 'server',
      message: 'AI voices are using OpenAI’s old speech service because the Realtime API failed. The old service stops working on 6 January 2027, so this needs fixing before then.',
      path: `voice fallback: ${why}`.slice(0, 300),
    });
    return out;
  }
}

voice.get('/voice/status', (_req, res) => {
  res.json({ enabled: voiceEnabled() });
});

function cleanRequest(body: any) {
  const text = str(body?.text, MAX_VOICE_TEXT + 50);
  if (!text) fail(400, 'Type what the character should say.');
  if (text.length > MAX_VOICE_TEXT) fail(400, `Keep each line under ${MAX_VOICE_TEXT} characters.`);
  const voiceId = str(body?.voice, 20).toLowerCase();
  if (!VOICE_IDS.includes(voiceId)) fail(400, 'Pick one of the listed voices.');
  return { text, voiceId, style: str(body?.style, 300), speaker: str(body?.speaker, 60) };
}

export async function speak(userId: string, campaignId: string, body: any) {
  if (!voiceEnabled()) fail(503, 'AI voices are not set up yet. Add an OPENAI_API_KEY variable on the server (Railway → Variables) to turn them on.');
  const r = cleanRequest(body);
  if (!rateLimit(`voice:${userId}`, 30, 10 * 60_000) || !rateLimit(`voice-c:${campaignId}`, 400, 24 * 60 * 60_000)) {
    fail(429, 'That is a lot of talking! Give the voices a short rest and try again soon.');
  }
  try {
    return { ...r, audio: await synthesize(r.text, r.voiceId, r.style) };
  } catch (e: any) {
    if (!(e instanceof VoiceError)) throw e;
    console.error('Voice error:', e.message, e.detail);
    if (e.status >= 500 && e.status !== 503) void reportError({ source: 'server', message: `AI voice failed: ${e.message} ${e.detail}`.slice(0, 1000), path: 'voice', userId });
    return fail(e.status, e.message);
  }
}

/** Hear a line yourself without posting it to the table. */
voice.post('/campaigns/:id/voice/preview', h(async (req, res) => {
  const m = await requireMember(req);
  const out = await speak(m.user_id, m.campaign_id, req.body);
  res.setHeader('Content-Type', out.audio.mime);
  res.setHeader('Cache-Control', 'no-store');
  res.end(out.audio.bytes);
}));

/** Speak a line to the whole table: it appears in the chat and plays for everyone. */
voice.post('/campaigns/:id/voice', h(async (req) => {
  const m = await requireMember(req);
  const out = await speak(m.user_id, m.campaign_id, req.body);
  const clipId = newId();
  await run('INSERT INTO voice_clips (id, campaign_id, mime, bytes) VALUES (?, ?, ?, ?)', clipId, m.campaign_id, out.audio.mime, out.audio.bytes);
  await run(
    `DELETE FROM voice_clips WHERE campaign_id = ? AND id NOT IN (
       SELECT id FROM voice_clips WHERE campaign_id = ? ORDER BY created_at DESC, id DESC LIMIT ${KEEP_CLIPS})`,
    m.campaign_id, m.campaign_id,
  );
  return addFeed(m.campaign_id, m.user_id, 'voice', {
    text: out.text,
    characterName: out.speaker || undefined,
    label: out.style || undefined,
    voice: { clipId, voice: out.voiceId, speaker: out.speaker || undefined },
  });
}));

voice.get('/campaigns/:id/voice/:clipId', h(async (req, res) => {
  const m = await requireMember(req);
  const clip = await one('SELECT mime, bytes FROM voice_clips WHERE id = ? AND campaign_id = ?', String(req.params.clipId), m.campaign_id);
  if (!clip) fail(404, 'That voice line has expired.');
  res.setHeader('Content-Type', clip.mime);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.end(Buffer.from(clip.bytes));
}));
