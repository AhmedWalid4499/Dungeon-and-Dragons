// Game rules data based on the System Reference Document 5.2 (2024 rules),
// licensed under CC-BY-4.0 by Wizards of the Coast LLC.

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = (typeof ABILITIES)[number];

export const ABILITY_NAMES: Record<Ability, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

export const SKILLS = {
  acrobatics: { name: 'Acrobatics', ability: 'dex' },
  animalHandling: { name: 'Animal Handling', ability: 'wis' },
  arcana: { name: 'Arcana', ability: 'int' },
  athletics: { name: 'Athletics', ability: 'str' },
  deception: { name: 'Deception', ability: 'cha' },
  history: { name: 'History', ability: 'int' },
  insight: { name: 'Insight', ability: 'wis' },
  intimidation: { name: 'Intimidation', ability: 'cha' },
  investigation: { name: 'Investigation', ability: 'int' },
  medicine: { name: 'Medicine', ability: 'wis' },
  nature: { name: 'Nature', ability: 'int' },
  perception: { name: 'Perception', ability: 'wis' },
  performance: { name: 'Performance', ability: 'cha' },
  persuasion: { name: 'Persuasion', ability: 'cha' },
  religion: { name: 'Religion', ability: 'int' },
  sleightOfHand: { name: 'Sleight of Hand', ability: 'dex' },
  stealth: { name: 'Stealth', ability: 'dex' },
  survival: { name: 'Survival', ability: 'wis' },
} as const satisfies Record<string, { name: string; ability: Ability }>;
export type Skill = keyof typeof SKILLS;
export const SKILL_KEYS = Object.keys(SKILLS) as Skill[];

export type CasterType = 'full' | 'half' | 'pact' | 'none';

export interface ClassInfo {
  name: string;
  hitDie: number;
  primary: string;
  saves: Ability[];
  skillCount: number;
  skillOptions: Skill[] | 'any';
  caster: CasterType;
  spellAbility?: Ability;
  subclass: string;
  armor: string;
  blurb: string;
  icon: string;
}

export const CLASSES: Record<string, ClassInfo> = {
  Barbarian: {
    name: 'Barbarian', hitDie: 12, primary: 'Strength', saves: ['str', 'con'], skillCount: 2,
    skillOptions: ['animalHandling', 'athletics', 'intimidation', 'nature', 'perception', 'survival'],
    caster: 'none', subclass: 'Path of the Berserker', armor: 'Light, medium, shields', icon: '🪓',
    blurb: 'A fierce warrior fuelled by primal Rage.',
  },
  Bard: {
    name: 'Bard', hitDie: 8, primary: 'Charisma', saves: ['dex', 'cha'], skillCount: 3, skillOptions: 'any',
    caster: 'full', spellAbility: 'cha', subclass: 'College of Lore', armor: 'Light', icon: '🎻',
    blurb: 'An inspiring performer whose music weaves magic.',
  },
  Cleric: {
    name: 'Cleric', hitDie: 8, primary: 'Wisdom', saves: ['wis', 'cha'], skillCount: 2,
    skillOptions: ['history', 'insight', 'medicine', 'persuasion', 'religion'],
    caster: 'full', spellAbility: 'wis', subclass: 'Life Domain', armor: 'Light, medium, shields', icon: '✨',
    blurb: 'A priestly champion who wields divine magic.',
  },
  Druid: {
    name: 'Druid', hitDie: 8, primary: 'Wisdom', saves: ['int', 'wis'], skillCount: 2,
    skillOptions: ['arcana', 'animalHandling', 'insight', 'medicine', 'nature', 'perception', 'religion', 'survival'],
    caster: 'full', spellAbility: 'wis', subclass: 'Circle of the Land', armor: 'Light, shields', icon: '🌿',
    blurb: 'A priest of nature who can take beast forms.',
  },
  Fighter: {
    name: 'Fighter', hitDie: 10, primary: 'Strength or Dexterity', saves: ['str', 'con'], skillCount: 2,
    skillOptions: ['acrobatics', 'animalHandling', 'athletics', 'history', 'insight', 'intimidation', 'persuasion', 'perception', 'survival'],
    caster: 'none', subclass: 'Champion', armor: 'All armor, shields', icon: '⚔️',
    blurb: 'A master of weapons, armor and tactics.',
  },
  Monk: {
    name: 'Monk', hitDie: 8, primary: 'Dexterity and Wisdom', saves: ['str', 'dex'], skillCount: 2,
    skillOptions: ['acrobatics', 'athletics', 'history', 'insight', 'religion', 'stealth'],
    caster: 'none', subclass: 'Warrior of the Open Hand', armor: 'None', icon: '👊',
    blurb: 'A martial artist channelling inner energy.',
  },
  Paladin: {
    name: 'Paladin', hitDie: 10, primary: 'Strength and Charisma', saves: ['wis', 'cha'], skillCount: 2,
    skillOptions: ['athletics', 'insight', 'intimidation', 'medicine', 'persuasion', 'religion'],
    caster: 'half', spellAbility: 'cha', subclass: 'Oath of Devotion', armor: 'All armor, shields', icon: '🛡️',
    blurb: 'A holy warrior bound to a sacred oath.',
  },
  Ranger: {
    name: 'Ranger', hitDie: 10, primary: 'Dexterity and Wisdom', saves: ['str', 'dex'], skillCount: 3,
    skillOptions: ['animalHandling', 'athletics', 'insight', 'investigation', 'nature', 'perception', 'stealth', 'survival'],
    caster: 'half', spellAbility: 'wis', subclass: 'Hunter', armor: 'Light, medium, shields', icon: '🏹',
    blurb: 'A wandering hunter of the wilds.',
  },
  Rogue: {
    name: 'Rogue', hitDie: 8, primary: 'Dexterity', saves: ['dex', 'int'], skillCount: 4,
    skillOptions: ['acrobatics', 'athletics', 'deception', 'insight', 'intimidation', 'investigation', 'perception', 'persuasion', 'sleightOfHand', 'stealth'],
    caster: 'none', subclass: 'Thief', armor: 'Light', icon: '🗡️',
    blurb: 'A cunning expert in stealth and precise strikes.',
  },
  Sorcerer: {
    name: 'Sorcerer', hitDie: 6, primary: 'Charisma', saves: ['con', 'cha'], skillCount: 2,
    skillOptions: ['arcana', 'deception', 'insight', 'intimidation', 'persuasion', 'religion'],
    caster: 'full', spellAbility: 'cha', subclass: 'Draconic Sorcery', armor: 'None', icon: '🔥',
    blurb: 'A spellcaster with magic in their blood.',
  },
  Warlock: {
    name: 'Warlock', hitDie: 8, primary: 'Charisma', saves: ['wis', 'cha'], skillCount: 2,
    skillOptions: ['arcana', 'deception', 'history', 'intimidation', 'investigation', 'nature', 'religion'],
    caster: 'pact', spellAbility: 'cha', subclass: 'Fiend Patron', armor: 'Light', icon: '👁️',
    blurb: 'An occultist empowered by an otherworldly pact.',
  },
  Wizard: {
    name: 'Wizard', hitDie: 6, primary: 'Intelligence', saves: ['int', 'wis'], skillCount: 2,
    skillOptions: ['arcana', 'history', 'insight', 'investigation', 'medicine', 'nature', 'religion'],
    caster: 'full', spellAbility: 'int', subclass: 'Evoker', armor: 'None', icon: '📖',
    blurb: 'A scholar of arcane magic and spellbooks.',
  },
};
export const CLASS_NAMES = Object.keys(CLASSES);

export interface SpeciesInfo {
  name: string;
  speed: number;
  size: string;
  traits: string[];
  icon: string;
}

export const SPECIES: Record<string, SpeciesInfo> = {
  Dragonborn: { name: 'Dragonborn', speed: 30, size: 'Medium', icon: '🐉', traits: ['Draconic Ancestry', 'Breath Weapon', 'Damage Resistance', 'Darkvision 60 ft', 'Draconic Flight (lvl 5)'] },
  Dwarf: { name: 'Dwarf', speed: 30, size: 'Medium', icon: '⛏️', traits: ['Darkvision 120 ft', 'Dwarven Resilience', 'Dwarven Toughness', 'Stonecunning'] },
  Elf: { name: 'Elf', speed: 30, size: 'Medium', icon: '🌙', traits: ['Darkvision 60 ft', 'Elven Lineage', 'Fey Ancestry', 'Keen Senses', 'Trance'] },
  Gnome: { name: 'Gnome', speed: 30, size: 'Small', icon: '⚙️', traits: ['Darkvision 60 ft', 'Gnomish Cunning', 'Gnomish Lineage'] },
  Goliath: { name: 'Goliath', speed: 35, size: 'Medium', icon: '🏔️', traits: ['Giant Ancestry', 'Large Form (lvl 5)', 'Powerful Build'] },
  Halfling: { name: 'Halfling', speed: 30, size: 'Small', icon: '🍀', traits: ['Brave', 'Halfling Nimbleness', 'Luck', 'Naturally Stealthy'] },
  Human: { name: 'Human', speed: 30, size: 'Medium or Small', icon: '🧭', traits: ['Resourceful', 'Skillful', 'Versatile'] },
  Orc: { name: 'Orc', speed: 30, size: 'Medium', icon: '💪', traits: ['Adrenaline Rush', 'Darkvision 120 ft', 'Relentless Endurance'] },
  Tiefling: { name: 'Tiefling', speed: 30, size: 'Medium or Small', icon: '😈', traits: ['Darkvision 60 ft', 'Fiendish Legacy', 'Otherworldly Presence'] },
  Custom: { name: 'Custom', speed: 30, size: 'Medium', icon: '✏️', traits: [] },
};
export const SPECIES_NAMES = Object.keys(SPECIES);

export interface BackgroundInfo {
  name: string;
  abilities: Ability[] | 'any';
  skills: Skill[] | 'any';
  feat: string;
  blurb: string;
}

export const BACKGROUNDS: Record<string, BackgroundInfo> = {
  Acolyte: { name: 'Acolyte', abilities: ['int', 'wis', 'cha'], skills: ['insight', 'religion'], feat: 'Magic Initiate (Cleric)', blurb: 'You served in a temple.' },
  Criminal: { name: 'Criminal', abilities: ['dex', 'con', 'int'], skills: ['sleightOfHand', 'stealth'], feat: 'Alert', blurb: 'You made a living outside the law.' },
  Sage: { name: 'Sage', abilities: ['con', 'int', 'wis'], skills: ['arcana', 'history'], feat: 'Magic Initiate (Wizard)', blurb: 'You spent years studying lore.' },
  Soldier: { name: 'Soldier', abilities: ['str', 'dex', 'con'], skills: ['athletics', 'intimidation'], feat: 'Savage Attacker', blurb: 'You trained for war.' },
  Custom: { name: 'Custom', abilities: 'any', skills: 'any', feat: '', blurb: 'Write your own origin story.' },
};
export const BACKGROUND_NAMES = Object.keys(BACKGROUNDS);

// ---------- homebrew ----------

const BUILT_IN = {
  classes: new Set(Object.keys(CLASSES)),
  species: new Set(Object.keys(SPECIES)),
  backgrounds: new Set(Object.keys(BACKGROUNDS)),
};

/** Replace the homebrew part of a rules table, keeping built-ins first and "Custom" last. */
function mergeTable<T extends { name: string }>(table: Record<string, T>, names: string[], builtIn: Set<string>, extra: T[]) {
  const custom = table.Custom;
  for (const k of Object.keys(table)) if (!builtIn.has(k) || k === 'Custom') delete table[k];
  for (const e of extra) {
    let name = e.name.trim();
    if (!name) continue;
    if (table[name] || builtIn.has(name)) name = `${name} (homebrew)`;
    if (table[name]) continue;
    table[name] = { ...e, name };
  }
  if (custom) table.Custom = custom;
  names.splice(0, names.length, ...Object.keys(table));
}

/** Add homebrew classes, species and backgrounds (replacing any added before). */
export function applyHomebrewRules(hb: { classes: ClassInfo[]; species: SpeciesInfo[]; backgrounds: BackgroundInfo[] }) {
  mergeTable(CLASSES, CLASS_NAMES, BUILT_IN.classes, hb.classes);
  mergeTable(SPECIES, SPECIES_NAMES, BUILT_IN.species, hb.species);
  mergeTable(BACKGROUNDS, BACKGROUND_NAMES, BUILT_IN.backgrounds, hb.backgrounds);
}

export const isHomebrewRule = (kind: 'classes' | 'species' | 'backgrounds', name: string) => !BUILT_IN[kind].has(name);

export const ALIGNMENTS = [
  'Lawful Good', 'Neutral Good', 'Chaotic Good',
  'Lawful Neutral', 'Neutral', 'Chaotic Neutral',
  'Lawful Evil', 'Neutral Evil', 'Chaotic Evil', 'Unaligned',
];

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
export const POINT_BUY_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
export const POINT_BUY_BUDGET = 27;

const FULL_SLOTS: number[][] = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];
const HALF_SLOTS: number[][] = [
  [2], [2], [3], [3], [4, 2], [4, 2], [4, 3], [4, 3], [4, 3, 2], [4, 3, 2], [4, 3, 3], [4, 3, 3],
  [4, 3, 3, 1], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2],
];
// [slot count, slot level]
const PACT_SLOTS: [number, number][] = [
  [1, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [2, 4], [2, 4], [2, 5], [2, 5],
  [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [4, 5], [4, 5], [4, 5], [4, 5],
];

/** Returns max slots per spell level (index 0 = 1st level). */
export function spellSlotsFor(className: string, level: number): number[] {
  const info = CLASSES[className];
  const l = Math.min(20, Math.max(1, level)) - 1;
  if (!info) return [];
  if (info.caster === 'full') return FULL_SLOTS[l];
  if (info.caster === 'half') return HALF_SLOTS[l];
  if (info.caster === 'pact') {
    const [count, lvl] = PACT_SLOTS[l];
    const out = new Array(lvl).fill(0);
    out[lvl - 1] = count;
    return out;
  }
  return [];
}

export const mod = (score: number) => Math.floor((score - 10) / 2);
export const fmtMod = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
export const profBonus = (level: number) => 2 + Math.floor((Math.max(1, level) - 1) / 4);

export function hpForLevel(className: string, level: number, conMod: number): number {
  const die = CLASSES[className]?.hitDie ?? 8;
  const avg = die / 2 + 1;
  return Math.max(1, die + conMod + (Math.max(1, level) - 1) * (avg + conMod));
}

export const CONDITIONS: { name: string; text: string }[] = [
  { name: 'Blinded', text: "Can't see. Your attacks have disadvantage; attacks against you have advantage." },
  { name: 'Charmed', text: "Can't attack the charmer. The charmer has advantage on social checks against you." },
  { name: 'Deafened', text: "Can't hear." },
  { name: 'Exhaustion', text: 'Each level: -2 to d20 tests and -5 ft speed. Level 6 = death. A long rest removes 1 level.' },
  { name: 'Frightened', text: "Disadvantage on checks and attacks while the source is in sight; can't move closer to it." },
  { name: 'Grappled', text: 'Speed 0. Disadvantage on attacks against anyone other than the grappler.' },
  { name: 'Incapacitated', text: 'No actions, bonus actions or reactions.' },
  { name: 'Invisible', text: "Can't be seen. Your attacks have advantage; attacks against you have disadvantage." },
  { name: 'Paralyzed', text: "Incapacitated, can't move. Attacks against you have advantage; hits from within 5 ft are crits." },
  { name: 'Petrified', text: 'Turned to stone: incapacitated, resistant to all damage.' },
  { name: 'Poisoned', text: 'Disadvantage on attack rolls and ability checks.' },
  { name: 'Prone', text: 'Your attacks have disadvantage. Melee attacks against you have advantage, ranged have disadvantage. Standing costs half your speed.' },
  { name: 'Restrained', text: 'Speed 0. Your attacks have disadvantage; attacks against you have advantage; disadvantage on Dex saves.' },
  { name: 'Stunned', text: 'Incapacitated. You fail Str and Dex saves; attacks against you have advantage.' },
  { name: 'Unconscious', text: 'Incapacitated and prone, drop what you hold. Attacks have advantage; hits from within 5 ft are crits.' },
];
export const CONDITION_NAMES = CONDITIONS.map((c) => c.name);

export const DCS = [
  ['Very easy', 5], ['Easy', 10], ['Medium', 15], ['Hard', 20], ['Very hard', 25], ['Nearly impossible', 30],
] as const;

export const COVER = [
  ['Half cover', '+2 to AC and Dex saves'],
  ['Three-quarters cover', '+5 to AC and Dex saves'],
  ['Total cover', "Can't be targeted directly"],
] as const;

export const RESTS = [
  ['Short rest (1 hour)', 'Spend Hit Dice to heal; some features recharge.'],
  ['Long rest (8 hours)', 'Regain all HP and spent Hit Dice; spell slots and most features recharge.'],
  ['Death saves', 'At 0 HP roll d20 each turn: 10+ success, 9- failure. 3 successes = stable, 3 failures = death. Nat 20 = back up with 1 HP.'],
] as const;

export const ACTIONS = [
  ['Attack', 'Make one attack (more with Extra Attack).'],
  ['Dash', 'Gain extra movement equal to your Speed.'],
  ['Disengage', "Your movement doesn't provoke Opportunity Attacks this turn."],
  ['Dodge', 'Attacks against you have disadvantage; advantage on Dex saves.'],
  ['Help', 'Give an ally advantage on their next check or attack.'],
  ['Hide', 'Make a DC 15 Dexterity (Stealth) check to become Invisible.'],
  ['Influence', 'Try to sway a creature with a Charisma or Wisdom check.'],
  ['Magic', 'Cast a spell, use a magic item or a magical feature.'],
  ['Ready', 'Prepare an action to trigger on a condition you choose.'],
  ['Search', 'Make a Wisdom check to notice something.'],
  ['Study', 'Make an Intelligence check to recall or analyse something.'],
  ['Utilize', 'Use a nonmagical object.'],
] as const;

export const SRD_ATTRIBUTION =
  'This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License.';
