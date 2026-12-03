import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Eye, Lock, UserMinus, Users } from 'lucide-react';
import type { Member, MemberDmNotes } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { Avatar, Badge, Button, Empty, HpBar, PageHeader, Select, Textarea, Token, confirmDialog, cx } from '../components/ui';
import { useCampaignCtx } from './context';

export default function PartyPage() {
  const { campaign, isDm, online, base } = useCampaignCtx();
  const players = campaign.members.filter((m) => m.role === 'player');
  return (
    <div>
      <PageHeader icon={<Users className="h-7 w-7" />} title={isDm ? 'The party' : 'Your party'}
        subtitle={isDm ? 'Player characters with HP, AC and your private notes on hooks, goals and secrets.' : 'The heroes you adventure with.'} />
      {players.length === 0 ? (
        <Empty icon={<Users className="h-6 w-6" />} title="No players yet" body={isDm ? `Share the invite code ${campaign.code.slice(0, 3)}-${campaign.code.slice(3)} with your friends.` : 'Your companions will appear here.'} />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {players.map((m, i) => (
            <motion.div key={m.userId} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
              <MemberCard m={m} isDm={isDm} online={online.includes(m.userId)} base={base} />
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}

function MemberCard({ m, isDm, online, base }: { m: Member; isDm: boolean; online: boolean; base: string }) {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const c = m.character;
  async function kick() {
    const ok = await confirmDialog({ title: `Remove ${m.displayName} from the campaign?`, body: 'Their character sheet is kept, but they will lose access to this campaign.', confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    try {
      await api.del(`/campaigns/${campaign.id}/members/${m.userId}`);
      qc.invalidateQueries({ queryKey: keys.campaign(campaign.id) });
      toast.success(`${m.displayName} was removed.`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  return (
    <div className={cx('card h-full p-5', m.dmNotes?.status === 'Dead' && 'opacity-70 grayscale')}>
      <div className="flex items-start gap-4">
        {c ? <Token color={c.color} icon={c.icon} portrait={c.portrait} name={c.name} size={56} /> : <div className="grid h-14 w-14 place-items-center rounded-full border border-dashed border-line-strong text-faint">?</div>}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-lg font-semibold">{c?.name ?? 'No character yet'}</h3>
            {isDm && <Badge dot>{m.dmNotes?.status ?? 'Active'}</Badge>}
          </div>
          {c && <p className="text-sm text-muted">Level {c.level} {c.species} {c.className}{c.subclass ? ` (${c.subclass})` : ''}</p>}
          <div className="mt-1 flex items-center gap-2 text-xs text-muted">
            <Avatar name={m.displayName} size={18} online={online} />Played by {m.displayName}
          </div>
        </div>
      </div>
      {c && (
        <>
          <HpBar hp={c.hp} max={c.maxHp} temp={c.tempHp} className="mt-4" />
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <Stat label="AC" value={c.ac} />
            <Stat label="Passive Perc." value={c.passivePerception} />
            <Stat label="Spell DC" value={c.spellSaveDc ?? '—'} />
          </div>
          {c.conditions.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{c.conditions.map((x) => <Badge key={x} tone="warn">{x}</Badge>)}</div>}
        </>
      )}
      {isDm && <DmNotes m={m} />}
      <div className="mt-4 flex gap-2">
        {c && <Link to={`${base}/character/${c.id}`}><Button size="sm"><Eye className="h-4 w-4" />{isDm ? 'Open & edit sheet' : 'View sheet'}</Button></Link>}
        {isDm && <Button size="sm" variant="ghost" className="ml-auto hover:text-bad" onClick={kick}><UserMinus className="h-4 w-4" />Remove</Button>}
      </div>
    </div>
  );
}

function DmNotes({ m }: { m: Member }) {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const [n, setN] = useState<MemberDmNotes>(m.dmNotes ?? {});
  useEffect(() => setN(m.dmNotes ?? {}), [m.dmNotes]);
  async function save(next: MemberDmNotes) {
    setN(next);
    try {
      await api.patch(`/campaigns/${campaign.id}/members/${m.userId}/notes`, next);
      qc.invalidateQueries({ queryKey: keys.campaign(campaign.id) });
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  const field = (k: keyof MemberDmNotes, label: string, placeholder: string) => (
    <label className="block">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted">{label}</span>
      <Textarea rows={2} className="min-h-[56px] text-sm" value={(n[k] as string) ?? ''} placeholder={placeholder}
        onChange={(e) => setN({ ...n, [k]: e.target.value })} onBlur={() => (n[k] ?? '') !== (m.dmNotes?.[k] ?? '') && save(n)} />
    </label>
  );
  return (
    <div className="mt-4 space-y-3 rounded-2xl border border-gold/20 bg-gold/[0.03] p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gold/80"><Lock className="h-3.5 w-3.5" />DM only</span>
        <Select value={n.status ?? 'Active'} onChange={(e) => save({ ...n, status: e.target.value as MemberDmNotes['status'] })} className="h-8 w-32 py-0 text-xs">
          {['Active', 'Absent', 'Retired', 'Dead'].map((s) => <option key={s}>{s}</option>)}
        </Select>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field('hooks', 'Backstory hooks', 'Missing mentor; owes a debt…')}
        {field('goal', 'Goal', 'Find their old captain')}
        {field('secret', 'Secret', 'Deserted their unit')}
        {field('notes', 'Notes', 'Anything else')}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl bg-surface-2 py-2">
      <div className="text-lg font-bold">{value}</div>
      <div className="text-[10px] uppercase tracking-wider text-muted">{label}</div>
    </div>
  );
}
