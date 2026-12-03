import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AnimatePresence, motion } from 'motion/react';
import { Copy, KeyRound, Megaphone, RefreshCw, Save, ScrollText, Sparkles, UserRoundPlus, Wand2 } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { useRecordMutations, useRecordsOf } from '../lib/queries';
import { Button, Field, Input, PageHeader, Segmented, Select, Textarea, cx } from '../components/ui';
import { useCampaignCtx } from './context';

type Npc = { name: string; role: string; location: string; attitude: string; appearance: string; voice: string; known: string; secret: string; hook: string };

export default function AiPage() {
  const status = useQuery({ queryKey: ['ai-status'], queryFn: () => api.get<{ enabled: boolean }>('/ai/status'), staleTime: 60_000 });
  return (
    <div>
      <PageHeader icon={<Sparkles className="h-7 w-7" />} title="AI helpers"
        subtitle="Let Claude turn your scribbles into a read-aloud recap, or conjure an NPC when the party wanders somewhere you didn't plan." />
      {status.data && !status.data.enabled && <SetupCard />}
      <div className={cx('grid gap-5 xl:grid-cols-2', status.data && !status.data.enabled && 'pointer-events-none opacity-50')}>
        <RecapCard />
        <NpcCard />
      </div>
      <p className="mt-6 text-xs text-faint">AI text can get details wrong. Give it a quick read before sharing it with the table.</p>
    </div>
  );
}

function SetupCard() {
  return (
    <div className="card mb-5 border-gold/30 p-5">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
        <div className="text-sm">
          <p className="font-semibold">Switch on the AI helpers</p>
          <ol className="mt-2 list-decimal space-y-1 pl-4 text-muted">
            <li>Create an API key at <span className="text-ink">console.anthropic.com</span> (Settings → API keys).</li>
            <li>In Railway, open this app's service → <b>Variables</b> → add <code className="rounded bg-white/5 px-1">ANTHROPIC_API_KEY</code> with the key.</li>
            <li>Railway redeploys automatically. Refresh this page and the helpers light up.</li>
          </ol>
          <p className="mt-2 text-xs text-faint">Each recap or NPC costs a few cents of API usage, billed by Anthropic to the key's account.</p>
        </div>
      </div>
    </div>
  );
}

function RecapCard() {
  const { campaign } = useCampaignCtx();
  const { data: sessions } = useRecordsOf(campaign.id, 'session');
  const { update } = useRecordMutations(campaign.id);
  const sorted = [...(sessions ?? [])].sort((a, b) => (Number(b.data.number) || 0) - (Number(a.data.number) || 0) || b.createdAt.localeCompare(a.createdAt));
  const [sessionId, setSessionId] = useState<string>('');
  const sid = sessionId || sorted[0]?.id || '';
  const [notes, setNotes] = useState('');
  const [length, setLength] = useState<'short' | 'medium' | 'long'>('medium');
  const [tone, setTone] = useState('');
  const [recap, setRecap] = useState('');
  const gen = useMutation({
    mutationFn: () => api.post<{ recap: string }>(`/campaigns/${campaign.id}/ai/recap`, { sessionId: sid || undefined, notes, length, tone }),
    onSuccess: (r) => setRecap(r.recap),
    onError: (e) => toast.error(errMsg(e)),
  });
  const session = sorted.find((s) => s.id === sid);
  const label = (s: (typeof sorted)[number]) => [s.data.number && `#${s.data.number}`, s.data.title || 'Untitled session', s.data.date].filter(Boolean).join(' · ');

  async function post() {
    try {
      await api.post(`/campaigns/${campaign.id}/chat`, { text: `📖 Previously…\n\n${recap}`.slice(0, 1000) });
      toast.success('Posted to the table');
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  return (
    <div className="card p-5">
      <h2 className="mb-1 flex items-center gap-2 font-semibold"><ScrollText className="h-5 w-5 text-gold" />Session recap</h2>
      <p className="mb-4 text-sm text-muted">Uses the session log (not your DM-only notes) plus anything you add below.</p>
      <div className="space-y-3">
        <Field label="Session">
          <Select value={sid} onChange={(e) => setSessionId(e.target.value)} aria-label="Session">
            <option value="">No session: just use my notes</option>
            {sorted.map((s) => <option key={s.id} value={s.id}>{label(s)}</option>)}
          </Select>
        </Field>
        {sorted.length === 0 && <p className="text-xs text-faint">No sessions logged yet. <Link to="../sessions" className="text-gold hover:underline">Log one</Link> or paste notes below.</p>}
        <Field label={sid ? 'Extra notes (optional)' : 'What happened?'}>
          <Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Recap notes"
            placeholder="Bullet points are fine: fought the bridge troll, Mira charmed the toll-keeper, found the map to Saltmere…" />
        </Field>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Length"><Segmented size="sm" value={length} onChange={setLength} options={[{ value: 'short', label: 'Short' }, { value: 'medium', label: 'Medium' }, { value: 'long', label: 'Long' }]} /></Field>
          <Field label="Tone" className="min-w-[160px] flex-1"><Input value={tone} onChange={(e) => setTone(e.target.value)} placeholder="Dramatic with a dash of humour" className="h-9 text-sm" /></Field>
        </div>
        <Button variant="primary" className="w-full justify-center" loading={gen.isPending} disabled={!sid && notes.trim().length < 20} onClick={() => gen.mutate()}>
          <Wand2 className="h-4 w-4" />{recap ? 'Write it again' : 'Write the recap'}
        </Button>
      </div>
      <AnimatePresence>
        {recap && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-4 space-y-2">
            <Textarea rows={9} value={recap} onChange={(e) => setRecap(e.target.value)} aria-label="Recap" className="parchment font-serif text-[15px] leading-relaxed !text-[#2d2213]" />
            <div className="flex flex-wrap gap-2">
              {session && (
                <Button size="sm" onClick={() => update.mutate({ id: session.id, data: { recap } }, { onSuccess: () => toast.success('Saved on the session log') })}>
                  <Save className="h-4 w-4" />Save to session
                </Button>
              )}
              <Button size="sm" onClick={post}><Megaphone className="h-4 w-4" />Post to the table</Button>
              <Button size="sm" variant="ghost" onClick={() => navigator.clipboard?.writeText(recap).then(() => toast.success('Copied'))}><Copy className="h-4 w-4" />Copy</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function NpcCard() {
  const { campaign } = useCampaignCtx();
  const { create } = useRecordMutations(campaign.id);
  const [brief, setBrief] = useState('');
  const [where, setWhere] = useState('');
  const [attitude, setAttitude] = useState('Any');
  const [npc, setNpc] = useState<Npc | null>(null);
  const [saved, setSaved] = useState(false);
  const gen = useMutation({
    mutationFn: () => api.post<{ npc: Npc }>(`/campaigns/${campaign.id}/ai/npc`, { brief, location: where, attitude }),
    onSuccess: (r) => { setNpc(r.npc); setSaved(false); },
    onError: (e) => toast.error(errMsg(e)),
  });

  function save() {
    if (!npc) return;
    create.mutate(
      {
        kind: 'npc',
        data: {
          name: npc.name, role: npc.role, location: npc.location, attitude: npc.attitude, status: 'Alive', voice: npc.voice,
          known: [npc.appearance, npc.known].filter(Boolean).join('\n\n'),
          secrets: [npc.secret, npc.hook && `Hook: ${npc.hook}`].filter(Boolean).join('\n\n'),
        },
      },
      { onSuccess: () => { setSaved(true); toast.success(`${npc.name} added to your NPCs`); } },
    );
  }

  return (
    <div className="card p-5">
      <h2 className="mb-1 flex items-center gap-2 font-semibold"><UserRoundPlus className="h-5 w-5 text-gold" />NPC generator</h2>
      <p className="mb-4 text-sm text-muted">Knows your setting, your party and the NPCs you already have.</p>
      <div className="space-y-3">
        <Field label="Who do you need?">
          <Textarea rows={2} value={brief} onChange={(e) => setBrief(e.target.value)} aria-label="NPC brief" placeholder="A nervous gnome who runs the lighthouse and knows too much… (or leave blank to be surprised)" />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Where"><Input value={where} onChange={(e) => setWhere(e.target.value)} placeholder="The Drowned Rat tavern" className="h-9 text-sm" /></Field>
          <Field label="Attitude">
            <Select value={attitude} onChange={(e) => setAttitude(e.target.value)} aria-label="Attitude" className="h-9 text-sm">
              {['Any', 'Friendly', 'Neutral', 'Hostile'].map((a) => <option key={a}>{a}</option>)}
            </Select>
          </Field>
        </div>
        <Button variant="primary" className="w-full justify-center" loading={gen.isPending} onClick={() => gen.mutate()}>
          {npc ? <RefreshCw className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}{npc ? 'Try another' : 'Conjure an NPC'}
        </Button>
      </div>
      <AnimatePresence mode="wait">
        {npc && (
          <motion.div key={npc.name} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-4 rounded-2xl border border-line bg-surface-2/60 p-4">
            <div className="flex flex-wrap items-baseline gap-2">
              <h3 className="heading text-xl font-bold">{npc.name}</h3>
              <span className="text-sm text-muted">{npc.role}</span>
              <span className={cx('ml-auto rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase', npc.attitude === 'Friendly' ? 'bg-ok/15 text-ok' : npc.attitude === 'Hostile' ? 'bg-bad/15 text-bad' : 'bg-white/5 text-muted')}>{npc.attitude}</span>
            </div>
            {npc.location && <p className="mt-0.5 text-xs text-faint">📍 {npc.location}</p>}
            <dl className="mt-3 space-y-2 text-sm">
              {([['Looks', npc.appearance], ['Voice', npc.voice], ['Party knows', npc.known], ['🤫 Secret', npc.secret], ['🪝 Hook', npc.hook]] as const).filter(([, v]) => v).map(([k, v]) => (
                <div key={k}><dt className="text-[11px] font-semibold uppercase tracking-wide text-faint">{k}</dt><dd className="text-ink/90">{v}</dd></div>
              ))}
            </dl>
            <Button size="sm" className="mt-4" variant={saved ? 'ghost' : 'secondary'} disabled={saved} loading={create.isPending} onClick={save}>
              <Save className="h-4 w-4" />{saved ? 'Saved to NPCs' : 'Save to my NPCs'}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
