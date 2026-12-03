import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { BookMarked, ChevronDown, Copy, Crown, Drama, FlaskConical, Gem, Pencil, Plus, Scroll, Skull, Trash2, Users, WandSparkles, X } from 'lucide-react';
import type { HomebrewEntry, HomebrewKind } from '@shared/types';
import { ABILITIES, ABILITY_NAMES, SKILLS, SKILL_KEYS } from '@shared/rules';
import { errMsg } from '../lib/api';
import { useMe } from '../lib/queries';
import { toBackground, toClass, toFeat, toItem, toMonster, toSpecies, toSpell, useDeleteHomebrew, useHomebrew, useSaveHomebrew } from '../lib/homebrew';
import { SPELL_CLASSES, SPELL_SCHOOLS, SpellDetails, spellLevelLabel } from '../components/spells';
import { ITEM_CATS, ItemDetails, itemSummary } from '../components/items';
import { CR_STEPS, MONSTER_TYPES, MonsterStatBlock } from '../components/monsters';
import { Badge, Button, Drawer, Empty, Field, Input, PageHeader, Select, Spinner, Textarea, Toggle, confirmDialog, cx } from '../components/ui';

type Data = Record<string, any>;

const KINDS: { kind: HomebrewKind; label: string; plural: string; icon: ReactNode; where: string }[] = [
  { kind: 'spell', label: 'Spell', plural: 'Spells', icon: <WandSparkles className="h-4 w-4" />, where: 'Shows up in the spell list and when adding spells to a character.' },
  { kind: 'item', label: 'Item', plural: 'Items', icon: <Gem className="h-4 w-4" />, where: 'Shows up in the item list when adding to a character’s inventory.' },
  { kind: 'monster', label: 'Monster', plural: 'Monsters', icon: <Skull className="h-4 w-4" />, where: 'Shows up in Monsters & encounters, combat and the battle map.' },
  { kind: 'species', label: 'Species', plural: 'Species', icon: <Users className="h-4 w-4" />, where: 'Pick it when creating or editing a character.' },
  { kind: 'class', label: 'Class', plural: 'Classes', icon: <Crown className="h-4 w-4" />, where: 'Pick it when creating or editing a character. Spell slots follow the caster type you choose.' },
  { kind: 'background', label: 'Background', plural: 'Backgrounds', icon: <Scroll className="h-4 w-4" />, where: 'Pick it when creating or editing a character.' },
  { kind: 'feat', label: 'Feat', plural: 'Feats', icon: <BookMarked className="h-4 w-4" />, where: 'Add it to a character from the Features tab on their sheet.' },
];
const kindInfo = (k: HomebrewKind) => KINDS.find((x) => x.kind === k)!;
const isKind = (k: string | null): k is HomebrewKind => !!k && KINDS.some((x) => x.kind === k);

const DAMAGE_TYPES = ['Acid', 'Bludgeoning', 'Cold', 'Fire', 'Force', 'Lightning', 'Necrotic', 'Piercing', 'Poison', 'Psychic', 'Radiant', 'Slashing', 'Thunder'];
const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];
const RARITIES = ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary', 'Artifact'];
const ITEM_SUBS: Record<string, string[]> = {
  Weapon: ['Simple Melee Weapons', 'Simple Ranged Weapons', 'Martial Melee Weapons', 'Martial Ranged Weapons'],
  Armor: ['Light Armor', 'Medium Armor', 'Heavy Armor', 'Shields'],
  Magic: ['Armor', 'Weapons', 'Wondrous Items', 'Potions', 'Rings', 'Staffs', 'Wands'],
  Tool: ["Artisan's Tools", 'Musical Instruments', 'Gaming Sets', 'Other Tools'],
};
const WEAPON_PROPS = ['Ammunition', 'Finesse', 'Heavy', 'Light', 'Loading', 'Reach', 'Thrown', 'Two-Handed', 'Versatile'];
const FEAT_CATEGORIES = ['Origin', 'General', 'Fighting Style', 'Epic Boon'];

function blank(kind: HomebrewKind): Data {
  switch (kind) {
    case 'spell':
      return { name: '', level: 1, school: 'Evocation', classes: [], castingTime: 'Action', range: '60 feet', components: 'V, S', duration: 'Instantaneous', description: '' };
    case 'item':
      return { name: '', cat: 'Gear', desc: '' };
    case 'monster':
      return {
        name: '', size: 'Medium', type: 'humanoid', alignment: '', ac: 12, hp: 22, hpRoll: '4d8 + 4', speed: '30 ft.', cr: '1',
        abilities: { str: 12, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
        traits: [], actions: [{ name: 'Slam', desc: 'Melee attack. Reach 5 ft.', hit: 3, dice: '1d6+1', type: 'bludgeoning' }], bonus: [], reactions: [], legendary: [],
      };
    case 'species':
      return { name: '', icon: '✨', size: 'Medium', speed: 30, traits: [] };
    case 'class':
      return { name: '', icon: '✨', hitDie: 8, primary: 'Strength', saves: ['str', 'con'], skillCount: 2, skillOptions: 'any', caster: 'none', subclass: '', armor: '', blurb: '' };
    case 'background':
      return { name: '', abilities: [], skills: [], feat: '', blurb: '' };
    case 'feat':
      return { name: '', category: 'General', prerequisite: '', repeatable: false, description: '' };
  }
}

interface Draft {
  id?: string;
  kind: HomebrewKind;
  shared: boolean;
  data: Data;
}

export default function HomebrewPage() {
  const [params, setParams] = useSearchParams();
  const { data: me } = useMe();
  const { data, isLoading } = useHomebrew();
  const requested = params.get('new') ?? params.get('kind');
  const kind: HomebrewKind = isKind(requested) ? requested : 'spell';
  const [draft, setDraft] = useState<Draft | null>(null);

  // /homebrew?new=spell opens the editor straight away.
  useEffect(() => {
    const n = params.get('new');
    if (isKind(n)) {
      setDraft({ kind: n, shared: n !== 'monster', data: blank(n) });
      setParams({ kind: n }, { replace: true });
    }
  }, [params, setParams]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const e of data ?? []) c[e.kind] = (c[e.kind] ?? 0) + 1;
    return c;
  }, [data]);
  const ofKind = (data ?? []).filter((e) => e.kind === kind);
  const mine = ofKind.filter((e) => e.ownerId === me?.id);
  const theirs = ofKind.filter((e) => e.ownerId !== me?.id);
  const info = kindInfo(kind);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<FlaskConical className="h-6 w-6" />}
        title="Homebrew workshop"
        subtitle="Make your own spells, items, monsters, species, classes, backgrounds and feats. Shared homebrew shows up for everyone you play with; keep something to yourself (like a surprise monster) by turning sharing off."
        actions={<Button variant="primary" onClick={() => setDraft({ kind, shared: kind !== 'monster', data: blank(kind) })}><Plus className="h-4 w-4" />New {info.label.toLowerCase()}</Button>}
      />

      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist">
        {KINDS.map((k) => (
          <button key={k.kind} role="tab" aria-selected={kind === k.kind} onClick={() => setParams({ kind: k.kind }, { replace: true })}
            className={cx('flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition',
              kind === k.kind ? 'border-arcane/50 bg-arcane/15 text-ink' : 'border-line bg-surface text-muted hover:text-ink')}>
            {k.icon}{k.plural}
            {!!counts[k.kind] && <span className="rounded-full bg-white/10 px-1.5 text-[11px] tabular-nums">{counts[k.kind]}</span>}
          </button>
        ))}
      </div>
      <p className="-mt-3 text-sm text-muted">{info.where}</p>

      {isLoading ? (
        <div className="grid place-items-center py-16"><Spinner /></div>
      ) : (
        <div className="space-y-8">
          <section className="space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-faint">Your {info.plural.toLowerCase()}</h2>
            {mine.length === 0 ? (
              <Empty icon={info.icon} title={`No homebrew ${info.plural.toLowerCase()} yet`} body={info.where}
                action={<Button variant="subtle" onClick={() => setDraft({ kind, shared: kind !== 'monster', data: blank(kind) })}><Plus className="h-4 w-4" />Make one</Button>} />
            ) : (
              mine.map((e) => <EntryCard key={e.id} e={e} mine onEdit={() => setDraft({ id: e.id, kind: e.kind, shared: e.shared, data: structuredClone(e.data) })}
                onCopy={() => setDraft({ kind: e.kind, shared: e.shared, data: { ...structuredClone(e.data), name: `${e.data.name} (copy)` } })} />)
            )}
          </section>
          {theirs.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-faint">Shared by people you play with</h2>
              {theirs.map((e) => <EntryCard key={e.id} e={e} onCopy={() => setDraft({ kind: e.kind, shared: true, data: { ...structuredClone(e.data), name: `${e.data.name} (my copy)` } })} />)}
            </section>
          )}
        </div>
      )}

      {draft && <Editor key={draft.id ?? 'new'} draft={draft} onClose={() => setDraft(null)} />}
    </div>
  );
}

// ---------- list ----------

function summary(e: HomebrewEntry): string {
  switch (e.kind) {
    case 'spell': { const s = toSpell(e); return `${spellLevelLabel(s.level)} · ${s.school}${s.classes.length ? ` · ${s.classes.join(', ')}` : ''}`; }
    case 'item': return itemSummary(toItem(e)) || toItem(e).cat;
    case 'monster': { const m = toMonster(e); return `CR ${m.cr} · ${m.size} ${m.type} · AC ${m.ac} · HP ${m.hp}`; }
    case 'species': { const s = toSpecies(e); return `${s.size} · speed ${s.speed} ft${s.traits.length ? ` · ${s.traits.length} trait${s.traits.length === 1 ? '' : 's'}` : ''}`; }
    case 'class': { const c = toClass(e); return `d${c.hitDie} hit die · ${c.caster === 'none' ? 'Martial' : `${c.caster} caster`} · ${c.primary}`; }
    case 'background': { const b = toBackground(e); return b.skills === 'any' ? 'Any 2 skills' : b.skills.map((s) => SKILLS[s].name).join(', '); }
    case 'feat': { const f = toFeat(e); return [f.category, f.prerequisite && `Prerequisite: ${f.prerequisite}`].filter(Boolean).join(' · '); }
  }
}

function EntryCard({ e, mine, onEdit, onCopy }: { e: HomebrewEntry; mine?: boolean; onEdit?: () => void; onCopy: () => void }) {
  const [open, setOpen] = useState(false);
  const del = useDeleteHomebrew();
  return (
    <div className={cx('rounded-2xl border bg-surface transition', open ? 'border-line-strong' : 'border-line')}>
      <div className="flex items-center gap-2 pr-2">
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 py-3 text-left">
          {(e.kind === 'species' || e.kind === 'class') && <span className="text-xl">{e.data.icon || '✨'}</span>}
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="truncate font-medium">{e.data.name}</span>
              {mine ? (e.shared ? <Badge tone="info">Shared</Badge> : <Badge tone="idle">Only you</Badge>) : <Badge tone="arcane">by {e.ownerName}</Badge>}
            </span>
            <span className="block truncate text-xs text-muted">{summary(e)}</span>
          </span>
          <ChevronDown className={cx('h-4 w-4 shrink-0 text-faint transition', open && 'rotate-180')} />
        </button>
        {mine && <Button size="icon-sm" variant="ghost" onClick={onEdit} aria-label={`Edit ${e.data.name}`} title="Edit"><Pencil className="h-4 w-4" /></Button>}
        <Button size="icon-sm" variant="ghost" onClick={onCopy} aria-label={`Copy ${e.data.name}`} title={mine ? 'Duplicate' : 'Make your own copy to change'}><Copy className="h-4 w-4" /></Button>
        {mine && (
          <Button size="icon-sm" variant="ghost" aria-label={`Delete ${e.data.name}`} title="Delete" onClick={async () => {
            if (!(await confirmDialog({ title: `Delete ${e.data.name}?`, body: 'Characters that already use it keep their copy of the name and notes.', confirmLabel: 'Delete', danger: true }))) return;
            del.mutate(e.id, { onError: (err) => toast.error(errMsg(err)) });
          }}><Trash2 className="h-4 w-4" /></Button>
        )}
      </div>
      {open && <div className="border-t border-line px-4 py-4"><Preview e={e} /></div>}
    </div>
  );
}

function Preview({ e }: { e: HomebrewEntry }) {
  switch (e.kind) {
    case 'spell': return <SpellDetails s={toSpell(e)} />;
    case 'item': return <ItemDetails it={toItem(e)} />;
    case 'monster': return <MonsterStatBlock m={toMonster(e)} />;
    case 'species': {
      const s = toSpecies(e);
      return <Facts rows={[['Size', s.size], ['Speed', `${s.speed} ft`]]} list={s.traits} />;
    }
    case 'class': {
      const c = toClass(e);
      return (
        <div className="space-y-2 text-sm">
          {c.blurb && <p className="text-muted">{c.blurb}</p>}
          <Facts rows={[
            ['Hit die', `d${c.hitDie}`], ['Primary ability', c.primary], ['Saving throws', c.saves.map((a) => ABILITY_NAMES[a]).join(', ') || 'None'],
            ['Skills', `Choose ${c.skillCount}${c.skillOptions === 'any' ? ' (any)' : ` from ${c.skillOptions.map((s) => SKILLS[s].name).join(', ')}`}`],
            ['Spellcasting', c.caster === 'none' ? 'None' : `${c.caster} caster (${c.spellAbility ? ABILITY_NAMES[c.spellAbility] : 'no ability set'})`],
            ['Armor', c.armor || 'None'], ['Subclass', c.subclass || '—'],
          ]} />
        </div>
      );
    }
    case 'background': {
      const b = toBackground(e);
      return (
        <div className="space-y-2 text-sm">
          {b.blurb && <p className="text-muted">{b.blurb}</p>}
          <Facts rows={[
            ['Ability scores', b.abilities === 'any' ? 'Any' : b.abilities.map((a) => ABILITY_NAMES[a]).join(', ')],
            ['Skills', b.skills === 'any' ? 'Any 2' : b.skills.map((s) => SKILLS[s].name).join(', ')],
            ['Feat', b.feat || '—'],
          ]} />
        </div>
      );
    }
    case 'feat': {
      const f = toFeat(e);
      return (
        <div className="space-y-2 text-sm">
          <Facts rows={[['Category', f.category || '—'], ['Prerequisite', f.prerequisite || 'None'], ['Repeatable', f.repeatable ? 'Yes' : 'No']]} />
          {f.description && <p className="whitespace-pre-wrap leading-relaxed text-ink/90">{f.description}</p>}
        </div>
      );
    }
  }
}

function Facts({ rows, list }: { rows: [string, string][]; list?: string[] }) {
  return (
    <div className="space-y-2 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-faint">{k}</dt><dd className="text-ink">{v}</dd></div>)}
      </dl>
      {!!list?.length && <ul className="list-inside list-disc text-muted">{list.map((t, i) => <li key={i}>{t}</li>)}</ul>}
    </div>
  );
}

// ---------- editor ----------

function Editor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const [data, setData] = useState<Data>(draft.data);
  const [shared, setShared] = useState(draft.shared);
  const save = useSaveHomebrew();
  const info = kindInfo(draft.kind);
  const set = (patch: Data) => setData((d) => ({ ...d, ...patch }));
  const previewEntry: HomebrewEntry = { id: draft.id ?? 'preview', kind: draft.kind, ownerId: '', ownerName: 'you', shared, data: { ...data, name: data.name || `Unnamed ${info.label.toLowerCase()}` }, createdAt: '', updatedAt: '' };

  async function submit() {
    if (!String(data.name ?? '').trim()) return toast.error('Give it a name first.');
    try {
      await save.mutateAsync({ id: draft.id, kind: draft.kind, shared, data });
      toast.success(draft.id ? 'Saved' : `${data.name} added to your homebrew`);
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  return (
    <Drawer open onClose={onClose} width="sm:max-w-2xl" title={<span className="flex items-center gap-2">{info.icon}{draft.id ? `Edit ${info.label.toLowerCase()}` : `New ${info.label.toLowerCase()}`}</span>}
      footer={
        <div className="flex flex-wrap items-center gap-3">
          <Toggle size="sm" checked={shared} onChange={setShared} label={<span className="text-xs text-muted">{shared ? 'Shared with everyone you play with' : 'Only you can see this'}</span>} />
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={submit} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button>
          </div>
        </div>
      }>
      <div className="space-y-6">
        {draft.kind === 'spell' && <SpellForm d={data} set={set} />}
        {draft.kind === 'item' && <ItemForm d={data} set={set} />}
        {draft.kind === 'monster' && <MonsterForm d={data} set={set} />}
        {draft.kind === 'species' && <SpeciesForm d={data} set={set} />}
        {draft.kind === 'class' && <ClassForm d={data} set={set} />}
        {draft.kind === 'background' && <BackgroundForm d={data} set={set} />}
        {draft.kind === 'feat' && <FeatForm d={data} set={set} />}
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-faint"><Drama className="h-3.5 w-3.5" />Preview</div>
          <div className="rounded-2xl border border-line bg-surface-2/40 p-4"><Preview e={previewEntry} /></div>
        </div>
      </div>
    </Drawer>
  );
}

type FormProps = { d: Data; set: (p: Data) => void };

const num = (v: string) => (v === '' ? '' : Number(v));

/** Like Field, but not a <label>, so clicking its title doesn't press the first chip. */
function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <span className="label">{label}</span>
      {children}
    </div>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>;
}

/** Pick several from a list (e.g. classes, saving throws, skills). */
function MultiPick({ options, value, onChange, max }: { options: [string, string][]; value: string[]; onChange: (v: string[]) => void; max?: number }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([v, label]) => {
        const on = value.includes(v);
        return (
          <button key={v} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== v) : max && value.length >= max ? [...value.slice(1), v] : [...value, v])}
            className={cx('cursor-pointer rounded-full border px-2.5 py-1 text-xs touch:py-1.5 font-medium transition', on ? 'border-arcane/50 bg-arcane/15 text-ink' : 'border-line text-muted hover:text-ink')}>
            {label}
          </button>
        );
      })}
    </div>
  );
}

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const ABILITY_OPTS: [string, string][] = ABILITIES.map((a) => [a, ABILITY_NAMES[a]]);
const SKILL_OPTS: [string, string][] = SKILL_KEYS.map((s) => [s, SKILLS[s].name]);

function SpellForm({ d, set }: FormProps) {
  return (
    <div className="space-y-3">
      <Field label="Name"><Input value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Gossip Bolt" autoFocus /></Field>
      <Grid>
        <Field label="Level">
          <Select value={d.level ?? 1} onChange={(e) => set({ level: Number(e.target.value) })}>
            {Array.from({ length: 10 }, (_, l) => <option key={l} value={l}>{spellLevelLabel(l)}</option>)}
          </Select>
        </Field>
        <Field label="School">
          <Select value={d.school ?? 'Evocation'} onChange={(e) => set({ school: e.target.value })}>{SPELL_SCHOOLS.map((s) => <option key={s}>{s}</option>)}</Select>
        </Field>
        <Field label="Casting time"><Input list="hb-cast" value={d.castingTime ?? ''} onChange={(e) => set({ castingTime: e.target.value })} /></Field>
        <Field label="Range"><Input value={d.range ?? ''} onChange={(e) => set({ range: e.target.value })} placeholder="60 feet, Self, Touch…" /></Field>
        <Field label="Components"><Input value={d.components ?? ''} onChange={(e) => set({ components: e.target.value })} placeholder="V, S, M" /></Field>
        <Field label="Duration"><Input value={d.duration ?? ''} onChange={(e) => set({ duration: e.target.value })} placeholder="Instantaneous, 1 minute…" /></Field>
      </Grid>
      <datalist id="hb-cast">{['Action', 'Bonus Action', 'Reaction', '1 minute', '10 minutes', '1 hour'].map((x) => <option key={x} value={x} />)}</datalist>
      <Field label="Material component (optional)"><Input value={d.material ?? ''} onChange={(e) => set({ material: e.target.value })} placeholder="a pinch of garden soil" /></Field>
      <div className="flex flex-wrap gap-4">
        <Toggle size="sm" checked={!!d.concentration} onChange={(v) => set({ concentration: v })} label={<span className="text-sm">Concentration</span>} />
        <Toggle size="sm" checked={!!d.ritual} onChange={(v) => set({ ritual: v })} label={<span className="text-sm">Ritual</span>} />
      </div>
      <Group label="Classes that can learn it"><MultiPick options={SPELL_CLASSES.map((c) => [c, c])} value={arr(d.classes)} onChange={(v) => set({ classes: v })} /></Group>
      <Field label="What it does"><Textarea className="min-h-[120px]" value={d.description ?? ''} onChange={(e) => set({ description: e.target.value })} placeholder="Describe the effect. Blank lines start new paragraphs." /></Field>
      <Field label="At higher levels (optional)" hint='e.g. "The damage increases by 1d6 for each spell slot level above 1."'>
        <Textarea value={d.higherLevel ?? ''} onChange={(e) => set({ higherLevel: e.target.value })} />
      </Field>
      <Grid>
        <Field label="Damage dice (optional)" hint="Adds a roll button, e.g. 2d8"><Input value={d.damageDice ?? ''} onChange={(e) => set({ damageDice: e.target.value })} placeholder="2d8" /></Field>
        <Field label="Damage type">
          <Select value={d.damageType ?? ''} onChange={(e) => set({ damageType: e.target.value })}><option value="">—</option>{DAMAGE_TYPES.map((t) => <option key={t}>{t}</option>)}</Select>
        </Field>
        <Field label="Spell attack">
          <Select value={d.attack ?? ''} onChange={(e) => set({ attack: e.target.value || undefined })}><option value="">None (saving throw or no roll)</option><option value="melee">Melee spell attack</option><option value="ranged">Ranged spell attack</option></Select>
        </Field>
      </Grid>
    </div>
  );
}

function ItemForm({ d, set }: FormProps) {
  const cat = d.cat ?? 'Gear';
  const props = arr(d.props);
  return (
    <div className="space-y-3">
      <Field label="Name"><Input value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Bree’s Casserole Dish of Holding" autoFocus /></Field>
      <Grid>
        <Field label="Category">
          <Select value={cat} onChange={(e) => set({ cat: e.target.value, sub: '' })}>{ITEM_CATS.map((c) => <option key={c}>{c}</option>)}</Select>
        </Field>
        {ITEM_SUBS[cat] && (
          <Field label="Kind">
            <Select value={d.sub ?? ''} onChange={(e) => set({ sub: e.target.value })}><option value="">—</option>{ITEM_SUBS[cat].map((s) => <option key={s}>{s}</option>)}</Select>
          </Field>
        )}
        <Field label="Cost"><Input value={d.cost ?? ''} onChange={(e) => set({ cost: e.target.value })} placeholder="15 GP" /></Field>
        <Field label="Weight (lb)"><Input inputMode="decimal" value={d.weight ?? ''} onChange={(e) => set({ weight: num(e.target.value) })} /></Field>
        <Field label="Rarity">
          <Select value={d.rarity ?? ''} onChange={(e) => set({ rarity: e.target.value })}><option value="">— (mundane)</option>{RARITIES.map((r) => <option key={r}>{r}</option>)}</Select>
        </Field>
        <div className="flex items-end pb-2"><Toggle size="sm" checked={!!d.attune} onChange={(v) => set({ attune: v })} label={<span className="text-sm">Requires attunement</span>} /></div>
      </Grid>
      {(cat === 'Weapon' || (cat === 'Magic' && d.sub === 'Weapons')) && (
        <div className="space-y-3 rounded-2xl border border-line p-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-faint">Weapon</div>
          <Grid>
            <Field label="Damage"><Input value={d.dmg ?? ''} onChange={(e) => set({ dmg: e.target.value })} placeholder="1d8" /></Field>
            <Field label="Damage type"><Select value={d.dmgType ?? ''} onChange={(e) => set({ dmgType: e.target.value })}><option value="">—</option>{DAMAGE_TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
            <Field label="Range (optional)"><Input value={d.range ?? ''} onChange={(e) => set({ range: e.target.value })} placeholder="80/320" /></Field>
            <Field label="Two-handed damage (optional)"><Input value={d.versatile ?? ''} onChange={(e) => set({ versatile: e.target.value })} placeholder="1d10" /></Field>
          </Grid>
          <Toggle size="sm" checked={!!d.ranged} onChange={(v) => set({ ranged: v })} label={<span className="text-sm">Ranged weapon</span>} />
          <Group label="Properties"><MultiPick options={WEAPON_PROPS.map((p) => [p, p])} value={props} onChange={(v) => set({ props: v })} /></Group>
        </div>
      )}
      {(cat === 'Armor' || (cat === 'Magic' && d.sub === 'Armor')) && (
        <div className="space-y-3 rounded-2xl border border-line p-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-faint">Armor</div>
          <Grid>
            <Field label={d.sub === 'Shields' ? 'AC bonus' : 'Base AC'}><Input inputMode="numeric" value={d.ac ?? ''} onChange={(e) => set({ ac: num(e.target.value) })} placeholder="14" /></Field>
            {d.sub !== 'Shields' && (
              <Field label="Dexterity bonus">
                <Select value={d.acDex === undefined || d.acDex === '' ? '' : String(d.acDex)} onChange={(e) => set({ acDex: e.target.value === '' ? '' : Number(e.target.value) })}>
                  <option value="">None (heavy armor)</option><option value="2">Up to +2 (medium armor)</option><option value="99">Full (light armor)</option>
                </Select>
              </Field>
            )}
          </Grid>
          <Toggle size="sm" checked={!!d.stealthDis} onChange={(v) => set({ stealthDis: v })} label={<span className="text-sm">Disadvantage on Stealth</span>} />
        </div>
      )}
      <Field label="Description"><Textarea className="min-h-[120px]" value={d.desc ?? ''} onChange={(e) => set({ desc: e.target.value })} placeholder="What does it look like? What does it do?" /></Field>
    </div>
  );
}

function MonsterForm({ d, set }: FormProps) {
  const ab = (d.abilities ?? {}) as Record<string, number>;
  return (
    <div className="space-y-3">
      <Field label="Name"><Input value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Lawn Gnome Swarm" autoFocus /></Field>
      <Grid>
        <Field label="Size"><Select value={d.size ?? 'Medium'} onChange={(e) => set({ size: e.target.value })}>{SIZES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="Type"><Select value={d.type ?? 'humanoid'} onChange={(e) => set({ type: e.target.value })}>{MONSTER_TYPES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</Select></Field>
        <Field label="Challenge rating"><Select value={d.cr ?? '1'} onChange={(e) => set({ cr: e.target.value })}>{CR_STEPS.map((c) => <option key={c} value={c}>CR {c}</option>)}</Select></Field>
        <Field label="Alignment"><Input value={d.alignment ?? ''} onChange={(e) => set({ alignment: e.target.value })} placeholder="chaotic neutral" /></Field>
        <Field label="Armor Class"><Input inputMode="numeric" value={d.ac ?? ''} onChange={(e) => set({ ac: num(e.target.value) })} /></Field>
        <Field label="AC note (optional)"><Input value={d.acNote ?? ''} onChange={(e) => set({ acNote: e.target.value })} placeholder="natural armor" /></Field>
        <Field label="Hit points"><Input inputMode="numeric" value={d.hp ?? ''} onChange={(e) => set({ hp: num(e.target.value) })} /></Field>
        <Field label="Hit dice (optional)"><Input value={d.hpRoll ?? ''} onChange={(e) => set({ hpRoll: e.target.value })} placeholder="4d8 + 4" /></Field>
        <Field label="Speed"><Input value={d.speed ?? ''} onChange={(e) => set({ speed: e.target.value })} placeholder="30 ft., fly 60 ft." /></Field>
        <Field label="Senses"><Input value={d.senses ?? ''} onChange={(e) => set({ senses: e.target.value })} placeholder="darkvision 60 ft." /></Field>
      </Grid>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {ABILITIES.map((a) => (
          <Field key={a} label={a.toUpperCase()}>
            <Input inputMode="numeric" className="text-center" value={ab[a] ?? ''} onChange={(e) => set({ abilities: { ...ab, [a]: num(e.target.value) } })} />
          </Field>
        ))}
      </div>
      <Grid>
        <Field label="Languages"><Input value={d.languages ?? ''} onChange={(e) => set({ languages: e.target.value })} placeholder="Common, Gossip" /></Field>
        <Field label="Resistances"><Input value={d.resist ?? ''} onChange={(e) => set({ resist: e.target.value })} /></Field>
        <Field label="Immunities"><Input value={d.immune ?? ''} onChange={(e) => set({ immune: e.target.value })} /></Field>
        <Field label="Vulnerabilities"><Input value={d.vuln ?? ''} onChange={(e) => set({ vuln: e.target.value })} /></Field>
      </Grid>
      <ActionList label="Traits" hint="Always-on abilities" value={d.traits} onChange={(v) => set({ traits: v })} />
      <ActionList label="Actions" value={d.actions} onChange={(v) => set({ actions: v })} attacks />
      <ActionList label="Bonus actions" value={d.bonus} onChange={(v) => set({ bonus: v })} attacks />
      <ActionList label="Reactions" value={d.reactions} onChange={(v) => set({ reactions: v })} />
      <ActionList label="Legendary actions" value={d.legendary} onChange={(v) => set({ legendary: v })} attacks />
    </div>
  );
}

function ActionList({ label, hint, value, onChange, attacks }: { label: string; hint?: string; value: unknown; onChange: (v: Data[]) => void; attacks?: boolean }) {
  const list = (Array.isArray(value) ? value : []) as Data[];
  const upd = (i: number, p: Data) => onChange(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <div className="space-y-2 rounded-2xl border border-line p-3">
      <div className="flex items-center justify-between">
        <div><span className="text-xs font-semibold uppercase tracking-wider text-faint">{label}</span>{hint && <span className="ml-2 text-xs text-faint">{hint}</span>}</div>
        <Button size="sm" variant="subtle" onClick={() => onChange([...list, { name: '', desc: '' }])}><Plus className="h-3.5 w-3.5" />Add</Button>
      </div>
      {list.map((a, i) => (
        <div key={i} className="space-y-2 rounded-xl bg-surface-2/60 p-2">
          <div className="flex gap-2">
            <Input value={a.name ?? ''} onChange={(e) => upd(i, { name: e.target.value })} placeholder="Name" />
            <Button size="icon" variant="ghost" onClick={() => onChange(list.filter((_, j) => j !== i))} aria-label="Remove"><X className="h-4 w-4" /></Button>
          </div>
          {attacks && (
            <div className="grid grid-cols-3 gap-2">
              <Input value={a.hit ?? ''} onChange={(e) => upd(i, { hit: e.target.value.replace(/[^\d-]/g, '') })} placeholder="To hit (+5)" aria-label="Attack bonus" />
              <Input value={a.dice ?? ''} onChange={(e) => upd(i, { dice: e.target.value })} placeholder="Damage (2d6+3)" aria-label="Damage dice" />
              <Select value={a.type ?? ''} onChange={(e) => upd(i, { type: e.target.value })} aria-label="Damage type">
                <option value="">Type…</option>{DAMAGE_TYPES.map((t) => <option key={t} value={t.toLowerCase()}>{t}</option>)}
              </Select>
            </div>
          )}
          <Textarea className="min-h-[56px]" value={a.desc ?? ''} onChange={(e) => upd(i, { desc: e.target.value })} placeholder="What it does" />
        </div>
      ))}
    </div>
  );
}

function SpeciesForm({ d, set }: FormProps) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[80px_1fr] gap-3">
        <Field label="Icon"><Input className="text-center text-xl" value={d.icon ?? ''} onChange={(e) => set({ icon: e.target.value })} maxLength={4} /></Field>
        <Field label="Name"><Input value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Suburban Fae" autoFocus /></Field>
      </div>
      <Grid>
        <Field label="Size"><Select value={d.size ?? 'Medium'} onChange={(e) => set({ size: e.target.value })}>{['Small', 'Medium', 'Medium or Small', 'Large'].map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="Speed (ft)"><Input inputMode="numeric" value={d.speed ?? ''} onChange={(e) => set({ speed: num(e.target.value) })} /></Field>
      </Grid>
      <Field label="Traits" hint="One per line, e.g. Darkvision 60 ft">
        <Textarea className="min-h-[120px]" value={arr(d.traits).join('\n')} onChange={(e) => set({ traits: e.target.value.split('\n') })} />
      </Field>
    </div>
  );
}

function ClassForm({ d, set }: FormProps) {
  const caster = d.caster ?? 'none';
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[80px_1fr] gap-3">
        <Field label="Icon"><Input className="text-center text-xl" value={d.icon ?? ''} onChange={(e) => set({ icon: e.target.value })} maxLength={4} /></Field>
        <Field label="Name"><Input value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Housewife" autoFocus /></Field>
      </div>
      <Field label="Short description"><Textarea value={d.blurb ?? ''} onChange={(e) => set({ blurb: e.target.value })} placeholder="Shown when choosing a class." /></Field>
      <Grid>
        <Field label="Hit die"><Select value={d.hitDie ?? 8} onChange={(e) => set({ hitDie: Number(e.target.value) })}>{[6, 8, 10, 12].map((n) => <option key={n} value={n}>d{n}</option>)}</Select></Field>
        <Field label="Primary ability"><Input value={d.primary ?? ''} onChange={(e) => set({ primary: e.target.value })} placeholder="Charisma" /></Field>
        <Field label="Spellcasting">
          <Select value={caster} onChange={(e) => set({ caster: e.target.value })}>
            <option value="none">None</option><option value="full">Full caster (like a Wizard)</option><option value="half">Half caster (like a Paladin)</option><option value="pact">Pact magic (like a Warlock)</option>
          </Select>
        </Field>
        {caster !== 'none' && (
          <Field label="Spellcasting ability"><Select value={d.spellAbility ?? ''} onChange={(e) => set({ spellAbility: e.target.value })}><option value="">Choose…</option>{ABILITY_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        )}
        <Field label="Armor training"><Input value={d.armor ?? ''} onChange={(e) => set({ armor: e.target.value })} placeholder="Light armor" /></Field>
        <Field label="Example subclass"><Input value={d.subclass ?? ''} onChange={(e) => set({ subclass: e.target.value })} /></Field>
      </Grid>
      <Group label="Saving throw proficiencies (pick 2)"><MultiPick options={ABILITY_OPTS} value={arr(d.saves)} onChange={(v) => set({ saves: v })} max={2} /></Group>
      <Grid>
        <Field label="Skills to choose"><Input inputMode="numeric" value={d.skillCount ?? ''} onChange={(e) => set({ skillCount: num(e.target.value) })} /></Field>
        <div className="flex items-end pb-2">
          <Toggle size="sm" checked={d.skillOptions === 'any'} onChange={(v) => set({ skillOptions: v ? 'any' : [] })} label={<span className="text-sm">Any skill</span>} />
        </div>
      </Grid>
      {d.skillOptions !== 'any' && <Group label="Choose skills from"><MultiPick options={SKILL_OPTS} value={arr(d.skillOptions)} onChange={(v) => set({ skillOptions: v })} /></Group>}
    </div>
  );
}

function BackgroundForm({ d, set }: FormProps) {
  return (
    <div className="space-y-3">
      <Field label="Name"><Input value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Real Estate Agent" autoFocus /></Field>
      <Field label="Short description"><Textarea value={d.blurb ?? ''} onChange={(e) => set({ blurb: e.target.value })} placeholder="Shown when choosing a background." /></Field>
      <Group label="Ability scores it can raise (pick 3, or none for any)"><MultiPick options={ABILITY_OPTS} value={arr(d.abilities)} onChange={(v) => set({ abilities: v })} max={3} /></Group>
      <Group label="Skill proficiencies (pick 2, or none for any)"><MultiPick options={SKILL_OPTS} value={arr(d.skills)} onChange={(v) => set({ skills: v })} max={2} /></Group>
      <Field label="Origin feat"><Input value={d.feat ?? ''} onChange={(e) => set({ feat: e.target.value })} placeholder="Alert, Lucky, or one of your homebrew feats" /></Field>
    </div>
  );
}

function FeatForm({ d, set }: FormProps) {
  return (
    <div className="space-y-3">
      <Field label="Name"><Input value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Neighbourhood Watch" autoFocus /></Field>
      <Grid>
        <Field label="Category"><Select value={d.category ?? ''} onChange={(e) => set({ category: e.target.value })}><option value="">—</option>{FEAT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Prerequisite (optional)"><Input value={d.prerequisite ?? ''} onChange={(e) => set({ prerequisite: e.target.value })} placeholder="Level 4+" /></Field>
      </Grid>
      <Toggle size="sm" checked={!!d.repeatable} onChange={(v) => set({ repeatable: v })} label={<span className="text-sm">Can be taken more than once</span>} />
      <Field label="What it does"><Textarea className="min-h-[140px]" value={d.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></Field>
    </div>
  );
}
