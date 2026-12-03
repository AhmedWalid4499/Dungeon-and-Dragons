import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Check, ChevronDown, ClipboardList, FileText, Image as ImageIcon, Lightbulb, NotebookPen, Skull, Sparkles, Swords, Trash2, UserRound, Wand2,
} from 'lucide-react';
import type { ArtPiece, CampaignRecord, Handout, SessionPrep } from '@shared/types';
import { VOICES } from '@shared/voices';
import { api, errMsg } from '../lib/api';
import { keys, useRecordsOf } from '../lib/queries';
import { timeAgo } from '../lib/format';
import { AiSetup, useAiStatus } from '../components/AiSetup';
import { Badge, Button, Empty, Field, PageHeader, Segmented, Spinner, Textarea, confirmDialog, cx, toneFor } from '../components/ui';
import { useCampaignCtx } from './context';

type Diff = 'easy' | 'medium' | 'hard';
type Len = 'short' | 'normal' | 'long';

const usePreps = (id: string) => useQuery({ queryKey: keys.preps(id), queryFn: () => api.get<SessionPrep[]>(`/campaigns/${id}/preps`) });

export default function PrepPage() {
  const { campaign } = useCampaignCtx();
  const ai = useAiStatus();
  const preps = usePreps(campaign.id);
  const [openId, setOpenId] = useState<string | null>(null);
  const on = !!ai.data?.enabled;
  const list = preps.data ?? [];
  const current = list.find((p) => p.id === openId) ?? list[0];

  return (
    <div>
      <PageHeader icon={<ClipboardList className="h-7 w-7" />} title="Prep next session"
        subtitle="The AI reads your cliffhanger, open quests, plot threads and NPCs, then plans the next session: three scenes, a balanced fight, two new NPCs and a handout. Nothing is added to your campaign until you keep it." />
      {ai.data && !on && <AiSetup what="Session prep" />}
      <PlanForm disabled={!on} onMade={(p) => setOpenId(p.id)} />

      {preps.isLoading ? <div className="grid place-items-center py-16"><Spinner /></div>
        : !current ? <Empty icon={<ClipboardList className="h-6 w-6" />} title="No plans yet" body="Add anything you want to happen (optional) and press Plan my next session." />
        : (
          <>
            {list.length > 1 && (
              <div className="no-scrollbar mb-4 flex max-w-full gap-1.5 overflow-x-auto">
                {list.map((p) => (
                  <button key={p.id} onClick={() => setOpenId(p.id)} aria-pressed={p.id === current.id}
                    className={cx('shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium transition touch:py-2',
                      p.id === current.id ? 'border-gold/50 bg-gold/10 text-gold-soft' : 'border-line text-muted hover:text-ink')}>
                    {p.plan.title} <span className="text-faint">· {timeAgo(p.createdAt)}</span>
                  </button>
                ))}
              </div>
            )}
            <PlanView key={current.id} prep={current} canDraw={!!ai.data?.openai} />
          </>
        )}
    </div>
  );
}

function PlanForm({ disabled, onMade }: { disabled: boolean; onMade: (p: SessionPrep) => void }) {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const [wishes, setWishes] = useState('');
  const [difficulty, setDifficulty] = useState<Diff>('medium');
  const [length, setLength] = useState<Len>('normal');
  const make = useMutation({
    mutationFn: () => api.post<SessionPrep>(`/campaigns/${campaign.id}/prep`, { wishes, difficulty, length }),
    onSuccess: (p) => {
      qc.setQueryData<SessionPrep[]>(keys.preps(campaign.id), (old) => [p, ...(old ?? []).filter((x) => x.id !== p.id)]);
      onMade(p);
      setWishes('');
      toast.success('Your session plan is ready.');
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className={cx('card mb-5 p-5', disabled && 'opacity-60')}>
      <Field label="Anything you want to happen? (optional)" hint="e.g. A wedding gets interrupted. Give Bree’s character a hard choice. Bring back the masked stranger.">
        <Textarea value={wishes} onChange={(e) => setWishes(e.target.value)} maxLength={1500} rows={3} disabled={disabled || make.isPending} />
      </Field>
      <div className="mt-4 flex flex-wrap items-end gap-4">
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">How hard should the fight be?</p>
          <Segmented value={difficulty} onChange={setDifficulty} options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]} />
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">How long do you play?</p>
          <Segmented value={length} onChange={setLength} options={[{ value: 'short', label: '2 hours' }, { value: 'normal', label: '3 hours' }, { value: 'long', label: '4+ hours' }]} />
        </div>
        <Button variant="primary" className="w-full sm:ml-auto sm:w-auto" onClick={() => make.mutate()} disabled={disabled || make.isPending}>
          {make.isPending ? <><Spinner className="h-4 w-4" />Planning… (about a minute)</> : <><Sparkles className="h-4 w-4" />Plan my next session</>}
        </Button>
      </div>
    </div>
  );
}

function Section({ icon, title, children, action, defaultOpen = true }: { icon: ReactNode; title: ReactNode; children: ReactNode; action?: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="card mb-4 overflow-hidden">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-3 p-4 text-left">
        <span className="text-gold">{icon}</span>
        <span className="heading min-w-0 flex-1 font-bold">{title}</span>
        <ChevronDown className={cx('h-4 w-4 text-muted transition', open && 'rotate-180')} />
      </button>
      {open && <div className="border-t border-line p-4 pt-3">{children}{action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}</div>}
    </section>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  if (!children) return null;
  return <p className="mt-2 whitespace-pre-line text-sm leading-relaxed"><span className="font-semibold text-gold-soft">{label}: </span>{children}</p>;
}

function KeptButton({ kept, onClick, busy, children, keptLabel = 'Kept' }: { kept: boolean; onClick: () => void; busy?: boolean; children: ReactNode; keptLabel?: string }) {
  return (
    <Button size="sm" variant={kept ? 'ghost' : 'subtle'} onClick={onClick} disabled={kept || busy}>
      {busy ? <Spinner className="h-4 w-4" /> : kept ? <Check className="h-4 w-4 text-ok" /> : null}
      {kept ? keptLabel : children}
    </Button>
  );
}

function PlanView({ prep, canDraw }: { prep: SessionPrep; canDraw: boolean }) {
  const { campaign, base } = useCampaignCtx();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const sessions = useRecordsOf(campaign.id, 'session').data ?? [];
  const [busy, setBusy] = useState<string | null>(null);
  const p = prep.plan;
  const kept = prep.kept;

  const markKept = async (key: string, value: string) => {
    const next = await api.patch<SessionPrep>(`/campaigns/${campaign.id}/preps/${prep.id}`, { kept: { [key]: value } });
    qc.setQueryData<SessionPrep[]>(keys.preps(campaign.id), (old) => old?.map((x) => (x.id === next.id ? next : x)));
  };
  const run = async (key: string, fn: () => Promise<string>, done: string) => {
    setBusy(key);
    try {
      const v = await fn();
      await markKept(key, v);
      qc.invalidateQueries({ queryKey: keys.records(campaign.id) });
      toast.success(done);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  const addRecord = (kind: string, data: Record<string, unknown>) => api.post<CampaignRecord>(`/campaigns/${campaign.id}/records`, { kind, data }).then((r) => r.id);

  const keepNpc = (i: number) => run(`npc-${i}`, () => {
    const n = p.npcs[i];
    const v = VOICES.find((x) => x.id === n.voice);
    return addRecord('npc', {
      name: n.name, role: n.role, attitude: n.attitude, status: 'Alive', voice: n.voiceStyle,
      aiVoice: v ? `${v.label} (${v.group.toLowerCase()})` : '',
      known: [n.look, n.personality].filter(Boolean).join('\n\n'),
      secrets: [n.wants && `Wants: ${n.wants}`, n.secret && `Secret: ${n.secret}`].filter(Boolean).join('\n\n'),
      revealed: false,
    });
  }, `${p.npcs[i].name} is in your NPCs (hidden from players until you reveal them).`);

  const monstersJson = () => JSON.stringify(p.encounter.monsters.map((m) => ({ id: m.id, qty: m.qty })));
  const keepEncounter = () => run('encounter', () => addRecord('encounter', {
    name: p.encounter.name, monsters: monstersJson(), xp: p.encounter.xp, difficulty: p.encounter.difficulty,
    notes: [p.encounter.setup && `Setup: ${p.encounter.setup}`, p.encounter.tactics && `Tactics: ${p.encounter.tactics}`, p.encounter.twist && `Twist: ${p.encounter.twist}`].filter(Boolean).join('\n\n'),
  }), 'Encounter saved.');
  const openBuilder = () => {
    try { localStorage.setItem(`dhd.encounter.${campaign.id}`, monstersJson()); } catch { /* ignore */ }
    navigate(`${base}/monsters`);
  };

  const keepHandout = (withPicture: boolean) => run('handout', async () => {
    let imageId: string | null = null;
    if (withPicture && p.handout.picture) {
      const art = await api.post<ArtPiece>(`/campaigns/${campaign.id}/art`, { kind: 'handout', prompt: p.handout.picture, title: p.handout.title });
      imageId = (await api.post<{ imageId: string }>(`/campaigns/${campaign.id}/art/${art.id}/copy`, { as: 'handout' })).imageId;
      qc.invalidateQueries({ queryKey: keys.art(campaign.id) });
    }
    const h = await api.post<Handout>(`/campaigns/${campaign.id}/handouts`, { title: p.handout.title, body: p.handout.text, imageId, sharedWith: [] });
    qc.invalidateQueries({ queryKey: keys.handouts(campaign.id) });
    return h.id;
  }, 'Handout saved as a draft. Share it from Handouts when the moment comes.');

  const latest = [...sessions].sort((a, b) => (Number(b.data.number) || 0) - (Number(a.data.number) || 0))[0];
  const keepNotes = () => run('notes', async () => {
    if (!latest) throw new Error('Add a session to the Session log first.');
    const text = [
      `PLAN: ${p.title}`, p.premise,
      ...p.scenes.map((s, i) => `Scene ${i + 1}: ${s.title}. ${s.goal}`),
      `Fight: ${p.encounter.name} (${p.encounter.monsters.map((m) => `${m.qty}× ${m.name}`).join(', ')})`,
      p.npcs.length ? `New NPCs: ${p.npcs.map((n) => n.name).join(', ')}` : '',
    ].filter(Boolean).join('\n');
    const prev = String(latest.data.dmNotes ?? '').trim();
    await api.patch(`/campaigns/${campaign.id}/records/${latest.id}`, { data: { ...latest.data, dmNotes: prev ? `${prev}\n\n${text}` : text } });
    return latest.id;
  }, 'Added to “DM notes for next time” on your latest session.');

  const remove = async () => {
    if (!(await confirmDialog({ title: 'Throw this plan away?', body: 'Anything you already kept stays in your campaign.', confirmLabel: 'Delete plan', danger: true }))) return;
    try {
      await api.del(`/campaigns/${campaign.id}/preps/${prep.id}`);
      qc.setQueryData<SessionPrep[]>(keys.preps(campaign.id), (old) => old?.filter((x) => x.id !== prep.id));
    } catch (e) { toast.error(errMsg(e)); }
  };

  return (
    <div>
      <div className="card mb-4 p-5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-gold">{prep.sessionNumber ? `Plan for session ${prep.sessionNumber}` : 'Session plan'}</p>
            <h2 className="heading mt-1 text-2xl font-bold">{p.title}</h2>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={remove} aria-label="Delete plan" title="Delete plan"><Trash2 className="h-4 w-4" /></Button>
        </div>
        <p className="mt-3 whitespace-pre-line leading-relaxed text-ink/90">{p.premise}</p>
        {prep.wishes && <p className="mt-3 text-xs text-faint">You asked for: {prep.wishes}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <KeptButton kept={!!kept.notes} busy={busy === 'notes'} onClick={keepNotes} keptLabel="In your DM notes"><NotebookPen className="h-4 w-4" />Copy into DM notes</KeptButton>
        </div>
      </div>

      {p.scenes.map((s, i) => (
        <Section key={i} icon={<span className="heading grid h-6 w-6 place-items-center rounded-full bg-gold/15 text-xs font-bold">{i + 1}</span>} title={s.title}>
          <Line label="Goal">{s.goal}</Line>
          <Line label="Set the scene">{s.setup}</Line>
          <Line label="What happens">{s.beats}</Line>
          <Line label="If they get stuck">{s.ifStuck}</Line>
          {p.encounter.scene === i + 1 && <p className="mt-3 text-xs text-muted"><Swords className="mr-1 inline h-3.5 w-3.5" />The fight happens in this scene.</p>}
          {p.npcs.some((n) => n.scene === i + 1) && <p className="mt-1 text-xs text-muted"><UserRound className="mr-1 inline h-3.5 w-3.5" />Meet {p.npcs.filter((n) => n.scene === i + 1).map((n) => n.name).join(' and ')} here.</p>}
        </Section>
      ))}

      <Section icon={<Skull className="h-5 w-5" />} title={<>{p.encounter.name} <Badge tone={toneFor(p.encounter.difficulty)} className="ml-2 align-middle">{p.encounter.difficulty}</Badge></>}
        action={<>
          <KeptButton kept={!!kept.encounter} busy={busy === 'encounter'} onClick={keepEncounter} keptLabel="Saved to encounters"><Swords className="h-4 w-4" />Save encounter</KeptButton>
          {p.encounter.monsters.length > 0 && <Button size="sm" variant="ghost" onClick={openBuilder}>Open in encounter builder</Button>}
        </>}>
        {p.encounter.monsters.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {p.encounter.monsters.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="heading w-8 text-right font-bold text-gold">{m.qty}×</span>
                <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
                <span className="text-xs text-muted">CR {m.cr} · {m.xp * m.qty} XP</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">No monsters this time; it is a social or puzzle challenge.</p>}
        <p className="mt-2 text-xs text-muted">{p.encounter.xp} XP total, balanced for your party’s levels.</p>
        <Line label="Setup">{p.encounter.setup}</Line>
        <Line label="How they fight">{p.encounter.tactics}</Line>
        <Line label="Twist">{p.encounter.twist}</Line>
      </Section>

      {p.npcs.map((n, i) => (
        <Section key={i} icon={<UserRound className="h-5 w-5" />} title={<>{n.name} <span className="text-sm font-normal text-muted">· {n.role}</span></>}
          action={<KeptButton kept={!!kept[`npc-${i}`]} busy={busy === `npc-${i}`} onClick={() => keepNpc(i)} keptLabel="In your NPCs"><UserRound className="h-4 w-4" />Add to NPCs</KeptButton>}>
          <Line label="Looks like">{n.look}</Line>
          <Line label="Personality">{n.personality}</Line>
          <Line label="How to voice them">{`${n.voiceStyle}${n.voice ? ` (AI voice: ${VOICES.find((v) => v.id === n.voice)?.label ?? n.voice})` : ''}`}</Line>
          <Line label="Wants">{n.wants}</Line>
          <Line label="Secret (DM only)">{n.secret}</Line>
          <p className="mt-2 text-xs text-muted">Attitude: {n.attitude} · Appears in scene {n.scene}</p>
        </Section>
      ))}

      <Section icon={<FileText className="h-5 w-5" />} title={`Handout: ${p.handout.title}`}
        action={<>
          <KeptButton kept={!!kept.handout} busy={busy === 'handout'} onClick={() => keepHandout(false)} keptLabel="Saved to handouts"><FileText className="h-4 w-4" />Make handout</KeptButton>
          {!kept.handout && canDraw && p.handout.picture && (
            <Button size="sm" variant="ghost" onClick={() => keepHandout(true)} disabled={!!busy}><ImageIcon className="h-4 w-4" />Draw it and make handout</Button>
          )}
        </>}>
        <div className="rounded-xl border border-line bg-surface-2/50 p-4 font-serif text-[15px] leading-relaxed whitespace-pre-line">{p.handout.text}</div>
        {p.handout.picture && <Line label="Picture idea">{p.handout.picture}</Line>}
        {busy === 'handout' && <p className="mt-2 text-xs text-muted">Drawing pictures takes up to a minute…</p>}
      </Section>

      {(p.loot || p.tips) && (
        <Section icon={<Lightbulb className="h-5 w-5" />} title="Treasure and tips">
          <Line label="Treasure">{p.loot}</Line>
          <Line label="Tips for running it">{p.tips}</Line>
        </Section>
      )}
      <p className="mt-2 flex items-center gap-1.5 text-xs text-faint"><Wand2 className="h-3.5 w-3.5" />A starting point, not a script. Change anything that doesn’t feel right for your table.</p>
    </div>
  );
}
