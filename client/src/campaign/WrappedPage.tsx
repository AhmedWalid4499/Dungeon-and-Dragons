import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { Award, ChevronLeft, ChevronRight, Gift, Play, Quote, Sparkles, Trash2, X } from 'lucide-react';
import type { Wrapped, WrappedCard } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys, useRecordsOf } from '../lib/queries';
import { imageUrl } from '../lib/story';
import { timeAgo } from '../lib/format';
import { useAiStatus } from '../components/AiSetup';
import { Button, Empty, Field, Input, PageHeader, Select, Spinner, confirmDialog, cx } from '../components/ui';
import { useCampaignCtx } from './context';

const useWrapped = (id: string) => useQuery({ queryKey: keys.wrapped(id), queryFn: () => api.get<Wrapped[]>(`/campaigns/${id}/wrapped`) });

export default function WrappedPage() {
  const { campaign, isDm } = useCampaignCtx();
  const list = useWrapped(campaign.id);
  const qc = useQueryClient();
  const [playing, setPlaying] = useState<Wrapped | null>(null);
  const remove = async (w: Wrapped) => {
    if (!(await confirmDialog({ title: `Delete “${w.title}”?`, confirmLabel: 'Delete', danger: true }))) return;
    try { await api.del(`/campaigns/${campaign.id}/wrapped/${w.id}`); qc.invalidateQueries({ queryKey: keys.wrapped(campaign.id) }); }
    catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div>
      <PageHeader icon={<Gift className="h-7 w-7" />} title="Wrapped"
        subtitle="Your season in a swipeable story: most natural 20s, the unluckiest roller, favourite NPC, treasure found and the funniest lines from the table." />
      {isDm && <MakeWrapped onMade={setPlaying} />}
      {list.isLoading ? <div className="grid place-items-center py-16"><Spinner /></div>
        : !list.data?.length ? <Empty icon={<Gift className="h-6 w-6" />} title="Nothing wrapped yet" body={isDm ? 'Make one at the end of a season (or whenever you like).' : 'Your DM can make one at the end of a season.'} />
        : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.data.map((w) => {
              const bg = w.cards.find((c) => c.imageId)?.imageId;
              return (
                <div key={w.id} className="card relative overflow-hidden">
                  <button onClick={() => setPlaying(w)} className="relative block aspect-[4/5] w-full cursor-pointer text-left">
                    {bg ? <img src={imageUrl(bg)} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <div className="absolute inset-0 bg-gradient-to-br from-arcane/40 via-bg to-gold/30" />}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 p-5">
                      <p className="text-xs font-semibold uppercase tracking-widest text-gold">Wrapped</p>
                      <h2 className="heading mt-1 text-2xl font-bold text-white">{w.title}</h2>
                      <p className="mt-1 text-xs text-white/70">{w.cards.length} cards · {timeAgo(w.createdAt)}</p>
                      <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-gold px-4 py-2 text-sm font-semibold text-[#1b1305]"><Play className="h-4 w-4" />Watch</span>
                    </div>
                  </button>
                  {isDm && <button onClick={() => remove(w)} className="absolute right-2 top-2 grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-black/50 text-white/80 hover:text-white" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>}
                </div>
              );
            })}
          </div>
        )}
      {playing && <StoryViewer wrapped={playing} onClose={() => setPlaying(null)} />}
    </div>
  );
}

function MakeWrapped({ onMade }: { onMade: (w: Wrapped) => void }) {
  const { campaign } = useCampaignCtx();
  const ai = useAiStatus();
  const qc = useQueryClient();
  const sessions = (useRecordsOf(campaign.id, 'session').data ?? []).slice().sort((a, b) => (Number(a.data.number) || 0) - (Number(b.data.number) || 0));
  const [from, setFrom] = useState('');
  const [title, setTitle] = useState('');
  const make = useMutation({
    mutationFn: () => {
      const s = sessions.find((x) => x.id === from);
      return api.post<Wrapped>(`/campaigns/${campaign.id}/wrapped`, { title, since: s ? s.createdAt.slice(0, 10) : null });
    },
    onSuccess: (w) => { qc.invalidateQueries({ queryKey: keys.wrapped(campaign.id) }); setTitle(''); onMade(w); },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className="card mb-5 p-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Which part of the story?">
          <Select value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">The whole campaign</option>
            {sessions.map((s) => <option key={s.id} value={s.id}>From session {s.data.number ?? '?'}{s.data.title ? ` (${s.data.title})` : ''} onwards</option>)}
          </Select>
        </Field>
        <Field label="Season name (optional)" hint={ai.data?.enabled ? 'Leave empty and the AI names it.' : undefined}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Season One: The Lilac Lane Affair" />
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={() => make.mutate()} disabled={make.isPending}>
          {make.isPending ? <><Spinner className="h-4 w-4" />Wrapping up…</> : <><Sparkles className="h-4 w-4" />Make our Wrapped</>}
        </Button>
        <p className="text-xs text-muted">{ai.data?.enabled ? 'The AI adds awards and the funniest lines from your recordings and chat.' : 'Switch on AI to add awards and funny quotes. The stats work without it.'} Players get a notification.</p>
      </div>
    </div>
  );
}

const SECONDS = 6;
const TINTS: Record<WrappedCard['kind'], string> = {
  intro: 'from-[#2a1650] via-[#120c22] to-[#3b2408]',
  stat: 'from-[#0f2a3d] via-[#0b1220] to-[#1e1240]',
  award: 'from-[#3b2408] via-[#1a1206] to-[#40122a]',
  quote: 'from-[#401230] via-[#16091a] to-[#112a3b]',
  npc: 'from-[#0f3324] via-[#0b1612] to-[#2a1650]',
  outro: 'from-[#2a1650] via-[#0b0b14] to-[#0f2a3d]',
};

/** Full-screen story: tap the right side for next, left for back, hold to pause, swipe down to close. */
export function StoryViewer({ wrapped, onClose }: { wrapped: Wrapped; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [t, setT] = useState(0);
  const start = useRef<{ x: number; y: number; at: number } | null>(null);
  const cards = wrapped.cards;
  const card = cards[i];
  const next = useCallback(() => { setT(0); setI((x) => (x + 1 < cards.length ? x + 1 : x)); }, [cards.length]);
  const prev = useCallback(() => { setT(0); setI((x) => Math.max(0, x - 1)); }, []);

  useEffect(() => {
    if (paused) return;
    const id = setInterval(() => setT((v) => {
      const nv = v + 0.05;
      if (nv >= SECONDS) { if (i + 1 < cards.length) { setI(i + 1); return 0; } return SECONDS; }
      return nv;
    }), 50);
    return () => clearInterval(id);
  }, [paused, i, cards.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') next();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [next, prev, onClose]);

  const down = (e: React.PointerEvent) => { start.current = { x: e.clientX, y: e.clientY, at: Date.now() }; setPaused(true); };
  const up = (e: React.PointerEvent) => {
    setPaused(false);
    const s = start.current;
    start.current = null;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (dy > 90 && Math.abs(dy) > Math.abs(dx)) return onClose();
    if (Math.abs(dx) > 50) return dx < 0 ? next() : prev();
    if (Date.now() - s.at > 400) return; // a long press only pauses
    const w = (e.currentTarget as HTMLElement).clientWidth;
    if (e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left < w / 3) prev(); else next();
  };

  return createPortal(
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black" role="dialog" aria-label={wrapped.title}>
      <div className="relative h-full w-full max-w-[480px] select-none overflow-hidden sm:h-[92dvh] sm:rounded-3xl"
        onPointerDown={down} onPointerUp={up} onPointerCancel={() => { setPaused(false); start.current = null; }} style={{ touchAction: 'none' }}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={i} initial={{ opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }} className="absolute inset-0">
            <div className={cx('absolute inset-0 bg-gradient-to-br', TINTS[card.kind])} />
            {card.imageId && <img src={imageUrl(card.imageId)} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover opacity-45" />}
            <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/80" />
            <CardBody card={card} title={wrapped.title} />
          </motion.div>
        </AnimatePresence>

        <div className="pt-safe absolute inset-x-0 top-0 z-10 px-3 pt-3">
          <div className="flex gap-1">
            {cards.map((_, k) => (
              <div key={k} className="h-1 flex-1 overflow-hidden rounded-full bg-white/25">
                <div className="h-full bg-white" style={{ width: k < i ? '100%' : k === i ? `${(t / SECONDS) * 100}%` : '0%' }} />
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <Gift className="h-4 w-4 text-gold" />
            <span className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-wider text-white/80">{wrapped.title}</span>
            <button onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => { e.stopPropagation(); onClose(); }} aria-label="Close"
              className="grid h-11 w-11 cursor-pointer place-items-center rounded-full text-white/90 hover:bg-white/10"><X className="h-6 w-6" /></button>
          </div>
        </div>
        <button onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => { e.stopPropagation(); prev(); }} aria-label="Previous card"
          className="absolute left-2 top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-black/40 text-white sm:grid"><ChevronLeft className="h-5 w-5" /></button>
        <button onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => { e.stopPropagation(); next(); }} aria-label="Next card"
          className="absolute right-2 top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-black/40 text-white sm:grid"><ChevronRight className="h-5 w-5" /></button>
        {i === cards.length - 1 && t >= SECONDS && (
          <div className="pb-safe absolute inset-x-0 bottom-6 z-10 flex justify-center gap-2">
            <button onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => { e.stopPropagation(); setI(0); setT(0); }}
              className="min-h-11 cursor-pointer rounded-full bg-white/15 px-5 text-sm font-semibold text-white backdrop-blur hover:bg-white/25">Watch again</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function CardBody({ card, title }: { card: WrappedCard; title: string }) {
  const rise = (d: number) => ({ initial: { opacity: 0, y: 24 }, animate: { opacity: 1, y: 0 }, transition: { delay: d, duration: 0.5, ease: [0.2, 0.8, 0.2, 1] as const } });
  if (card.kind === 'intro' || card.kind === 'outro') {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
        <motion.p {...rise(0.1)} className="text-xs font-semibold uppercase tracking-[0.3em] text-gold">{card.kind === 'intro' ? 'Your season, wrapped' : 'Fin'}</motion.p>
        <motion.h2 {...rise(0.25)} className="heading mt-4 text-4xl font-bold leading-tight text-white">{card.kind === 'intro' ? title : card.title}</motion.h2>
        {card.body && <motion.p {...rise(0.5)} className="mt-5 text-lg leading-relaxed text-white/85">{card.body}</motion.p>}
      </div>
    );
  }
  if (card.kind === 'quote') {
    return (
      <div className="absolute inset-0 flex flex-col justify-center px-8">
        <motion.p {...rise(0.1)} className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.25em] text-gold"><Quote className="h-4 w-4" />{card.title}</motion.p>
        <motion.blockquote {...rise(0.3)} className="mt-6 font-serif text-3xl italic leading-snug text-white">“{card.big}”</motion.blockquote>
        <motion.p {...rise(0.6)} className="mt-6 text-lg font-semibold text-gold-soft">— {card.who}</motion.p>
        {card.body && <motion.p {...rise(0.75)} className="mt-1 text-sm text-white/70">{card.body}</motion.p>}
      </div>
    );
  }
  return (
    <div className="absolute inset-0 flex flex-col justify-center px-8">
      <motion.p {...rise(0.1)} className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.2em] text-gold">
        {card.kind === 'award' && <Award className="h-4 w-4" />}{card.title}
      </motion.p>
      {card.who && <motion.p {...rise(0.3)} className="heading mt-4 text-4xl font-bold leading-tight text-white">{card.who}</motion.p>}
      {card.big && (
        <motion.p initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: card.who ? 0.55 : 0.3, type: 'spring', stiffness: 200, damping: 14 }}
          className={cx('heading mt-3 font-bold leading-none text-white', card.who ? 'text-6xl text-gold-soft' : 'text-7xl')}>{card.big}</motion.p>
      )}
      {card.body && <motion.p {...rise(0.8)} className="mt-5 max-w-sm text-lg leading-relaxed text-white/85">{card.body}</motion.p>}
    </div>
  );
}
