import { useDeferredValue, useMemo, useState } from 'react';
import { ChevronDown, Gem, Hammer, Package, Plus, Search, Shield, Sparkles, Swords, Target, Wand2, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { SrdItem } from '@shared/types';
import { Chip, HomebrewBadge, HomebrewByline } from './spells';
import { Link } from 'react-router-dom';
import { Badge, Button, Input, Select, cx } from './ui';
import { toItem, useMerged } from '../lib/homebrew';

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** The SRD equipment list (loaded only when first needed) plus any homebrew items you can see. */
export function useItems() {
  const q = useQuery({
    queryKey: ['srd-items'],
    queryFn: () => import('../data/srd-items.json').then((m) => m.default as unknown as SrdItem[]),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const data = useMerged(q.data, 'item', toItem, byName);
  return { data, isLoading: q.isLoading, error: q.error };
}

export function useItemIndex() {
  const { data } = useItems();
  return useMemo(() => new Map((data ?? []).map((s) => [s.id, s])), [data]);
}

export const ITEM_CATS = ['Weapon', 'Armor', 'Gear', 'Tool', 'Ammunition', 'Focus', 'Magic'] as const;
const CAT_LABEL: Record<string, string> = { Weapon: 'Weapons', Armor: 'Armor', Gear: 'Gear', Tool: 'Tools', Ammunition: 'Ammo', Focus: 'Foci', Magic: 'Magic items' };
const RARITIES = ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary', 'Artifact', 'Rarity Varies'];

export function itemIcon(it: SrdItem) {
  const c = 'h-4 w-4';
  if (it.cat === 'Weapon') return it.ranged ? <Target className={c} /> : <Swords className={c} />;
  if (it.cat === 'Armor') return <Shield className={c} />;
  if (it.cat === 'Tool') return <Hammer className={c} />;
  if (it.cat === 'Focus') return <Wand2 className={c} />;
  if (it.cat === 'Magic') return <Sparkles className={c} />;
  if (it.cat === 'Ammunition') return <Target className={c} />;
  return <Package className={c} />;
}

const rarityTone = (r?: string) => {
  const k = (r || '').toLowerCase();
  if (k.startsWith('legendary') || k.startsWith('artifact')) return 'text-[#f59e0b]';
  if (k.startsWith('very rare')) return 'text-[#c084fc]';
  if (k.startsWith('rare')) return 'text-[#60a5fa]';
  if (k.startsWith('uncommon')) return 'text-[#4ade80]';
  return 'text-muted';
};

export function armorAc(it: SrdItem) {
  if (it.ac === undefined) return '';
  if (it.sub === 'Shields') return `+${it.ac} AC`;
  if (it.acDex === undefined) return `AC ${it.ac}`;
  return it.acDex >= 99 ? `AC ${it.ac} + Dex` : `AC ${it.ac} + Dex (max ${it.acDex})`;
}

/** One-line summary of an item (damage, AC, rarity…). */
export function itemSummary(it: SrdItem) {
  const bits: string[] = [];
  if (it.dmg) bits.push(`${it.dmg} ${it.dmgType ?? ''}`.trim());
  if (it.ac !== undefined) bits.push(armorAc(it));
  if (it.cat === 'Magic') bits.push(it.meta || it.rarity || '');
  else if (it.sub) bits.push(it.sub.replace(/s$/, ''));
  if (it.cost) bits.push(it.cost);
  return bits.filter(Boolean).join(' · ');
}

export function ItemDetails({ it }: { it: SrdItem }) {
  const facts: [string, string][] = [];
  if (it.dmg) facts.push(['Damage', `${it.dmg} ${it.dmgType ?? ''}${it.versatile ? ` (${it.versatile} two-handed)` : ''}`]);
  if (it.range) facts.push(['Range', it.range]);
  if (it.props?.length) facts.push(['Properties', it.props.join(', ')]);
  if (it.mastery) facts.push(['Mastery', it.mastery]);
  if (it.ac !== undefined) facts.push(['Armor Class', armorAc(it)]);
  if (it.strMin) facts.push(['Strength', `${it.strMin} required`]);
  if (it.stealthDis) facts.push(['Stealth', 'Disadvantage']);
  if (it.rarity) facts.push(['Rarity', it.rarity]);
  if (it.attune) facts.push(['Attunement', 'Required']);
  if (it.cost) facts.push(['Cost', it.cost]);
  if (it.weight) facts.push(['Weight', `${it.weight} lb`]);
  return (
    <div className="space-y-2 text-sm">
      <HomebrewByline tag={it.homebrew} />
      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          {facts.map(([k, v]) => (
            <div key={k} className="contents"><dt className="text-faint">{k}</dt><dd className="text-ink">{v}</dd></div>
          ))}
        </dl>
      )}
      {it.desc && <p className="whitespace-pre-wrap leading-relaxed text-muted">{it.desc}</p>}
    </div>
  );
}

/** Searchable SRD equipment + magic item list. */
export function ItemBrowser({ onPick, counts }: { onPick?: (it: SrdItem) => void; counts?: Map<string, number> }) {
  const { data, isLoading } = useItems();
  const [qRaw, setQ] = useState('');
  const [cat, setCat] = useState<string>('');
  const [hb, setHb] = useState(false);
  const [rarity, setRarity] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const q = useDeferredValue(qRaw.trim().toLowerCase());
  const list = useMemo(
    () =>
      (data ?? []).filter(
        (it) =>
          (!cat || it.cat === cat) &&
          (!hb || !!it.homebrew) &&
          (!rarity || (it.rarity || '').startsWith(rarity)) &&
          (!q || it.name.toLowerCase().includes(q) || (q.length > 3 && (it.desc || '').toLowerCase().includes(q))),
      ),
    [data, cat, hb, rarity, q],
  );
  const shown = list.slice(0, 150);
  return (
    <div>
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <Input className="pl-9" value={qRaw} onChange={(e) => setQ(e.target.value)} placeholder="Search items: rope, longsword, bag of holding…" aria-label="Search items" autoFocus />
            {qRaw && <button onClick={() => setQ('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-faint hover:text-ink" aria-label="Clear search"><X className="h-4 w-4" /></button>}
          </div>
          {cat === 'Magic' && (
            <Select value={rarity} onChange={(e) => setRarity(e.target.value)} aria-label="Rarity" className="sm:w-40">
              <option value="">Any rarity</option>
              {RARITIES.map((r) => <option key={r}>{r}</option>)}
            </Select>
          )}
        </div>
        <div className="no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1">
          <Chip active={!cat} onClick={() => setCat('')}>All</Chip>
          {ITEM_CATS.map((c) => <Chip key={c} active={cat === c} onClick={() => { setCat(c); if (c !== 'Magic') setRarity(''); }}>{CAT_LABEL[c]}</Chip>)}
          <span className="mx-1 h-5 w-px shrink-0 bg-line" />
          <Chip active={hb} onClick={() => setHb(!hb)}>Homebrew</Chip>
          <Link to="/homebrew?new=item" className="-my-2 ml-auto shrink-0 py-2 text-xs font-semibold text-arcane hover:underline">+ Make your own item</Link>
        </div>
      </div>
      <div className="mt-3 text-xs text-faint">{isLoading ? 'Loading the armoury…' : `${list.length} item${list.length === 1 ? '' : 's'}${list.length > shown.length ? ` (showing ${shown.length}, search to narrow)` : ''}`}</div>
      <div className="mt-2 space-y-1.5">
        {shown.map((it) => {
          const isOpen = open === it.id;
          const n = counts?.get(it.id) ?? 0;
          return (
            <div key={it.id} className={cx('rounded-xl border bg-surface-2/60 transition', isOpen ? 'border-line-strong' : 'border-line')}>
              <div className="flex items-center gap-3 px-3 py-2">
                <span className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/5', it.cat === 'Magic' ? rarityTone(it.rarity) : 'text-muted')}>{itemIcon(it)}</span>
                <button className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => setOpen(isOpen ? null : it.id)} aria-expanded={isOpen}>
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{it.name}</span>
                    {it.homebrew && <HomebrewBadge tag={it.homebrew} />}
                    {it.attune && <Badge tone="arcane">Attune</Badge>}
                    {n > 0 && <Badge tone="gold">×{n}</Badge>}
                  </div>
                  <div className={cx('truncate text-xs', it.cat === 'Magic' ? rarityTone(it.rarity) : 'text-faint')}>{itemSummary(it)}</div>
                </button>
                <ChevronDown className={cx('h-4 w-4 shrink-0 text-faint transition', isOpen && 'rotate-180')} />
                {onPick && <Button size="sm" variant="subtle" onClick={() => onPick(it)} aria-label={`Add ${it.name}`}><Plus className="h-3.5 w-3.5" />Add</Button>}
              </div>
              {isOpen && <div className="border-t border-line px-3 py-3"><ItemDetails it={it} /></div>}
            </div>
          );
        })}
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-faint"><Gem className="h-3 w-3" />Items from the System Reference Document 5.2 (CC BY 4.0).</p>
    </div>
  );
}
