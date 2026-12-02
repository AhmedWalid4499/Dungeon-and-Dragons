import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  BookOpen, ChevronLeft, ChevronRight, Dices, Eye, EyeOff, Flag, Grid3x3, HeartCrack, Heart, Plus, Shield, Skull, Swords, Trash2, UserPlus, X, Zap,
} from 'lucide-react';
import { CONDITION_NAMES, fmtMod } from '@shared/rules';
import { average, roll as localRoll } from '@shared/dice';
import type { CombatState, Combatant, SrdMonster } from '@shared/types';
import { api, errMsg } from '../lib/api';
import { keys, useCombat } from '../lib/queries';
import { uid } from '../lib/format';
import { Badge, Button, Drawer, Empty, HpBar, Input, Modal, NumberStepper, PageHeader, Select, Toggle, Token, confirmDialog, cx } from '../components/ui';
import { useRoll } from '../components/dice';
import { MonsterBrowser, MonsterStatBlock, monsterCombatants, useMonsterIndex, useMonsters } from '../components/monsters';
import { useCampaignCtx } from './context';

export function sortCombatants(list: Combatant[]) {
  return [...list].sort((a, b) => {
    const ai = a.initiative ?? -999;
    const bi = b.initiative ?? -999;
    if (bi !== ai) return bi - ai;
    if ((b.initBonus ?? 0) !== (a.initBonus ?? 0)) return (b.initBonus ?? 0) - (a.initBonus ?? 0);
    return a.name.localeCompare(b.name);
  });
}

const isDown = (c: Combatant) => (c.status === 'down') || (c.maxHp != null && c.maxHp > 0 && (c.hp ?? 0) <= 0);

export default function CombatPage() {
  const { isDm } = useCampaignCtx();
  return isDm ? <DmCombat /> : <PlayerCombat />;
}

// ======================= DM =======================

function useCombatSave(campaignId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (s: CombatState) => api.put<CombatState>(`/campaigns/${campaignId}/combat`, s),
    onMutate: (s) => qc.setQueryData(keys.combat(campaignId), s),
    onError: (e) => {
      toast.error(errMsg(e));
      qc.invalidateQueries({ queryKey: keys.combat(campaignId) });
    },
  });
}

function DmCombat() {
  const { campaign } = useCampaignCtx();
  const { data: state } = useCombat(campaign.id);
  const save = useCombatSave(campaign.id);
  const qc = useQueryClient();
  const sorted = useMemo(() => sortCombatants(state?.combatants ?? []), [state]);
  const [statFor, setStatFor] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);

  if (!state) return null;
  const set = (patch: Partial<CombatState>) => save.mutate({ ...state, ...patch });
  const updateC = (id: string, patch: Partial<Combatant>) => set({ combatants: state.combatants.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

  const partyChars = campaign.members.filter((m) => m.character && !state.combatants.some((c) => c.characterId === m.character!.id));

  function addParty() {
    const add: Combatant[] = partyChars.map((m) => ({
      id: uid(), name: m.character!.name, side: 'party', characterId: m.character!.id, initiative: null, initBonus: 0, conditions: [],
    }));
    set({ combatants: [...state!.combatants, ...add] });
  }

  function rollNpcs() {
    set({
      combatants: state!.combatants.map((c) => (c.side !== 'party' && c.initiative == null ? { ...c, initiative: localRoll(`1d20${fmtMod(c.initBonus)}`)!.total } : c)),
    });
  }

  function start() {
    const order = sortCombatants(state!.combatants);
    if (!order.length) return toast.error('Add some combatants first.');
    set({ active: true, round: 1, currentId: order[0].id });
  }

  function step(dir: 1 | -1) {
    if (!sorted.length) return;
    let idx = sorted.findIndex((c) => c.id === state!.currentId);
    let round = state!.round;
    for (let i = 0; i < sorted.length; i++) {
      idx += dir;
      if (idx >= sorted.length) { idx = 0; round++; }
      if (idx < 0) { idx = sorted.length - 1; round = Math.max(1, round - 1); }
      const c = sorted[idx];
      // Skip defeated enemies automatically.
      if (!(c.side === 'enemy' && isDown(c))) break;
    }
    set({ currentId: sorted[idx].id, round });
  }

  async function end() {
    const enemies = state!.combatants.filter((c) => c.side !== 'party').length;
    const ok = await confirmDialog({ title: 'End combat?', body: enemies ? 'Enemies and allies will be cleared from the tracker. Party members stay.' : undefined, confirmLabel: 'End combat' });
    if (!ok) return;
    set({ active: false, round: 1, currentId: null, combatants: state!.combatants.filter((c) => c.side === 'party').map((c) => ({ ...c, initiative: null })) });
  }

  async function partyHp(c: Combatant, amount: number, type: 'damage' | 'heal') {
    try {
      await api.post(`/characters/${c.characterId}/hp`, { amount, type });
      qc.invalidateQueries({ queryKey: keys.campaign(campaign.id) });
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  function applyHp(c: Combatant, amount: number, type: 'damage' | 'heal') {
    if (c.characterId) return partyHp(c, amount, type);
    const max = c.maxHp ?? 0;
    let hp = c.hp ?? 0;
    let temp = c.tempHp ?? 0;
    if (type === 'damage') {
      const absorbed = Math.min(temp, amount);
      temp -= absorbed;
      hp = Math.max(0, hp - (amount - absorbed));
    } else hp = Math.min(max || hp + amount, hp + amount);
    updateC(c.id, { hp, tempHp: temp });
    if (type === 'damage' && hp === 0 && c.side === 'enemy') toast(`${c.name} is down! 💀`);
  }

  async function setConditions(c: Combatant, conditions: string[]) {
    if (c.characterId) {
      try {
        await api.patch(`/characters/${c.characterId}`, { data: { conditions } });
      } catch (e) {
        toast.error(errMsg(e));
      }
    } else updateC(c.id, { conditions });
  }

  async function placeOnMap() {
    setPlacing(true);
    try {
      const r = await api.post<{ placed: number }>(`/campaigns/${campaign.id}/maps/${campaign.activeMapId}/sync-combat`, {});
      qc.invalidateQueries({ queryKey: keys.maps(campaign.id) });
      toast.success(r.placed ? `Placed ${r.placed} token${r.placed === 1 ? '' : 's'} on the map` : 'Everyone is already on the map');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setPlacing(false);
    }
  }

  const current = sorted.find((c) => c.id === state.currentId);
  const statC = state.combatants.find((c) => c.id === statFor);

  return (
    <div>
      <PageHeader
        icon={<Swords className="h-7 w-7" />}
        title="Combat tracker"
        subtitle={state.active ? 'Players see the turn order live. Enemy HP shows to them only as Healthy, Bloodied or Down.' : 'Add combatants, roll initiative and start the fight. Players can roll their own initiative.'}
        actions={
          <>
            {partyChars.length > 0 && <Button onClick={addParty}><UserPlus className="h-4 w-4" />Add party ({partyChars.length})</Button>}
            {state.combatants.some((c) => c.side !== 'party' && c.initiative == null) && <Button onClick={rollNpcs}><Dices className="h-4 w-4" />Roll for NPCs</Button>}
            {campaign.activeMapId && state.combatants.length > 0 && <Button onClick={placeOnMap} loading={placing} title="Add a token for every combatant to the battle map the players can see"><Grid3x3 className="h-4 w-4" />Put on map</Button>}
            {state.active ? (
              <Button variant="danger" onClick={end}><Flag className="h-4 w-4" />End combat</Button>
            ) : (
              <Button variant="primary" onClick={start} disabled={!state.combatants.length}><Swords className="h-4 w-4" />Start combat</Button>
            )}
          </>
        }
      />

      {state.active && (
        <div className="card mb-5 flex flex-wrap items-center gap-4 border-gold/30 bg-gold/[0.04] p-4">
          <div className="text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">Round</div>
            <motion.div key={state.round} initial={{ scale: 1.4, color: '#f6d58f' }} animate={{ scale: 1, color: '#e9ebf0' }} className="text-3xl font-bold tabular-nums">{state.round}</motion.div>
          </div>
          <div className="h-10 w-px bg-line" />
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">Current turn</div>
            <div className="truncate text-lg font-semibold text-gold-soft">{current ? `▶ ${current.name}` : '—'}</div>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => step(-1)} aria-label="Previous turn"><ChevronLeft className="h-4 w-4" />Prev</Button>
            <Button variant="primary" onClick={() => step(1)}>Next turn<ChevronRight className="h-4 w-4" /></Button>
          </div>
        </div>
      )}

      {sorted.length === 0 ? (
        <Empty icon={<Swords className="h-6 w-6" />} title="The battlefield is quiet" body="Add your party and some enemies below to set up an encounter." />
      ) : (
        <motion.div layout className="space-y-2">
          <AnimatePresence initial={false}>
            {sorted.map((c) => (
              <DmRow key={c.id} c={c} active={state.active && c.id === state.currentId}
                onChange={(p) => updateC(c.id, p)}
                onHp={(amount, type) => applyHp(c, amount, type)}
                onConditions={(list) => setConditions(c, list)}
                onRemove={() => set({ combatants: state.combatants.filter((x) => x.id !== c.id), currentId: state.currentId === c.id ? null : state.currentId })}
                onMakeCurrent={() => set({ currentId: c.id })}
                onStats={c.monsterId ? () => setStatFor(c.id) : undefined}
              />
            ))}
          </AnimatePresence>
        </motion.div>
      )}

      <AddCombatant existing={state.combatants} onAdd={(list) => {
        if (state.combatants.length + list.length > 60) return toast.error('The tracker holds up to 60 combatants.');
        set({ combatants: [...state.combatants, ...list] });
      }} />
      <StatDrawer c={statC} onClose={() => setStatFor(null)} />
    </div>
  );
}

function DmRow({ c, active, onChange, onHp, onConditions, onRemove, onMakeCurrent, onStats }: {
  c: Combatant; active: boolean; onChange: (p: Partial<Combatant>) => void; onHp: (n: number, t: 'damage' | 'heal') => void;
  onConditions: (l: string[]) => void; onRemove: () => void; onMakeCurrent: () => void; onStats?: () => void;
}) {
  const [amt, setAmt] = useState('');
  const [init, setInit] = useState(c.initiative?.toString() ?? '');
  useEffect(() => setInit(c.initiative?.toString() ?? ''), [c.initiative]);
  const down = isDown(c);
  const hpKnown = c.maxHp != null && c.maxHp > 0;
  const sideTone = c.side === 'party' ? 'info' : c.side === 'ally' ? 'ok' : 'bad';
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (active) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [active]);

  const hit = (t: 'damage' | 'heal') => {
    const n = parseInt(amt, 10);
    if (n > 0) onHp(n, t);
    setAmt('');
  };

  return (
    <motion.div ref={ref} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 30 }} transition={{ type: 'spring', stiffness: 500, damping: 40 }}
      className={cx('card relative overflow-hidden p-3 transition', active && 'border-gold/60 bg-gold/[0.07] shadow-[0_0_0_1px_rgba(233,180,76,0.35),0_10px_40px_-15px_rgba(233,180,76,0.5)]', down && 'opacity-55', c.hidden && 'border-dashed')}>
      {active && <motion.div layoutId="turn-bar" className="absolute inset-y-0 left-0 w-1 bg-gold" />}
      <div className="flex flex-wrap items-center gap-3">
        <input value={init} onChange={(e) => setInit(e.target.value.replace(/[^0-9-]/g, ''))}
          onBlur={() => { const v = init === '' ? null : Number(init); if (v !== c.initiative) onChange({ initiative: v }); }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          className="h-11 w-12 shrink-0 rounded-xl border border-line bg-surface-2 text-center text-lg font-bold tabular-nums outline-none focus:border-gold/60" title="Initiative" placeholder="–" aria-label={`Initiative for ${c.name}`} />
        <button onClick={onMakeCurrent} className="cursor-pointer" title="Make this the current turn">
          <Token color={c.color ?? (c.side === 'enemy' ? '#ef4444' : c.side === 'ally' ? '#10b981' : '#3b82f6')} icon={down ? '💀' : c.icon} portrait={down ? undefined : c.portrait} name={c.name} size={40} />
        </button>
        <div className="min-w-[140px] flex-1">
          <div className="flex items-center gap-2">
            <span className={cx('truncate font-semibold', down && 'line-through')}>{c.name}</span>
            <Badge tone={sideTone}>{c.side}</Badge>
            {c.ac != null && <span className="flex items-center gap-1 text-xs text-muted"><Shield className="h-3 w-3" />{c.ac}</span>}
          </div>
          {hpKnown ? <HpBar hp={c.hp ?? 0} max={c.maxHp!} temp={c.tempHp ?? 0} size="sm" className="mt-1.5 max-w-xs" /> : <span className="text-xs text-faint">{c.side === 'party' ? 'Link a character for HP' : 'No HP set'}</span>}
        </div>
        <div className="flex items-center gap-1.5">
          <input value={amt} inputMode="numeric" onChange={(e) => setAmt(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && hit('damage')}
            placeholder="HP" className="h-9 w-14 rounded-lg border border-line bg-surface-2 text-center text-sm outline-none focus:border-gold/60" aria-label={`HP change for ${c.name}`} />
          {onStats && <Button size="icon-sm" variant="ghost" onClick={onStats} title="Stat block & attacks" aria-label={`Stat block for ${c.name}`}><BookOpen className="h-4 w-4" /></Button>}
          <Button size="icon-sm" variant="danger" onClick={() => hit('damage')} title="Damage"><HeartCrack className="h-4 w-4" /></Button>
          <Button size="icon-sm" className="border border-ok/30 bg-ok/15 text-ok hover:bg-ok/25" onClick={() => hit('heal')} title="Heal"><Heart className="h-4 w-4" /></Button>
          {c.side !== 'party' && (
            <Button size="icon-sm" variant="ghost" onClick={() => onChange({ hidden: !c.hidden })} title={c.hidden ? 'Hidden from players' : 'Visible to players'}>
              {c.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          )}
          <Button size="icon-sm" variant="ghost" onClick={onRemove} title="Remove" className="hover:text-bad"><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-[60px]">
        {c.conditions.map((cond) => (
          <button key={cond} onClick={() => onConditions(c.conditions.filter((x) => x !== cond))} className="flex cursor-pointer items-center gap-1 rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 text-[11px] font-medium text-warn hover:bg-warn/20">
            {cond}<X className="h-3 w-3" />
          </button>
        ))}
        <select value="" onChange={(e) => e.target.value && onConditions([...c.conditions, e.target.value])} className="cursor-pointer rounded-full border border-line bg-transparent px-2 py-0.5 text-[11px] text-faint outline-none hover:text-muted" aria-label="Add condition">
          <option value="">+ condition</option>
          {CONDITION_NAMES.filter((x) => !c.conditions.includes(x)).map((x) => <option key={x}>{x}</option>)}
        </select>
        {c.notes && <span className="text-xs text-faint">· {c.notes}</span>}
      </div>
    </motion.div>
  );
}

function StatDrawer({ c, onClose }: { c?: Combatant; onClose: () => void }) {
  const index = useMonsterIndex();
  const roll = useRoll();
  const [secret, setSecret] = useState(true);
  const m = c?.monsterId ? index.get(c.monsterId) : undefined;
  return (
    <Drawer open={!!c} onClose={onClose} title={c?.name ?? ''}
      footer={<Toggle size="sm" checked={secret} onChange={setSecret} label={<span className="text-xs text-muted">Roll in secret (only you see it)</span>} />}>
      {m ? <MonsterStatBlock m={m} name={c!.name} onRoll={(expr, label) => roll(expr, { label, private: secret })} /> : <p className="text-muted">Loading stat block…</p>}
    </Drawer>
  );
}

function AddCombatant({ onAdd, existing }: { onAdd: (list: Combatant[]) => void; existing: Combatant[] }) {
  const [f, setF] = useState({ name: '', count: '1', initBonus: '', hp: '', ac: '', side: 'enemy' as Combatant['side'], rollHp: false, rollInit: true });
  const [picker, setPicker] = useState(false);
  const [pickQty, setPickQty] = useState(1);
  const { data: monsters } = useMonsters();
  const byName = useMemo(() => new Map((monsters ?? []).map((m) => [m.name.toLowerCase(), m])), [monsters]);
  const match = byName.get(f.name.trim().toLowerCase());

  function addMonster(m: SrdMonster, qty: number) {
    const side = f.side === 'party' ? 'enemy' : f.side;
    onAdd(monsterCombatants(m, qty, { rollHp: f.rollHp, rollInit: f.rollInit, existing, side }));
    toast.success(`Added ${qty > 1 ? `${qty} × ` : ''}${m.name}`);
  }

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return;
    const n = Math.max(1, Math.min(20, Number(f.count) || 1));
    // A name from the monster list with no stats typed in fills everything from the stat block.
    if (match && !f.hp && !f.ac && !f.initBonus) {
      addMonster(match, n);
      setF({ ...f, name: '', count: '1' });
      return;
    }
    const bonus = Number(f.initBonus) || 0;
    const colors = { enemy: '#ef4444', ally: '#10b981', party: '#3b82f6' };
    const list: Combatant[] = Array.from({ length: n }, (_, i) => {
      const isExpr = /d/i.test(f.hp);
      const hp = f.hp ? (isExpr ? (f.rollHp ? localRoll(f.hp)?.total : average(f.hp)) ?? 0 : Number(f.hp) || 0) : undefined;
      return {
        id: uid(), name: n > 1 ? `${f.name.trim()} ${i + 1}` : f.name.trim(), side: f.side,
        initiative: f.rollInit ? localRoll(`1d20${fmtMod(bonus)}`)!.total : null, initBonus: bonus,
        ac: f.ac ? Number(f.ac) : undefined, maxHp: hp, hp, tempHp: 0, conditions: [], color: colors[f.side], hidden: false,
      };
    });
    onAdd(list);
    setF({ ...f, name: '', count: '1' });
  }
  return (
    <form onSubmit={add} className="card mt-5 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted"><Plus className="h-4 w-4 text-gold" />Add combatants</h3>
        <Button type="button" size="sm" variant="subtle" onClick={() => setPicker(true)}><Skull className="h-4 w-4" />From monster list</Button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-[2fr_70px_90px_1fr_70px_110px_auto]">
        <Input placeholder="Name (e.g. Goblin Warrior)" list="srd-monster-names" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="col-span-2 sm:col-span-4 lg:col-span-1" aria-label="Combatant name" />
        <datalist id="srd-monster-names">{(monsters ?? []).map((m) => <option key={m.id} value={m.name} />)}</datalist>
        <Input placeholder="Qty" type="number" min={1} max={20} value={f.count} onChange={(e) => setF({ ...f, count: e.target.value })} title="How many" />
        <Input placeholder={match ? `Init ${fmtMod(Math.floor((match.abilities.dex - 10) / 2))}` : 'Init +'} value={f.initBonus} onChange={(e) => setF({ ...f, initBonus: e.target.value })} title="Initiative bonus" />
        <Input placeholder={match ? `HP ${match.hp}` : 'HP (7 or 2d6)'} value={f.hp} onChange={(e) => setF({ ...f, hp: e.target.value })} title="Hit points: a number or a dice expression" />
        <Input placeholder={match ? `AC ${match.ac}` : 'AC'} value={f.ac} onChange={(e) => setF({ ...f, ac: e.target.value.replace(/\D/g, '') })} />
        <Select value={f.side} onChange={(e) => setF({ ...f, side: e.target.value as Combatant['side'] })}>
          <option value="enemy">Enemy</option><option value="ally">Ally</option><option value="party">Party</option>
        </Select>
        <Button type="submit" variant="primary" className="justify-center"><Plus className="h-4 w-4" />Add</Button>
      </div>
      {match && !f.hp && !f.ac && !f.initBonus && <p className="mt-2 text-xs text-gold/90">✨ {match.name} is in the monster list: HP, AC, initiative and attacks will be filled in for you.</p>}
      <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted">
        <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={f.rollInit} onChange={(e) => setF({ ...f, rollInit: e.target.checked })} className="accent-[#e9b44c]" />Roll initiative now</label>
        <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={f.rollHp} onChange={(e) => setF({ ...f, rollHp: e.target.checked })} className="accent-[#e9b44c]" />Roll HP dice (otherwise average)</label>
      </div>
      <Modal open={picker} onClose={() => setPicker(false)} title="Add from the monster list" width="max-w-3xl">
        <div className="mb-3 flex items-center gap-2 text-sm text-muted">How many each time: <NumberStepper value={pickQty} min={1} max={20} onChange={setPickQty} /></div>
        <MonsterBrowser addLabel={`Add ×${pickQty}`} onAdd={(m) => addMonster(m, pickQty)} />
      </Modal>
    </form>
  );
}

// ======================= Player =======================

function PlayerCombat() {
  const { campaign, me } = useCampaignCtx();
  const { data: state } = useCombat(campaign.id);
  const mine = campaign.members.find((m) => m.userId === me.id)?.character;
  const sorted = useMemo(() => sortCombatants(state?.combatants ?? []), [state]);
  const [rolling, setRolling] = useState(false);
  if (!state) return null;
  const myEntry = mine ? state.combatants.find((c) => c.characterId === mine.id) : undefined;
  const myTurn = state.active && myEntry && state.currentId === myEntry.id;

  async function rollInit() {
    setRolling(true);
    try {
      const r = await api.post<{ total: number }>(`/campaigns/${campaign.id}/combat/initiative`, {});
      toast.success(`Initiative: ${r.total}`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setRolling(false);
    }
  }

  return (
    <div>
      <PageHeader icon={<Swords className="h-7 w-7" />} title="Combat" subtitle={state.active ? `Round ${state.round}. The order updates live as your DM runs the fight.` : 'No fight right now. When your DM starts combat, it appears here instantly.'}
        actions={mine && (state.active || state.combatants.length > 0) && (!myEntry || myEntry.initiative == null) && <Button variant="primary" onClick={rollInit} loading={rolling}><Zap className="h-4 w-4" />Roll initiative</Button>} />

      <AnimatePresence>
        {myTurn && (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
            className="mb-5 animate-pulse-gold rounded-2xl border border-gold/60 bg-gradient-to-r from-gold/20 to-gold/5 p-5 text-center">
            <div className="heading text-2xl font-bold text-gold-soft">⚔️ It's your turn!</div>
            <p className="mt-1 text-sm text-muted">Move, take an action and a bonus action. Click skills and attacks on your sheet to roll.</p>
          </motion.div>
        )}
      </AnimatePresence>

      {!state.active && state.combatants.length === 0 ? (
        <Empty icon={<Swords className="h-6 w-6" />} title="All is calm… for now" body="Keep your weapons close." />
      ) : (
        <div className="space-y-2">
          {sorted.map((c, i) => {
            const active = state.active && c.id === state.currentId;
            const isMe = c.characterId && c.characterId === mine?.id;
            const down = isDown(c);
            return (
              <motion.div key={c.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 40, delay: i * 0.02 }}
                className={cx('card flex items-center gap-4 p-3', active && 'border-gold/60 bg-gold/[0.07] shadow-[0_0_0_1px_rgba(233,180,76,0.35)]', down && 'opacity-55', isMe && !active && 'border-info/30')}>
                <div className="w-10 text-center text-xl font-bold tabular-nums text-muted">{c.initiative ?? '–'}</div>
                <Token color={c.color ?? (c.side === 'enemy' ? '#ef4444' : '#3b82f6')} icon={down ? '💀' : c.icon} portrait={down ? undefined : c.portrait} name={c.name} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={cx('truncate font-semibold', down && 'line-through')}>{c.name}</span>
                    {isMe && <Badge tone="info">You</Badge>}
                    {active && <Badge tone="gold">Acting</Badge>}
                  </div>
                  {c.side === 'party' && c.maxHp ? (
                    <HpBar hp={c.hp ?? 0} max={c.maxHp} temp={c.tempHp ?? 0} size="sm" className="mt-1.5 max-w-xs" />
                  ) : c.status ? (
                    <div className="mt-1"><Badge tone={c.status === 'healthy' ? 'ok' : c.status === 'bloodied' ? 'warn' : 'bad'} dot>{c.status === 'down' ? <><Skull className="h-3 w-3" />Down</> : c.status[0].toUpperCase() + c.status.slice(1)}</Badge></div>
                  ) : null}
                </div>
                <div className="hidden flex-wrap justify-end gap-1 sm:flex">
                  {c.conditions.map((x) => <Badge key={x} tone="warn">{x}</Badge>)}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Fires toasts when combat starts or it becomes the player's turn, wherever they are in the campaign. */
export function CombatWatcher() {
  const { campaign, me, isDm } = useCampaignCtx();
  const { data: state } = useCombat(campaign.id);
  const prev = useRef<{ active?: boolean; currentId?: string | null }>({});
  const mine = campaign.members.find((m) => m.userId === me.id)?.character;
  useEffect(() => {
    if (!state) return;
    const p = prev.current;
    if (p.active === false && state.active) toast('⚔️ Combat has started! Roll initiative.', { duration: 5000 });
    if (!isDm && mine && state.active && state.currentId !== p.currentId) {
      const entry = state.combatants.find((c) => c.id === state.currentId);
      if (entry?.characterId === mine.id) {
        toast.success("⚔️ It's your turn!", { duration: 6000 });
        navigator.vibrate?.(150);
      }
    }
    prev.current = { active: state.active, currentId: state.currentId };
  }, [state, isDm, mine]);
  return null;
}
