import { CLASSES, SKILLS, SPECIES, mod, profBonus, type Ability, type Skill } from './rules';
import type { CharacterData, CharacterSummary } from './types';

export const TOKEN_COLORS = ['#f59e0b', '#ef4444', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#84cc16', '#06b6d4'];

export function blankCharacter(): CharacterData {
  return {
    name: '',
    species: 'Human',
    className: 'Fighter',
    subclass: '',
    background: 'Soldier',
    alignment: 'Neutral',
    level: 1,
    xp: 0,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    saveProfs: [],
    skillProfs: [],
    expertise: [],
    maxHp: 10,
    hp: 10,
    tempHp: 0,
    ac: 10,
    speed: 30,
    initiativeBonus: 0,
    hitDiceUsed: 0,
    deathSaves: { successes: 0, failures: 0 },
    conditions: [],
    exhaustion: 0,
    inspiration: false,
    slotsUsed: [],
    spells: [],
    attacks: [],
    inventory: [],
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    features: [],
    languages: 'Common',
    proficiencies: '',
    personality: {},
    backstory: '',
    appearance: '',
    notes: '',
    color: TOKEN_COLORS[0],
    icon: '⚔️',
  };
}

/** Fill in any fields missing from stored data (for forward compatibility). */
export function normalizeCharacter(data: Partial<CharacterData>): CharacterData {
  const base = blankCharacter();
  return {
    ...base,
    ...data,
    abilities: { ...base.abilities, ...(data.abilities || {}) },
    deathSaves: { ...base.deathSaves, ...(data.deathSaves || {}) },
    coins: { ...base.coins, ...(data.coins || {}) },
    personality: { ...(data.personality || {}) },
  } as CharacterData;
}

export function abilityMod(c: CharacterData, a: Ability) {
  return mod(c.abilities[a] ?? 10);
}

export function saveBonus(c: CharacterData, a: Ability) {
  return abilityMod(c, a) + (c.saveProfs.includes(a) ? profBonus(c.level) : 0);
}

export function skillBonus(c: CharacterData, s: Skill) {
  const base = abilityMod(c, SKILLS[s].ability);
  const pb = profBonus(c.level);
  if (c.expertise.includes(s)) return base + pb * 2;
  if (c.skillProfs.includes(s)) return base + pb;
  return base;
}

export function initiativeOf(c: CharacterData) {
  return abilityMod(c, 'dex') + (c.initiativeBonus || 0);
}

export function passivePerception(c: CharacterData) {
  return 10 + skillBonus(c, 'perception');
}

export function spellAbility(c: CharacterData): Ability | undefined {
  return CLASSES[c.className]?.spellAbility;
}

export function spellSaveDc(c: CharacterData) {
  const a = spellAbility(c);
  return a ? 8 + profBonus(c.level) + abilityMod(c, a) : undefined;
}

export function spellAttack(c: CharacterData) {
  const a = spellAbility(c);
  return a ? profBonus(c.level) + abilityMod(c, a) : undefined;
}

export function speciesIcon(species: string) {
  return SPECIES[species]?.icon ?? '✏️';
}

export function summarize(id: string, d: CharacterData): CharacterSummary {
  return {
    id,
    name: d.name || 'Unnamed hero',
    species: d.species,
    className: d.className,
    subclass: d.subclass,
    level: d.level,
    hp: d.hp,
    maxHp: d.maxHp,
    tempHp: d.tempHp,
    ac: d.ac,
    passivePerception: passivePerception(d),
    spellSaveDc: spellSaveDc(d),
    color: d.color,
    icon: d.icon,
    portrait: d.portrait || null,
    conditions: d.conditions,
  };
}
