import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { Dices, EyeOff, Send, Volume2, VolumeX } from 'lucide-react';
import { roll as localRoll, type RollMode, type RollResult } from '@shared/dice';
import type { FeedItem } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { getDiceSettings, playRoll, useDiceSettings } from '../lib/sound';
import { Button, Segmented, Toggle, cx } from './ui';

interface RollCtx {
  campaignId?: string | null;
  characterName?: string;
  role?: 'dm' | 'player';
}
const Ctx = createContext<RollCtx>({});

export function RollProvider({ children, ...value }: RollCtx & { children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export interface RollOptions {
  label?: string;
  mode?: RollMode;
  private?: boolean;
}

/** Returns a function that rolls dice: through the campaign (shared, server-side) when there is one, locally otherwise. */
export function useRoll() {
  const { campaignId, characterName, role } = useContext(Ctx);
  const qc = useQueryClient();
  return useCallback(
    async (expr: string, opts: RollOptions = {}) => {
      if (campaignId) {
        try {
          const item = await api.post<FeedItem>(`/campaigns/${campaignId}/roll`, { expr, label: opts.label, mode: opts.mode, private: opts.private, characterName });
          qc.setQueryData<FeedItem[]>(keys.feed(campaignId), (old) => (old && !old.some((x) => x.id === item.id) ? [...old, item] : old));
          showRollToast(item.data.roll!, opts.label, item.visibility === 'all' ? 'Shared with the table' : role === 'dm' ? 'Secret roll: only you see it' : 'Sent privately to the DM');
          return item.data.roll!;
        } catch (e) {
          toast.error(errMsg(e));
          return null;
        }
      }
      const r = localRoll(expr, opts.mode);
      if (!r) {
        toast.error("That doesn't look like dice notation. Try 1d20+5 or 2d6.");
        return null;
      }
      showRollToast(r, opts.label, 'Local roll');
      return r;
    },
    [campaignId, characterName, role, qc],
  );
}

function showRollToast(r: RollResult, label: string | undefined, note: string) {
  const dice = r.terms.reduce((n, t) => n + (t.kind === 'dice' ? t.count : 0), 0);
  playRoll(r.natural === 'crit' ? 'crit' : r.natural === 'fumble' ? 'fumble' : 'normal', dice);
  const animate = getDiceSettings().animate;
  toast.custom(
    () => (
      <div className="flex w-[340px] items-center gap-4 rounded-2xl border border-line-strong bg-surface-2 p-4 shadow-2xl">
        {animate ? <TumblingTotal r={r} /> : <RollTotal r={r} size="md" />}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{label || r.expr}</div>
          <RollBreakdown r={r} />
          <div className="mt-1 text-[10px] uppercase tracking-wider text-faint">{note}</div>
        </div>
      </div>
    ),
    { duration: 3500 },
  );
}

/** A die that tumbles through random faces before landing on the result. */
function TumblingTotal({ r }: { r: RollResult }) {
  const first = r.terms.find((t) => t.kind === 'dice') as { sides: number } | undefined;
  const sides = first?.sides ?? 20;
  const [face, setFace] = useState<number | null>(() => 1 + Math.floor(Math.random() * sides));
  useEffect(() => {
    let n = 0;
    const t = setInterval(() => {
      n++;
      if (n >= 9) {
        clearInterval(t);
        setFace(null);
      } else setFace(1 + Math.floor(Math.random() * sides));
    }, 55 + n * 6);
    return () => clearInterval(t);
  }, [sides]);
  if (face === null) return <RollTotal r={r} size="md" />;
  return (
    <motion.div
      animate={{ rotate: [0, 120, 240, 360], scale: [0.8, 1.08, 0.94, 1] }}
      transition={{ duration: 0.55, ease: 'easeOut' }}
      className="grid h-12 w-12 shrink-0 place-items-center text-gold-soft"
    >
      <svg viewBox="0 0 24 24" className="absolute h-12 w-12" fill="rgba(233,180,76,0.12)" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"><path d="M12 2 21 7v10l-9 5-9-5V7z" /></svg>
      <span className="relative text-base font-bold tabular-nums">{face}</span>
    </motion.div>
  );
}

export function RollTotal({ r, size = 'md' }: { r: RollResult; size?: 'sm' | 'md' | 'lg' }) {
  const s = size === 'lg' ? 'h-16 w-16 text-3xl' : size === 'md' ? 'h-12 w-12 text-xl' : 'h-10 w-10 text-lg';
  return (
    <motion.div
      initial={{ rotate: -180, scale: 0.4, opacity: 0 }}
      animate={{ rotate: 0, scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 18 }}
      className={cx(
        'grid shrink-0 place-items-center rounded-2xl border font-bold tabular-nums',
        s,
        r.natural === 'crit' ? 'border-ok/50 bg-ok/15 text-ok shadow-[0_0_24px_-4px] shadow-ok/50' : r.natural === 'fumble' ? 'border-bad/50 bg-bad/15 text-bad' : 'border-gold/40 bg-gold/10 text-gold-soft',
      )}
    >
      {r.total}
    </motion.div>
  );
}

export function RollBreakdown({ r }: { r: RollResult }) {
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted">
      {r.terms.map((t, i) => (
        <span key={i} className="flex items-center gap-1">
          {(i > 0 || t.sign < 0) && <span className="text-faint">{t.sign < 0 ? '−' : '+'}</span>}
          {t.kind === 'const' ? (
            <span className="font-medium text-ink">{t.value}</span>
          ) : (
            <span className="flex items-center gap-0.5">
              <span className="mr-0.5 text-faint">{t.count}d{t.sides}</span>
              {t.rolls.map((v, j) => (
                <span
                  key={j}
                  className={cx(
                    'grid h-5 min-w-5 place-items-center rounded px-1 text-[11px] font-semibold tabular-nums',
                    !t.kept[j] ? 'bg-white/5 text-faint line-through' : v === t.sides ? 'bg-ok/20 text-ok' : v === 1 ? 'bg-bad/20 text-bad' : 'bg-white/10 text-ink',
                  )}
                >
                  {v}
                </span>
              ))}
            </span>
          )}
        </span>
      ))}
      {r.mode !== 'normal' && <span className={cx('ml-1 rounded px-1 text-[10px] font-semibold uppercase', r.mode === 'advantage' ? 'bg-ok/15 text-ok' : 'bg-bad/15 text-bad')}>{r.mode === 'advantage' ? 'adv' : 'dis'}</span>}
      {r.natural === 'crit' && <span className="ml-1 font-semibold text-ok">Natural 20!</span>}
      {r.natural === 'fumble' && <span className="ml-1 font-semibold text-bad">Natural 1</span>}
    </div>
  );
}

const DICE = [4, 6, 8, 10, 12, 20, 100];

function DieIcon({ sides }: { sides: number }) {
  const shapes: Record<number, string> = {
    4: 'M12 3 21 19H3z',
    6: 'M5 5h14v14H5z',
    8: 'M12 2 21 12 12 22 3 12z',
    10: 'M12 2 21 10 12 22 3 10z',
    12: 'M12 2 21 8.5 17.5 20h-11L3 8.5z',
    20: 'M12 2 21 7v10l-9 5-9-5V7z',
    100: 'M12 2 21 10 12 22 3 10z',
  };
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <path d={shapes[sides]} />
    </svg>
  );
}

export function DiceTray({ compact }: { compact?: boolean }) {
  const roll = useRoll();
  const { campaignId, role } = useContext(Ctx);
  const [mode, setMode] = useState<RollMode>('normal');
  const [expr, setExpr] = useState('');
  const [priv, setPriv] = useState(false);
  const [count, setCount] = useState(1);
  const prefs = useDiceSettings();
  const go = (e: string, label?: string) => roll(e, { mode, private: priv, label });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-7 gap-1.5">
        {DICE.map((d) => (
          <button
            key={d}
            onClick={() => go(`${count}d${d}`)}
            className="group flex cursor-pointer flex-col items-center gap-0.5 rounded-xl border border-line bg-surface-2 py-2 text-muted transition hover:-translate-y-0.5 hover:border-gold/40 hover:text-gold active:translate-y-0"
            title={`Roll ${count}d${d}`}
          >
            <DieIcon sides={d} />
            <span className="text-[10px] font-semibold">d{d}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <div className="flex items-center rounded-xl border border-line bg-surface-2">
          <button className="h-9 w-7 cursor-pointer text-muted hover:text-ink" onClick={() => setCount((c) => Math.max(1, c - 1))}>−</button>
          <span className="w-6 text-center text-sm font-semibold tabular-nums">{count}</span>
          <button className="h-9 w-7 cursor-pointer text-muted hover:text-ink" onClick={() => setCount((c) => Math.min(20, c + 1))}>+</button>
        </div>
        <Segmented size="sm" value={mode} onChange={setMode} options={[{ value: 'disadvantage', label: 'Dis' }, { value: 'normal', label: 'Normal' }, { value: 'advantage', label: 'Adv' }]} />
        <button onClick={() => prefs.set({ sound: !prefs.sound })} title={prefs.sound ? 'Roll sounds on' : 'Roll sounds off'} aria-label={prefs.sound ? 'Turn roll sounds off' : 'Turn roll sounds on'} aria-pressed={prefs.sound}
          className={cx('ml-auto grid h-9 w-9 cursor-pointer place-items-center rounded-xl border transition', prefs.sound ? 'border-gold/40 text-gold' : 'border-line text-faint hover:text-muted')}>
          {prefs.sound ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        </button>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (expr.trim()) go(expr.trim());
        }}
      >
        <input value={expr} onChange={(e) => setExpr(e.target.value)} placeholder="e.g. 2d6+3 or 4d6kh3" className="field h-9 flex-1 font-mono text-sm" aria-label="Dice expression" />
        <Button type="submit" size="sm" variant="primary" className="h-9"><Dices className="h-4 w-4" />Roll</Button>
      </form>
      {campaignId && !compact && (
        <Toggle size="sm" checked={priv} onChange={setPriv} label={<span className="flex items-center gap-1.5 text-xs text-muted"><EyeOff className="h-3.5 w-3.5" />{role === 'dm' ? 'Hidden roll (only you see it)' : 'Private roll to DM'}</span>} />
      )}
    </div>
  );
}

export function ChatInput({ campaignId, characterName, to, placeholder }: { campaignId: string; characterName?: string; to?: string | null; placeholder?: string }) {
  const [text, setText] = useState('');
  const qc = useQueryClient();
  async function send(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText('');
    // Allow "/r 1d20+3 label" as a quick roll command.
    const m = t.match(/^\/(?:r|roll)\s+(\S+)\s*(.*)$/i);
    try {
      const item = m
        ? await api.post<FeedItem>(`/campaigns/${campaignId}/roll`, { expr: m[1], label: m[2], characterName, private: !!to })
        : await api.post<FeedItem>(`/campaigns/${campaignId}/chat`, { text: t, characterName, to: to || undefined });
      qc.setQueryData<FeedItem[]>(keys.feed(campaignId), (old) => (old && !old.some((x) => x.id === item.id) ? [...old, item] : old));
    } catch (err) {
      toast.error(errMsg(err));
      setText(t);
    }
  }
  return (
    <form onSubmit={send} className="flex gap-2">
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder ?? 'Message the table, or /r 1d20+2'} className="field h-10 flex-1" aria-label="Chat message" />
      <Button type="submit" size="icon" variant="subtle" aria-label="Send"><Send className="h-4 w-4" /></Button>
    </form>
  );
}
