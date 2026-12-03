import { useSyncExternalStore } from 'react';
import type { Ambience } from '@shared/types';

/**
 * Background sound, made live with the Web Audio API (no audio files, nothing to
 * download, no licences). The DM picks a mood; every device plays it on its own,
 * at its own volume.
 */

// ---------- per-device settings + state ----------

interface State { mood: string | null; dmVolume: number; muted: boolean; volume: number; blocked: boolean; playing: boolean }
const KEY = 'dhd.ambience';
let state: State = { mood: null, dmVolume: 0.6, muted: false, volume: 0.8, blocked: false, playing: false };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  if (typeof saved.muted === 'boolean') state.muted = saved.muted;
  if (typeof saved.volume === 'number') state.volume = Math.max(0, Math.min(1, saved.volume));
} catch { /* private mode */ }
const subs = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify({ muted: state.muted, volume: state.volume })); } catch { /* ignore */ }
  subs.forEach((f) => f());
}
export const useAmbience = () => useSyncExternalStore((cb) => (subs.add(cb), () => void subs.delete(cb)), () => state);

// ---------- audio plumbing ----------

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let current: { mood: string; stop: () => void } | null = null;
let buffers: { white: AudioBuffer; pink: AudioBuffer; brown: AudioBuffer } | null = null;
let reverbBuf: AudioBuffer | null = null;

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
  }
  return ctx!;
}

function makeBuffers(c: AudioContext) {
  if (buffers) return buffers;
  const len = c.sampleRate * 4;
  const mk = () => c.createBuffer(1, len, c.sampleRate);
  const white = mk(), pink = mk(), brown = mk();
  const w = white.getChannelData(0), p = pink.getChannelData(0), b = brown.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < len; i++) {
    const r = Math.random() * 2 - 1;
    w[i] = r;
    b0 = 0.99886 * b0 + r * 0.0555179; b1 = 0.99332 * b1 + r * 0.0750759; b2 = 0.969 * b2 + r * 0.153852;
    b3 = 0.8665 * b3 + r * 0.3104856; b4 = 0.55 * b4 + r * 0.5329522; b5 = -0.7616 * b5 - r * 0.016898;
    p[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + r * 0.5362) * 0.11;
    b6 = r * 0.115926;
    last = (last + 0.02 * r) / 1.02;
    b[i] = last * 3.5;
  }
  buffers = { white, pink, brown };
  return buffers;
}

function makeReverb(c: AudioContext) {
  if (reverbBuf) return reverbBuf;
  const len = Math.floor(c.sampleRate * 3);
  reverbBuf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = reverbBuf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
  }
  return reverbBuf;
}

/** Everything a mood needs, and cleans up after itself. */
class Kit {
  timers: number[] = [];
  sources: AudioScheduledSourceNode[] = [];
  out: GainNode;
  wet: GainNode;
  stopped = false;
  constructor(public c: AudioContext, dest: AudioNode) {
    this.out = c.createGain();
    this.out.connect(dest);
    const verb = c.createConvolver();
    verb.buffer = makeReverb(c);
    this.wet = c.createGain();
    this.wet.gain.value = 0.9;
    this.wet.connect(verb).connect(this.out);
    makeBuffers(c);
  }
  get now() { return this.c.currentTime; }
  start<T extends AudioScheduledSourceNode>(n: T, at = this.now) { n.start(at); this.sources.push(n); return n; }
  gain(v: number, to: AudioNode = this.out) { const g = this.c.createGain(); g.gain.value = v; g.connect(to); return g; }
  filter(type: BiquadFilterType, freq: number, q = 0.7, to?: AudioNode) {
    const f = this.c.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    if (to) f.connect(to);
    return f;
  }
  /** A looping noise bed. */
  noise(kind: 'white' | 'pink' | 'brown', level: number, chain: BiquadFilterNode[] = [], to: AudioNode = this.out) {
    const s = this.c.createBufferSource();
    s.buffer = buffers![kind];
    s.loop = true;
    s.loopStart = Math.random() * 3;
    const g = this.gain(level, to);
    let node: AudioNode = s;
    for (const f of chain) { node.connect(f); node = f; }
    node.connect(g);
    this.start(s, this.now + Math.random() * 0.05);
    return g;
  }
  /** Slowly wobble a parameter. */
  lfo(param: AudioParam, rate: number, depth: number, type: OscillatorType = 'sine') {
    const o = this.c.createOscillator();
    o.type = type; o.frequency.value = rate;
    const g = this.c.createGain(); g.gain.value = depth;
    o.connect(g).connect(param);
    this.start(o);
  }
  /** Drift a parameter to random values within a range. */
  drift(param: AudioParam, min: number, max: number, everyMs: [number, number]) {
    this.every(everyMs, () => param.linearRampToValueAtTime(min + Math.random() * (max - min), this.now + (everyMs[0] / 1000)));
  }
  /** Run something at random intervals. */
  every([min, max]: [number, number], fn: () => void, firstSoon = false) {
    const go = (delay: number) => {
      const id = window.setTimeout(() => {
        if (this.stopped) return;
        if (document.visibilityState === 'visible' || this.c.state === 'running') fn();
        go(min + Math.random() * (max - min));
      }, delay);
      this.timers.push(id);
      if (this.timers.length > 50) this.timers.splice(0, 25);
    };
    go(firstSoon ? 50 : min + Math.random() * (max - min));
  }
  /** Steady beat: fn(step, time) is called ahead of time for exact timing. */
  sequence(stepSec: number, fn: (step: number, at: number) => void) {
    let next = this.now + 0.2;
    let step = 0;
    const id = window.setInterval(() => {
      if (this.stopped) return;
      while (next < this.now + 0.3) {
        fn(step++, next);
        next += stepSec;
      }
      if (next < this.now) next = this.now + 0.05; // tab was asleep
    }, 60);
    this.timers.push(id as unknown as number);
  }
  /** A single note with a quick attack and a decay. */
  tone(freq: number, { type = 'sine' as OscillatorType, at = this.now, attack = 0.005, decay = 0.6, level = 0.1, to = this.out as AudioNode, glide = 0, wet = 0 } = {}) {
    const o = this.c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, glide), at + decay);
    const g = this.c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    o.connect(g).connect(to);
    if (wet) { const w = this.c.createGain(); w.gain.value = wet; g.connect(w).connect(this.wet); }
    o.start(at);
    o.stop(at + attack + decay + 0.05);
  }
  /** A short burst of filtered noise (crackles, drips, thunder, drums). */
  burst({ kind = 'white' as 'white' | 'pink' | 'brown', at = this.now, attack = 0.002, decay = 0.05, level = 0.1, type = 'bandpass' as BiquadFilterType, freq = 2000, q = 1, wet = 0, to = this.out as AudioNode }) {
    const s = this.c.createBufferSource();
    s.buffer = buffers![kind];
    const f = this.filter(type, freq, q);
    const g = this.c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    s.connect(f).connect(g).connect(to);
    if (wet) { const w = this.c.createGain(); w.gain.value = wet; g.connect(w).connect(this.wet); }
    s.start(at, Math.random() * 3);
    s.stop(at + attack + decay + 0.05);
  }
  pluck(freq: number, at = this.now, level = 0.08, wet = 0.5) {
    this.tone(freq, { type: 'triangle', at, decay: 1.6, level, wet });
    this.tone(freq * 2, { type: 'sine', at, decay: 0.5, level: level * 0.3, wet });
  }
  bell(freq: number, at = this.now, level = 0.05, wet = 0.6) {
    this.tone(freq, { at, decay: 1.8, level, wet });
    this.tone(freq * 2.76, { at, decay: 0.6, level: level * 0.35, wet });
    this.tone(freq * 5.4, { at, decay: 0.25, level: level * 0.15, wet });
  }
  chirp(at = this.now, base = 2600) {
    const n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const f = base * (0.85 + Math.random() * 0.5);
      this.tone(f, { at: at + i * (0.08 + Math.random() * 0.05), attack: 0.01, decay: 0.07, level: 0.025, glide: f * (1.2 + Math.random() * 0.5), wet: 0.3 });
    }
  }
  clink(at = this.now) {
    const f = 2200 + Math.random() * 1600;
    this.tone(f, { at, decay: 0.25, level: 0.018, wet: 0.4 });
    this.tone(f * 1.48, { at, decay: 0.18, level: 0.01, wet: 0.4 });
  }
  stop() {
    this.stopped = true;
    this.timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
    const end = this.now + 1.6;
    this.out.gain.setTargetAtTime(0, this.now, 0.4);
    window.setTimeout(() => {
      for (const s of this.sources) { try { s.stop(); } catch { /* already stopped */ } }
      this.out.disconnect();
    }, Math.max(0, (end - this.now) * 1000) + 200);
  }
}

const NOTE = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];

const MOODS: Record<string, (k: Kit) => void> = {
  suburb(k) {
    const breeze = k.noise('pink', 0.05, [k.filter('lowpass', 700)]);
    k.lfo(breeze.gain, 0.07, 0.025);
    k.every([600, 2600], () => k.chirp(k.now, pick([2400, 3000, 3600])), true);
    // A lawn sprinkler somewhere down the street.
    k.every([9000, 18000], () => { for (let i = 0; i < 22; i++) k.burst({ at: k.now + i * 0.16, decay: 0.03, level: 0.012, type: 'highpass', freq: 5000 }); });
    k.every([14000, 30000], () => k.tone(NOTE(pick([79, 76, 81])), { decay: 0.9, level: 0.012, wet: 0.6 })); // a distant bicycle bell
  },
  kitchen(k) {
    k.noise('brown', 0.07, [k.filter('lowpass', 350)]);
    const kettle = k.noise('white', 0.006, [k.filter('bandpass', 2400, 6)]);
    k.lfo(kettle.gain, 0.05, 0.005);
    k.sequence(1, (i, at) => k.burst({ at, decay: 0.015, level: 0.035, type: 'highpass', freq: i % 2 ? 2600 : 3400 }));
    k.every([3000, 9000], () => k.clink());
    k.every([6000, 15000], () => k.burst({ kind: 'pink', decay: 0.35, level: 0.03, type: 'bandpass', freq: 900, q: 2, wet: 0.3 })); // a pot set down
  },
  tavern(k) {
    k.noise('brown', 0.06, [k.filter('lowpass', 250)]);
    for (const f of [320, 480, 650, 900]) {
      const g = k.noise('pink', 0.03, [k.filter('bandpass', f, 2.2)]);
      k.drift(g.gain, 0.005, 0.05, [250, 600]);
    }
    k.every([1200, 4500], () => k.clink());
    k.every([4000, 12000], () => k.burst({ kind: 'pink', attack: 0.05, decay: 0.6, level: 0.05, type: 'bandpass', freq: 500, q: 1.5 })); // a laugh
    // A lute in the corner.
    const scale = [62, 64, 66, 69, 71, 74, 76, 78];
    let phrase = 0;
    k.sequence(0.36, (i, at) => {
      if (i % 16 === 0) phrase = Math.floor(Math.random() * 3);
      if (i % 16 > 11 || Math.random() < 0.25) return;
      k.pluck(NOTE(scale[(phrase * 2 + Math.floor(Math.random() * 5)) % scale.length]), at, 0.035, 0.5);
      if (i % 4 === 0) k.pluck(NOTE(50 + phrase * 2), at, 0.03, 0.4);
    });
  },
  forest(k) {
    const wind = k.noise('pink', 0.05, [k.filter('lowpass', 600)]);
    k.lfo(wind.gain, 0.05, 0.03);
    const leaves = k.noise('white', 0.008, [k.filter('bandpass', 3500, 0.8)]);
    k.drift(leaves.gain, 0.002, 0.014, [800, 2000]);
    const brook = k.noise('white', 0.02, [k.filter('bandpass', 1300, 0.6)]);
    k.drift(brook.gain, 0.012, 0.03, [80, 200]);
    k.every([800, 3500], () => k.chirp(k.now, pick([1800, 2600, 3400, 4200])), true);
    k.every([12000, 25000], () => { for (let i = 0; i < 2; i++) k.tone(NOTE(pick([72, 76])), { at: k.now + i * 0.45, attack: 0.04, decay: 0.35, level: 0.02, wet: 0.5 }); }); // a cuckoo
  },
  fire(k) {
    const roar = k.noise('brown', 0.14, [k.filter('lowpass', 220)]);
    k.drift(roar.gain, 0.09, 0.18, [400, 900]);
    k.every([30, 260], () => k.burst({ decay: 0.005 + Math.random() * 0.02, level: 0.01 + Math.random() * 0.05, type: 'highpass', freq: 1500 + Math.random() * 3000 }));
    k.every([2000, 6000], () => k.burst({ decay: 0.04, level: 0.12, type: 'bandpass', freq: 1200, q: 0.8 })); // a pop
  },
  cellar(k) {
    for (const [f, l] of [[55, 0.05], [58.3, 0.04], [77.8, 0.015]] as const) {
      const o = k.c.createOscillator(); o.frequency.value = f;
      o.connect(k.gain(l)); k.start(o);
    }
    k.noise('brown', 0.04, [k.filter('lowpass', 180)]);
    k.every([1500, 5000], () => {
      const f = 900 + Math.random() * 900;
      k.tone(f, { decay: 0.12, level: 0.04, glide: f * 1.6, wet: 0.9 });
    }, true);
    k.every([9000, 22000], () => {
      const s = k.c.createOscillator(); s.type = 'sawtooth'; s.frequency.value = 90 + Math.random() * 40;
      const f = k.filter('bandpass', 400, 6);
      f.frequency.setValueAtTime(300, k.now); f.frequency.linearRampToValueAtTime(900, k.now + 1.2);
      const g = k.c.createGain(); g.gain.setValueAtTime(0.0001, k.now); g.gain.exponentialRampToValueAtTime(0.025, k.now + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, k.now + 1.4);
      s.connect(f).connect(g).connect(k.out); g.connect(k.wet);
      s.start(); s.stop(k.now + 1.5);
    }); // a creaking door
  },
  rain(k) {
    k.noise('pink', 0.22, [k.filter('highpass', 500), k.filter('lowpass', 7000)]);
    k.noise('white', 0.04, [k.filter('highpass', 3500)]);
    k.noise('brown', 0.05, [k.filter('lowpass', 150)]);
    k.every([40, 180], () => k.tone(2000 + Math.random() * 3000, { decay: 0.02, level: 0.006 + Math.random() * 0.01 }));
  },
  storm(k) {
    MOODS.rain(k);
    const bp = k.filter('bandpass', 600, 1.2);
    const wind = k.noise('pink', 0.12, [bp]);
    k.lfo(bp.frequency, 0.08, 400);
    k.lfo(wind.gain, 0.11, 0.06);
    k.every([8000, 22000], () => {
      k.burst({ at: k.now, decay: 0.25, level: 0.12, type: 'lowpass', freq: 2500 }); // the crack
      k.burst({ kind: 'brown', at: k.now + 0.05 + Math.random() * 0.4, attack: 0.08 + Math.random() * 0.4, decay: 3 + Math.random() * 4, level: 0.7, type: 'lowpass', freq: 120 + Math.random() * 180, wet: 0.4 });
    }, true);
  },
  wind(k) {
    for (const [rate, base] of [[0.06, 500], [0.09, 900]] as const) {
      const bp = k.filter('bandpass', base, 1.5);
      const g = k.noise('pink', 0.12, [bp]);
      k.lfo(bp.frequency, rate, base * 0.6);
      k.drift(g.gain, 0.03, 0.16, [1500, 3500]);
    }
    const o = k.c.createOscillator(); o.frequency.value = 820;
    k.lfo(o.frequency, 0.13, 120);
    const g = k.gain(0);
    o.connect(g); k.start(o);
    k.drift(g.gain, 0, 0.006, [2000, 5000]);
  },
  calm(k) {
    const prog = [[50, 57, 62, 66, 69], [47, 54, 59, 62, 66], [43, 50, 55, 59, 62], [45, 52, 57, 61, 64]];
    k.sequence(0.3, (i, at) => {
      const chord = prog[Math.floor(i / 16) % prog.length];
      const n = i % 16;
      const order = [0, 1, 2, 3, 4, 3, 2, 1, 0, 2, 4, 3, 1, 2, 3, 4];
      k.pluck(NOTE(chord[order[n]] + 12), at, 0.04, 0.7);
      if (n === 0) k.tone(NOTE(chord[0]), { type: 'sine', at, attack: 0.8, decay: 4, level: 0.03, wet: 0.5 });
    });
  },
  mystery(k) {
    const tune = [81, 76, 72, 76, 79, 76, 72, 71, 81, 76, 72, 76, 77, 76, 74, 76];
    k.sequence(0.45, (i, at) => {
      const n = tune[i % tune.length] + (Math.floor(i / 32) % 2 ? -12 : 0);
      if (i % 16 === 15) return;
      k.bell(NOTE(n) * (1 + (Math.random() - 0.5) * 0.004), at, 0.04, 0.8);
      if (i % 8 === 0) k.tone(NOTE(45), { at, attack: 0.5, decay: 3, level: 0.025, wet: 0.6 });
    });
  },
  tense(k) {
    const o = k.c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 55;
    const lp = k.filter('lowpass', 180, 4);
    k.lfo(lp.frequency, 0.08, 80);
    o.connect(lp).connect(k.gain(0.05)); k.start(o);
    for (const f of [880, 932]) {
      const s = k.c.createOscillator(); s.frequency.value = f;
      const g = k.gain(0.004);
      k.lfo(g.gain, 6, 0.003);
      s.connect(g); k.start(s);
    }
    k.sequence(0.9, (_, at) => {
      k.tone(70, { at, decay: 0.16, level: 0.22, glide: 40 });
      k.tone(65, { at: at + 0.22, decay: 0.18, level: 0.15, glide: 38 });
    });
  },
  battle(k) {
    const bass = [38, 38, 41, 38, 36, 38, 43, 41];
    k.sequence(0.25, (i, at) => {
      const s = i % 16;
      if (s % 4 === 0 || s === 10) k.tone(120, { at, decay: 0.3, level: 0.35, glide: 42 }); // drum
      if (s === 4 || s === 12) k.burst({ at, decay: 0.18, level: 0.12, type: 'bandpass', freq: 220, q: 1.2, wet: 0.3 }); // tom
      if (s % 2 === 1) k.burst({ at, decay: 0.03, level: 0.02, type: 'highpass', freq: 6000 });
      if (s % 2 === 0) k.tone(NOTE(bass[(s / 2) % bass.length]), { type: 'sawtooth', at, decay: 0.22, level: 0.03 });
      if (i % 64 === 0) k.burst({ at, decay: 1.4, level: 0.05, type: 'highpass', freq: 5000, wet: 0.5 }); // cymbal
    });
  },
};

function applyVolume() {
  if (!ctx || !master) return;
  const v = state.muted ? 0 : state.dmVolume * state.volume * 0.9;
  master.gain.setTargetAtTime(v, ctx.currentTime, 0.3);
}

function startMood(mood: string) {
  const c = audio();
  current?.stop();
  current = null;
  const make = MOODS[mood];
  if (!make) return;
  const kit = new Kit(c, master!);
  kit.out.gain.value = 0;
  kit.out.gain.setTargetAtTime(1, c.currentTime, 0.8);
  try { make(kit); } catch (e) { console.warn('Ambience failed', e); }
  current = { mood, stop: () => kit.stop() };
}

async function sync() {
  const want = !state.muted && state.mood ? state.mood : null;
  if (!want) {
    current?.stop();
    current = null;
    set({ playing: false, blocked: false });
    return;
  }
  const c = audio();
  if (c.state !== 'running') {
    try { await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 300))]); } catch { /* needs a tap */ }
  }
  if (c.state !== 'running') { set({ blocked: true, playing: false }); return; }
  if (current?.mood !== want) startMood(want);
  applyVolume();
  set({ blocked: false, playing: true });
}

/** Called whenever the campaign's mood changes. */
export function setAmbience(a: Ambience | null) {
  if (state.mood === (a?.mood ?? null) && state.dmVolume === (a?.volume ?? state.dmVolume)) return;
  set({ mood: a?.mood ?? null, dmVolume: a?.volume ?? state.dmVolume });
  void sync();
}

/** Browsers only allow sound after a tap: call this from one. */
export function unlockAmbience() {
  void audio().resume().then(sync);
}

export function setAmbienceVolume(volume: number) { set({ volume }); applyVolume(); }
export function setAmbienceMuted(muted: boolean) { set({ muted }); if (!muted) unlockAmbience(); else void sync(); }

/** Leaving the campaign: go quiet. */
export function stopAmbience() { setAmbience(null); }

/** Preview a mood on this device only (the DM trying moods out). */
export function previewMood(mood: string | null) {
  if (!mood) { void sync(); return; }
  const c = audio();
  void c.resume().then(() => { startMood(mood); master!.gain.setTargetAtTime(0.5 * state.volume, c.currentTime, 0.2); });
}
