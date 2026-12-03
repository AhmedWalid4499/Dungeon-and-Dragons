import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { motion } from 'motion/react';
import { FolderOpen, Minus, Plus, Save, Skull, Swords, Trash2, Users } from 'lucide-react';
import type { CombatState, SrdMonster } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys, useCombat, useRecordMutations, useRecordsOf } from '../lib/queries';
import { useRoll } from '../components/dice';
import {
  DIFFICULTY_INFO, MonsterBrowser, difficultyOf, monsterCombatants, monsterIcon, partyBudget, useMonsterIndex,
} from '../components/monsters';
import { Badge, Button, Input, NumberStepper, PageHeader, Toggle, confirmDialog, cx } from '../components/ui';
import { useCampaignCtx } from './context';

interface Entry { id: string; qty: number }

const DRAFT_KEY = (id: string) => `dhd.encounter.${id}`;

export default function EncountersPage() {
  const { campaign } = useCampaignCtx();
  const roll = useRoll();
  const index = useMonsterIndex();
  const [entries, setEntries] = useState<Entry[]>(() => {
    try { return JSON.parse(localStorage.getItem(DRAFT_KEY(campaign.id)) || '[]'); } catch { return []; }
  });
  useEffect(() => { try { localStorage.setItem(DRAFT_KEY(campaign.id), JSON.stringify(entries)); } catch { /* ignore */ } }, [entries, campaign.id]);

  const counts = useMemo(() => new Map(entries.map((e) => [e.id, e.qty])), [entries]);
  const add = (m: SrdMonster) => setEntries((list) => (list.some((e) => e.id === m.id) ? list.map((e) => (e.id === m.id ? { ...e, qty: Math.min(30, e.qty + 1) } : e)) : [...list, { id: m.id, qty: 1 }]));

  return (
    <div>
      <PageHeader icon={<Skull className="h-7 w-7" />} title="Monsters & encounters"
        subtitle="Browse every SRD monster, build a fight, check how tough it is for your party, then send it to the combat tracker in one click." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="order-2 lg:order-1">
          <MonsterBrowser onAdd={add} counts={counts} addLabel="Add" onRoll={(expr, label) => roll(expr, { label })} />
        </div>
        <div className="order-1 lg:order-2">
          <div className="lg:sticky lg:top-4">
            <EncounterBuilder entries={entries} setEntries={setEntries} index={index} />
          </div>
        </div>
      </div>
    </div>
  );
}

function EncounterBuilder({ entries, setEntries, index }: { entries: Entry[]; setEntries: (f: (e: Entry[]) => Entry[]) => void; index: Map<string, SrdMonster> }) {
  const { campaign } = useCampaignCtx();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: combat } = useCombat(campaign.id);
  const saved = useRecordsOf(campaign.id, 'encounter').data ?? [];
  const { create, remove } = useRecordMutations(campaign.id);
  const heroes = campaign.members.filter((m) => m.character).map((m) => m.character!);
  const [custom, setCustom] = useState<{ count: number; level: number } | null>(heroes.length ? null : { count: 4, level: 1 });
  const [opts, setOpts] = useState({ rollHp: false, rollInit: true, hidden: false, place: true });
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const levels = custom ? Array(custom.count).fill(custom.level) : heroes.map((h) => h.level);
  const budget = partyBudget(levels);
  const rows = entries.map((e) => ({ ...e, m: index.get(e.id) })).filter((r) => r.m);
  const xp = rows.reduce((s, r) => s + r.m!.xp * r.qty, 0);
  const total = rows.reduce((s, r) => s + r.qty, 0);
  const diff = difficultyOf(xp, budget);
  const scale = Math.max(budget.high * 1.6, xp, 1);
  const pct = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;

  const setQty = (id: string, qty: number) => setEntries((list) => (qty <= 0 ? list.filter((e) => e.id !== id) : list.map((e) => (e.id === id ? { ...e, qty: Math.min(30, qty) } : e))));

  async function send() {
    if (!combat) return;
    if (combat.combatants.length + total > 60) return toast.error('The tracker holds up to 60 combatants.');
    setBusy(true);
    try {
      let list = [...combat.combatants];
      for (const r of rows) list = [...list, ...monsterCombatants(r.m!, r.qty, { ...opts, existing: list })];
      const next: CombatState = { ...combat, combatants: list };
      const saved = await api.put<CombatState>(`/campaigns/${campaign.id}/combat`, next);
      qc.setQueryData(keys.combat(campaign.id), saved);
      if (opts.place && campaign.activeMapId) {
        await api.post(`/campaigns/${campaign.id}/maps/${campaign.activeMapId}/sync-combat`, {}).catch((e) => toast.error(errMsg(e)));
        qc.invalidateQueries({ queryKey: keys.maps(campaign.id) });
      }
      toast.success(`${total} monster${total === 1 ? '' : 's'} added to combat`);
      navigate(`/c/${campaign.id}/combat`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const title = name.trim() || rows.map((r) => `${r.m!.name} ×${r.qty}`).join(', ').slice(0, 80);
    create.mutate({ kind: 'encounter', data: { name: title, monsters: JSON.stringify(entries), xp, difficulty: diff } }, { onSuccess: () => { toast.success('Encounter saved'); setName(''); } });
  }

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted"><Swords className="h-4 w-4 text-gold" />Encounter</h3>
        {rows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line p-4 text-center text-sm text-faint">Tap <b className="text-muted">Add</b> on a monster to put it in this fight.</p>
        ) : (
          <div className="space-y-1.5">
            {rows.map((r) => (
              <motion.div layout key={r.id} className="flex items-center gap-2 rounded-xl border border-line bg-surface-2/60 p-2">
                <span className="text-lg">{monsterIcon(r.m!)}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{r.m!.name}</div>
                  <div className="text-[11px] text-muted">CR {r.m!.cr} · {(r.m!.xp * r.qty).toLocaleString()} XP</div>
                </div>
                <div className="flex items-center rounded-lg border border-line">
                  <button className="grid h-7 w-7 cursor-pointer place-items-center text-muted hover:text-ink" onClick={() => setQty(r.id, r.qty - 1)} aria-label={`One less ${r.m!.name}`}><Minus className="h-3.5 w-3.5" /></button>
                  <span className="w-6 text-center text-sm font-semibold tabular-nums">{r.qty}</span>
                  <button className="grid h-7 w-7 cursor-pointer place-items-center text-muted hover:text-ink" onClick={() => setQty(r.id, r.qty + 1)} aria-label={`One more ${r.m!.name}`}><Plus className="h-3.5 w-3.5" /></button>
                </div>
              </motion.div>
            ))}
            <button className="cursor-pointer text-xs text-faint hover:text-bad" onClick={() => setEntries(() => [])}>Clear all</button>
          </div>
        )}

        {/* Difficulty */}
        <div className="mt-4 rounded-xl border border-line bg-surface-2/40 p-3">
          <div className="flex items-baseline justify-between">
            <span className={cx('heading text-2xl font-bold', DIFFICULTY_INFO[diff].tone)} data-testid="difficulty">{diff === 'None' ? '—' : diff}</span>
            <span className="text-sm tabular-nums text-muted">{xp.toLocaleString()} XP</span>
          </div>
          <div className="relative mt-2 h-2.5 overflow-hidden rounded-full bg-white/5">
            <div className="absolute inset-y-0 left-0 bg-ok/25" style={{ width: pct(budget.moderate) }} />
            <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-ok via-warn to-bad transition-all" style={{ width: pct(xp), opacity: 0.9 }} />
            {[budget.low, budget.moderate, budget.high].map((v, i) => <div key={i} className="absolute inset-y-0 w-px bg-ink/60" style={{ left: pct(v) }} />)}
          </div>
          <div className="mt-1.5 grid grid-cols-3 text-[10px] text-faint">
            <span>Low {budget.low.toLocaleString()}</span><span className="text-center">Moderate {budget.moderate.toLocaleString()}</span><span className="text-right">High {budget.high.toLocaleString()}</span>
          </div>
          <p className="mt-2 text-xs text-muted">{DIFFICULTY_INFO[diff].text}</p>
        </div>

        {/* Party */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-muted">
            <span className="flex items-center gap-1.5"><Users className="h-3.5 w-3.5" />Party</span>
            {heroes.length > 0 && (
              <button className="-my-2 cursor-pointer py-2 text-[11px] font-medium normal-case text-gold hover:underline" onClick={() => setCustom(custom ? null : { count: heroes.length, level: Math.round(levels.reduce((a, b) => a + b, 0) / Math.max(1, levels.length)) || 1 })}>
                {custom ? 'Use my party' : 'Customise'}
              </button>
            )}
          </div>
          {custom ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label className="flex items-center gap-2"><NumberStepper value={custom.count} min={1} max={10} onChange={(v) => setCustom({ ...custom, count: v })} />characters</label>
              <label className="flex items-center gap-2">at level <NumberStepper value={custom.level} min={1} max={20} onChange={(v) => setCustom({ ...custom, level: v })} /></label>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {heroes.map((h) => <Badge key={h.id} tone="info">{h.icon} {h.name} · Lv {h.level}</Badge>)}
            </div>
          )}
        </div>

        {/* Send */}
        <div className="mt-4 flex flex-col items-start gap-1 border-t border-line pt-4">
          <Toggle size="sm" checked={opts.rollInit} onChange={(v) => setOpts({ ...opts, rollInit: v })} label={<span className="text-xs text-muted">Roll initiative for them</span>} />
          <Toggle size="sm" checked={opts.rollHp} onChange={(v) => setOpts({ ...opts, rollHp: v })} label={<span className="text-xs text-muted">Roll hit points (otherwise average)</span>} />
          <Toggle size="sm" checked={opts.hidden} onChange={(v) => setOpts({ ...opts, hidden: v })} label={<span className="text-xs text-muted">Hidden from players (ambush!)</span>} />
          {campaign.activeMapId && <Toggle size="sm" checked={opts.place} onChange={(v) => setOpts({ ...opts, place: v })} label={<span className="text-xs text-muted">Drop tokens on the shown battle map</span>} />}
          <Button variant="primary" className="mt-1 w-full justify-center" disabled={!rows.length} loading={busy} onClick={send}>
            <Swords className="h-4 w-4" />Send to combat{total ? ` (${total})` : ''}
          </Button>
          <div className="flex gap-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name to save as…" className="h-9 text-sm" aria-label="Encounter name" />
            <Button size="sm" className="h-9" disabled={!rows.length} onClick={save}><Save className="h-4 w-4" />Save</Button>
          </div>
        </div>
      </div>

      {saved.length > 0 && (
        <div className="card p-4">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted"><FolderOpen className="h-4 w-4 text-gold" />Saved encounters</h3>
          <div className="space-y-1">
            {saved.map((r) => (
              <div key={r.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/[0.03]">
                <button className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => { try { setEntries(() => JSON.parse(r.data.monsters || '[]')); toast(`Loaded “${r.data.name}”`); } catch { toast.error('Could not load that encounter.'); } }}>
                  <div className="truncate text-sm font-medium">{r.data.name}</div>
                  <div className="text-[11px] text-muted">{Number(r.data.xp || 0).toLocaleString()} XP · {r.data.difficulty}</div>
                </button>
                <Button size="icon-sm" variant="ghost" className="hover:text-bad" aria-label={`Delete ${r.data.name}`}
                  onClick={async () => { if (await confirmDialog({ title: `Delete “${r.data.name}”?`, confirmLabel: 'Delete', danger: true })) remove.mutate(r.id); }}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
