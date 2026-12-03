import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArchiveRestore, CalendarClock, Crown, KeyRound, Plus, ScrollText, Sparkles, Swords, Users, UserPlus } from 'lucide-react';
import { useCampaigns, useCharacters, keys } from '../lib/queries';
import { api, errMsg } from '../lib/api';
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Segmented, Textarea, Toggle, Token, cx } from '../components/ui';
import { CLASSES } from '@shared/rules';
import type { CampaignListItem, Character } from '@shared/types';
import { relativeDay } from '../lib/format';

export default function HomePage({ tab = 'campaigns' }: { tab?: 'campaigns' | 'characters' }) {
  const navigate = useNavigate();
  return (
    <div>
      <div className="mb-6 flex items-center justify-between gap-4">
        <Segmented
          value={tab}
          onChange={(v) => navigate(v === 'campaigns' ? '/' : '/characters')}
          options={[
            { value: 'campaigns', label: <span className="flex items-center gap-2"><Swords className="h-4 w-4" />Campaigns</span> },
            { value: 'characters', label: <span className="flex items-center gap-2"><Users className="h-4 w-4" />Characters</span> },
          ]}
        />
      </div>
      {tab === 'campaigns' ? <Campaigns /> : <Characters />}
    </div>
  );
}

function Campaigns() {
  const { data, isLoading } = useCampaigns();
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const dm = data?.filter((c) => c.role === 'dm') ?? [];
  const playing = data?.filter((c) => c.role === 'player') ?? [];

  return (
    <>
      <PageHeader
        title="Your campaigns"
        subtitle="Run your own world, or join a friend's table with their invite code."
        actions={
          <>
            <Button onClick={() => setJoining(true)}><KeyRound className="h-4 w-4" />Join with code</Button>
            <Button variant="primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />New campaign</Button>
          </>
        }
      />
      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-52" />)}</div>
      ) : data && data.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ActionCard icon={<Crown />} title="Be the Dungeon Master" body="Create a campaign, then share its code so friends can join." cta="Create a campaign" onClick={() => setCreating(true)} />
          <ActionCard icon={<UserPlus />} title="Join a friend's table" body="Got a code from your DM? Enter it to join their campaign." cta="Enter a code" onClick={() => setJoining(true)} />
        </div>
      ) : (
        <div className="space-y-10">
          {dm.length > 0 && <CampaignGroup title="Dungeon Master" icon={<Crown className="h-4 w-4" />} items={dm} />}
          {playing.length > 0 && <CampaignGroup title="Playing" icon={<Swords className="h-4 w-4" />} items={playing} />}
        </div>
      )}
      <CreateCampaignModal open={creating} onClose={() => setCreating(false)} />
      <JoinModal open={joining} onClose={() => setJoining(false)} />
    </>
  );
}

function ActionCard({ icon, title, body, cta, onClick }: { icon: React.ReactNode; title: string; body: string; cta: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="card card-hover group flex cursor-pointer flex-col items-start p-7 text-left">
      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gold/10 text-gold [&>svg]:h-6 [&>svg]:w-6">{icon}</div>
      <h3 className="mt-5 text-lg font-semibold">{title}</h3>
      <p className="mt-1 text-sm text-muted">{body}</p>
      <span className="mt-5 text-sm font-semibold text-gold group-hover:underline">{cta} →</span>
    </button>
  );
}

function CampaignGroup({ title, icon, items }: { title: string; icon: React.ReactNode; items: CampaignListItem[] }) {
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted"><span className="text-gold">{icon}</span>{title}</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((c, i) => <CampaignCard key={c.id} c={c} index={i} />)}
      </div>
    </section>
  );
}

export function campaignHue(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 33 + ch.charCodeAt(0)) | 0;
  return Math.abs(h) % 360;
}

function CampaignCard({ c, index }: { c: CampaignListItem; index: number }) {
  const hue = campaignHue(c.id);
  const next = c.details.nextSession ? relativeDay(c.details.nextSession) : null;
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.04 }}>
      <Link to={`/c/${c.id}`} className="card card-hover group block overflow-hidden">
        <div className="relative h-24 overflow-hidden" style={{ background: `linear-gradient(135deg, hsl(${hue} 45% 22%), hsl(${(hue + 50) % 360} 40% 12%))` }}>
          <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'radial-gradient(circle at 20% 120%, rgba(255,255,255,0.25), transparent 50%)' }} />
          <div className="absolute right-3 top-3">
            {c.role === 'dm' ? <Badge tone="gold"><Crown className="h-3 w-3" />DM</Badge> : <Badge tone="info">Player</Badge>}
          </div>
          {c.myCharacter && (
            <div className="absolute -bottom-5 left-5">
              <Token color={c.myCharacter.color} icon={c.myCharacter.icon} portrait={c.myCharacter.portrait} size={44} />
            </div>
          )}
        </div>
        <div className={cx('p-5', c.myCharacter && 'pt-7')}>
          <h3 className="heading truncate text-lg font-bold group-hover:text-gold-soft">{c.name}</h3>
          <p className="truncate text-sm text-muted">{[c.details.setting, c.role === 'player' ? `DM: ${c.dmName}` : null].filter(Boolean).join(' · ') || 'A new adventure awaits'}</p>
          {c.myCharacter && <p className="mt-1 truncate text-xs text-faint">Playing {c.myCharacter.name}, {c.myCharacter.species} {c.myCharacter.className} {c.myCharacter.level}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
            <span className="flex items-center gap-1.5"><Users className="h-3.5 w-3.5" />{c.memberCount}</span>
            <span className="flex items-center gap-1.5"><ScrollText className="h-3.5 w-3.5" />{c.sessionCount} sessions</span>
            {next && <span className={cx('flex items-center gap-1.5', next.soon && 'text-gold')}><CalendarClock className="h-3.5 w-3.5" />{next.label}</span>}
          </div>
        </div>
      </Link>
    </motion.div>
  );
}

function CreateCampaignModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [setting, setSetting] = useState('');
  const [adventure, setAdventure] = useState('');
  const [description, setDescription] = useState('');
  const [sample, setSample] = useState(false);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const fileRef = useRef<HTMLInputElement>(null);
  const [restoring, setRestoring] = useState(false);
  async function restore(file: File) {
    setRestoring(true);
    try {
      // Sent as raw bytes so large backups (with map images) aren't limited like normal JSON requests.
      const r = await api.upload<{ id: string; name: string; counts: { records: number; maps: number; handouts: number } }>(
        `/campaign-import${name.trim() ? `?name=${encodeURIComponent(name.trim())}` : ''}`, new Blob([file], { type: 'application/octet-stream' }),
      );
      qc.invalidateQueries({ queryKey: keys.campaigns });
      toast.success(`Restored “${r.name}”: ${r.counts.records} notes, ${r.counts.maps} maps, ${r.counts.handouts} handouts. Share the new join code with your players.`);
      navigate(`/c/${r.id}`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setRestoring(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const r = await api.post<{ id: string; code: string }>('/campaigns', { name, sample, details: { setting, adventure, description, startDate: new Date().toISOString().slice(0, 10) } });
      qc.invalidateQueries({ queryKey: keys.campaigns });
      toast.success('Campaign created! Share the code with your players.');
      navigate(`/c/${r.id}`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="New campaign">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Campaign name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. The Ashen Crown" required /></Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Setting / world"><Input value={setting} onChange={(e) => setSetting(e.target.value)} placeholder="e.g. The Shattered Coast" /></Field>
          <Field label="Adventure"><Input value={adventure} onChange={(e) => setAdventure(e.target.value)} placeholder="Homebrew or module" /></Field>
        </div>
        <Field label="Pitch (players see this)"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="A sentence or two to hook your players." /></Field>
        <div className="rounded-xl border border-line bg-surface-2/60 p-3">
          <Toggle checked={sample} onChange={setSample} label={<span><span className="font-medium">Start with example content</span><span className="block text-xs text-muted">Adds sample sessions, quests and NPCs you can edit or delete.</span></span>} />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) restore(f); }} />
          <Button type="button" variant="ghost" className="mr-auto" loading={restoring} onClick={() => fileRef.current?.click()} title="Restore a campaign from a backup file"><ArchiveRestore className="h-4 w-4" />Restore from backup</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={loading}><Sparkles className="h-4 w-4" />Create campaign</Button>
        </div>
      </form>
    </Modal>
  );
}

export function JoinModal({ open, onClose, initial = '' }: { open: boolean; onClose: () => void; initial?: string }) {
  return (
    <Modal open={open} onClose={onClose} title="Join a campaign" width="max-w-md">
      <JoinForm initial={initial} />
    </Modal>
  );
}

export function JoinForm({ initial = '' }: { initial?: string }) {
  const [code, setCode] = useState(initial);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();
  async function submit(e?: FormEvent) {
    e?.preventDefault();
    setLoading(true);
    try {
      const r = await api.post<{ id: string; already?: boolean }>('/campaigns/join', { code });
      qc.invalidateQueries({ queryKey: keys.campaigns });
      toast.success(r.already ? "You're already in this campaign." : 'Welcome to the party!');
      navigate(`/c/${r.id}`);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setLoading(false);
    }
  }
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return (
    <form onSubmit={submit}>
      <p className="mb-4 text-sm text-muted">Ask your Dungeon Master for the 6-character campaign code.</p>
      <input
        autoFocus
        value={clean.length > 3 ? `${clean.slice(0, 3)}-${clean.slice(3)}` : clean}
        onChange={(e) => setCode(e.target.value)}
        placeholder="ABC-123"
        className="field h-16 text-center font-mono text-3xl font-bold uppercase tracking-[0.3em]"
        aria-label="Campaign code"
      />
      <Button type="submit" variant="primary" size="lg" className="mt-4 w-full justify-center" loading={loading} disabled={clean.length !== 6}>Join campaign</Button>
    </form>
  );
}

function Characters() {
  const { data, isLoading } = useCharacters();
  return (
    <>
      <PageHeader
        title="Your characters"
        subtitle="Build heroes once and bring them to any campaign."
        actions={<Link to="/characters/new"><Button variant="primary"><Plus className="h-4 w-4" />New character</Button></Link>}
      />
      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-36" />)}</div>
      ) : !data?.length ? (
        <Empty icon={<Users className="h-6 w-6" />} title="No characters yet" body="Our guided builder handles the maths: modifiers, saves, skills, HP and spell slots." action={<Link to="/characters/new"><Button variant="primary"><Plus className="h-4 w-4" />Create your first hero</Button></Link>} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((c, i) => <CharacterCard key={c.id} c={c} index={i} />)}
        </div>
      )}
    </>
  );
}

function CharacterCard({ c, index }: { c: Character; index: number }) {
  const d = c.data;
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.04 }}>
      <Link to={`/characters/${c.id}`} className="card card-hover flex items-center gap-4 p-5">
        <Token color={d.color} icon={d.icon} portrait={d.portrait} size={56} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold">{d.name}</h3>
          <p className="truncate text-sm text-muted">Level {d.level} {d.species} {d.className}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {c.campaignName ? <Badge tone="info">{c.campaignName}</Badge> : <Badge tone="idle">Not in a campaign</Badge>}
            <Badge tone="idle">{CLASSES[d.className]?.icon} {d.hp}/{d.maxHp} HP</Badge>
          </div>
        </div>
      </Link>
    </motion.div>
  );
}
