import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Maximize, Minus, Plus } from 'lucide-react';
import type { BattleMap, CombatState, Combatant, MapToken } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { getSocket, useSocketEvent } from '../lib/socket';
import { GEN_CELL_PX, renderGenerated } from '../lib/mapgen';
import { cx } from './ui';

/** World units per grid cell. */
export const CELL = 64;

export type MapTool = 'select' | 'ruler' | 'ping' | 'reveal' | 'hide';

// ---------- fog bitset helpers ----------

export function decodeFog(b64: string, cells: number): Uint8Array {
  const out = new Uint8Array(Math.ceil(cells / 8));
  if (!b64) return out;
  try {
    const bin = atob(b64);
    for (let i = 0; i < Math.min(bin.length, out.length); i++) out[i] = bin.charCodeAt(i);
  } catch {
    /* corrupt fog: treat as all hidden */
  }
  return out;
}
export function encodeFog(bits: Uint8Array) {
  let s = '';
  for (let i = 0; i < bits.length; i++) s += String.fromCharCode(bits[i]);
  return btoa(s);
}
export const fogGet = (bits: Uint8Array, i: number) => (bits[i >> 3] & (1 << (i & 7))) !== 0;
const fogSet = (bits: Uint8Array, i: number, v: boolean) => {
  if (v) bits[i >> 3] |= 1 << (i & 7);
  else bits[i >> 3] &= ~(1 << (i & 7));
};
export const fogAll = (cells: number, revealed: boolean) => encodeFog(new Uint8Array(Math.ceil(cells / 8)).fill(revealed ? 255 : 0));

// ---------- cache helpers ----------

export function patchTokenInCache(qc: ReturnType<typeof useQueryClient>, campaignId: string, mapId: string, token: MapToken, removed = false) {
  qc.setQueryData<BattleMap[]>(keys.maps(campaignId), (old) =>
    old?.map((m) => {
      if (m.id !== mapId) return m;
      const rest = m.tokens.filter((t) => t.id !== token.id);
      if (removed) return { ...m, tokens: rest };
      const exists = m.tokens.some((t) => t.id === token.id);
      return { ...m, tokens: exists ? m.tokens.map((t) => (t.id === token.id ? token : t)) : [...m.tokens, token] };
    }),
  );
}

const genCache = new Map<string, HTMLCanvasElement>();
function generated(style: any, seed: number, cols: number, rows: number) {
  const key = `${style}:${seed}:${cols}:${rows}`;
  let c = genCache.get(key);
  if (!c) {
    c = renderGenerated(style, seed, cols, rows);
    if (genCache.size > 12) genCache.delete(genCache.keys().next().value!);
    genCache.set(key, c);
  }
  return c;
}

// ---------- background ----------

function Background({ map }: { map: BattleMap }) {
  const holder = useRef<HTMLDivElement>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const bg = map.background;
  const src = bg.kind === 'image' ? `/api/images/${bg.imageId}` : bg.kind === 'url' ? bg.url : null;
  useEffect(() => {
    setNat(null);
    setFailed(false);
  }, [src]);
  useLayoutEffect(() => {
    const el = holder.current;
    if (!el || bg.kind !== 'generated') return;
    const c = generated(bg.style, bg.seed, map.cols, map.rows);
    c.style.width = `${(c.width * CELL) / GEN_CELL_PX}px`;
    c.style.height = `${(c.height * CELL) / GEN_CELL_PX}px`;
    c.style.display = 'block';
    el.replaceChildren(c);
    return () => el.replaceChildren();
  }, [bg.kind, (bg as any).style, (bg as any).seed, map.cols, map.rows]);

  if (bg.kind === 'generated') return <div ref={holder} className="absolute left-0 top-0" />;
  if (!src) return null;
  const k = CELL / map.cellPx;
  return (
    <>
      <img
        src={src}
        alt=""
        draggable={false}
        referrerPolicy="no-referrer"
        onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        onError={() => setFailed(true)}
        className="pointer-events-none absolute max-w-none select-none"
        style={{
          left: -map.offsetX * k,
          top: -map.offsetY * k,
          width: nat ? nat.w * k : undefined,
          height: nat ? nat.h * k : undefined,
          opacity: nat ? 1 : 0,
          transition: 'opacity .3s',
        }}
      />
      {failed && (
        <div className="absolute left-4 top-4 rounded-xl bg-bad/20 px-3 py-2 text-sm text-bad">
          The map image could not be loaded.{bg.kind === 'url' ? ' The site hosting it may block sharing; try downloading it and uploading it instead.' : ''}
        </div>
      )}
    </>
  );
}

// ---------- stage ----------

interface Ping { id: number; x: number; y: number; color: string; from: string }
interface Ruler { from: [number, number]; to: [number, number]; name?: string }

export function MapStage({
  map, campaignId, isDm, myCharacterId, myColor = '#d4a23a', myName, combat, tool, brush = 1, selectedId, onSelect, onFogPaint, portraits,
}: {
  map: BattleMap;
  campaignId: string;
  isDm: boolean;
  myCharacterId?: string | null;
  myColor?: string;
  myName: string;
  combat?: CombatState;
  tool: MapTool;
  brush?: number;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  /** DM painted fog; called with the new bitset once a stroke ends. */
  onFogPaint?: (revealed: string) => void;
  /** Character id → portrait image id, drawn on party tokens. */
  portraits?: Record<string, string>;
}) {
  const qc = useQueryClient();
  const box = useRef<HTMLDivElement>(null);
  const fogCanvas = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, s: 0.6 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; x: number; y: number } | null>(null);
  const [pings, setPings] = useState<Ping[]>([]);
  const [ruler, setRuler] = useState<Ruler | null>(null);
  const [remoteRulers, setRemoteRulers] = useState<Record<string, Ruler>>({});
  const cells = map.cols * map.rows;
  const [fog, setFog] = useState(() => decodeFog(map.fog.revealed, cells));
  const painting = useRef(false);
  const fogRef = useRef(fog);
  fogRef.current = fog;
  const W = map.cols * CELL;
  const H = map.rows * CELL;
  const gridPath = useMemo(() => {
    let d = '';
    for (let x = 0; x <= map.cols; x++) d += `M${x * CELL} 0V${H}`;
    for (let y = 0; y <= map.rows; y++) d += `M0 ${y * CELL}H${W}`;
    return d;
  }, [map.cols, map.rows, W, H]);

  // Keep local fog in sync with the server unless we're mid-stroke.
  useEffect(() => {
    if (!painting.current) setFog(decodeFog(map.fog.revealed, cells));
  }, [map.fog.revealed, cells]);

  // Draw fog.
  useEffect(() => {
    const c = fogCanvas.current;
    if (!c) return;
    c.width = map.cols;
    c.height = map.rows;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    if (!map.fog.enabled) return;
    g.fillStyle = isDm ? 'rgba(10,12,20,0.55)' : '#07080b';
    for (let i = 0; i < cells; i++) if (!fogGet(fog, i)) g.fillRect(i % map.cols, Math.floor(i / map.cols), 1, 1);
  }, [fog, map.fog.enabled, map.cols, map.rows, cells, isDm]);

  // Fit the map to the screen when it first appears.
  const fit = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const s = Math.min(el.clientWidth / W, el.clientHeight / H) * 0.94;
    setView({ s, x: (el.clientWidth - W * s) / 2, y: (el.clientHeight - H * s) / 2 });
  }, [W, H]);
  useLayoutEffect(fit, [map.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wheel zoom (native listener so we can preventDefault).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  function zoomAt(px: number, py: number, factor: number) {
    setView((v) => {
      const s = Math.max(0.1, Math.min(4, v.s * factor));
      const k = s / v.s;
      return { s, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  }

  const toWorld = (clientX: number, clientY: number) => {
    const rect = box.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - rect.left - v.x) / v.s, y: (clientY - rect.top - v.y) / v.s };
  };
  const toCell = (wx: number, wy: number): [number, number] => [Math.floor(wx / CELL), Math.floor(wy / CELL)];

  // ---------- live events ----------

  useSocketEvent(
    'map:ping',
    useCallback((p: { mapId: string; x: number; y: number; color: string; from: string }) => {
      if (p.mapId !== map.id) return;
      const id = Math.random();
      setPings((list) => [...list.slice(-8), { id, x: p.x, y: p.y, color: p.color || '#e9b44c', from: p.from }]);
      setTimeout(() => setPings((list) => list.filter((x) => x.id !== id)), 2200);
    }, [map.id]),
  );
  useSocketEvent(
    'map:ruler',
    useCallback((p: { mapId: string; userId: string; from?: [number, number]; to: [number, number] | null; name: string }) => {
      if (p.mapId !== map.id) return;
      setRemoteRulers((r) => {
        const next = { ...r };
        if (!p.to || !p.from) delete next[p.userId];
        else next[p.userId] = { from: p.from, to: p.to, name: p.name };
        return next;
      });
    }, [map.id]),
  );

  const lastRulerEmit = useRef(0);
  function emitRuler(r: Ruler | null) {
    const t = Date.now();
    if (r && t - lastRulerEmit.current < 60) return;
    lastRulerEmit.current = t;
    getSocket().emit('map:ruler', { campaignId, mapId: map.id, from: r?.from, to: r?.to ?? null });
  }

  function ping(wx: number, wy: number) {
    getSocket().emit('map:ping', { campaignId, mapId: map.id, x: wx, y: wy, color: myColor });
  }

  // ---------- tokens ----------

  const combatById = useMemo(() => new Map((combat?.combatants ?? []).map((c) => [c.id, c])), [combat]);
  const combatByChar = useMemo(() => new Map((combat?.combatants ?? []).filter((c) => c.characterId).map((c) => [c.characterId!, c])), [combat]);
  const combatantFor = (t: MapToken): Combatant | undefined => (t.combatantId && combatById.get(t.combatantId)) || (t.characterId ? combatByChar.get(t.characterId) : undefined);
  const canMove = (t: MapToken) => isDm || (!!myCharacterId && t.characterId === myCharacterId);

  const visibleTokens = map.tokens.filter((t) => {
    if (isDm || !map.fog.enabled || t.characterId === myCharacterId) return true;
    // Players don't see tokens standing in fog.
    for (let dy = 0; dy < t.size; dy++)
      for (let dx = 0; dx < t.size; dx++) {
        const cx = t.x + dx;
        const cy = t.y + dy;
        if (cx >= 0 && cy >= 0 && cx < map.cols && cy < map.rows && fogGet(fog, cy * map.cols + cx)) return true;
      }
    return false;
  });

  async function moveToken(t: MapToken, x: number, y: number) {
    const nx = Math.max(0, Math.min(map.cols - t.size, x));
    const ny = Math.max(0, Math.min(map.rows - t.size, y));
    if (nx === t.x && ny === t.y) return;
    const prev = t;
    patchTokenInCache(qc, campaignId, map.id, { ...t, x: nx, y: ny });
    try {
      await api.patch(`/campaigns/${campaignId}/maps/${map.id}/tokens/${t.id}`, { x: nx, y: ny });
    } catch (e) {
      patchTokenInCache(qc, campaignId, map.id, prev);
      toast.error(errMsg(e));
    }
  }

  // ---------- pointer handling ----------

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<
    | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean }
    | { kind: 'pinch'; d: number; s: number; mx: number; my: number; vx: number; vy: number }
    | { kind: 'token'; t: MapToken; moved: boolean }
    | { kind: 'ruler' }
    | { kind: 'paint'; reveal: boolean }
    | null
  >(null);

  function paintAt(wx: number, wy: number, reveal: boolean) {
    const [cx, cy] = toCell(wx, wy);
    const r = Math.floor(brush / 2);
    setFog((old) => {
      const bits = new Uint8Array(old);
      let changed = false;
      for (let y = cy - r; y <= cy + r; y++)
        for (let x = cx - r; x <= cx + r; x++) {
          if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) continue;
          const i = y * map.cols + x;
          if (fogGet(bits, i) !== reveal) {
            fogSet(bits, i, reveal);
            changed = true;
          }
        }
      return changed ? bits : old;
    });
  }

  function onPointerDown(e: React.PointerEvent) {
    if (e.button === 2) return;
    box.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      // Two fingers: pinch-zoom, cancelling whatever one finger started.
      const [a, b] = [...pointers.current.values()];
      const rect = box.current!.getBoundingClientRect();
      if (gesture.current?.kind === 'token') setDrag(null);
      gesture.current = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), s: view.s, mx: (a.x + b.x) / 2 - rect.left, my: (a.y + b.y) / 2 - rect.top, vx: view.x, vy: view.y };
      return;
    }
    if (pointers.current.size > 2) return;
    const w = toWorld(e.clientX, e.clientY);
    const panButton = e.button === 1 || e.shiftKey;
    if (!panButton && tool === 'select') {
      const id = (e.target as HTMLElement).closest('[data-token]')?.getAttribute('data-token');
      const t = id ? map.tokens.find((x) => x.id === id) : undefined;
      if (t) {
        onSelect?.(isDm ? t.id : null);
        if (canMove(t)) {
          gesture.current = { kind: 'token', t, moved: false };
          setDrag({ id: t.id, dx: w.x - t.x * CELL, dy: w.y - t.y * CELL, x: t.x * CELL, y: t.y * CELL });
        }
        return;
      }
    }
    if (!panButton && tool === 'ruler') {
      const c = toCell(w.x, w.y);
      gesture.current = { kind: 'ruler' };
      setRuler({ from: c, to: c });
      return;
    }
    if (!panButton && tool === 'ping') {
      ping(w.x, w.y);
      return;
    }
    if (!panButton && (tool === 'reveal' || tool === 'hide') && isDm) {
      painting.current = true;
      gesture.current = { kind: 'paint', reveal: tool === 'reveal' };
      paintAt(w.x, w.y, tool === 'reveal');
      return;
    }
    gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'pinch') {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      const s = Math.max(0.1, Math.min(4, (g.s * Math.hypot(a.x - b.x, a.y - b.y)) / g.d));
      const k = s / g.s;
      setView({ s, x: g.mx - (g.mx - g.vx) * k, y: g.my - (g.my - g.vy) * k });
      return;
    }
    if (g.kind === 'pan') {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) g.moved = true;
      setView((v) => ({ ...v, x: g.vx + dx, y: g.vy + dy }));
      return;
    }
    const w = toWorld(e.clientX, e.clientY);
    if (g.kind === 'token') {
      g.moved = true;
      setDrag((d) => (d ? { ...d, x: w.x - d.dx, y: w.y - d.dy } : d));
    } else if (g.kind === 'ruler') {
      const c = toCell(w.x, w.y);
      setRuler((r) => {
        if (!r || (r.to[0] === c[0] && r.to[1] === c[1])) return r;
        const next = { ...r, to: c };
        emitRuler(next);
        return next;
      });
    } else if (g.kind === 'paint') {
      paintAt(w.x, w.y, g.reveal);
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0 && g?.kind === 'pinch') {
      // Lifting one finger from a pinch: keep panning with the remaining one.
      const [p] = [...pointers.current.values()];
      gesture.current = { kind: 'pan', sx: p.x, sy: p.y, vx: viewRef.current.x, vy: viewRef.current.y, moved: true };
      return;
    }
    gesture.current = null;
    if (!g) return;
    if (g.kind === 'pan' && !g.moved && tool === 'select') onSelect?.(null);
    if (g.kind === 'token') {
      if (drag && g.moved) moveToken(g.t, Math.round(drag.x / CELL), Math.round(drag.y / CELL));
      setDrag(null);
    }
    if (g.kind === 'ruler') {
      emitRuler(null);
      setTimeout(() => setRuler(null), 1200);
    }
    if (g.kind === 'paint') {
      painting.current = false;
      onFogPaint?.(encodeFog(fogRef.current));
    }
  }

  function onDoubleClick(e: React.MouseEvent) {
    if (tool !== 'select') return;
    if ((e.target as HTMLElement).closest('[data-token]')) return;
    const w = toWorld(e.clientX, e.clientY);
    ping(w.x, w.y);
  }

  // Keyboard: arrow keys nudge the selected (or your own) token.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (!d) return;
      const t = map.tokens.find((x) => (selectedId ? x.id === selectedId : !isDm && x.characterId === myCharacterId));
      if (!t || !canMove(t)) return;
      e.preventDefault();
      moveToken(t, t.x + d[0], t.y + d[1]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const cursor = tool === 'select' ? (gesture.current?.kind === 'pan' ? 'grabbing' : 'grab') : tool === 'ruler' || tool === 'ping' ? 'crosshair' : 'cell';
  const rulers = [...(ruler ? [{ ...ruler, name: myName }] : []), ...Object.values(remoteRulers)];
  const current = combat?.active ? combat.currentId : null;

  return (
    <div
      ref={box}
      className="relative h-full w-full select-none overflow-hidden bg-[#07080b]"
      style={{ touchAction: 'none', cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => e.preventDefault()}
      role="application"
      aria-label={`Battle map: ${map.name}`}
    >
      <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`, width: W, height: H }}>
        <div className="absolute inset-0 overflow-hidden bg-[#1a1d24] shadow-[0_0_0_1px_rgba(255,255,255,0.08),0_30px_80px_-20px_rgba(0,0,0,0.9)]">
          <Background map={map} />
          {map.showGrid && (
            <svg className="pointer-events-none absolute inset-0" width={W} height={H} style={{ opacity: map.gridOpacity }}>
              <path d={gridPath} fill="none" stroke="#000" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
            </svg>
          )}
        </div>

        {/* Tokens */}
        {visibleTokens.map((t) => {
          const c = combatantFor(t);
          const dragging = drag?.id === t.id;
          const x = dragging ? drag!.x : t.x * CELL;
          const y = dragging ? drag!.y : t.y * CELL;
          const size = t.size * CELL;
          const status = c ? (c.status ?? (c.maxHp ? (c.hp! <= 0 ? 'down' : c.hp! <= c.maxHp / 2 ? 'bloodied' : 'healthy') : undefined)) : undefined;
          const isTurn = !!c && c.id === current;
          const mine = !!myCharacterId && t.characterId === myCharacterId;
          const showHp = c?.maxHp && c.hp !== undefined && (isDm || c.side === 'party');
          const initials = (t.name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
          return (
            <div
              key={t.id}
              data-token={t.id}
              className={cx('absolute', !dragging && 'transition-[left,top] duration-200 ease-out', canMove(t) && tool === 'select' && 'cursor-move')}
              style={{ left: x, top: y, width: size, height: size, zIndex: dragging ? 30 : isTurn ? 20 : 10 }}
              title={t.name}
            >
              {isTurn && <div className="absolute -inset-2 animate-ping rounded-full border-4 border-gold/60" style={{ animationDuration: '1.6s' }} />}
              <div
                className={cx(
                  'absolute inset-[6%] grid place-items-center rounded-full font-bold text-white transition',
                  dragging && 'scale-110',
                  status === 'down' && 'grayscale',
                  t.hidden && 'opacity-50',
                )}
                style={{
                  fontSize: size * (t.icon ? 0.42 : 0.3),
                  background: `radial-gradient(circle at 30% 25%, ${t.color}, ${t.color}bb 60%, ${t.color}88)`,
                  boxShadow: [
                    `0 0 0 ${Math.max(3, size * 0.05)}px ${isTurn ? '#f6d58f' : selectedId === t.id ? '#ffffff' : status === 'bloodied' ? '#dc2626' : mine ? '#f6d58f' : 'rgba(0,0,0,0.65)'}`,
                    dragging ? '0 18px 30px -8px rgba(0,0,0,0.8)' : '0 6px 14px -4px rgba(0,0,0,0.8)',
                  ].join(','),
                }}
              >
                {t.characterId && portraits?.[t.characterId] ? (
                  <img src={`/api/images/${portraits[t.characterId]}`} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full rounded-full object-cover" />
                ) : (
                  <span style={{ textShadow: '0 2px 4px rgba(0,0,0,0.6)' }}>{t.icon || initials}</span>
                )}
                {status === 'down' && <span className="absolute inset-0 grid place-items-center text-[0.6em] text-bad">✕</span>}
              </div>
              {showHp && (
                <div className="absolute inset-x-[12%] -bottom-1 h-[7%] min-h-[5px] overflow-hidden rounded-full bg-black/70">
                  <div className={cx('h-full', c!.hp! <= c!.maxHp! / 2 ? 'bg-bad' : 'bg-ok')} style={{ width: `${Math.max(0, Math.min(100, (c!.hp! / c!.maxHp!) * 100))}%` }} />
                </div>
              )}
              <div
                className="pointer-events-none absolute left-1/2 top-full mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/75 px-1.5 py-0.5 font-semibold text-white"
                style={{ fontSize: 15 }}
              >
                {t.name}{t.hidden && isDm ? ' (hidden)' : ''}
              </div>
            </div>
          );
        })}

        {/* Fog of war */}
        <canvas
          ref={fogCanvas}
          className="pointer-events-none absolute left-0 top-0"
          style={{ width: W, height: H, imageRendering: isDm ? 'pixelated' : 'auto', filter: isDm ? undefined : 'blur(10px)', zIndex: 5 }}
        />

        {/* Rulers */}
        <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={W} height={H} style={{ zIndex: 40 }}>
          {rulers.map((r, i) => {
            const [ax, ay] = [(r.from[0] + 0.5) * CELL, (r.from[1] + 0.5) * CELL];
            const [bx, by] = [(r.to[0] + 0.5) * CELL, (r.to[1] + 0.5) * CELL];
            const squares = Math.max(Math.abs(r.to[0] - r.from[0]), Math.abs(r.to[1] - r.from[1]));
            const feet = squares * map.feetPerCell;
            return (
              <g key={i}>
                <line x1={ax} y1={ay} x2={bx} y2={by} stroke="#000" strokeOpacity=".6" strokeWidth="10" strokeLinecap="round" />
                <line x1={ax} y1={ay} x2={bx} y2={by} stroke="#f6d58f" strokeWidth="5" strokeDasharray="14 10" strokeLinecap="round" />
                <circle cx={ax} cy={ay} r="9" fill="#f6d58f" />
                <circle cx={bx} cy={by} r="9" fill="#f6d58f" />
                <g transform={`translate(${bx + 18}, ${by - 18})`}>
                  <rect x="0" y="-26" rx="10" width={feet >= 100 ? 124 : 104} height="40" fill="rgba(0,0,0,0.8)" />
                  <text x="12" y="2" fill="#f6d58f" fontSize="24" fontWeight="700">{feet} ft</text>
                </g>
                {r.name && <text x={ax + 14} y={ay - 14} fill="#fff" fontSize="18" fontWeight="600" style={{ paintOrder: 'stroke', stroke: '#000', strokeWidth: 4 }}>{r.name}</text>}
              </g>
            );
          })}
        </svg>

        {/* Pings */}
        {pings.map((p) => (
          <div key={p.id} className="pointer-events-none absolute" style={{ left: p.x, top: p.y, zIndex: 50 }}>
            <span className="absolute -left-12 -top-12 h-24 w-24 animate-ping rounded-full border-[6px]" style={{ borderColor: p.color, animationDuration: '1s' }} />
            <span className="absolute -left-3 -top-3 h-6 w-6 rounded-full" style={{ background: p.color, boxShadow: `0 0 24px 6px ${p.color}` }} />
            <span className="absolute left-5 top-3 whitespace-nowrap rounded-md bg-black/80 px-2 py-0.5 text-lg font-semibold text-white">{p.from}</span>
          </div>
        ))}
      </div>

      {/* Zoom controls */}
      <div className="absolute bottom-4 left-4 z-10 flex flex-col overflow-hidden rounded-xl border border-line bg-surface/90 shadow-lg backdrop-blur" onPointerDown={(e) => e.stopPropagation()}>
        <button className="grid h-9 w-9 cursor-pointer place-items-center text-muted hover:bg-white/5 hover:text-ink" onClick={() => zoomAt(box.current!.clientWidth / 2, box.current!.clientHeight / 2, 1.25)} aria-label="Zoom in"><Plus className="h-4 w-4" /></button>
        <button className="grid h-9 w-9 cursor-pointer place-items-center border-y border-line text-muted hover:bg-white/5 hover:text-ink" onClick={() => zoomAt(box.current!.clientWidth / 2, box.current!.clientHeight / 2, 0.8)} aria-label="Zoom out"><Minus className="h-4 w-4" /></button>
        <button className="grid h-9 w-9 cursor-pointer place-items-center text-muted hover:bg-white/5 hover:text-ink" onClick={fit} aria-label="Fit map to screen"><Maximize className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
