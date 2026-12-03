import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, DoorOpen, Download, RefreshCw, Save, Settings, Trash2, UserRoundCog } from 'lucide-react';
import { api, errMsg } from '../lib/api';
import { keys } from '../lib/queries';
import { Button, Field, Input, PageHeader, SectionTitle, Textarea, confirmDialog } from '../components/ui';
import { useCampaignCtx } from './context';
import ChooseCharacter from './ChooseCharacter';
import type { Campaign } from '@shared/types';

export default function SettingsPage() {
  const { isDm } = useCampaignCtx();
  return (
    <div>
      <PageHeader icon={<Settings className="h-7 w-7" />} title="Settings" subtitle={isDm ? 'Campaign details, invites and danger zone.' : 'Your place in this campaign.'} />
      {isDm ? <DmSettings /> : <PlayerSettings />}
    </div>
  );
}

function DmSettings() {
  const { campaign } = useCampaignCtx();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState({ name: campaign.name, ...campaign.details });
  const [saving, setSaving] = useState(false);
  const link = `${window.location.origin}/join/${campaign.code}`;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const { name, ...details } = f;
      const c = await api.patch<Campaign>(`/campaigns/${campaign.id}`, { name, details });
      qc.setQueryData(keys.campaign(campaign.id), c);
      qc.invalidateQueries({ queryKey: keys.campaigns });
      toast.success('Campaign saved.');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  }

  async function regenerate() {
    const ok = await confirmDialog({ title: 'Generate a new invite code?', body: 'The old code stops working. Players already in the campaign are not affected.', confirmLabel: 'New code' });
    if (!ok) return;
    try {
      await api.post(`/campaigns/${campaign.id}/code`);
      qc.invalidateQueries({ queryKey: keys.campaign(campaign.id) });
      toast.success('New invite code generated.');
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  async function remove() {
    const ok = await confirmDialog({ title: `Delete "${campaign.name}"?`, body: 'All sessions, quests, NPCs, locations, loot and plot threads are deleted for everyone. Player characters are kept. This cannot be undone.', confirmLabel: 'Delete campaign', danger: true });
    if (!ok) return;
    try {
      await api.del(`/campaigns/${campaign.id}`);
      qc.invalidateQueries({ queryKey: keys.campaigns });
      toast.success('Campaign deleted.');
      navigate('/');
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_340px]">
      <form onSubmit={save} className="card space-y-4 p-5">
        <SectionTitle>Campaign details</SectionTitle>
        <Field label="Campaign name"><Input value={f.name} onChange={(e) => set('name', e.target.value)} required /></Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Setting / world"><Input value={f.setting ?? ''} onChange={(e) => set('setting', e.target.value)} /></Field>
          <Field label="Adventure"><Input value={f.adventure ?? ''} onChange={(e) => set('adventure', e.target.value)} /></Field>
          <Field label="Start date"><Input type="date" value={f.startDate ?? ''} onChange={(e) => set('startDate', e.target.value)} /></Field>
          <Field label="Next session"><Input type="datetime-local" value={f.nextSession ?? ''} onChange={(e) => set('nextSession', e.target.value)} /></Field>
          <Field label="Usual day & time" className="sm:col-span-2"><Input value={f.usualTime ?? ''} onChange={(e) => set('usualTime', e.target.value)} placeholder="Fridays, 7pm" /></Field>
        </div>
        <Field label="Pitch (shown to players)"><Textarea value={f.description ?? ''} onChange={(e) => set('description', e.target.value)} rows={4} /></Field>
        <div className="flex justify-end"><Button type="submit" variant="primary" loading={saving}><Save className="h-4 w-4" />Save changes</Button></div>
      </form>
      <div className="space-y-5">
        <div className="card p-5">
          <SectionTitle>Invite players</SectionTitle>
          <div className="rounded-2xl border border-gold/25 bg-gold/[0.06] p-4 text-center">
            <div className="font-mono text-3xl font-bold tracking-[0.25em] text-gold-soft">{campaign.code.slice(0, 3)}-{campaign.code.slice(3)}</div>
            <div className="mt-1 break-all text-xs text-muted">{link}</div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button size="sm" onClick={() => navigator.clipboard?.writeText(campaign.code).then(() => toast.success('Code copied!'))}><Copy className="h-4 w-4" />Copy code</Button>
            <Button size="sm" onClick={() => navigator.clipboard?.writeText(link).then(() => toast.success('Link copied!'))}><Copy className="h-4 w-4" />Copy link</Button>
          </div>
          <Button size="sm" variant="ghost" className="mt-2 w-full justify-center" onClick={regenerate}><RefreshCw className="h-4 w-4" />Generate new code</Button>
        </div>
        <div className="card p-5">
          <SectionTitle>Backup</SectionTitle>
          <p className="mb-3 text-sm text-muted">Download everything (notes, NPCs, quests, encounters, rumours, maps, handouts, the Storybook and the art gallery) as one file. Players’ private notebooks are not included. Restore it any time from <b>New campaign → Restore from backup</b>.</p>
          <a href={`/api/campaigns/${campaign.id}/backup`} download className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface-2 text-sm font-semibold transition hover:border-gold/40">
            <Download className="h-4 w-4" />Download campaign backup
          </a>
        </div>
        <div className="card border-bad/30 p-5">
          <SectionTitle>Danger zone</SectionTitle>
          <Button variant="danger" className="w-full justify-center" onClick={remove}><Trash2 className="h-4 w-4" />Delete campaign</Button>
        </div>
      </div>
    </div>
  );
}

function PlayerSettings() {
  const { campaign, me } = useCampaignCtx();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [choosing, setChoosing] = useState(false);
  const mine = campaign.members.find((m) => m.userId === me.id)?.character;
  async function leave() {
    const ok = await confirmDialog({ title: `Leave "${campaign.name}"?`, body: 'Your character is kept and you can rejoin with the code later.', confirmLabel: 'Leave', danger: true });
    if (!ok) return;
    try {
      await api.post(`/campaigns/${campaign.id}/leave`);
      qc.invalidateQueries({ queryKey: keys.campaigns });
      navigate('/');
    } catch (e) {
      toast.error(errMsg(e));
    }
  }
  return (
    <div className="max-w-xl space-y-5">
      <div className="card p-5">
        <SectionTitle>Your character</SectionTitle>
        <p className="text-sm text-muted">{mine ? <>You are playing <span className="font-semibold text-ink">{mine.name}</span>.</> : 'You have not chosen a character yet.'}</p>
        <Button className="mt-4" onClick={() => setChoosing(true)}><UserRoundCog className="h-4 w-4" />{mine ? 'Switch character' : 'Choose character'}</Button>
      </div>
      <div className="card border-bad/30 p-5">
        <SectionTitle>Leave campaign</SectionTitle>
        <Button variant="danger" onClick={leave}><DoorOpen className="h-4 w-4" />Leave campaign</Button>
      </div>
      {choosing && <ChooseCharacter onClose={() => setChoosing(false)} />}
    </div>
  );
}
