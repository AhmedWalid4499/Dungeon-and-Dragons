import { useDeferredValue, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Dices, Plus, Search, Skull, X } from 'lucide-react';
import { average, roll as localRoll } from '@shared/dice';
import type { Combatant, SrdMonster, SrdMonsterAction } from '@shared/types';
import { Button, Empty, Input, Select, Spinner, cx } from './ui';
import { Chip, HomebrewBadge, HomebrewByline } from './spells';
import { Link } from 'react-router-dom';
import { uid } from '../lib/format';
import { toMonster, useMerged } from '../lib/homebrew';

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** The SRD monster list (loaded only when first needed) plus any homebrew monsters you can see. */
export function useMonsters() {
  const q = useQuery({
    queryKey: ['srd-monsters'],
    queryFn: () => import('../data/srd-monsters.json').then((m) => m.default as unknown as SrdMonster[]),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const data = useMerged(q.data, 'monster', toMonster, byName);
  return { data, isLoading: q.isLoading, error: q.error };
}

export function useMonsterIndex() {
  const { data } = useMonsters();
  return useMemo(() => new Map((data ?? []).map((m) => [m.id, m])), [data]);
}

export const abilityMod = (score: number) => Math.floor((score - 10) / 2);
const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

export const MONSTER_TYPES = ['aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental', 'fey', 'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'swarm', 'undead'];
export const CR_STEPS = ['0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))];
const crValue = (cr: string) => (cr.includes('/') ? 1 / Number(cr.split('/')[1]) : Number(cr));

const TYPE_ICON: Record<string, string> = {
  aberration: '🐙', beast: '🐺', celestial: '👼', construct: '🤖', dragon: '🐉', elemental: '🔥', fey: '🍄', fiend: '😈',
  giant: '🗿', humanoid: '🗡️', monstrosity: '👹', ooze: '🫧', plant: '🌿', undead: '💀', swarm: '🐀',
};
export const monsterIcon = (m: SrdMonster) => TYPE_ICON[m.type.startsWith('swarm') ? 'swarm' : m.type] ?? '👹';

// ---------- encounter difficulty (2024 rules: XP budget per character) ----------

/** Low / Moderate / High XP budget per character, by level 1–20. */
export const XP_BUDGET: [number, number, number][] = [
  [50, 75, 100], [100, 150, 200], [150, 225, 400], [250, 375, 500], [500, 750, 1100],
  [600, 1000, 1400], [750, 1300, 1700], [1000, 1700, 2100], [1300, 2000, 2600], [1600, 2300, 3100],
  [1900, 2900, 4100], [2200, 3700, 4700], [2600, 4200, 5400], [2900, 4900, 6200], [3300, 5400, 7800],
  [3800, 6100, 9800], [4500, 7200, 11700], [5000, 8700, 14200], [5500, 10700, 17200], [6400, 13200, 22000],
];

export function partyBudget(levels: number[]) {
  const b = { low: 0, moderate: 0, high: 0 };
  for (const l of levels) {
    const row = XP_BUDGET[Math.max(1, Math.min(20, Math.round(l))) - 1];
    b.low += row[0];
    b.moderate += row[1];
    b.high += row[2];
  }
  return b;
}

export type Difficulty = 'None' | 'Trivial' | 'Easy' | 'Medium' | 'Hard' | 'Deadly';

export function difficultyOf(xp: number, b: ReturnType<typeof partyBudget>): Difficulty {
  if (xp <= 0 || b.high <= 0) return 'None';
  if (xp > b.high * 1.5) return 'Deadly';
  if (xp >= b.high) return 'Hard';
  if (xp >= b.moderate) return 'Medium';
  if (xp >= b.low) return 'Easy';
  return 'Trivial';
}

export const DIFFICULTY_INFO: Record<Difficulty, { tone: string; text: string }> = {
  None: { tone: 'text-faint', text: 'Add some monsters to see how tough the fight is.' },
  Trivial: { tone: 'text-muted', text: 'A warm-up. The party should win without spending much.' },
  Easy: { tone: 'text-ok', text: 'Low difficulty: a few hits, maybe a spell or two.' },
  Medium: { tone: 'text-info', text: 'Moderate difficulty: the party will spend real resources.' },
  Hard: { tone: 'text-warn', text: 'High difficulty: someone could go down. Good for a big moment.' },
  Deadly: { tone: 'text-bad', text: 'Well above the High budget. A character may die; give them a way out.' },
};

// ---------- monster → combatants ----------

export function monsterCombatants(
  m: SrdMonster,
  qty: number,
  opts: { rollHp?: boolean; rollInit?: boolean; hidden?: boolean; existing?: Combatant[]; side?: Combatant['side'] } = {},
): Combatant[] {
  const init = abilityMod(m.abilities.dex);
  const taken = new Set((opts.existing ?? []).map((c) => c.name));
  const out: Combatant[] = [];
  let n = 1;
  for (let i = 0; i < qty; i++) {
    let name = m.name;
    if (qty > 1 || taken.has(name)) {
      while (taken.has(`${m.name} ${n}`)) n++;
      name = `${m.name} ${n}`;
    }
    taken.add(name);
    const rolled = opts.rollHp && m.hpRoll ? localRoll(m.hpRoll.replace(/\s+/g, ''))?.total : undefined;
    const hp = Math.max(1, rolled ?? m.hp ?? (m.hpRoll ? average(m.hpRoll) ?? 1 : 1));
    out.push({
      id: uid(),
      name,
      side: opts.side ?? 'enemy',
      initiative: opts.rollInit ? localRoll(`1d20${sign(init)}`)!.total : null,
      initBonus: init,
      ac: m.ac,
      maxHp: hp,
      hp,
      tempHp: 0,
      conditions: [],
      hidden: !!opts.hidden,
      color: (opts.side ?? 'enemy') === 'ally' ? '#10b981' : '#ef4444',
      icon: monsterIcon(m),
      monsterId: m.id,
      size: m.tokenSize,
    });
  }
  return out;
}

// ---------- stat block ----------

type RollFn = (expr: string, label: string) => void;

const ABILS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

export function MonsterStatBlock({ m, onRoll, name }: { m: SrdMonster; onRoll?: RollFn; name?: string }) {
  const who = name ?? m.name;
  const init = abilityMod(m.abilities.dex);
  return (
    <div className="space-y-3 text-sm">
      <HomebrewByline tag={m.homebrew} />
      <div>
        <div className="heading text-xl font-bold text-gold-soft">{m.name}</div>
        <div className="text-xs italic text-muted">{m.size} {m.type}{m.subtype ? ` (${m.subtype})` : ''}{m.alignment ? `, ${m.alignment}` : ''}</div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Armor class" value={`${m.ac}`} sub={m.acNote} />
        <Stat label="Hit points" value={`${m.hp}`} sub={m.hpRoll} onClick={onRoll && m.hpRoll ? () => onRoll(m.hpRoll!.replace(/\s+/g, ''), `${who}: hit points`) : undefined} />
        <Stat label="Initiative" value={sign(init)} onClick={onRoll ? () => onRoll(`1d20${sign(init)}`, `${who}: initiative`) : undefined} />
      </div>
      {m.speed && <Line k="Speed" v={m.speed} />}
      <div className="grid grid-cols-6 gap-1 text-center">
        {ABILS.map((a) => {
          const mod = abilityMod(m.abilities[a]);
          const save = m.saves?.[a];
          return (
            <button key={a} disabled={!onRoll} onClick={() => onRoll?.(`1d20${sign(mod)}`, `${who}: ${a.toUpperCase()} check`)}
              className={cx('rounded-lg border border-line bg-surface-2/70 py-1.5', onRoll && 'cursor-pointer hover:border-gold/40')}>
              <div className="text-[10px] font-semibold uppercase text-faint">{a}</div>
              <div className="text-sm font-bold">{m.abilities[a]}</div>
              <div className="text-[11px] text-muted">{sign(mod)}{save != null && save !== mod ? <span className="text-gold"> / {sign(save)}</span> : null}</div>
            </button>
          );
        })}
      </div>
      <div className="space-y-1 text-[13px]">
        {m.saves && <Line k="Saving throws" v={Object.entries(m.saves).map(([k, v]) => `${k.toUpperCase()} ${sign(v)}`).join(', ')} />}
        {m.skills && <Line k="Skills" v={Object.entries(m.skills).map(([k, v]) => `${k} ${sign(v)}`).join(', ')} />}
        {m.vuln && <Line k="Vulnerabilities" v={m.vuln} />}
        {m.resist && <Line k="Resistances" v={m.resist} />}
        {m.immune && <Line k="Immunities" v={[m.immune, m.condImmune].filter(Boolean).join('; ')} />}
        {!m.immune && m.condImmune && <Line k="Condition immunities" v={m.condImmune} />}
        <Line k="Senses" v={[m.senses, `Passive Perception ${m.passive}`].filter(Boolean).join(', ')} />
        <Line k="Languages" v={m.languages || '—'} />
        <Line k="CR" v={`${m.cr} (${m.xp.toLocaleString()} XP; PB ${sign(m.pb)})`} />
      </div>
      <Section title="Traits" list={m.traits} onRoll={onRoll} who={who} />
      <Section title="Actions" list={m.actions} onRoll={onRoll} who={who} />
      <Section title="Bonus actions" list={m.bonus} onRoll={onRoll} who={who} />
      <Section title="Reactions" list={m.reactions} onRoll={onRoll} who={who} />
      <Section title="Legendary actions" list={m.legendary} onRoll={onRoll} who={who} />
    </div>
  );
}

function Stat({ label, value, sub, onClick }: { label: string; value: string; sub?: string; onClick?: () => void }) {
  return (
    <button disabled={!onClick} onClick={onClick} title={onClick ? 'Roll' : undefined}
      className={cx('rounded-xl border border-line bg-surface-2/70 px-3 py-2 text-left', onClick && 'cursor-pointer hover:border-gold/40')}>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-faint">{label}</div>
      <div className="text-lg font-bold leading-tight">{value}</div>
      {sub && <div className="truncate text-[11px] text-muted">{sub}</div>}
    </button>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  return <div><b className="text-gold/90">{k}</b> <span className="text-ink/90">{v}</span></div>;
}

function Section({ title, list, onRoll, who }: { title: string; list?: SrdMonsterAction[]; onRoll?: RollFn; who: string }) {
  if (!list?.length) return null;
  return (
    <div>
      <div className="mb-1.5 border-b border-gold/30 pb-0.5 text-xs font-bold uppercase tracking-wider text-gold">{title}</div>
      <div className="space-y-2">
        {list.map((a, i) => (
          <div key={i}>
            <p className="leading-relaxed text-ink/90">
              <b className="italic text-ink">{a.name}{a.usage ? ` (${a.usage})` : ''}.</b> {a.desc}
            </p>
            {onRoll && (a.hit != null || a.dmg?.length) ? (
              <div className="mt-1 flex flex-wrap gap-1.5">
                {a.hit != null && (
                  <Button size="sm" variant="subtle" className="h-7 px-2 text-xs" onClick={() => onRoll(`1d20${sign(a.hit!)}`, `${who}: ${a.name} attack`)}>
                    <Dices className="h-3.5 w-3.5" />{sign(a.hit)} to hit
                  </Button>
                )}
                {a.dmg?.map((d, j) => (
                  <Button key={j} size="sm" variant="ghost" className="h-7 border border-line px-2 text-xs" onClick={() => onRoll(d.dice, `${who}: ${a.name} damage${d.type ? ` (${d.type})` : ''}`)}>
                    {d.dice} {d.type.toLowerCase()}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- browser ----------

export function MonsterBrowser({ onAdd, onRoll, addLabel = 'Add', counts }: { onAdd?: (m: SrdMonster) => void; onRoll?: RollFn; addLabel?: string; counts?: Map<string, number> }) {
  const { data, isLoading } = useMonsters();
  const [f, setF] = useState({ q: '', type: '', min: '0', max: '30', size: '', hb: false });
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(60);
  const q = useDeferredValue(f.q.trim().toLowerCase());
  const list = useMemo(() => {
    const lo = crValue(f.min);
    const hi = crValue(f.max);
    return (data ?? []).filter(
      (m) =>
        m.crNum >= lo && m.crNum <= hi &&
        (!f.type || m.type === f.type || (f.type === 'swarm' && m.type.startsWith('swarm'))) &&
        (!f.size || m.size.toLowerCase().includes(f.size)) &&
        (!f.hb || !!m.homebrew) &&
        (!q || m.name.toLowerCase().includes(q) || m.type.includes(q)),
    );
  }, [data, f.type, f.min, f.max, f.size, f.hb, q]);

  return (
    <div>
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
          <Input className="pl-9" value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setLimit(60); }} placeholder="Search monsters… (goblin, dragon, undead)" aria-label="Search monsters" />
          {f.q && <button onClick={() => setF({ ...f, q: '' })} className="absolute right-3 top-1/2 -translate-y-1/2 text-faint hover:text-ink" aria-label="Clear search"><X className="h-4 w-4" /></button>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} aria-label="Creature type">
            <option value="">All types</option>
            {MONSTER_TYPES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
          </Select>
          <Select value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })} aria-label="Size">
            <option value="">All sizes</option>
            {['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'].map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </Select>
          <Select value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} aria-label="Minimum CR">
            {CR_STEPS.map((c) => <option key={c} value={c}>CR ≥ {c}</option>)}
          </Select>
          <Select value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} aria-label="Maximum CR">
            {CR_STEPS.map((c) => <option key={c} value={c}>CR ≤ {c}</option>)}
          </Select>
        </div>
        <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {[['0', '1'], ['1/8', '1/2'], ['1', '4'], ['5', '10'], ['11', '16'], ['17', '30']].map(([a, b]) => (
            <Chip key={a} active={f.min === a && f.max === b} onClick={() => setF({ ...f, min: a, max: b })}>CR {a}–{b}</Chip>
          ))}
          <Chip active={f.min === '0' && f.max === '30'} onClick={() => setF({ ...f, min: '0', max: '30' })}>Any CR</Chip>
          <span className="mx-1 h-5 w-px shrink-0 bg-line" />
          <Chip active={f.hb} onClick={() => setF({ ...f, hb: !f.hb })}>Homebrew</Chip>
          <Link to="/homebrew?new=monster" className="-my-2 ml-auto shrink-0 self-center py-2 text-xs font-semibold text-arcane hover:underline">+ Make your own</Link>
        </div>
      </div>

      <div className="mt-2 text-xs text-faint">{isLoading ? 'Loading monsters…' : `${list.length} monster${list.length === 1 ? '' : 's'}`}</div>
      {isLoading ? (
        <div className="grid place-items-center py-16"><Spinner /></div>
      ) : list.length === 0 ? (
        <Empty icon={<Skull className="h-6 w-6" />} title="No monsters match" body="Try a wider CR range or a different search." />
      ) : (
        <div className="mt-2 divide-y divide-line overflow-hidden rounded-2xl border border-line">
          {list.slice(0, limit).map((m) => {
            const isOpen = open === m.id;
            const n = counts?.get(m.id);
            return (
              <div key={m.id} className={cx('bg-surface transition', isOpen && 'bg-surface-2/60')}>
                <div className="flex items-center gap-2 pr-2">
                  <button onClick={() => setOpen(isOpen ? null : m.id)} aria-expanded={isOpen}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02]">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-bad/15 text-lg">{monsterIcon(m)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5"><span className="truncate font-medium">{m.name}</span>{m.homebrew && <HomebrewBadge tag={m.homebrew} />}</span>
                      <span className="block truncate text-xs text-muted">CR {m.cr} · {m.size} {m.type} · AC {m.ac} · HP {m.hp}</span>
                    </span>
                    <span className="hidden shrink-0 text-xs tabular-nums text-faint sm:block">{m.xp.toLocaleString()} XP</span>
                    <ChevronDown className={cx('h-4 w-4 shrink-0 text-faint transition', isOpen && 'rotate-180')} />
                  </button>
                  {onAdd && (
                    <Button size="sm" variant="primary" onClick={() => onAdd(m)} aria-label={`${addLabel} ${m.name}`}>
                      <Plus className="h-3.5 w-3.5" /><span className="hidden sm:inline">{addLabel}</span>
                      {n ? <span className="rounded bg-black/20 px-1 text-[11px]">×{n}</span> : null}
                    </Button>
                  )}
                </div>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                      <div className="px-4 pb-4 pt-1"><MonsterStatBlock m={m} onRoll={onRoll} /></div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      )}
      {list.length > limit && (
        <div className="mt-3 text-center"><Button variant="ghost" onClick={() => setLimit((l) => l + 100)}>Show more ({list.length - limit} left)</Button></div>
      )}
      <MonsterSrdNote />
    </div>
  );
}

export function MonsterSrdNote() {
  return (
    <p className="mt-4 text-[11px] leading-relaxed text-faint">
      Monster stat blocks from the System Reference Document 5.2 by Wizards of the Coast LLC, licensed under{' '}
      <a href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noreferrer" className="underline hover:text-muted">CC BY 4.0</a>.
    </p>
  );
}
