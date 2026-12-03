import { useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export const useVoiceStatus = () =>
  useQuery({ queryKey: ['voice-status'], queryFn: () => api.get<{ enabled: boolean }>('/voice/status'), staleTime: 5 * 60_000 });

export const clipUrl = (campaignId: string, clipId: string) => `/api/campaigns/${campaignId}/voice/${clipId}`;

// ---------- per-device settings ----------

interface VoiceSettings {
  /** Play character lines as soon as they arrive. */
  autoplay: boolean;
  /** Last voice and direction used for each speaker, so NPCs keep sounding the same. */
  speakers: Record<string, { voice: string; style: string }>;
}
const KEY = 'dhd.voice';
let settings: VoiceSettings = { autoplay: true, speakers: {} };
try {
  settings = { ...settings, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
} catch { /* private mode or blocked storage */ }
const subs = new Set<() => void>();

function save(patch: Partial<VoiceSettings>) {
  settings = { ...settings, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  subs.forEach((f) => f());
}

export const getVoiceSettings = () => settings;

export function useVoiceSettings() {
  const s = useSyncExternalStore((cb) => (subs.add(cb), () => void subs.delete(cb)), () => settings);
  return { ...s, set: save };
}

export function rememberSpeaker(name: string, voice: string, style: string) {
  const key = name.trim().toLowerCase();
  if (!key) return;
  const speakers = { ...settings.speakers, [key]: { voice, style } };
  // Keep the list from growing forever.
  const keys = Object.keys(speakers);
  if (keys.length > 200) delete speakers[keys[0]];
  save({ speakers });
}

export const recallSpeaker = (name: string) => settings.speakers[name.trim().toLowerCase()];

// ---------- playback: one line at a time, in order ----------

let player: HTMLAudioElement | null = null;
const queue: string[] = [];
let current: string | null = null;
const playSubs = new Set<() => void>();
const notify = () => playSubs.forEach((f) => f());

function next() {
  current = queue.shift() ?? null;
  notify();
  if (!current) return;
  player ??= new Audio();
  player.src = current;
  player.onended = next;
  player.onerror = next;
  player.play().catch(() => {
    // Browsers block sound until you've clicked on the page; the play button still works.
    current = null;
    queue.length = 0;
    notify();
  });
}

/** Queue a clip (lines play one after another instead of talking over each other). */
export function playClip(url: string) {
  if (current === url || queue.includes(url)) return;
  queue.push(url);
  if (!current) next();
}

export function stopClip() {
  queue.length = 0;
  player?.pause();
  current = null;
  notify();
}

/** The clip playing right now, so its button can show a stop icon. */
export function usePlayingClip() {
  return useSyncExternalStore((cb) => (playSubs.add(cb), () => void playSubs.delete(cb)), () => current);
}

/** Play audio you just fetched (a preview) right away. */
export function playBlob(blob: Blob) {
  stopClip();
  const url = URL.createObjectURL(blob);
  const a = new Audio(url);
  a.onended = () => URL.revokeObjectURL(url);
  return a.play();
}
