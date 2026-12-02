import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { Eye, EyeOff, Megaphone, Pin, Trash2 } from 'lucide-react';
import type { CampaignRecord } from '@shared/types';
import { useRecordMutations, useRecordsOf } from '../lib/queries';
import { timeAgo } from '../lib/format';
import { Button, Empty, Input, PageHeader, Textarea, Toggle, confirmDialog, cx } from '../components/ui';
import { useCampaignCtx } from './context';

type Truth = 'unknown' | 'true' | 'false' | 'partly';

const VERDICTS: Record<Exclude<Truth, 'unknown'>, { stamp: string; cls: string }> = {
  true: { stamp: 'TRUE', cls: 'border-[#1f7a3a] text-[#1f7a3a]' },
  false: { stamp: 'FALSE', cls: 'border-[#b3261e] text-[#b3261e]' },
  partly: { stamp: 'HALF TRUE', cls: 'border-[#a86a00] text-[#a86a00]' },
};

const PAPERS = ['#f3e6c4', '#efe2b8', '#f6ecd2', '#ead8b0', '#f1e4c9'];
const PINS = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed'];
function hash(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
}

export default function RumoursPage() {
  const { campaign, isDm, me } = useCampaignCtx();
  const { data, isLoading } = useRecordsOf(campaign.id, 'rumor');
  const { create, update, remove } = useRecordMutations(campaign.id);
  const [text, setText] = useState('');
  const [source, setSource] = useState('');
  const [anon, setAnon] = useState(false);
  const rumours = [...(data ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  function post(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    create.mutate(
      { kind: 'rumor', data: { text: text.trim(), source: source.trim(), anonymous: anon, ...(isDm ? { truth: 'unknown' } : {}) } },
      { onSuccess: () => { setText(''); setSource(''); toast.success('Pinned to the board'); } },
    );
  }

  return (
    <div>
      <PageHeader icon={<Megaphone className="h-7 w-7" />} title="Rumours & gossip"
        subtitle={isDm ? 'Everything the party has heard. Secretly mark each rumour true or false, and stamp the verdict when the truth comes out.' : 'Pin up what you overheard at the tavern. The DM knows which ones are true… and may reveal it one day.'} />

      <form onSubmit={post} className="card mb-6 p-4">
        <Textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="What have you heard? e.g. “The harbourmaster takes bribes in pearls.”" aria-label="Rumour" maxLength={2000} />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <Input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Heard from (optional): a drunk sailor…" aria-label="Heard from" className="h-9 max-w-xs text-sm" />
          <Toggle size="sm" checked={anon} onChange={setAnon} label={<span className="text-xs text-muted">Post anonymously</span>} />
          <Button type="submit" variant="primary" className="ml-auto" loading={create.isPending} disabled={!text.trim()}><Pin className="h-4 w-4" />Pin it up</Button>
        </div>
      </form>

      {!isLoading && rumours.length === 0 ? (
        <Empty icon={<Megaphone className="h-6 w-6" />} title="The board is empty" body="Be the first to spread some gossip." />
      ) : (
        <div className="corkboard rounded-3xl p-4 sm:p-6">
          <div className="columns-1 gap-5 sm:columns-2 xl:columns-3">
            <AnimatePresence initial={false}>
              {rumours.map((r) => (
                <RumourNote key={r.id} r={r} isDm={isDm} mine={r.data.authorId === me.id}
                  onUpdate={(patch) => update.mutate({ id: r.id, data: patch })}
                  onDelete={async () => { if (await confirmDialog({ title: 'Take this rumour down?', confirmLabel: 'Remove', danger: true })) remove.mutate(r.id); }} />
              ))}
            </AnimatePresence>
          </div>
        </div>
      )}
    </div>
  );
}

function RumourNote({ r, isDm, mine, onUpdate, onDelete }: { r: CampaignRecord; isDm: boolean; mine: boolean; onUpdate: (p: Record<string, any>) => void; onDelete: () => void }) {
  const h = hash(r.id);
  const truth: Truth = r.data.truth ?? 'unknown';
  const verdict = truth !== 'unknown' && (isDm || r.data.truthRevealed) ? VERDICTS[truth] : null;
  const stamped = verdict && r.data.truthRevealed;
  const hiddenFromPlayers = r.data.revealed === false;
  return (
    <motion.div layout initial={{ opacity: 0, scale: 0.9, rotate: 0 }} animate={{ opacity: 1, scale: 1, rotate: ((h % 7) - 3) * 0.6 }} exit={{ opacity: 0, scale: 0.8 }}
      className={cx('relative mb-5 break-inside-avoid rounded-sm p-4 pt-6 text-[#2d2213] shadow-[0_8px_18px_-6px_rgba(0,0,0,0.6)]', hiddenFromPlayers && 'opacity-60')}
      style={{ background: PAPERS[h % PAPERS.length] }}>
      <span className="absolute left-1/2 top-1.5 h-3.5 w-3.5 -translate-x-1/2 rounded-full shadow-[0_2px_3px_rgba(0,0,0,0.5)]" style={{ background: `radial-gradient(circle at 35% 35%, #fff8, ${PINS[h % PINS.length]} 55%)` }} />
      <p className="whitespace-pre-wrap font-serif text-[15px] italic leading-snug">“{r.data.text}”</p>
      <div className="mt-3 text-[11px] text-[#5b4a30]">
        {r.data.source && <div>— heard from {r.data.source}</div>}
        <div>{r.data.anonymous ? 'Anonymous' : r.data.authorName || 'Someone'} · {timeAgo(r.createdAt)}</div>
      </div>
      {stamped && (
        <motion.div initial={{ scale: 2.2, opacity: 0 }} animate={{ scale: 1, opacity: 0.85 }} transition={{ type: 'spring', stiffness: 300, damping: 14 }}
          className={cx('pointer-events-none absolute bottom-3 right-3 -rotate-12 rounded border-[3px] bg-[#f3e6c4]/40 px-2 py-0.5 font-mono text-sm font-black tracking-widest', verdict!.cls)}>
          {verdict!.stamp}
        </motion.div>
      )}
      {isDm && (
        <div className="mt-3 space-y-2 border-t border-[#2d2213]/15 pt-2">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Secret verdict">
            {(['unknown', 'true', 'partly', 'false'] as Truth[]).map((t) => (
              <button key={t} onClick={() => onUpdate({ truth: t })} aria-pressed={truth === t}
                className={cx('cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase', truth === t ? 'border-[#2d2213] bg-[#2d2213] text-[#f3e6c4]' : 'border-[#2d2213]/30 text-[#5b4a30] hover:border-[#2d2213]/60')}>
                {t === 'unknown' ? '?' : t === 'partly' ? 'half' : t}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <button disabled={truth === 'unknown'} onClick={() => onUpdate({ truthRevealed: !r.data.truthRevealed })}
              className="cursor-pointer rounded-md bg-[#2d2213]/10 px-2 py-1 text-[11px] font-semibold hover:bg-[#2d2213]/20 disabled:cursor-not-allowed disabled:opacity-40">
              {r.data.truthRevealed ? 'Un-stamp verdict' : 'Stamp verdict for players'}
            </button>
            <button onClick={() => onUpdate({ revealed: hiddenFromPlayers })} title={hiddenFromPlayers ? 'Hidden from players' : 'Visible to players'} aria-label={hiddenFromPlayers ? 'Show to players' : 'Hide from players'}
              className="ml-auto cursor-pointer rounded-md p-1 hover:bg-[#2d2213]/10">{hiddenFromPlayers ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}</button>
            <button onClick={onDelete} aria-label="Remove rumour" className="cursor-pointer rounded-md p-1 hover:bg-[#b3261e]/15 hover:text-[#b3261e]"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      )}
      {!isDm && mine && (
        <button onClick={onDelete} aria-label="Remove my rumour" className="absolute right-2 top-2 cursor-pointer rounded-md p-1 text-[#5b4a30] hover:bg-[#b3261e]/15 hover:text-[#b3261e]"><Trash2 className="h-3.5 w-3.5" /></button>
      )}
    </motion.div>
  );
}
