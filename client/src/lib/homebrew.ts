import { useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { HomebrewEntry, HomebrewFeat, HomebrewKind, HomebrewTag, SrdItem, SrdMonster, SrdMonsterAction, SrdSpell } from '@shared/types';
import { applyHomebrewRules, type Ability, type BackgroundInfo, type CasterType, type ClassInfo, type Skill, type SpeciesInfo, ABILITIES, SKILL_KEYS } from '@shared/rules';
import { api } from './api';
import { useMe } from './queries';
import { useSocketEvent } from './socket';

export const HOMEBREW_KEY = ['homebrew'] as const;

/** Everything homebrew you can see: your own, plus what people you play with have shared. */
export function useHomebrew() {
  const { data: me } = useMe();
  return useQuery({
    queryKey: HOMEBREW_KEY,
    queryFn: () => api.get<HomebrewEntry[]>('/homebrew'),
    enabled: !!me,
    staleTime: 60_000,
  });
}

/** Keep the homebrew list fresh when someone at your table changes theirs. */
export function useHomebrewLive() {
  const qc = useQueryClient();
  useSocketEvent('homebrew:changed', useCallback(() => qc.invalidateQueries({ queryKey: HOMEBREW_KEY }), [qc]));
}

export function useSaveHomebrew() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (e: { id?: string; kind: HomebrewKind; shared: boolean; data: Record<string, any> }) =>
      e.id ? api.put<HomebrewEntry>(`/homebrew/${e.id}`, e) : api.post<HomebrewEntry>('/homebrew', e),
    onSuccess: () => qc.invalidateQueries({ queryKey: HOMEBREW_KEY }),
  });
}

export function useDeleteHomebrew() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del(`/homebrew/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: HOMEBREW_KEY }),
  });
}

// ---------- turning stored homebrew into the same shapes as the built-in lists ----------

const s = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const n = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const b = (v: unknown) => v === true;
const arr = <T = unknown>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const strs = (v: unknown) => arr(v).filter((x): x is string => typeof x === 'string' && !!x.trim());
const tagOf = (e: HomebrewEntry): HomebrewTag => ({ ownerId: e.ownerId, ownerName: e.ownerName, shared: e.shared });

export function toSpell(e: HomebrewEntry): SrdSpell {
  const d = e.data;
  const level = Math.max(0, Math.min(9, Math.round(n(d.level))));
  const dice = s(d.damageDice).trim();
  return {
    id: e.id,
    name: d.name,
    level,
    school: s(d.school, 'Evocation'),
    classes: strs(d.classes),
    castingTime: s(d.castingTime, 'Action'),
    range: s(d.range, 'Self'),
    components: s(d.components, 'V, S'),
    material: s(d.material) || undefined,
    duration: s(d.duration, 'Instantaneous'),
    concentration: b(d.concentration),
    ritual: b(d.ritual),
    description: s(d.description),
    higherLevel: s(d.higherLevel) || undefined,
    attack: d.attack === 'melee' || d.attack === 'ranged' ? d.attack : undefined,
    damage: dice ? { type: s(d.damageType) || undefined, bySlot: { [String(level)]: dice } } : undefined,
    homebrew: tagOf(e),
  };
}

const ITEM_CATS = ['Weapon', 'Armor', 'Tool', 'Focus', 'Ammunition', 'Gear', 'Magic'] as const;
export function toItem(e: HomebrewEntry): SrdItem {
  const d = e.data;
  const cat = (ITEM_CATS as readonly string[]).includes(d.cat) ? (d.cat as SrdItem['cat']) : 'Gear';
  const opt = (v: unknown) => {
    if (v === '' || v === null || v === undefined) return undefined;
    const x = Number(v);
    return Number.isFinite(x) ? x : undefined;
  };
  return {
    id: e.id,
    name: d.name,
    cat,
    sub: s(d.sub) || undefined,
    cost: s(d.cost) || undefined,
    weight: opt(d.weight),
    dmg: s(d.dmg) || undefined,
    dmgType: s(d.dmgType) || undefined,
    versatile: s(d.versatile) || undefined,
    props: strs(d.props).map((x) => x.trim()).length ? strs(d.props).map((x) => x.trim()) : undefined,
    range: s(d.range) || undefined,
    ranged: b(d.ranged),
    ac: opt(d.ac),
    acDex: opt(d.acDex),
    stealthDis: b(d.stealthDis),
    rarity: s(d.rarity) || undefined,
    attune: b(d.attune),
    desc: s(d.desc) || undefined,
    homebrew: tagOf(e),
  };
}

export const CR_XP: Record<string, number> = {
  '0': 10, '1/8': 25, '1/4': 50, '1/2': 100, '1': 200, '2': 450, '3': 700, '4': 1100, '5': 1800, '6': 2300, '7': 2900, '8': 3900,
  '9': 5000, '10': 5900, '11': 7200, '12': 8400, '13': 10000, '14': 11500, '15': 13000, '16': 15000, '17': 18000, '18': 20000,
  '19': 22000, '20': 25000, '21': 33000, '22': 41000, '23': 50000, '24': 62000, '25': 75000, '26': 90000, '27': 105000,
  '28': 120000, '29': 135000, '30': 155000,
};
const crNumOf = (cr: string) => (cr.includes('/') ? 1 / Number(cr.split('/')[1]) : Number(cr));
const pbFor = (crNum: number) => (crNum < 5 ? 2 : Math.min(9, 2 + Math.ceil((crNum - 4) / 4)));
const TOKEN_SIZE: Record<string, number> = { Tiny: 1, Small: 1, Medium: 1, Large: 2, Huge: 3, Gargantuan: 4 };

function toActions(v: unknown): SrdMonsterAction[] | undefined {
  const list = arr<Record<string, unknown>>(v)
    .filter((a) => a && typeof a === 'object' && s(a.name).trim())
    .map((a) => {
      const dice = s(a.dice).trim();
      const hit = s(String(a.hit ?? '')).trim();
      return {
        name: s(a.name),
        desc: s(a.desc),
        hit: hit !== '' && Number.isFinite(Number(hit)) ? Number(hit) : undefined,
        dmg: dice ? [{ dice, type: s(a.type, 'bludgeoning') }] : undefined,
      };
    });
  return list.length ? list : undefined;
}

export function toMonster(e: HomebrewEntry): SrdMonster {
  const d = e.data;
  const cr = CR_XP[s(d.cr)] !== undefined ? s(d.cr) : '1';
  const crNum = crNumOf(cr);
  const ab = (d.abilities && typeof d.abilities === 'object' ? d.abilities : {}) as Record<string, unknown>;
  const abilities = Object.fromEntries(ABILITIES.map((k) => [k, Math.max(1, Math.min(30, Math.round(n(ab[k], 10))))])) as SrdMonster['abilities'];
  const size = TOKEN_SIZE[s(d.size)] ? s(d.size) : 'Medium';
  return {
    id: e.id,
    name: d.name,
    size,
    type: s(d.type, 'monstrosity').toLowerCase(),
    alignment: s(d.alignment) || undefined,
    ac: Math.max(1, Math.round(n(d.ac, 12))),
    acNote: s(d.acNote) || undefined,
    hp: Math.max(1, Math.round(n(d.hp, 10))),
    hpRoll: s(d.hpRoll) || undefined,
    speed: s(d.speed, '30 ft.'),
    abilities,
    cr,
    crNum,
    xp: CR_XP[cr],
    pb: pbFor(crNum),
    senses: s(d.senses) || undefined,
    passive: 10 + Math.floor((abilities.wis - 10) / 2),
    languages: s(d.languages) || undefined,
    tokenSize: TOKEN_SIZE[size],
    resist: s(d.resist) || undefined,
    immune: s(d.immune) || undefined,
    vuln: s(d.vuln) || undefined,
    condImmune: s(d.condImmune) || undefined,
    traits: toActions(d.traits),
    actions: toActions(d.actions),
    bonus: toActions(d.bonus),
    reactions: toActions(d.reactions),
    legendary: toActions(d.legendary),
    homebrew: tagOf(e),
  };
}

const isAbility = (x: unknown): x is Ability => (ABILITIES as readonly string[]).includes(x as string);
const isSkill = (x: unknown): x is Skill => (SKILL_KEYS as readonly string[]).includes(x as string);

export function toClass(e: HomebrewEntry): ClassInfo {
  const d = e.data;
  const caster = (['full', 'half', 'pact', 'none'] as const).includes(d.caster) ? (d.caster as CasterType) : 'none';
  const skills = strs(d.skillOptions).filter(isSkill);
  return {
    name: d.name,
    hitDie: [6, 8, 10, 12].includes(n(d.hitDie)) ? n(d.hitDie) : 8,
    primary: s(d.primary, 'Strength'),
    saves: strs(d.saves).filter(isAbility).slice(0, 2),
    skillCount: Math.max(0, Math.min(6, Math.round(n(d.skillCount, 2)))),
    skillOptions: d.skillOptions === 'any' || !skills.length ? 'any' : skills,
    caster,
    spellAbility: caster !== 'none' && isAbility(d.spellAbility) ? d.spellAbility : undefined,
    subclass: s(d.subclass),
    armor: s(d.armor),
    blurb: s(d.blurb, 'A homebrew class.'),
    icon: s(d.icon, '✨').slice(0, 4) || '✨',
  };
}

export function toSpecies(e: HomebrewEntry): SpeciesInfo {
  const d = e.data;
  return {
    name: d.name,
    speed: Math.max(0, Math.round(n(d.speed, 30))),
    size: s(d.size, 'Medium'),
    traits: strs(d.traits),
    icon: s(d.icon, '✨').slice(0, 4) || '✨',
  };
}

export function toBackground(e: HomebrewEntry): BackgroundInfo {
  const d = e.data;
  const abilities = strs(d.abilities).filter(isAbility);
  const skills = strs(d.skills).filter(isSkill);
  return {
    name: d.name,
    abilities: abilities.length ? abilities : 'any',
    skills: skills.length ? skills : 'any',
    feat: s(d.feat),
    blurb: s(d.blurb, 'A homebrew background.'),
  };
}

export function toFeat(e: HomebrewEntry): HomebrewFeat {
  const d = e.data;
  return {
    id: e.id,
    name: d.name,
    category: s(d.category) || undefined,
    prerequisite: s(d.prerequisite) || undefined,
    repeatable: b(d.repeatable),
    description: s(d.description),
    homebrew: tagOf(e),
  };
}

const ofKind = (list: HomebrewEntry[] | undefined, kind: HomebrewKind) => (list ?? []).filter((e) => e.kind === kind);

/** Built-in list plus homebrew, in the same order the built-in list uses. */
export function useMerged<T extends { name: string }>(srd: T[] | undefined, kind: HomebrewKind, convert: (e: HomebrewEntry) => T, sort: (a: T, b: T) => number) {
  const { data: hb } = useHomebrew();
  return useMemo(() => {
    if (!srd) return undefined;
    const extra = ofKind(hb, kind).map(convert);
    return extra.length ? [...srd, ...extra].sort(sort) : srd;
  }, [srd, hb, kind, convert, sort]);
}

export function useHomebrewFeats() {
  const { data } = useHomebrew();
  return useMemo(() => ofKind(data, 'feat').map(toFeat), [data]);
}

/**
 * Adds homebrew classes, species and backgrounds to the character rules so
 * every character screen can pick and use them. Call it near the top of any
 * component that reads CLASSES, SPECIES or BACKGROUNDS so it re-renders when
 * homebrew changes.
 */
export function useHomebrewRules() {
  const { data } = useHomebrew();
  return useMemo(() => {
    applyHomebrewRules({
      classes: ofKind(data, 'class').map(toClass),
      species: ofKind(data, 'species').map(toSpecies),
      backgrounds: ofKind(data, 'background').map(toBackground),
    });
    return data;
  }, [data]);
}
