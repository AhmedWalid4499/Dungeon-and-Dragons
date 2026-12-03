/**
 * Plain-language help for new players: a "which class is for me?" quiz, simple
 * descriptions, and what each class gets at every level (2024 rules, SRD 5.2).
 */
import type { Ability, Skill } from './rules';

export type Complexity = 1 | 2 | 3;

export interface ClassGuide {
  /** One or two sentences a first-time player understands. */
  plain: string;
  /** "Good if you like…" */
  goodFor: string;
  complexity: Complexity;
  /** Skills worth taking first, in order. */
  skills: Skill[];
}

export const COMPLEXITY_LABEL: Record<Complexity, string> = { 1: 'Easy to play', 2: 'Some choices', 3: 'Lots of choices' };

export const CLASS_GUIDE: Record<string, ClassGuide> = {
  Barbarian: {
    plain: 'You fly into a rage and hit very hard. You have the most hit points of anyone, so you can stand at the front and take the blows.',
    goodFor: 'charging in, smashing things and not worrying about rules',
    complexity: 1, skills: ['athletics', 'perception', 'intimidation', 'survival'],
  },
  Bard: {
    plain: 'A performer whose music and words are magic. You cheer your friends on, charm people, heal a little and know a bit of everything.',
    goodFor: 'talking to people, being the star of the show and helping the team',
    complexity: 2, skills: ['persuasion', 'deception', 'performance', 'insight', 'perception', 'stealth'],
  },
  Cleric: {
    plain: 'A champion of a god. You heal your friends, protect them with holy magic and can still swing a mace in a pinch.',
    goodFor: 'keeping everyone alive and being the one the party leans on',
    complexity: 2, skills: ['insight', 'medicine', 'persuasion', 'religion'],
  },
  Druid: {
    plain: 'Nature magic. You call lightning and vines, heal, and can turn into animals to scout, sneak or fight.',
    goodFor: 'turning into a bear or a cat, and clever magic',
    complexity: 3, skills: ['perception', 'nature', 'insight', 'survival', 'animalHandling'],
  },
  Fighter: {
    plain: 'A trained warrior who is good with every weapon and armour. Simple, tough and reliable, with a burst of extra actions when it counts.',
    goodFor: 'fighting well without lots of rules to remember',
    complexity: 1, skills: ['athletics', 'perception', 'intimidation', 'insight'],
  },
  Monk: {
    plain: 'A martial artist. You are fast, hit several times a turn with your fists and feet, and dodge arrows out of the air.',
    goodFor: 'speed, acrobatics and kung-fu moves',
    complexity: 2, skills: ['acrobatics', 'insight', 'stealth', 'athletics'],
  },
  Paladin: {
    plain: 'A holy knight sworn to a cause. Heavy armour, big hits charged with divine power, and auras that protect your friends.',
    goodFor: 'being the hero in shining armour with a code to live by',
    complexity: 2, skills: ['athletics', 'persuasion', 'insight', 'intimidation'],
  },
  Ranger: {
    plain: 'A hunter and tracker. Deadly with a bow, at home in the wild, with a little nature magic to help.',
    goodFor: 'archery, exploring and tracking things down',
    complexity: 2, skills: ['perception', 'stealth', 'survival', 'athletics', 'insight', 'nature'],
  },
  Rogue: {
    plain: 'Sneaky and skilled. You pick locks, find traps, talk your way past guards, and strike hard when an enemy is distracted.',
    goodFor: 'sneaking, scheming and being good at lots of skills',
    complexity: 2, skills: ['stealth', 'perception', 'sleightOfHand', 'deception', 'investigation', 'acrobatics', 'insight', 'persuasion'],
  },
  Sorcerer: {
    plain: 'Magic is in your blood. Fewer spells than a wizard, but you can bend them: cast them twice, further, or quietly.',
    goodFor: 'big flashy spells and a mysterious past',
    complexity: 3, skills: ['persuasion', 'deception', 'arcana', 'insight'],
  },
  Warlock: {
    plain: 'You made a deal with a powerful being. You blast enemies with Eldritch Blast every turn and get a few strong spells back after every short rest.',
    goodFor: 'a dark bargain, a reliable magic attack and a story hook',
    complexity: 2, skills: ['deception', 'arcana', 'intimidation', 'investigation'],
  },
  Wizard: {
    plain: 'A scholar of magic with the biggest spellbook in the game. Huge choice of spells, but you are fragile, so stay at the back.',
    goodFor: 'solving problems with the right spell and planning ahead',
    complexity: 3, skills: ['arcana', 'investigation', 'insight', 'history'],
  },
};

export interface QuizOption { label: string; hint?: string; points: Record<string, number> }
export interface QuizQuestion { q: string; options: QuizOption[] }

export const CLASS_QUIZ: QuizQuestion[] = [
  {
    q: 'In a fight, what sounds most fun?',
    options: [
      { label: 'Hitting things', hint: 'Swords, axes, fists', points: { Barbarian: 3, Fighter: 3, Paladin: 2, Monk: 2 } },
      { label: 'Sneaking', hint: 'Strike from the shadows', points: { Rogue: 3, Ranger: 2, Monk: 1 } },
      { label: 'Casting spells', hint: 'Fire, lightning, tricks', points: { Wizard: 3, Sorcerer: 3, Warlock: 3, Druid: 2, Bard: 1, Cleric: 1 } },
      { label: 'Helping my friends', hint: 'Healing and protecting', points: { Cleric: 3, Bard: 2, Paladin: 2, Druid: 2 } },
    ],
  },
  {
    q: 'Where do you want to be?',
    options: [
      { label: 'Right in the middle of it', points: { Barbarian: 2, Fighter: 2, Paladin: 2, Monk: 2, Cleric: 1 } },
      { label: 'Safely at the back', points: { Wizard: 2, Sorcerer: 2, Warlock: 2, Ranger: 2, Bard: 1 } },
      { label: 'Wherever I’m needed', points: { Rogue: 1, Druid: 2, Bard: 1, Cleric: 1, Fighter: 1, Ranger: 1 } },
    ],
  },
  {
    q: 'When you are not fighting, you would rather…',
    options: [
      { label: 'Talk my way through', hint: 'Charm, lie, persuade', points: { Bard: 3, Warlock: 2, Sorcerer: 2, Paladin: 1, Rogue: 1 } },
      { label: 'Explore and find things', hint: 'Tracks, traps, secrets', points: { Ranger: 3, Rogue: 2, Druid: 2, Monk: 1 } },
      { label: 'Know the answer', hint: 'Lore, history, magic', points: { Wizard: 3, Cleric: 2, Druid: 1 } },
      { label: 'Kick the door down', points: { Barbarian: 3, Fighter: 2, Paladin: 1 } },
    ],
  },
  {
    q: 'How many rules do you want to juggle?',
    options: [
      { label: 'Keep it simple', points: { Barbarian: 3, Fighter: 3, Rogue: 1, Warlock: 1 } },
      { label: 'A few choices', points: { Rogue: 2, Paladin: 2, Ranger: 2, Monk: 2, Cleric: 2, Warlock: 2, Bard: 2 } },
      { label: 'Give me all the options', points: { Wizard: 3, Druid: 3, Sorcerer: 3, Bard: 1, Cleric: 1 } },
    ],
  },
];

/** Classes ranked by the answers given so far (index of the chosen option per question, or -1). */
export function rankClasses(answers: number[], classes: string[]): { name: string; score: number }[] {
  const score = Object.fromEntries(classes.map((c) => [c, 0])) as Record<string, number>;
  answers.forEach((a, i) => {
    const opt = CLASS_QUIZ[i]?.options[a];
    if (!opt) return;
    for (const [c, p] of Object.entries(opt.points)) if (c in score) score[c] += p;
  });
  return Object.entries(score).map(([name, s]) => ({ name, score: s })).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export const ABILITY_PLAIN: Record<Ability, string> = {
  str: 'How hard you hit with heavy weapons, and how well you lift, climb and shove.',
  dex: 'Speed and aim: bows, light blades, dodging, sneaking and acting first.',
  con: 'Toughness. More hit points and staying on your feet.',
  int: 'Book smarts: magic lore, history, solving puzzles. Wizards cast with it.',
  wis: 'Awareness and gut feeling: noticing things, reading people. Clerics, druids, rangers and monks use it.',
  cha: 'Force of personality: persuading, lying, performing. Bards, sorcerers, warlocks and paladins cast with it.',
};

export const STEP_HELP = [
  'Your class is what you do best. Not sure? Use “Help me choose” and answer four quick questions.',
  'Your species is what kind of person you are. It changes a few small things, so pick the one you like the look of.',
  'Your background is what you did before adventuring. It gives you two skills, a small bonus to your abilities and a starting feat.',
  'Abilities are your six core numbers. Higher is better. Press “Suggest” to put the best scores where your class needs them.',
  'Skills are things you are trained in. When the DM asks you to roll for one of them, you add a bonus.',
  'Almost done. Give your hero a name and a look. You can change everything later on the sheet.',
];

// ---------- levelling up ----------

/** Levels where each class gets an Ability Score Improvement (or a feat). 19 is always an Epic Boon. */
export function asiLevels(className: string): number[] {
  if (className === 'Fighter') return [4, 6, 8, 12, 14, 16];
  if (className === 'Rogue') return [4, 8, 10, 12, 16];
  return [4, 8, 12, 16];
}

const SUB = 'Subclass feature';
/** What each class gains at each level (2024 rules). "Subclass feature" means one from your subclass. */
export const CLASS_FEATURES: Record<string, Record<number, string[]>> = {
  Barbarian: {
    1: ['Rage', 'Unarmored Defense', 'Weapon Mastery'], 2: ['Danger Sense', 'Reckless Attack'], 3: ['Barbarian Subclass', 'Primal Knowledge'],
    5: ['Extra Attack', 'Fast Movement'], 6: [SUB], 7: ['Feral Instinct', 'Instinctive Pounce'], 9: ['Brutal Strike'], 10: [SUB],
    11: ['Relentless Rage'], 13: ['Improved Brutal Strike'], 14: [SUB], 15: ['Persistent Rage'], 17: ['Improved Brutal Strike'],
    18: ['Indomitable Might'], 20: ['Primal Champion'],
  },
  Bard: {
    1: ['Bardic Inspiration', 'Spellcasting'], 2: ['Expertise', 'Jack of All Trades'], 3: ['Bard Subclass'], 5: ['Font of Inspiration'], 6: [SUB],
    7: ['Countercharm'], 9: ['Expertise'], 10: ['Magical Secrets'], 14: [SUB], 18: ['Superior Inspiration'], 20: ['Words of Creation'],
  },
  Cleric: {
    1: ['Spellcasting', 'Divine Order'], 2: ['Channel Divinity'], 3: ['Cleric Subclass'], 5: ['Sear Undead'], 6: [SUB], 7: ['Blessed Strikes'],
    10: ['Divine Intervention'], 14: ['Improved Blessed Strikes'], 17: [SUB], 20: ['Greater Divine Intervention'],
  },
  Druid: {
    1: ['Spellcasting', 'Druidic', 'Primal Order'], 2: ['Wild Shape', 'Wild Companion'], 3: ['Druid Subclass'], 5: ['Wild Resurgence'], 6: [SUB],
    7: ['Elemental Fury'], 10: [SUB], 14: [SUB], 15: ['Improved Elemental Fury'], 18: ['Beast Spells'], 20: ['Archdruid'],
  },
  Fighter: {
    1: ['Fighting Style', 'Second Wind', 'Weapon Mastery'], 2: ['Action Surge', 'Tactical Mind'], 3: ['Fighter Subclass'], 5: ['Extra Attack', 'Tactical Shift'],
    7: [SUB], 9: ['Indomitable', 'Tactical Master'], 10: [SUB], 11: ['Two Extra Attacks'], 13: ['Indomitable (two uses)', 'Studied Attacks'], 15: [SUB],
    17: ['Action Surge (two uses)', 'Indomitable (three uses)'], 18: [SUB], 20: ['Three Extra Attacks'],
  },
  Monk: {
    1: ['Martial Arts', 'Unarmored Defense'], 2: ["Monk's Focus", 'Unarmored Movement', 'Uncanny Metabolism'], 3: ['Monk Subclass', 'Deflect Attacks'],
    4: ['Slow Fall'], 5: ['Extra Attack', 'Stunning Strike'], 6: ['Empowered Strikes', SUB], 7: ['Evasion'], 9: ['Acrobatic Movement'],
    10: ['Heightened Focus', 'Self-Restoration'], 11: [SUB], 13: ['Deflect Energy'], 14: ['Disciplined Survivor'], 15: ['Perfect Focus'], 17: [SUB],
    18: ['Superior Defense'], 20: ['Body and Mind'],
  },
  Paladin: {
    1: ['Lay On Hands', 'Spellcasting', 'Weapon Mastery'], 2: ['Fighting Style', "Paladin's Smite"], 3: ['Channel Divinity', 'Paladin Subclass'],
    5: ['Extra Attack', 'Faithful Steed'], 6: ['Aura of Protection'], 7: [SUB], 9: ['Abjure Foes'], 10: ['Aura of Courage'], 11: ['Radiant Strikes'],
    14: ['Restoring Touch'], 15: [SUB], 18: ['Aura Expansion'], 20: [SUB],
  },
  Ranger: {
    1: ['Spellcasting', 'Favored Enemy', 'Weapon Mastery'], 2: ['Deft Explorer', 'Fighting Style'], 3: ['Ranger Subclass'], 5: ['Extra Attack'], 6: ['Roving'],
    7: [SUB], 9: ['Expertise'], 10: ['Tireless'], 11: [SUB], 13: ['Relentless Hunter'], 14: ["Nature's Veil"], 15: [SUB], 17: ['Precise Hunter'],
    18: ['Feral Senses'], 20: ['Foe Slayer'],
  },
  Rogue: {
    1: ['Expertise', 'Sneak Attack', "Thieves' Cant", 'Weapon Mastery'], 2: ['Cunning Action'], 3: ['Rogue Subclass', 'Steady Aim'],
    5: ['Cunning Strike', 'Uncanny Dodge'], 6: ['Expertise'], 7: ['Evasion', 'Reliable Talent'], 9: [SUB], 11: ['Improved Cunning Strike'], 13: [SUB],
    14: ['Devious Strikes'], 15: ['Slippery Mind'], 17: [SUB], 18: ['Elusive'], 20: ['Stroke of Luck'],
  },
  Sorcerer: {
    1: ['Spellcasting', 'Innate Sorcery'], 2: ['Font of Magic', 'Metamagic'], 3: ['Sorcerer Subclass'], 5: ['Sorcerous Restoration'], 6: [SUB],
    7: ['Sorcery Incarnate'], 10: ['Metamagic'], 14: [SUB], 17: ['Metamagic'], 18: [SUB], 20: ['Arcane Apotheosis'],
  },
  Warlock: {
    1: ['Eldritch Invocations', 'Pact Magic'], 2: ['Magical Cunning', 'Eldritch Invocations'], 3: ['Warlock Subclass'], 5: ['Eldritch Invocations'], 6: [SUB],
    7: ['Eldritch Invocations'], 9: ['Contact Patron', 'Eldritch Invocations'], 10: [SUB], 11: ['Mystic Arcanum (level 6 spell)'], 12: ['Eldritch Invocations'],
    13: ['Mystic Arcanum (level 7 spell)'], 14: [SUB], 15: ['Mystic Arcanum (level 8 spell)', 'Eldritch Invocations'], 17: ['Mystic Arcanum (level 9 spell)'],
    18: ['Eldritch Invocations'], 20: ['Eldritch Master'],
  },
  Wizard: {
    1: ['Spellcasting', 'Ritual Adept', 'Arcane Recovery'], 2: ['Scholar'], 3: ['Wizard Subclass'], 5: ['Memorize Spell'], 6: [SUB], 10: [SUB], 14: [SUB],
    18: ['Spell Mastery'], 20: ['Signature Spells'],
  },
};

/** One-line, plain explanations of features (by name). */
export const FEATURE_PLAIN: Record<string, string> = {
  [SUB]: 'A new power from your subclass. Look it up under your subclass and add it to your features.',
  Rage: 'As a bonus action, rage: extra damage with Strength attacks and you take half damage from weapons.',
  'Unarmored Defense': 'Without armour your AC is 10 + Dexterity + another ability (Constitution for barbarians, Wisdom for monks).',
  'Weapon Mastery': 'Pick weapons whose special tricks you can use, like knocking enemies down or slowing them.',
  'Danger Sense': 'Advantage on Dexterity saving throws, so traps and fireballs hurt less.',
  'Reckless Attack': 'Attack with advantage, but enemies get advantage against you until your next turn.',
  'Barbarian Subclass': 'Choose your Primal Path.',
  'Primal Knowledge': 'Gain another skill, and use Strength for some skills while raging.',
  'Extra Attack': 'Attack twice when you take the Attack action.',
  'Fast Movement': 'Your speed goes up by 10 feet when not in heavy armour.',
  'Feral Instinct': 'Advantage on Initiative rolls.',
  'Instinctive Pounce': 'Move up to half your speed when you start a rage.',
  'Brutal Strike': 'Skip Reckless Attack’s advantage to add extra damage and a nasty effect.',
  'Improved Brutal Strike': 'Your Brutal Strike gets stronger and has more effects.',
  'Relentless Rage': 'When you drop to 0 HP while raging, a Constitution save can keep you standing.',
  'Persistent Rage': 'Your rage lasts longer and Initiative refreshes your rages once per long rest.',
  'Indomitable Might': 'Strength checks and saves can use your Strength score instead of a bad roll.',
  'Primal Champion': 'Strength and Constitution go up by 4 (max 25).',
  'Bardic Inspiration': 'Give a friend a die they can add to a roll that fails.',
  Spellcasting: 'You can cast spells. Your spell slots and prepared spells grow as you level.',
  Expertise: 'Pick skills you are trained in: your bonus for them doubles.',
  'Jack of All Trades': 'Add half your proficiency bonus to ability checks you are not trained in.',
  'Bard Subclass': 'Choose your Bard College.',
  'Font of Inspiration': 'Bardic Inspiration comes back after a short rest too.',
  Countercharm: 'Use your reaction to let a friend reroll a failed save against being charmed or frightened.',
  'Magical Secrets': 'You can prepare spells from the cleric, druid and wizard lists as well.',
  'Superior Inspiration': 'When you roll Initiative you regain Bardic Inspiration uses.',
  'Words of Creation': 'Power Word Heal and Power Word Kill are always prepared, and can hit two targets.',
  'Divine Order': 'Choose Protector (heavier armour and martial weapons) or Thaumaturge (an extra cantrip and better lore).',
  'Channel Divinity': 'Special divine powers you can use a few times between rests.',
  'Cleric Subclass': 'Choose your Divine Domain.',
  'Sear Undead': 'Turning undead now also burns them with radiant damage.',
  'Blessed Strikes': 'Add extra damage to weapon attacks or cantrips.',
  'Divine Intervention': 'Once per long rest, cast any cleric spell of level 5 or lower without a slot.',
  'Improved Blessed Strikes': 'Your Blessed Strikes get stronger.',
  'Greater Divine Intervention': 'Divine Intervention can now cast Wish.',
  Druidic: 'You know the secret druid language and always have Speak with Animals ready.',
  'Primal Order': 'Choose Magician (an extra cantrip, better nature lore) or Warden (armour and martial weapons).',
  'Wild Shape': 'Turn into an animal you have seen, a few times between rests.',
  'Wild Companion': 'Spend a Wild Shape or spell slot to summon a spirit animal familiar.',
  'Druid Subclass': 'Choose your Druid Circle.',
  'Wild Resurgence': 'Trade spell slots and Wild Shape uses for each other.',
  'Elemental Fury': 'Add extra elemental damage to cantrips or a nature strike.',
  'Improved Elemental Fury': 'Your Elemental Fury gets stronger and reaches further.',
  'Beast Spells': 'Cast spells while in Wild Shape.',
  Archdruid: 'Regain Wild Shape on Initiative, turn slots into Wild Shapes, and age slowly.',
  'Fighting Style': 'Pick a fighting style feat, like Archery or Defense.',
  'Second Wind': 'As a bonus action, heal yourself a little. A few uses per rest.',
  'Action Surge': 'Once per rest, take a whole extra action on your turn.',
  'Tactical Mind': 'Spend a Second Wind to add a d10 to a failed ability check.',
  'Fighter Subclass': 'Choose your Martial Archetype.',
  'Tactical Shift': 'When you use Second Wind, move half your speed without provoking attacks.',
  Indomitable: 'Reroll a failed saving throw, adding your Fighter level.',
  'Tactical Master': 'Swap a weapon’s mastery trick for Push, Sap or Slow when you hit.',
  'Two Extra Attacks': 'Attack three times when you take the Attack action.',
  'Indomitable (two uses)': 'You can use Indomitable twice between long rests.',
  'Studied Attacks': 'If you miss a creature, you have advantage on your next attack against it.',
  'Action Surge (two uses)': 'Use Action Surge twice between rests (once per turn).',
  'Indomitable (three uses)': 'You can use Indomitable three times between long rests.',
  'Three Extra Attacks': 'Attack four times when you take the Attack action.',
  'Martial Arts': 'Hit with fists and monk weapons using Dexterity, plus a bonus unarmed strike.',
  "Monk's Focus": 'Focus Points for Flurry of Blows, Patient Defense and Step of the Wind.',
  'Unarmored Movement': 'You move faster when not wearing armour.',
  'Uncanny Metabolism': 'When you roll Initiative, regain your Focus Points and heal a little, once per long rest.',
  'Monk Subclass': 'Choose your Monastic Tradition.',
  'Deflect Attacks': 'Use your reaction to reduce damage from an attack, and maybe throw it back.',
  'Slow Fall': 'Use your reaction to take much less falling damage.',
  'Stunning Strike': 'Spend a Focus Point when you hit to try to stun the target.',
  'Empowered Strikes': 'Your unarmed strikes can deal force damage.',
  Evasion: 'Dexterity saves for half damage deal no damage on a success and half on a failure.',
  'Acrobatic Movement': 'Run along walls and across water on your turn.',
  'Heightened Focus': 'Flurry of Blows, Patient Defense and Step of the Wind all get better.',
  'Self-Restoration': 'Shake off being charmed, frightened or poisoned at the end of your turn.',
  'Deflect Energy': 'Deflect Attacks now works on any damage type.',
  'Disciplined Survivor': 'Proficiency in all saving throws, and reroll a failed save with a Focus Point.',
  'Perfect Focus': 'When you roll Initiative with few Focus Points, regain some.',
  'Superior Defense': 'Spend Focus Points to resist all damage except force for a minute.',
  'Body and Mind': 'Dexterity and Wisdom go up by 4 (max 25).',
  'Lay On Hands': 'A pool of healing you can hand out by touch.',
  "Paladin's Smite": 'Divine Smite is always prepared: spend a slot when you hit to deal extra radiant damage.',
  'Paladin Subclass': 'Choose your Sacred Oath.',
  'Faithful Steed': 'Find Steed is always prepared and you can cast it once for free each long rest.',
  'Aura of Protection': 'You and nearby friends add your Charisma to saving throws.',
  'Abjure Foes': 'Use Channel Divinity to frighten several enemies.',
  'Aura of Courage': 'You and nearby friends cannot be frightened.',
  'Radiant Strikes': 'Your weapon attacks deal an extra 1d8 radiant damage.',
  'Restoring Touch': 'Lay On Hands can also remove conditions.',
  'Aura Expansion': 'Your auras reach 30 feet.',
  'Favored Enemy': 'Hunter’s Mark is always prepared and you can cast it free a few times.',
  'Deft Explorer': 'Expertise in one skill and two extra languages.',
  'Ranger Subclass': 'Choose your Ranger Conclave.',
  Roving: 'Faster speed, plus climbing and swimming speeds.',
  Tireless: 'Give yourself temporary hit points and shrug off exhaustion on a short rest.',
  'Relentless Hunter': 'Damage can’t break your concentration on Hunter’s Mark.',
  "Nature's Veil": 'As a bonus action, turn invisible until the end of your next turn.',
  'Precise Hunter': 'Advantage on attacks against the target of your Hunter’s Mark.',
  'Feral Senses': 'Blindsight: you sense nearby creatures even if you can’t see them.',
  'Foe Slayer': 'Your Hunter’s Mark damage becomes a d10.',
  'Sneak Attack': 'Once a turn, deal extra damage when you have advantage or a friend is next to your target.',
  "Thieves' Cant": 'You know the secret language of thieves.',
  'Cunning Action': 'Dash, Disengage or Hide as a bonus action.',
  'Rogue Subclass': 'Choose your Roguish Archetype.',
  'Steady Aim': 'Don’t move this turn to get advantage on your attack.',
  'Cunning Strike': 'Swap some Sneak Attack dice for effects like poison or tripping.',
  'Uncanny Dodge': 'Use your reaction to halve the damage of an attack that hits you.',
  'Reliable Talent': 'On skill checks you are trained in, treat any roll below 10 as a 10.',
  'Improved Cunning Strike': 'Use two Cunning Strike effects at once.',
  'Devious Strikes': 'New Cunning Strike options: daze, knock out or obscure.',
  'Slippery Mind': 'Proficiency in Wisdom and Charisma saving throws.',
  Elusive: 'Attacks against you can’t have advantage.',
  'Stroke of Luck': 'Once per rest, turn a failed d20 roll into a 20.',
  'Innate Sorcery': 'As a bonus action, boost your spells for a minute a few times a day.',
  'Font of Magic': 'Sorcery Points you can turn into spell slots and back.',
  Metamagic: 'Pick Metamagic options that let you twist your spells.',
  'Sorcerer Subclass': 'Choose your Sorcerous Origin.',
  'Sorcerous Restoration': 'Regain some Sorcery Points on a short rest.',
  'Sorcery Incarnate': 'Use Innate Sorcery with Sorcery Points, and use two Metamagics on one spell.',
  'Arcane Apotheosis': 'While Innate Sorcery is active, one Metamagic per turn is free.',
  'Eldritch Invocations': 'Pick another Eldritch Invocation (a special power, like Agonizing Blast).',
  'Pact Magic': 'Spell slots that come back on a short rest. All your slots are the same level.',
  'Magical Cunning': 'Once per long rest, regain half your Pact Magic slots in one minute.',
  'Warlock Subclass': 'Choose your Otherworldly Patron.',
  'Contact Patron': 'Contact Other Plane is always prepared and you can cast it free once a long rest.',
  'Mystic Arcanum (level 6 spell)': 'Pick one level 6 warlock spell to cast once per long rest.',
  'Mystic Arcanum (level 7 spell)': 'Pick one level 7 warlock spell to cast once per long rest.',
  'Mystic Arcanum (level 8 spell)': 'Pick one level 8 warlock spell to cast once per long rest.',
  'Mystic Arcanum (level 9 spell)': 'Pick one level 9 warlock spell to cast once per long rest.',
  'Eldritch Master': 'Magical Cunning gives back all your Pact Magic slots.',
  'Ritual Adept': 'Cast any ritual spell in your spellbook without preparing it.',
  'Arcane Recovery': 'Once a day on a short rest, recover some spell slots.',
  Scholar: 'Expertise in one of Arcana, History, Investigation, Medicine, Nature or Religion.',
  'Wizard Subclass': 'Choose your Arcane Tradition.',
  'Memorize Spell': 'On a short rest, swap one prepared spell for another in your spellbook.',
  'Spell Mastery': 'Pick a level 1 and a level 2 spell you can cast at will.',
  'Signature Spells': 'Pick two level 3 spells you can each cast once per rest without a slot.',
};

export const featurePlain = (name: string) => FEATURE_PLAIN[name] ?? '';

/** Advice for the choices a level asks you to make. */
export function levelChoices(className: string, primary: string, level: number): string[] {
  const out: string[] = [];
  if (level === 3) out.push('Choose your subclass. It shapes the rest of your character, so read the options and pick the one that sounds most fun.');
  if (asiLevels(className).includes(level)) {
    out.push(`Ability Score Improvement: add +2 to one ability (or +1 to two), or take a feat instead. New players: raise ${primary} until it reaches 20. That makes nearly everything you do better.`);
  }
  if (level === 19) out.push('Epic Boon: choose an Epic Boon feat (or +2 to an ability). A big, legendary power.');
  if (className === 'Warlock' && CLASS_FEATURES.Warlock[level]?.includes('Eldritch Invocations')) out.push('Pick one more Eldritch Invocation.');
  if (['Sorcerer'].includes(className) && [2, 10, 17].includes(level)) out.push('Pick new Metamagic options (two at level 2, two more at 10 and 17).');
  if (['Bard', 'Rogue', 'Ranger', 'Wizard'].includes(className) && CLASS_FEATURES[className]?.[level]?.some((f) => f === 'Expertise' || f === 'Scholar' || f === 'Deft Explorer')) {
    out.push('Pick skills for Expertise: choose the ones you use most.');
  }
  return out;
}
