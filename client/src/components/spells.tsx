import { useDeferredValue, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Clock, Dices, FlaskConical, Hourglass, Plus, Search, Sparkles, Target, WandSparkles, X } from 'lucide-react';
import type { HomebrewTag, SrdSpell } from '@shared/types';
import { Link } from 'react-router-dom';
import { Badge, Button, Empty, Input, PageHeader, Select, Spinner, cx } from './ui';
import { toSpell, useMerged } from '../lib/homebrew';

export const SPELL_CLASSES = ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger', 'Sorcerer', 'Warlock', 'Wizard'];
export const SPELL_SCHOOLS = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation'];

const SCHOOL_COLORS: Record<string, string> = {
  Abjuration: '#60a5fa',
  Conjuration: '#fbbf24',
  Divination: '#a5b4fc',
  Enchantment: '#f472b6',
  Evocation: '#f87171',
  Illusion: '#c084fc',
  Necromancy: '#4ade80',
  Transmutation: '#fb923c',
};

const bySpellOrder = (a: SrdSpell, b: SrdSpell) => a.level - b.level || a.name.localeCompare(b.name);

/** The SRD spell list (loaded only when first needed) plus any homebrew spells you can see. */
export function useSpells() {
  const q = useQuery({
    queryKey: ['srd-spells'],
    queryFn: () => import('../data/srd-spells.json').then((m) => m.default as unknown as SrdSpell[]),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const data = useMerged(q.data, 'spell', toSpell, bySpellOrder);
  return { data, isLoading: q.isLoading, error: q.error };
}

export function useSpellIndex() {
  const { data } = useSpells();
  return useMemo(() => new Map((data ?? []).map((s) => [s.id, s])), [data]);
}

export const spellLevelLabel = (l: number) => (l === 0 ? 'Cantrip' : `${l}${['st', 'nd', 'rd'][l - 1] ?? 'th'} level`);

/** Damage dice for a spell: cantrips scale with character level, others with the slot used. */
export function spellDamage(s: SrdSpell, charLevel: number, slot?: number): string | null {
  const d = s.damage;
  if (!d) return null;
  if (s.level === 0) {
    const base = d.byCharLevel ? pickByLevel(d.byCharLevel, charLevel) : d.bySlot?.['0'];
    if (!base) return null;
    if (d.byCharLevel) return base;
    // SRD 5.2 cantrips gain a die at levels 5, 11 and 17.
    const tier = charLevel >= 17 ? 4 : charLevel >= 11 ? 3 : charLevel >= 5 ? 2 : 1;
    return base.replace(/^(\d+)d(\d+)/, (_, n, m) => `${Number(n) * tier}d${m}`);
  }
  if (!d.bySlot) return null;
  const at = slot ?? s.level;
  const base = d.bySlot[String(at)] ?? d.bySlot[String(s.level)];
  if (!base) return null;
  if (d.bySlot[String(at)]) return base;
  // Scale with "increases by 1dX for each slot level above N".
  const m = s.higherLevel?.match(/increases by (\d+)d(\d+) for each (?:spell )?slot level above/i);
  if (!m || at <= s.level) return base;
  const extra = (at - s.level) * Number(m[1]);
  const die = `d${m[2]}`;
  return base.replace(new RegExp(`^(\\d+)${die}`), (_, n) => `${Number(n) + extra}${die}`);
}

function pickByLevel(map: Record<string, string>, level: number) {
  const keys = Object.keys(map).map(Number).sort((a, b) => a - b);
  let out = map[String(keys[0])];
  for (const k of keys) if (level >= k) out = map[String(k)];
  return out;
}

export function SchoolDot({ school }: { school: string }) {
  return <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: SCHOOL_COLORS[school] ?? '#888' }} />;
}

/** Small purple "Homebrew" tag, with the author's name on hover. */
export function HomebrewBadge({ tag }: { tag: HomebrewTag }) {
  return (
    <span title={`Homebrew by ${tag.ownerName}${tag.shared ? '' : ' (only you can see it)'}`} className="inline-flex shrink-0 items-center gap-0.5 rounded bg-arcane/15 px-1 text-[10px] font-bold text-arcane">
      <FlaskConical className="h-2.5 w-2.5" />Homebrew
    </span>
  );
}

/** "Homebrew by …" line shown at the top of a homebrew entry's details. */
export function HomebrewByline({ tag }: { tag?: HomebrewTag }) {
  if (!tag) return null;
  return (
    <div className="flex items-center gap-1.5 text-xs text-arcane">
      <FlaskConical className="h-3.5 w-3.5" />Homebrew by {tag.ownerName}{!tag.shared && <span className="text-faint">· only you can see it</span>}
    </div>
  );
}

export function SpellTags({ s }: { s: SrdSpell }) {
  return (
    <>
      {s.concentration && <span title="Concentration" className="rounded bg-warn/15 px-1 text-[10px] font-bold text-warn">C</span>}
      {s.ritual && <span title="Ritual" className="rounded bg-info/15 px-1 text-[10px] font-bold text-info">R</span>}
      {s.homebrew && <HomebrewBadge tag={s.homebrew} />}
    </>
  );
}

/** Full spell text. */
export function SpellDetails({ s, onRoll, charLevel = 1 }: { s: SrdSpell; onRoll?: (expr: string, label: string) => void; charLevel?: number }) {
  const dmg = spellDamage(s, charLevel);
  return (
    <div className="space-y-3 text-sm">
      <HomebrewByline tag={s.homebrew} />
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <SchoolDot school={s.school} />
        <span>{spellLevelLabel(s.level)} {s.school.toLowerCase()}</span>
        <span className="text-faint">·</span>
        {s.classes.length > 0 && <span>{s.classes.join(', ')}</span>}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Meta icon={<Clock className="h-3.5 w-3.5" />} label="Casting time" value={s.castingTime + (s.ritual ? ' (ritual)' : '')} />
        <Meta icon={<Target className="h-3.5 w-3.5" />} label="Range" value={s.range} />
        <Meta icon={<Sparkles className="h-3.5 w-3.5" />} label="Components" value={s.components} />
        <Meta icon={<Hourglass className="h-3.5 w-3.5" />} label="Duration" value={(s.concentration ? 'Concentration, ' : '') + s.duration} />
      </div>
      {s.material && <p className="text-xs italic text-muted">Material: {s.material}</p>}
      <div className="space-y-2 leading-relaxed text-ink/90">
        {s.description.split(/\n+/).map((p, i) => <p key={i}>{formatPara(p)}</p>)}
      </div>
      {s.higherLevel && (
        <p className="leading-relaxed text-ink/90"><b className="text-gold">Using a higher-level spell slot.</b> {s.higherLevel}</p>
      )}
      {onRoll && dmg && (
        <Button size="sm" variant="subtle" onClick={() => onRoll(dmg, `${s.name} damage${s.damage?.type ? ` (${s.damage.type})` : ''}`)}>
          <Dices className="h-3.5 w-3.5" />Roll {dmg}{s.damage?.type ? ` ${s.damage.type.toLowerCase()}` : ''}
        </Button>
      )}
    </div>
  );
}

function formatPara(p: string) {
  // Bold "Heading." lead-ins such as "Cantrip Upgrade." for readability.
  const m = p.match(/^([A-Z][A-Za-z' -]{2,40}\.)\s(.*)$/s);
  if (m && m[1].split(' ').length <= 5) return <><b className="text-ink">{m[1]}</b> {m[2]}</>;
  return p;
}

function Meta({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface-2/70 px-3 py-2">
      <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-faint">{icon}{label}</div>
      <div className="mt-0.5 text-[13px] font-medium leading-snug">{value}</div>
    </div>
  );
}

export interface SpellFilters {
  q: string;
  level: number | 'all';
  cls: string;
  school: string;
  conc: boolean;
  ritual: boolean;
  hb?: boolean;
}

/** Searchable, filterable list of every SRD spell. */
export function SpellBrowser({
  onPick, picked, defaultClass = '', maxLevel, onRoll, charLevel,
}: {
  onPick?: (s: SrdSpell) => void;
  picked?: Set<string>;
  defaultClass?: string;
  maxLevel?: number;
  onRoll?: (expr: string, label: string) => void;
  charLevel?: number;
}) {
  const { data, isLoading } = useSpells();
  const [f, setF] = useState<SpellFilters>({ q: '', level: 'all', cls: SPELL_CLASSES.includes(defaultClass) ? defaultClass : '', school: '', conc: false, ritual: false });
  const [open, setOpen] = useState<string | null>(null);
  const q = useDeferredValue(f.q.trim().toLowerCase());
  const list = useMemo(
    () =>
      (data ?? []).filter(
        (s) =>
          (f.level === 'all' || s.level === f.level) &&
          (maxLevel === undefined || s.level <= maxLevel) &&
          (!f.cls || s.classes.includes(f.cls)) &&
          (!f.school || s.school === f.school) &&
          (!f.conc || s.concentration) &&
          (!f.ritual || s.ritual) &&
          (!f.hb || !!s.homebrew) &&
          (!q || s.name.toLowerCase().includes(q) || (q.length > 3 && s.description.toLowerCase().includes(q))),
      ),
    [data, f.level, f.cls, f.school, f.conc, f.ritual, f.hb, q, maxLevel],
  );
  const levels = Array.from({ length: (maxLevel ?? 9) + 1 }, (_, i) => i);

  return (
    <div>
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <Input className="pl-9" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Search spells by name or text…" aria-label="Search spells" />
            {f.q && (
              <button onClick={() => setF({ ...f, q: '' })} className="absolute right-3 top-1/2 -translate-y-1/2 text-faint hover:text-ink" aria-label="Clear search"><X className="h-4 w-4" /></button>
            )}
          </div>
          <div className="flex gap-2">
            <Select value={f.cls} onChange={(e) => setF({ ...f, cls: e.target.value })} aria-label="Class" className="sm:w-36">
              <option value="">All classes</option>
              {SPELL_CLASSES.map((c) => <option key={c}>{c}</option>)}
            </Select>
            <Select value={f.school} onChange={(e) => setF({ ...f, school: e.target.value })} aria-label="School" className="sm:w-40">
              <option value="">All schools</option>
              {SPELL_SCHOOLS.map((c) => <option key={c}>{c}</option>)}
            </Select>
          </div>
        </div>
        <div className="no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1">
          <Chip active={f.level === 'all'} onClick={() => setF({ ...f, level: 'all' })}>All</Chip>
          {levels.map((l) => (
            <Chip key={l} active={f.level === l} onClick={() => setF({ ...f, level: l })}>{l === 0 ? 'Cantrip' : l}</Chip>
          ))}
          <span className="mx-1 h-5 w-px shrink-0 bg-line" />
          <Chip active={f.conc} onClick={() => setF({ ...f, conc: !f.conc })}>Concentration</Chip>
          <Chip active={f.ritual} onClick={() => setF({ ...f, ritual: !f.ritual })}>Ritual</Chip>
          <Chip active={!!f.hb} onClick={() => setF({ ...f, hb: !f.hb })}>Homebrew</Chip>
          <Link to="/homebrew?new=spell" className="-my-2 ml-auto shrink-0 py-2 text-xs font-semibold text-arcane hover:underline">+ Make your own spell</Link>
        </div>
      </div>

      <div className="mt-2 text-xs text-faint">{isLoading ? 'Loading spells…' : `${list.length} spell${list.length === 1 ? '' : 's'}`}</div>

      {isLoading ? (
        <div className="grid place-items-center py-16"><Spinner /></div>
      ) : list.length === 0 ? (
        <Empty icon={<WandSparkles className="h-6 w-6" />} title="No spells match" body={f.hb ? <>No homebrew spells yet. <Link to="/homebrew?new=spell" className="text-arcane underline">Make one</Link>.</> : 'Try fewer filters or a different search.'} />
      ) : (
        <div className="mt-2 divide-y divide-line overflow-hidden rounded-2xl border border-line">
          {list.map((s) => {
            const isOpen = open === s.id;
            const has = picked?.has(s.id);
            return (
              <div key={s.id} className={cx('bg-surface transition', isOpen && 'bg-surface-2/60')}>
                <div className="flex items-center gap-2 pr-2">
                  <button
                    onClick={() => setOpen(isOpen ? null : s.id)}
                    aria-expanded={isOpen}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 py-2.5 text-left hover:bg-white/[0.02]"
                  >
                    <SchoolDot school={s.school} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-medium">{s.name}</span>
                        <SpellTags s={s} />
                      </span>
                      <span className="block truncate text-xs text-muted">
                        {spellLevelLabel(s.level)} · {s.school} · {s.castingTime} · {s.range}
                      </span>
                    </span>
                    <ChevronDown className={cx('h-4 w-4 shrink-0 text-faint transition', isOpen && 'rotate-180')} />
                  </button>
                  {onPick && (
                    <Button size="sm" variant={has ? 'subtle' : 'primary'} disabled={has} onClick={() => onPick(s)} aria-label={`Add ${s.name}`}>
                      {has ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      <span className="hidden sm:inline">{has ? 'Known' : 'Add'}</span>
                    </Button>
                  )}
                </div>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                      <div className="px-4 pb-4 pt-1"><SpellDetails s={s} onRoll={onRoll} charLevel={charLevel} /></div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      )}
      <SrdNote />
    </div>
  );
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        'shrink-0 cursor-pointer rounded-full border px-3 py-1 text-xs touch:py-1.5 font-semibold transition',
        active ? 'border-gold/50 bg-gold/15 text-gold' : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}

export function SrdNote() {
  return (
    <p className="mt-4 text-[11px] leading-relaxed text-faint">
      Spell text from the System Reference Document 5.2 by Wizards of the Coast LLC, licensed under{' '}
      <a href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noreferrer" className="underline hover:text-muted">CC BY 4.0</a>.
    </p>
  );
}

/** Page: the full spell list. */
export function SpellBook() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={<WandSparkles className="h-6 w-6" />}
        title="Spell list"
        subtitle="Every spell in the SRD 5.2, plus homebrew from you and your table. Tap a spell to read it. Add spells to your character from the Spells tab on your sheet."
        actions={<Link to="/homebrew?new=spell"><Button variant="subtle"><FlaskConical className="h-4 w-4" />Make your own</Button></Link>}
      />
      <SpellBrowser />
    </div>
  );
}

export function SpellLevelBadge({ level }: { level: number }) {
  return <Badge tone={level === 0 ? 'idle' : 'arcane'}>{level === 0 ? 'Cantrip' : `Lv ${level}`}</Badge>;
}
