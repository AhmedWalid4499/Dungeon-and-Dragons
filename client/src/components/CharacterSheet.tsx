import { PortraitPicker } from './Portrait';
import { ItemBrowser, ItemDetails, armorAc, itemIcon, itemSummary, useItemIndex } from './items';
import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import {
  ArrowUpCircle, BedDouble, Coffee, Footprints, Heart, HeartCrack, Plus, Shield, Skull, Sparkles, Star, Swords, Trash2, Wand2, Zap,
  Backpack, BookOpen, ScrollText, Eye, Crosshair, ChevronDown, Search, Printer,
} from 'lucide-react';
import { SPELL_CLASSES, SpellBrowser, SpellDetails, SpellLevelBadge, SpellTags, spellDamage, useSpellIndex } from './spells';
import {
  ABILITIES, ABILITY_NAMES, CLASSES, CLASS_NAMES, CONDITIONS, SKILLS, SKILL_KEYS, SPECIES_NAMES, BACKGROUND_NAMES, ALIGNMENTS,
  fmtMod, mod, profBonus, spellSlotsFor, type Ability, type Skill,
} from '@shared/rules';
import { CLASS_FEATURES, asiLevels, featurePlain, levelChoices } from '@shared/guide';
import { abilityMod, initiativeOf, passivePerception, saveBonus, skillBonus, spellAttack, spellSaveDc } from '@shared/character';
import { d20Expr, roll as localRoll } from '@shared/dice';
import type { Character, CharacterData, SrdItem } from '@shared/types';
import { useCharacter, useCharacterPatch, useHpChange } from '../lib/queries';
import { uid } from '../lib/format';
import { useHomebrewFeats, useHomebrewRules } from '../lib/homebrew';
import { useRoll } from './dice';
import { Badge, Button, Field, HpBar, Input, Modal, PageLoader, Segmented, Select, Textarea, Token, cx } from './ui';

type Patch = (p: Partial<CharacterData>) => void;

export function CharacterSheet({ characterId, header }: { characterId: string; header?: ReactNode }) {
  const { data: ch, isLoading, error } = useCharacter(characterId);
  const patchMut = useCharacterPatch(characterId);
  if (isLoading) return <PageLoader />;
  if (error || !ch) return <p className="text-muted">Character not found.</p>;
  const patch: Patch = (p) => patchMut.mutate(p);
  return <Sheet ch={ch} patch={patch} header={header} />;
}

function Sheet({ ch, patch, header }: { ch: Character; patch: Patch; header?: ReactNode }) {
  useHomebrewRules();
  const d = ch.data;
  const edit = ch.canEdit;
  const roll = useRoll();
  const pb = profBonus(d.level);
  const cls = CLASSES[d.className];
  const dc = spellSaveDc(d);
  const atk = spellAttack(d);
  const [tab, setTab] = useState<'actions' | 'spells' | 'inventory' | 'features' | 'bio'>('actions');
  const [levelUp, setLevelUp] = useState(false);
  const [editBasics, setEditBasics] = useState(false);

  const r = (expr: string, label: string) => roll(expr, { label: `${d.name}: ${label}` });

  function longRest() {
    patch({
      hp: d.maxHp, tempHp: 0, slotsUsed: [], hitDiceUsed: 0, deathSaves: { successes: 0, failures: 0 },
      exhaustion: Math.max(0, d.exhaustion - 1), features: d.features.map((f) => ({ ...f, used: 0 })),
    });
    toast.success('Long rest complete. HP, Hit Dice and spell slots restored.');
  }
  function shortRest() {
    patch({ ...(cls?.caster === 'pact' ? { slotsUsed: [] } : {}) });
    toast.success(cls?.caster === 'pact' ? 'Short rest: Pact Magic slots restored. Spend Hit Dice to heal.' : 'Short rest taken. Spend Hit Dice below to heal.');
  }

  return (
    <div className="space-y-5">
      {header}
      {/* Header */}
      <div className="card overflow-hidden">
        <div className="h-1.5" style={{ background: `linear-gradient(90deg, ${d.color}, transparent)` }} />
        <div className="flex flex-wrap items-center gap-5 p-5">
          <PortraitPicker color={d.color} icon={d.icon} name={d.name} portrait={d.portrait} size={72} editable={edit} onChange={(id) => patch({ portrait: id })} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="heading break-words text-2xl font-bold sm:truncate sm:text-3xl">{d.name}</h1>
              {d.inspiration && <Badge tone="gold"><Star className="h-3 w-3 fill-current" />Inspired</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted">
              Level {d.level} {d.species} {d.className}{d.subclass ? ` (${d.subclass})` : ''} · {d.background} · {d.alignment}
            </p>
            {ch.ownerName && <p className="mt-0.5 text-xs text-faint">Played by {ch.ownerName}{ch.campaignName ? ` · ${ch.campaignName}` : ''}</p>}
          </div>
          <a href={`/print/character/${ch.id}`} target="_blank" rel="noreferrer" title="Printable sheet / save as PDF"
            className="no-print inline-flex h-8 items-center gap-1.5 rounded-xl max-sm:order-last touch:h-9 border border-line px-3 text-sm font-medium text-muted transition hover:border-line-strong hover:text-ink">
            <Printer className="h-4 w-4" />PDF
          </a>
          {edit && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={d.inspiration ? 'primary' : 'secondary'} onClick={() => patch({ inspiration: !d.inspiration })} title="Heroic Inspiration"><Star className="h-4 w-4" />Inspiration</Button>
              <Button size="sm" onClick={shortRest}><Coffee className="h-4 w-4" />Short rest</Button>
              <Button size="sm" onClick={longRest}><BedDouble className="h-4 w-4" />Long rest</Button>
              {d.level < 20 && <Button size="sm" variant="primary" onClick={() => setLevelUp(true)}><ArrowUpCircle className="h-4 w-4" />Level up</Button>}
              <Button size="sm" variant="ghost" onClick={() => setEditBasics(true)}>Edit basics</Button>
            </div>
          )}
        </div>
      </div>

      {/* Quick stats */}
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        <StatTile icon={<Shield />} label="Armor Class" value={<NumEdit value={d.ac} onCommit={(v) => patch({ ac: v })} disabled={!edit} className="w-14 text-center text-2xl font-bold" />} />
        <StatTile icon={<Zap />} label="Initiative" value={fmtMod(initiativeOf(d))} onClick={() => r(d20Expr(initiativeOf(d)), 'Initiative')} />
        <StatTile icon={<Footprints />} label="Speed" value={<span className="flex items-baseline justify-center gap-0.5"><NumEdit value={d.speed} onCommit={(v) => patch({ speed: v })} disabled={!edit} className="w-12 text-center text-2xl font-bold" /><span className="text-xs text-muted">ft</span></span>} />
        <StatTile icon={<Sparkles />} label="Proficiency" value={fmtMod(pb)} />
        <StatTile icon={<Eye />} label="Passive Perc." value={passivePerception(d)} />
        <StatTile icon={<Wand2 />} label={dc ? 'Spell DC / Atk' : 'Hit Dice'} value={dc ? `${dc} / ${fmtMod(atk!)}` : `${d.level - d.hitDiceUsed}d${cls?.hitDie ?? 8}`} />
      </div>

      {/* Abilities strip */}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 sm:gap-3">
        {ABILITIES.map((a) => (
          <div key={a} className="card group relative p-3 text-center transition hover:border-gold/40">
            <button className="w-full cursor-pointer" onClick={() => r(d20Expr(abilityMod(d, a)), `${ABILITY_NAMES[a]} check`)} title={`Roll ${ABILITY_NAMES[a]} check`}>
              <div className="truncate text-[10px] font-semibold uppercase tracking-wide text-muted">{ABILITY_NAMES[a]}</div>
              <div className="mt-1 text-3xl font-bold tabular-nums group-hover:text-gold">{fmtMod(abilityMod(d, a))}</div>
            </button>
            <NumEdit value={d.abilities[a]} disabled={!edit} onCommit={(v) => patch({ abilities: { ...d.abilities, [a]: Math.max(1, Math.min(30, v)) } })}
              className="mx-auto mt-1 block w-12 rounded-full border border-line bg-bg/50 py-0.5 text-center text-xs font-semibold touch:w-14 touch:py-1.5" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left column */}
        <div className="space-y-5">
          <HpCard ch={ch} patch={patch} />
          <div className="card p-5">
            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted">Saving throws</h3>
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
              {ABILITIES.map((a) => (
                <RollRow key={a} prof={d.saveProfs.includes(a) ? 1 : 0} label={ABILITY_NAMES[a]} bonus={saveBonus(d, a)}
                  onToggle={edit ? () => patch({ saveProfs: d.saveProfs.includes(a) ? d.saveProfs.filter((x) => x !== a) : [...d.saveProfs, a] }) : undefined}
                  onRoll={() => r(d20Expr(saveBonus(d, a)), `${ABILITY_NAMES[a]} save`)} />
              ))}
            </div>
          </div>
          <ConditionsCard d={d} patch={patch} edit={edit} />
        </div>

        {/* Right column */}
        <div className="card h-fit p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted">Skills</h3>
            {edit && <span className="truncate text-[11px] text-faint">Click a dot for proficiency / expertise</span>}
          </div>
          <div className="grid grid-cols-1 gap-y-0.5 sm:grid-cols-2 sm:gap-x-4 lg:grid-cols-1 2xl:grid-cols-2">
            {SKILL_KEYS.map((s) => {
              const level = d.expertise.includes(s) ? 2 : d.skillProfs.includes(s) ? 1 : 0;
              return (
                <RollRow key={s} prof={level} label={SKILLS[s].name} sub={SKILLS[s].ability} bonus={skillBonus(d, s)}
                  onToggle={edit ? () => cycleSkill(d, s, patch) : undefined}
                  onRoll={() => r(d20Expr(skillBonus(d, s)), `${SKILLS[s].name} check`)} />
              );
            })}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line p-2">
          {([
            ['actions', 'Attacks', Swords], ['spells', 'Spells', Wand2], ['inventory', 'Inventory', Backpack], ['features', 'Features', BookOpen], ['bio', 'Bio & notes', ScrollText],
          ] as const).map(([k, label, Icon]) => (
            <button key={k} onClick={() => setTab(k)} className={cx('relative flex shrink-0 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition', tab === k ? 'text-ink' : 'text-muted hover:text-ink')}>
              {tab === k && <motion.span layoutId="sheet-tab" className="absolute inset-0 rounded-lg bg-white/[0.07]" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <Icon className="relative h-4 w-4" /><span className="relative">{label}</span>
            </button>
          ))}
        </div>
        <div className="p-5">
          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.15 }}>
              {tab === 'actions' && <AttacksTab d={d} patch={patch} edit={edit} roll={r} />}
              {tab === 'spells' && <SpellsTab d={d} patch={patch} edit={edit} roll={r} />}
              {tab === 'inventory' && <InventoryTab d={d} patch={patch} edit={edit} />}
              {tab === 'features' && <FeaturesTab d={d} patch={patch} edit={edit} />}
              {tab === 'bio' && <BioTab d={d} patch={patch} edit={edit} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <LevelUpModal open={levelUp} onClose={() => setLevelUp(false)} d={d} patch={patch} />
      <BasicsModal open={editBasics} onClose={() => setEditBasics(false)} d={d} patch={patch} />
    </div>
  );
}

function cycleSkill(d: CharacterData, s: Skill, patch: Patch) {
  if (d.expertise.includes(s)) patch({ expertise: d.expertise.filter((x) => x !== s), skillProfs: d.skillProfs.filter((x) => x !== s) });
  else if (d.skillProfs.includes(s)) patch({ expertise: [...d.expertise, s] });
  else patch({ skillProfs: [...d.skillProfs, s] });
}

// ---------- building blocks ----------

function StatTile({ icon, label, value, onClick }: { icon: ReactNode; label: string; value: ReactNode; onClick?: () => void }) {
  const Comp: any = onClick ? 'button' : 'div';
  return (
    <Comp onClick={onClick} className={cx('card flex flex-col items-center justify-center px-2 py-3 text-center', onClick && 'card-hover cursor-pointer')}>
      <div className="mb-1 text-gold [&>svg]:h-4 [&>svg]:w-4">{icon}</div>
      <div className="text-2xl font-bold tabular-nums leading-tight">{value}</div>
      <div className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-muted">{label}</div>
    </Comp>
  );
}

function RollRow({ prof, label, sub, bonus, onToggle, onRoll }: { prof: number; label: string; sub?: string; bonus: number; onToggle?: () => void; onRoll: () => void }) {
  return (
    <div className="group flex items-center gap-2 rounded-lg px-1.5 py-1 transition hover:bg-white/[0.04] touch:py-0">
      <button onClick={onToggle} disabled={!onToggle} className={cx('relative grid h-4 w-4 shrink-0 place-items-center rounded-full border transition after:absolute after:-inset-x-2 after:-inset-y-3', onToggle && 'cursor-pointer', prof === 2 ? 'border-gold bg-gold' : prof === 1 ? 'border-gold bg-gold/60' : 'border-line-strong')} title={prof === 2 ? 'Expertise' : prof ? 'Proficient' : 'Not proficient'}>
        {prof === 2 && <span className="h-1.5 w-1.5 rounded-full bg-[#1b1305]" />}
      </button>
      <button onClick={onRoll} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left touch:py-2.5">
        <span className="truncate text-sm group-hover:text-gold-soft">{label}</span>
        {sub && <span className="text-[10px] uppercase text-faint">{sub}</span>}
        <span className="ml-auto rounded-md bg-white/5 px-1.5 py-0.5 text-xs font-semibold tabular-nums group-hover:bg-gold/15 group-hover:text-gold">{fmtMod(bonus)}</span>
      </button>
    </div>
  );
}

/** Number input that commits on blur / enter. */
function NumEdit({ value, onCommit, disabled, className }: { value: number; onCommit: (v: number) => void; disabled?: boolean; className?: string }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  if (disabled) return <span className={className}>{value}</span>;
  const commit = () => {
    const n = Number(v);
    if (Number.isFinite(n) && n !== value) onCommit(Math.round(n));
    else setV(String(value));
  };
  return (
    <input value={v} inputMode="numeric" onChange={(e) => setV(e.target.value.replace(/[^0-9-]/g, ''))} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className={cx('bg-transparent outline-none transition hover:bg-white/5 focus:bg-white/10 rounded', className)} />
  );
}

/** Text input / textarea that commits on blur. */
function TextEdit({ value, onCommit, disabled, multiline, placeholder, className }: { value: string; onCommit: (v: string) => void; disabled?: boolean; multiline?: boolean; placeholder?: string; className?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  if (disabled) return <p className={cx('whitespace-pre-wrap text-sm', !value && 'text-faint', className)}>{value || '—'}</p>;
  const commit = () => v !== value && onCommit(v);
  return multiline ? (
    <Textarea value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} placeholder={placeholder} className={className} />
  ) : (
    <Input value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} placeholder={placeholder} className={className} />
  );
}

// ---------- HP ----------

function HpCard({ ch, patch }: { ch: Character; patch: Patch }) {
  const d = ch.data;
  const edit = ch.canEdit;
  const hpChange = useHpChange(ch.id);
  const roll = useRoll();
  const [amount, setAmount] = useState('');
  const die = CLASSES[d.className]?.hitDie ?? 8;
  const hdLeft = d.level - d.hitDiceUsed;
  const apply = (type: 'damage' | 'heal' | 'temp') => {
    const n = parseInt(amount, 10);
    if (!n || n < 0) return;
    hpChange.mutate({ amount: n, type });
    setAmount('');
  };
  async function spendHitDie() {
    if (hdLeft <= 0) return;
    const res = await roll(`1d${die}${fmtMod(abilityMod(d, 'con')).replace('+0', '')}`, { label: `${d.name}: Hit Die` });
    if (!res) return;
    const heal = Math.max(1, res.total);
    patch({ hitDiceUsed: d.hitDiceUsed + 1, hp: Math.min(d.maxHp, d.hp + heal) });
  }
  async function deathSave() {
    const res = await roll('1d20', { label: `${d.name}: Death save` });
    if (!res) return;
    const n = res.total;
    const ds = { ...d.deathSaves };
    if (n === 20) return patch({ hp: 1, deathSaves: { successes: 0, failures: 0 } });
    if (n === 1) ds.failures = Math.min(3, ds.failures + 2);
    else if (n >= 10) ds.successes = Math.min(3, ds.successes + 1);
    else ds.failures = Math.min(3, ds.failures + 1);
    patch({ deathSaves: ds });
  }
  const down = d.hp <= 0;

  return (
    <div className={cx('card p-5 transition', down && 'border-bad/40 bg-bad/[0.04]')}>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted"><Heart className="h-4 w-4 text-bad" />Hit points</h3>
        {edit && (
          <span className="flex items-center gap-1 text-xs text-muted">Max
            <NumEdit value={d.maxHp} onCommit={(v) => patch({ maxHp: Math.max(1, v), hp: Math.min(d.hp, Math.max(1, v)) })} className="w-12 text-center font-semibold text-ink touch:py-1.5" />
          </span>
        )}
      </div>
      <div className="flex items-end gap-3">
        <motion.span key={d.hp} initial={{ scale: 1.25, opacity: 0.4 }} animate={{ scale: 1, opacity: 1 }} className={cx('text-5xl font-bold tabular-nums leading-none', down ? 'text-bad' : d.hp <= d.maxHp / 2 ? 'text-warn' : 'text-ink')}>
          {d.hp}
        </motion.span>
        <span className="pb-1 text-lg text-muted">/ {d.maxHp}</span>
        {d.tempHp > 0 && <Badge tone="info" className="mb-1.5">+{d.tempHp} temp</Badge>}
      </div>
      <HpBar hp={d.hp} max={d.maxHp} temp={d.tempHp} showText={false} className="mt-3" />
      {edit && (
        <div className="mt-4 grid grid-cols-[4rem_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
          <input value={amount} inputMode="numeric" onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && apply('damage')}
            placeholder="0" className="field h-10 px-1 text-center text-lg font-semibold" aria-label="HP amount" />
          <Button className="justify-center px-2" variant="danger" onClick={() => apply('damage')}><HeartCrack className="h-4 w-4" />Damage</Button>
          <Button className="justify-center border border-ok/30 bg-ok/15 px-2 text-ok hover:bg-ok/25" onClick={() => apply('heal')}><Heart className="h-4 w-4" />Heal</Button>
          <Button variant="subtle" className="px-2.5" onClick={() => apply('temp')} title="Set temporary HP">Temp</Button>
        </div>
      )}
      <div className="mt-4 flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2 text-sm">
        <span className="text-muted">Hit Dice <span className="font-semibold text-ink">{hdLeft}/{d.level}</span> d{die}</span>
        {edit && <Button size="sm" variant="ghost" disabled={hdLeft <= 0 || d.hp >= d.maxHp} onClick={spendHitDie}>Spend 1</Button>}
      </div>
      <AnimatePresence>
        {down && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-4 rounded-xl border border-bad/30 bg-bad/10 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-2 text-sm font-semibold text-bad"><Skull className="h-4 w-4" />Death saves</span>
                {edit && <Button size="sm" variant="danger" onClick={deathSave}>Roll</Button>}
              </div>
              {(['successes', 'failures'] as const).map((k) => (
                <div key={k} className="flex items-center justify-between py-1 text-sm">
                  <span className="text-muted capitalize">{k}</span>
                  <div className="flex gap-1.5">
                    {[0, 1, 2].map((i) => (
                      <button key={i} disabled={!edit} onClick={() => patch({ deathSaves: { ...d.deathSaves, [k]: d.deathSaves[k] > i ? i : i + 1 } })}
                        className={cx('h-5 w-5 cursor-pointer rounded-full border-2 transition', d.deathSaves[k] > i ? (k === 'successes' ? 'border-ok bg-ok' : 'border-bad bg-bad') : 'border-line-strong')} />
                    ))}
                  </div>
                </div>
              ))}
              {d.deathSaves.successes >= 3 && <p className="mt-1 text-xs font-semibold text-ok">Stable!</p>}
              {d.deathSaves.failures >= 3 && <p className="mt-1 text-xs font-semibold text-bad">{d.name} has died.</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ConditionsCard({ d, patch, edit }: { d: CharacterData; patch: Patch; edit: boolean }) {
  return (
    <div className="card p-5">
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">Conditions</h3>
      <div className="flex flex-wrap gap-1.5">
        {CONDITIONS.filter((c) => c.name !== 'Exhaustion').map((c) => {
          const on = d.conditions.includes(c.name);
          if (!edit && !on) return null;
          return (
            <button key={c.name} disabled={!edit} title={c.text} onClick={() => patch({ conditions: on ? d.conditions.filter((x) => x !== c.name) : [...d.conditions, c.name] })}
              className={cx('rounded-full border px-2.5 py-1 text-xs touch:py-1.5 font-medium transition', edit && 'cursor-pointer', on ? 'border-warn/50 bg-warn/15 text-warn' : 'border-line text-faint hover:text-muted')}>
              {c.name}
            </button>
          );
        })}
        {!edit && d.conditions.length === 0 && <span className="text-sm text-faint">None</span>}
      </div>
      <div className="mt-4 flex items-center justify-between text-sm">
        <span className="text-muted" title={CONDITIONS.find((c) => c.name === 'Exhaustion')?.text}>Exhaustion</span>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <button key={i} disabled={!edit} onClick={() => patch({ exhaustion: d.exhaustion >= i ? i - 1 : i })}
              className={cx('h-6 w-6 cursor-pointer rounded-md border text-[11px] font-semibold transition touch:h-8 touch:w-8', d.exhaustion >= i ? 'border-bad/50 bg-bad/20 text-bad' : 'border-line text-faint')}>
              {i}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------- tabs ----------

function ListRow({ children, onDelete }: { children: ReactNode; onDelete?: () => void }) {
  return (
    <motion.div layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="group flex items-center gap-3 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
      <div className="min-w-0 flex-1">{children}</div>
      {onDelete && (
        <button onClick={onDelete} className="cursor-pointer text-faint opacity-0 transition hover:text-bad group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100" aria-label="Delete"><Trash2 className="h-4 w-4" /></button>
      )}
    </motion.div>
  );
}

function AttacksTab({ d, patch, edit, roll }: { d: CharacterData; patch: Patch; edit: boolean; roll: (e: string, l: string) => void }) {
  const [form, setForm] = useState({ name: '', bonus: '', damage: '', damageType: '' });
  const str = mod(d.abilities.str) + profBonus(d.level);
  const dex = mod(d.abilities.dex) + profBonus(d.level);
  function add() {
    if (!form.name.trim()) return;
    patch({ attacks: [...d.attacks, { id: uid(), ...form, bonus: form.bonus || fmtMod(Math.max(str, dex)) }] });
    setForm({ name: '', bonus: '', damage: '', damageType: '' });
  }
  return (
    <div className="space-y-2">
      {d.attacks.length === 0 && <p className="py-2 text-sm text-faint">No attacks yet. Add your weapons and cantrips below.</p>}
      {d.attacks.map((a) => (
        <ListRow key={a.id} onDelete={edit ? () => patch({ attacks: d.attacks.filter((x) => x.id !== a.id) }) : undefined}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto font-medium">{a.name}</span>
            <Button size="sm" variant="subtle" onClick={() => roll(d20Expr(parseInt(a.bonus, 10) || 0), `${a.name} attack`)}><Crosshair className="h-3.5 w-3.5" />{a.bonus || '+0'}</Button>
            {a.damage && <Button size="sm" variant="subtle" onClick={() => roll(a.damage, `${a.name} damage${a.damageType ? ` (${a.damageType})` : ''}`)}>{a.damage} {a.damageType}</Button>}
          </div>
        </ListRow>
      ))}
      {edit && (
        <div className="grid grid-cols-2 gap-2 pt-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
          <Input placeholder="Longsword" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="col-span-2 sm:col-span-1" />
          <Input placeholder={`To hit ${fmtMod(Math.max(str, dex))}`} value={form.bonus} onChange={(e) => setForm({ ...form, bonus: e.target.value })} />
          <Input placeholder="1d8+3" value={form.damage} onChange={(e) => setForm({ ...form, damage: e.target.value })} />
          <Input placeholder="Slashing" value={form.damageType} onChange={(e) => setForm({ ...form, damageType: e.target.value })} />
          <Button onClick={add} variant="primary" className="col-span-2 justify-center sm:col-span-1"><Plus className="h-4 w-4" />Add</Button>
        </div>
      )}
    </div>
  );
}

function SpellsTab({ d, patch, edit, roll }: { d: CharacterData; patch: Patch; edit: boolean; roll: (e: string, l: string) => void }) {
  const slots = spellSlotsFor(d.className, d.level);
  const [form, setForm] = useState({ name: '', level: 0 });
  const [browse, setBrowse] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const index = useSpellIndex();
  const atk = spellAttack(d);
  const dc = spellSaveDc(d);
  const byLevel = [...d.spells].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const known = new Set(d.spells.map((s) => s.srdId).filter(Boolean) as string[]);
  const maxSlot = slots.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0);
  function toggleSlot(i: number, j: number) {
    const used = [...d.slotsUsed];
    while (used.length <= i) used.push(0);
    used[i] = used[i] > j ? j : j + 1;
    patch({ slotsUsed: used });
  }
  function addCustom() {
    if (!form.name.trim()) return;
    patch({ spells: [...d.spells, { id: uid(), name: form.name.trim(), level: form.level }] });
    setForm({ ...form, name: '' });
  }
  return (
    <div className="space-y-5">
      {slots.length > 0 ? (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold">Spell slots {CLASSES[d.className]?.caster === 'pact' && <span className="font-normal text-muted">(Pact Magic, short rest)</span>}</span>
            <div className="flex flex-wrap items-center gap-2">
              {dc !== undefined && <Badge tone="arcane">Save DC {dc}</Badge>}
              {atk !== undefined && <Button size="sm" variant="subtle" onClick={() => roll(d20Expr(atk), 'Spell attack')}><Crosshair className="h-3.5 w-3.5" />Spell attack {fmtMod(atk)}</Button>}
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            {slots.map((n, i) => n > 0 && (
              <div key={i} className="rounded-xl border border-line bg-surface-2 px-3 py-2">
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">Level {i + 1}</div>
                <div className="flex gap-1.5">
                  {Array.from({ length: n }).map((_, j) => {
                    const used = (d.slotsUsed[i] ?? 0) > j;
                    return <button key={j} disabled={!edit} onClick={() => toggleSlot(i, j)} title={used ? 'Used' : 'Available'} aria-label={`Level ${i + 1} slot ${j + 1}: ${used ? 'used' : 'available'}`}
                      className={cx('h-5 w-5 cursor-pointer rounded-md border-2 transition', used ? 'border-line-strong bg-transparent' : 'border-arcane bg-arcane/60 shadow-[0_0_10px_-2px] shadow-arcane')} />;
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-sm text-faint">{d.className} has no spell slots{d.subclass ? '' : ' (some subclasses add spellcasting)'}. You can still track spells below.</p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold">Known spells <span className="font-normal text-muted">({d.spells.length})</span></span>
        {edit && <Button size="sm" variant="primary" onClick={() => setBrowse(true)}><BookOpen className="h-3.5 w-3.5" />Browse spell list</Button>}
      </div>

      {byLevel.length === 0 && (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-faint">
          No spells yet.{edit && <> Tap <b className="text-muted">Browse spell list</b> to pick from all 339 SRD spells.</>}
        </p>
      )}
      <div className="space-y-2">
        {byLevel.map((s) => {
          const srd = s.srdId ? index.get(s.srdId) : undefined;
          const isOpen = open === s.id;
          const dmg = srd ? spellDamage(srd, d.level) : null;
          return (
            <ListRow key={s.id} onDelete={edit ? () => patch({ spells: d.spells.filter((x) => x.id !== s.id) }) : undefined}>
              <div className="flex items-center gap-3">
                <SpellLevelBadge level={s.level} />
                <button className={cx('flex min-w-0 flex-1 items-center gap-1.5 text-left', srd && 'cursor-pointer')} onClick={() => srd && setOpen(isOpen ? null : s.id)} aria-expanded={srd ? isOpen : undefined}>
                  <span className="truncate font-medium">{s.name}</span>
                  {srd && <SpellTags s={srd} />}
                  {srd && <ChevronDown className={cx('h-3.5 w-3.5 shrink-0 text-faint transition', isOpen && 'rotate-180')} />}
                </button>
                {dmg && (
                  <button onClick={() => roll(dmg, `${s.name} damage`)} title={`Roll ${dmg}`} className="hidden cursor-pointer rounded-md bg-white/5 px-2 py-0.5 font-mono text-[11px] text-muted hover:text-gold sm:block">{dmg}</button>
                )}
                {s.level > 0 && (
                  <button disabled={!edit} onClick={() => patch({ spells: d.spells.map((x) => (x.id === s.id ? { ...x, prepared: !x.prepared } : x)) })}
                    className={cx('cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-semibold', s.prepared ? 'bg-gold/15 text-gold' : 'text-faint hover:text-muted')}>
                    {s.prepared ? 'Prepared' : 'Prepare'}
                  </button>
                )}
              </div>
              <AnimatePresence initial={false}>
                {srd && isOpen && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                    <div className="pt-3"><SpellDetails s={srd} onRoll={roll} charLevel={d.level} /></div>
                  </motion.div>
                )}
              </AnimatePresence>
            </ListRow>
          );
        })}
      </div>
      {edit && (
        <div>
          <div className="mb-1.5 text-xs text-faint">Homebrew or a spell from another book? Add it by name:</div>
          <div className="flex gap-2">
            <Input placeholder="Spell name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && addCustom()} />
            <Select value={form.level} onChange={(e) => setForm({ ...form, level: Number(e.target.value) })} className="w-32">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => <option key={l} value={l}>{l === 0 ? 'Cantrip' : `Level ${l}`}</option>)}
            </Select>
            <Button variant="primary" onClick={addCustom} aria-label="Add spell"><Plus className="h-4 w-4" /></Button>
          </div>
        </div>
      )}
      <Modal open={browse} onClose={() => setBrowse(false)} title={`Add spells for ${d.name || 'your character'}`} width="max-w-3xl">
        <p className="-mt-1 mb-4 text-sm text-muted">
          Showing {SPELL_CLASSES.includes(d.className) ? <b className="text-ink">{d.className}</b> : 'all'} spells
          {maxSlot > 0 ? <> up to level {maxSlot}</> : null}. Change the filters to see others.
        </p>
        <SpellBrowser
          defaultClass={d.className}
          maxLevel={maxSlot > 0 ? maxSlot : undefined}
          picked={known}
          charLevel={d.level}
          onPick={(sp) => {
            patch({ spells: [...d.spells, { id: uid(), name: sp.name, level: sp.level, srdId: sp.id, prepared: sp.level > 0 ? false : undefined }] });
            toast.success(`${sp.name} added`);
          }}
        />
      </Modal>
    </div>
  );
}

function InventoryTab({ d, patch, edit }: { d: CharacterData; patch: Patch; edit: boolean }) {
  const [name, setName] = useState('');
  const [browse, setBrowse] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const index = useItemIndex();
  const coins = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
  const coinColors: Record<string, string> = { pp: '#cbd5e1', gp: '#e9b44c', ep: '#a3a3a3', sp: '#94a3b8', cp: '#c2703d' };
  const add = () => {
    if (!name.trim()) return;
    patch({ inventory: [...d.inventory, { id: uid(), name: name.trim(), qty: 1 }] });
    setName('');
  };
  const counts = new Map<string, number>();
  for (const it of d.inventory) if (it.srdId) counts.set(it.srdId, (counts.get(it.srdId) ?? 0) + it.qty);
  const weight = d.inventory.reduce((w, it) => w + (it.srdId ? (index.get(it.srdId)?.weight ?? 0) * it.qty : 0), 0);

  function pick(it: SrdItem) {
    const existing = d.inventory.find((x) => x.srdId === it.id);
    const qty = it.cat === 'Ammunition' && /arrow|bolt|needle|bullet/i.test(it.name) ? 20 : 1;
    const next: Partial<CharacterData> = {
      inventory: existing
        ? d.inventory.map((x) => (x.id === existing.id ? { ...x, qty: x.qty + qty } : x))
        : [...d.inventory, { id: uid(), name: it.name, qty, srdId: it.id }],
    };
    let msg = `${it.name} added to your pack`;
    // Weapons also get an attack row, worked out from STR or DEX (Finesse uses the better one).
    if (it.cat === 'Weapon' && it.dmg && !d.attacks.some((a) => a.name.toLowerCase() === it.name.toLowerCase())) {
      const str = mod(d.abilities.str);
      const dex = mod(d.abilities.dex);
      const finesse = it.props?.some((p) => p.startsWith('Finesse'));
      const m = it.ranged ? dex : finesse ? Math.max(str, dex) : str;
      next.attacks = [...d.attacks, { id: uid(), name: it.name, bonus: fmtMod(m + profBonus(d.level)), damage: `${it.dmg}${m ? (m > 0 ? `+${m}` : m) : ''}`, damageType: it.dmgType ?? '' }];
      msg += ' (and to your attacks)';
    }
    patch(next);
    toast.success(msg);
  }

  function equipArmor(it: SrdItem) {
    const dex = mod(d.abilities.dex);
    const shield = d.inventory.some((x) => x.equipped && x.srdId === 'shield') ? 2 : 0;
    const ac = (it.ac ?? 10) + (it.acDex === undefined ? 0 : Math.min(dex, it.acDex)) + shield;
    patch({ ac });
    toast.success(`AC set to ${ac}`);
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-5 gap-2">
        {coins.map((c) => (
          <div key={c} className="rounded-xl border border-line bg-surface-2 p-2 text-center">
            <div className="mx-auto mb-1 h-3 w-3 rounded-full" style={{ background: coinColors[c] }} />
            <NumEdit value={d.coins[c]} disabled={!edit} onCommit={(v) => patch({ coins: { ...d.coins, [c]: Math.max(0, v) } })} className="w-full text-center text-lg font-bold" />
            <div className="text-[10px] uppercase text-muted">{c}</div>
          </div>
        ))}
      </div>
      <div className="space-y-2">
        {d.inventory.length === 0 && <p className="text-sm text-faint">Your pack is empty. Browse the equipment list to fill it.</p>}
        {d.inventory.map((it) => {
          const srd = it.srdId ? index.get(it.srdId) : undefined;
          const isOpen = open === it.id;
          return (
            <ListRow key={it.id} onDelete={edit ? () => patch({ inventory: d.inventory.filter((x) => x.id !== it.id) }) : undefined}>
              <div className="flex items-center gap-3">
                <button disabled={!edit} onClick={() => patch({ inventory: d.inventory.map((x) => (x.id === it.id ? { ...x, equipped: !x.equipped } : x)) })}
                  className={cx('cursor-pointer rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase', it.equipped ? 'bg-ok/15 text-ok' : 'bg-white/5 text-faint')}>
                  {it.equipped ? 'Equipped' : 'Packed'}
                </button>
                {srd ? (
                  <button onClick={() => setOpen(isOpen ? null : it.id)} aria-expanded={isOpen} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left">
                    <span className="shrink-0 text-faint">{itemIcon(srd)}</span>
                    <span className="min-w-0">
                      <span className="block truncate">{it.name}</span>
                      <span className="block truncate text-[11px] text-faint">{itemSummary(srd)}</span>
                    </span>
                    <ChevronDown className={cx('h-3.5 w-3.5 shrink-0 text-faint transition', isOpen && 'rotate-180')} />
                  </button>
                ) : (
                  <span className="flex-1 truncate">{it.name}</span>
                )}
                <span className="flex items-center text-xs text-muted">×<NumEdit value={it.qty} disabled={!edit} onCommit={(v) => patch({ inventory: d.inventory.map((x) => (x.id === it.id ? { ...x, qty: Math.max(0, v) } : x)) })} className="w-8 text-center font-semibold text-ink" /></span>
              </div>
              {srd && isOpen && (
                <div className="mt-2 border-t border-line pt-2">
                  <ItemDetails it={srd} />
                  {edit && srd.cat === 'Armor' && srd.sub !== 'Shields' && (
                    <Button size="sm" variant="subtle" className="mt-2" onClick={() => equipArmor(srd)}><Shield className="h-3.5 w-3.5" />Set my AC from this ({armorAc(srd)})</Button>
                  )}
                </div>
              )}
            </ListRow>
          );
        })}
        {weight > 0 && <p className="text-right text-[11px] text-faint">Listed gear weighs about {Math.round(weight * 10) / 10} lb (carry limit {d.abilities.str * 15} lb)</p>}
      </div>
      {edit && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="flex flex-1 gap-2">
            <Input placeholder="Add an item (e.g. Lucky pebble)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} aria-label="New item" />
            <Button variant="secondary" onClick={add} aria-label="Add item"><Plus className="h-4 w-4" /></Button>
          </div>
          <Button variant="primary" onClick={() => setBrowse(true)}><Search className="h-4 w-4" />Browse equipment & magic items</Button>
        </div>
      )}
      <Modal open={browse} onClose={() => setBrowse(false)} title="Equipment & magic items" width="max-w-2xl">
        <ItemBrowser onPick={pick} counts={counts} />
      </Modal>
    </div>
  );
}

function FeaturesTab({ d, patch, edit }: { d: CharacterData; patch: Patch; edit: boolean }) {
  const [form, setForm] = useState({ name: '', source: '', text: '', uses: '' });
  const feats = useHomebrewFeats();
  return (
    <div className="space-y-2">
      {d.features.length === 0 && <p className="text-sm text-faint">No features yet.</p>}
      {d.features.map((f) => (
        <ListRow key={f.id} onDelete={edit ? () => patch({ features: d.features.filter((x) => x.id !== f.id) }) : undefined}>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{f.name} {f.source && <span className="text-xs font-normal text-faint">· {f.source}</span>}</div>
              {f.text && <p className="mt-0.5 whitespace-pre-wrap text-sm text-muted">{f.text}</p>}
            </div>
            {!!f.uses && (
              <div className="flex gap-1">
                {Array.from({ length: f.uses }).map((_, j) => {
                  const used = (f.used ?? 0) > j;
                  return <button key={j} disabled={!edit} onClick={() => patch({ features: d.features.map((x) => (x.id === f.id ? { ...x, used: used ? j : j + 1 } : x)) })}
                    className={cx('h-4 w-4 cursor-pointer rounded-full border-2', used ? 'border-line-strong' : 'border-gold bg-gold/60')} />;
                })}
              </div>
            )}
          </div>
        </ListRow>
      ))}
      {edit && feats.length > 0 && (
        <Select value="" aria-label="Add a homebrew feat" className="mt-2" onChange={(e) => {
          const f = feats.find((x) => x.id === e.target.value);
          if (!f) return;
          const text = [f.prerequisite && `Prerequisite: ${f.prerequisite}`, f.description].filter(Boolean).join('\n');
          patch({ features: [...d.features, { id: uid(), name: f.name, source: `${f.category || 'Feat'} (homebrew)`, text, used: 0 }] });
        }}>
          <option value="">Add a homebrew feat…</option>
          {feats.map((f) => <option key={f.id} value={f.id}>{f.name}{f.category ? ` (${f.category})` : ''}, by {f.homebrew?.ownerName}</option>)}
        </Select>
      )}
      {edit && (
        <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-[2fr_1fr_80px]">
          <Input placeholder="Feature name (e.g. Second Wind)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input placeholder="Source" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} />
          <Input placeholder="Uses" inputMode="numeric" value={form.uses} onChange={(e) => setForm({ ...form, uses: e.target.value.replace(/\D/g, '') })} />
          <Textarea placeholder="What does it do?" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} className="sm:col-span-3 min-h-[60px]" />
          <Button variant="primary" className="justify-center sm:col-span-3" onClick={() => {
            if (!form.name.trim()) return;
            patch({ features: [...d.features, { id: uid(), name: form.name, source: form.source, text: form.text, uses: Number(form.uses) || undefined, used: 0 }] });
            setForm({ name: '', source: '', text: '', uses: '' });
          }}><Plus className="h-4 w-4" />Add feature</Button>
        </div>
      )}
    </div>
  );
}

function BioTab({ d, patch, edit }: { d: CharacterData; patch: Patch; edit: boolean }) {
  const p = d.personality ?? {};
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {(['traits', 'ideals', 'bonds', 'flaws'] as const).map((k) => (
        <Field key={k} label={k}>
          <TextEdit multiline value={p[k] ?? ''} disabled={!edit} onCommit={(v) => patch({ personality: { ...p, [k]: v } })} className="min-h-[70px]" />
        </Field>
      ))}
      <Field label="Languages"><TextEdit value={d.languages ?? ''} disabled={!edit} onCommit={(v) => patch({ languages: v })} /></Field>
      <Field label="Proficiencies (armor, weapons, tools)"><TextEdit value={d.proficiencies ?? ''} disabled={!edit} onCommit={(v) => patch({ proficiencies: v })} /></Field>
      <Field label="Appearance" className="sm:col-span-2"><TextEdit multiline value={d.appearance ?? ''} disabled={!edit} onCommit={(v) => patch({ appearance: v })} /></Field>
      <Field label="Backstory" className="sm:col-span-2"><TextEdit multiline value={d.backstory ?? ''} disabled={!edit} onCommit={(v) => patch({ backstory: v })} className="min-h-[120px]" /></Field>
      <Field label="Notes" className="sm:col-span-2"><TextEdit multiline value={d.notes ?? ''} disabled={!edit} onCommit={(v) => patch({ notes: v })} className="min-h-[120px]" /></Field>
    </div>
  );
}

// ---------- modals ----------

function LevelUpModal({ open, onClose, d, patch }: { open: boolean; onClose: () => void; d: CharacterData; patch: Patch }) {
  const cls = CLASSES[d.className];
  const die = cls?.hitDie ?? 8;
  const conMod = mod(d.abilities.con);
  const avg = die / 2 + 1 + conMod;
  const [method, setMethod] = useState<'average' | 'roll'>('average');
  const [rolled, setRolled] = useState<number | null>(null);
  const [subclass, setSubclass] = useState(d.subclass || '');
  const next = d.level + 1;
  const gain = Math.max(1, method === 'average' ? avg : (rolled ?? 0) + conMod);
  const oldSlots = spellSlotsFor(d.className, d.level);
  const newSlots = spellSlotsFor(d.className, next);
  const slotChange = newSlots.map((n, i) => n - (oldSlots[i] ?? 0)).map((n, i) => (n > 0 ? `+${n} level-${i + 1}` : null)).filter(Boolean);
  const pbUp = profBonus(next) > profBonus(d.level);
  const gained = (CLASS_FEATURES[d.className]?.[next] ?? []).filter((f) => !/ Subclass$/.test(f));
  const choices = cls ? levelChoices(d.className, cls.primary, next) : [];
  const isAsi = asiLevels(d.className).includes(next) || next === 19;
  const best = ABILITIES.reduce((a, b) => (d.abilities[b] > d.abilities[a] ? b : a), ABILITIES[0]);
  const [asi, setAsi] = useState<'two' | 'split' | 'feat'>('two');
  const [a1, setA1] = useState<Ability>(best);
  const [a2, setA2] = useState<Ability>('con');
  const [addFeatures, setAddFeatures] = useState(true);

  useEffect(() => {
    if (open) { setRolled(null); setMethod('average'); setSubclass(d.subclass || ''); setAsi('two'); setA1(best); setA2(best === 'con' ? 'dex' : 'con'); setAddFeatures(true); }
  }, [open, d.subclass]); // eslint-disable-line react-hooks/exhaustive-deps

  function apply() {
    const abilities = { ...d.abilities };
    if (isAsi && asi !== 'feat') {
      if (asi === 'two') abilities[a1] = Math.min(20, abilities[a1] + 2);
      else { abilities[a1] = Math.min(20, abilities[a1] + 1); abilities[a2] = Math.min(20, abilities[a2] + 1); }
    }
    const have = new Set(d.features.map((f) => f.name.toLowerCase()));
    const add = addFeatures
      ? gained.filter((f) => f !== 'Subclass feature' && !have.has(f.toLowerCase())).map((f) => ({ id: uid(), name: f, source: `${d.className} ${next}`, text: featurePlain(f) }))
      : [];
    const conUp = abilities.con !== d.abilities.con && mod(abilities.con) > conMod;
    const extraHp = conUp ? next : 0; // a higher Constitution modifier adds 1 HP per level, retroactively
    patch({
      level: next, maxHp: d.maxHp + gain + extraHp, hp: d.hp + gain + extraHp, abilities,
      features: [...d.features, ...add],
      ...(next >= 3 ? { subclass: subclass || cls?.subclass } : {}),
    });
    toast.success(`${d.name} reached level ${next}! 🎉`);
    onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title={<span className="flex items-center gap-2"><ArrowUpCircle className="h-5 w-5 text-gold" />Level {next}</span>}>
      <div className="space-y-5">
        <div>
          <span className="label">Hit point increase</span>
          <Segmented value={method} onChange={(m) => { setMethod(m); if (m === 'roll' && rolled == null) setRolled(localRoll(`1d${die}`)!.total); }} options={[{ value: 'average', label: `Average (${avg})` }, { value: 'roll', label: `Roll d${die}${fmtMod(conMod)}` }]} />
          {method === 'roll' && rolled != null && (
            <p className="mt-2 text-sm text-muted">Rolled <span className="font-semibold text-ink">{rolled}</span> {fmtMod(conMod)} CON = <span className="font-semibold text-ok">+{gain} HP</span> <button className="ml-2 cursor-pointer text-gold hover:underline" onClick={() => setRolled(localRoll(`1d${die}`)!.total)}>reroll</button></p>
          )}
          <p className="mt-1.5 text-xs text-faint">Not sure? Take the average. It is never unlucky.</p>
        </div>
        <ul className="space-y-2 text-sm">
          <li className="flex items-center gap-2"><Heart className="h-4 w-4 text-bad" />Max HP {d.maxHp} → <span className="font-semibold">{d.maxHp + gain}</span></li>
          {pbUp && <li className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-gold" />Proficiency bonus becomes {fmtMod(profBonus(next))}: your trained skills, saves and attacks all get +1</li>}
          {slotChange.length > 0 && <li className="flex items-center gap-2"><Wand2 className="h-4 w-4 text-arcane" />Spell slots: {slotChange.join(', ')}</li>}
        </ul>

        {gained.length > 0 && (
          <div>
            <span className="label">What you gain</span>
            <ul className="space-y-2">
              {gained.map((f, i) => (
                <li key={i} className="rounded-xl border border-line bg-surface-2/60 p-3 text-sm">
                  <span className="font-semibold">{f === 'Subclass feature' ? `${subclass || d.subclass || 'Subclass'} feature` : f}</span>
                  {featurePlain(f) && <span className="mt-0.5 block text-muted">{featurePlain(f)}</span>}
                </li>
              ))}
            </ul>
            <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={addFeatures} onChange={(e) => setAddFeatures(e.target.checked)} className="h-4 w-4 accent-gold" />
              Add these to my Features tab
            </label>
          </div>
        )}

        {choices.length > 0 && (
          <div>
            <span className="label">What to pick</span>
            <ul className="space-y-1.5 text-sm">{choices.map((c, i) => <li key={i} className="flex gap-2"><Star className="mt-0.5 h-4 w-4 shrink-0 text-gold" />{c}</li>)}</ul>
          </div>
        )}

        {next === 3 && (
          <Field label="Your subclass" hint={`The free rules include ${cls?.subclass}. Your DM may allow others.`}><Input value={subclass} onChange={(e) => setSubclass(e.target.value)} placeholder={cls?.subclass} /></Field>
        )}

        {isAsi && (
          <div className="rounded-xl border border-gold/30 bg-gold/[0.05] p-3">
            <span className="label">{next === 19 ? 'Epic Boon or ability increase' : 'Ability Score Improvement'}</span>
            <Segmented size="sm" value={asi} onChange={setAsi} options={[{ value: 'two', label: '+2 to one' }, { value: 'split', label: '+1 to two' }, { value: 'feat', label: 'A feat instead' }]} />
            {asi === 'feat' ? (
              <p className="mt-2 text-xs text-muted">Add the feat on the Features tab after levelling up.</p>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Select value={a1} onChange={(e) => setA1(e.target.value as Ability)} aria-label="First ability">
                  {ABILITIES.map((a) => <option key={a} value={a} disabled={d.abilities[a] >= 20}>{ABILITY_NAMES[a]} {d.abilities[a]}</option>)}
                </Select>
                {asi === 'split' && (
                  <Select value={a2} onChange={(e) => setA2(e.target.value as Ability)} aria-label="Second ability">
                    {ABILITIES.filter((a) => a !== a1).map((a) => <option key={a} value={a} disabled={d.abilities[a] >= 20}>{ABILITY_NAMES[a]} {d.abilities[a]}</option>)}
                  </Select>
                )}
              </div>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={apply}>Level up</Button>
        </div>
      </div>
    </Modal>
  );
}

function BasicsModal({ open, onClose, d, patch }: { open: boolean; onClose: () => void; d: CharacterData; patch: Patch }) {
  const [f, setF] = useState(d);
  useEffect(() => { if (open) setF(d); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof CharacterData, v: any) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal open={open} onClose={onClose} title="Edit basics" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => { patch({ name: f.name, species: f.species, className: f.className, subclass: f.subclass, background: f.background, alignment: f.alignment, level: f.level, xp: f.xp, initiativeBonus: f.initiativeBonus }); onClose(); }}>Save</Button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name" className="sm:col-span-2"><Input value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Species"><Select value={f.species} onChange={(e) => set('species', e.target.value)}>{SPECIES_NAMES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="Class"><Select value={f.className} onChange={(e) => set('className', e.target.value)}>{CLASS_NAMES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="Subclass"><Input value={f.subclass ?? ''} onChange={(e) => set('subclass', e.target.value)} placeholder={CLASSES[f.className]?.subclass} /></Field>
        <Field label="Background"><Select value={BACKGROUND_NAMES.includes(f.background) ? f.background : 'Custom'} onChange={(e) => set('background', e.target.value)}>{BACKGROUND_NAMES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="Alignment"><Select value={f.alignment} onChange={(e) => set('alignment', e.target.value)}>{ALIGNMENTS.map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="Level"><Input type="number" min={1} max={20} value={f.level} onChange={(e) => set('level', Math.max(1, Math.min(20, Number(e.target.value) || 1)))} /></Field>
        <Field label="Experience points"><Input type="number" min={0} value={f.xp ?? 0} onChange={(e) => set('xp', Number(e.target.value) || 0)} /></Field>
        <Field label="Extra initiative bonus" hint="e.g. +2 from the Alert feat"><Input type="number" value={f.initiativeBonus ?? 0} onChange={(e) => set('initiativeBonus', Number(e.target.value) || 0)} /></Field>
      </div>
    </Modal>
  );
}

