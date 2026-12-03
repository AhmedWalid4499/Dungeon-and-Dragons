import { useSyncExternalStore } from 'react';
import { api } from './api';

/**
 * Records the table from this device's microphone in 4-minute chunks and sends each
 * chunk to the server to be turned into text. It keeps going while the DM moves
 * between pages; leaving the campaign or closing the tab stops it.
 */

const CHUNK_MS = 4 * 60_000;

interface State {
  campaignId: string | null;
  recordingId: string | null;
  status: 'idle' | 'starting' | 'recording' | 'stopping';
  startedAt: number;
  uploading: number;
  failed: number;
  words: number;
  error: string;
}
let state: State = { campaignId: null, recordingId: null, status: 'idle', startedAt: 0, uploading: 0, failed: 0, words: 0, error: '' };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export const useRecorder = () => useSyncExternalStore((cb) => (subs.add(cb), () => void subs.delete(cb)), () => state);

let stream: MediaStream | null = null;
let rec: MediaRecorder | null = null;
let timer = 0;
let chunkStart = 0;
let wakeLock: any = null;
const pending: { blob: Blob; seconds: number; tries: number }[] = [];

function pickType() {
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return types.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(t)) ?? '';
}

export const canRecord = () => typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

async function upload() {
  if (state.uploading || !pending.length || !state.campaignId || !state.recordingId) return;
  const item = pending[0];
  set({ uploading: pending.length });
  try {
    const res = await fetch(`/api/campaigns/${state.campaignId}/recordings/${state.recordingId}/chunk?seconds=${Math.round(item.seconds)}`, {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': item.blob.type || 'audio/webm' }, body: item.blob,
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || `Upload failed (${res.status})`);
    pending.shift();
    set({ words: data?.words ?? state.words, error: '', failed: 0 });
  } catch (e) {
    item.tries++;
    set({ error: (e as Error).message, failed: pending.length });
    if (item.tries >= 4) pending.shift(); // give up on this piece rather than block the rest
    await new Promise((r) => setTimeout(r, 4000 * item.tries));
  } finally {
    set({ uploading: 0 });
    if (pending.length) void upload();
  }
}

function startChunk() {
  if (!stream) return;
  const type = pickType();
  rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 });
  const parts: Blob[] = [];
  chunkStart = Date.now();
  const started = chunkStart;
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  rec.onstop = () => {
    const blob = new Blob(parts, { type: rec?.mimeType || type || 'audio/webm' });
    pending.push({ blob, seconds: (Date.now() - started) / 1000, tries: 0 });
    void upload();
    if (state.status === 'recording') startChunk();
    else finish();
  };
  rec.start();
  timer = window.setTimeout(() => rec?.state === 'recording' && rec.stop(), CHUNK_MS);
}

async function finish() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  rec = null;
  try { await wakeLock?.release(); } catch { /* ignore */ }
  wakeLock = null;
  // Let the last chunk upload before telling the server we're done.
  for (let i = 0; i < 120 && pending.length; i++) await new Promise((r) => setTimeout(r, 1000));
  if (state.campaignId && state.recordingId) await api.post(`/campaigns/${state.campaignId}/recordings/${state.recordingId}/stop`).catch(() => {});
  set({ status: 'idle', recordingId: null, startedAt: 0 });
}

export async function startRecording(campaignId: string, sessionId?: string) {
  if (state.status !== 'idle') return;
  set({ status: 'starting', error: '', campaignId, words: 0 });
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    set({ status: 'idle', error: 'The microphone is blocked. Allow microphone access for this site in your browser settings, then try again.' });
    return;
  }
  try {
    const r = await api.post<{ id: string; words: number }>(`/campaigns/${campaignId}/recordings`, { sessionId });
    set({ recordingId: r.id, words: r.words, status: 'recording', startedAt: Date.now() });
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
    set({ status: 'idle', error: (e as Error).message });
    return;
  }
  try { wakeLock = await (navigator as any).wakeLock?.request('screen'); } catch { /* not supported */ }
  startChunk();
}

export function stopRecording() {
  if (state.status !== 'recording') return;
  set({ status: 'stopping' });
  clearTimeout(timer);
  if (rec?.state === 'recording') rec.stop();
  else void finish();
}

/** Seconds recorded in the chunk that is still being recorded. */
export const currentChunkSeconds = () => (state.status === 'recording' ? (Date.now() - chunkStart) / 1000 : 0);

// Keep the screen awake again after coming back to the tab.
document.addEventListener('visibilitychange', async () => {
  if (state.status === 'recording' && document.visibilityState === 'visible' && !wakeLock) {
    try { wakeLock = await (navigator as any).wakeLock?.request('screen'); } catch { /* ignore */ }
  }
});
window.addEventListener('beforeunload', (e) => {
  if (state.status === 'recording' || pending.length) { e.preventDefault(); e.returnValue = ''; }
});
