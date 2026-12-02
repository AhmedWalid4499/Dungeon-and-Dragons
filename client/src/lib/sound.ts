import { useSyncExternalStore } from 'react';

/** Per-device dice preferences. */
interface DiceSettings { sound: boolean; animate: boolean }
const KEY = 'dhd.dice';
let settings: DiceSettings = { sound: false, animate: true };
try {
  settings = { ...settings, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
} catch { /* ignore */ }
const subs = new Set<() => void>();

export function getDiceSettings() {
  return settings;
}

export function useDiceSettings() {
  const s = useSyncExternalStore((cb) => (subs.add(cb), () => void subs.delete(cb)), () => settings);
  return {
    ...s,
    set(patch: Partial<DiceSettings>) {
      settings = { ...settings, ...patch };
      try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* ignore */ }
      subs.forEach((f) => f());
      if (patch.sound) playRoll('normal', 2);
    },
  };
}

let ctx: AudioContext | null = null;
function audio() {
  const AC = window.AudioContext || (window as any).webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** A short burst of filtered noise: one die hitting the table. */
function clack(a: AudioContext, at: number, gain: number, freq: number) {
  const len = Math.floor(a.sampleRate * 0.05);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = a.createBufferSource();
  src.buffer = buf;
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = 1.4;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(a.destination);
  src.start(at);
}

function tone(a: AudioContext, at: number, freq: number, dur: number, gain = 0.12, type: OscillatorType = 'sine') {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(a.destination);
  o.start(at);
  o.stop(at + dur + 0.05);
}

/** Dice rattling across the table, plus a flourish for natural 20s and a groan for natural 1s. */
export function playRoll(kind: 'normal' | 'crit' | 'fumble' = 'normal', dice = 1) {
  if (!settings.sound) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.01;
  const hits = Math.min(14, 5 + dice * 2);
  let at = t;
  for (let i = 0; i < hits; i++) {
    at += 0.03 + Math.random() * 0.07 * (i / hits + 0.4);
    clack(a, at, 0.5 * (1 - i / hits) + 0.08, 1800 + Math.random() * 2200);
  }
  const end = at + 0.08;
  if (kind === 'crit') [784, 988, 1175, 1568].forEach((f, i) => tone(a, end + i * 0.08, f, 0.5, 0.09, 'triangle'));
  if (kind === 'fumble') {
    tone(a, end, 196, 0.35, 0.12, 'sawtooth');
    tone(a, end + 0.25, 147, 0.6, 0.12, 'sawtooth');
  }
}
