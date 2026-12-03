import type { Ability, Skill } from './rules';
import type { RollResult } from './dice';

export interface User {
  id: string;
  username: string;
  displayName: string;
  email?: string | null;
  isAdmin?: boolean;
  /** IANA time zone reported by the user's browser, used for emails. */
  tz?: string | null;
}

export type Role = 'dm' | 'player';

export interface CampaignDetails {
  setting?: string;
  adventure?: string;
  startDate?: string;
  nextSession?: string; // ISO datetime-local string
  usualTime?: string;
  description?: string;
  theme?: string; // accent theme key
  /** Storybook: book title, and how the AI should write the chapters. */
  storyTitle?: string;
  storyStyle?: string;
  /** Art gallery image used as the book cover. */
  storyCover?: string;
  /** Back-cover text for the printed book. */
  storyBlurb?: string;
  /** Printed book size and paper. */
  printTrim?: string;
  printPaper?: string;
  /** How AI pictures for this campaign should look. */
  artStyle?: string;
}

export interface MemberDmNotes {
  status?: 'Active' | 'Absent' | 'Retired' | 'Dead';
  hooks?: string;
  goal?: string;
  secret?: string;
  notes?: string;
}

export interface CharacterSummary {
  id: string;
  name: string;
  species: string;
  className: string;
  subclass?: string;
  level: number;
  hp: number;
  maxHp: number;
  tempHp: number;
  ac: number;
  passivePerception: number;
  spellSaveDc?: number;
  color: string;
  icon: string;
  /** Uploaded portrait image id. */
  portrait?: string | null;
  conditions: string[];
}

export interface Member {
  userId: string;
  displayName: string;
  username: string;
  role: Role;
  joinedAt: string;
  character: CharacterSummary | null;
  dmNotes?: MemberDmNotes; // only sent to the DM
}

export interface Campaign {
  id: string;
  name: string;
  code: string;
  dmId: string;
  dmName: string;
  details: CampaignDetails;
  role: Role;
  members: Member[];
  activeMapId: string | null;
  ambience: Ambience | null;
  createdAt: string;
}

export interface CampaignListItem {
  id: string;
  name: string;
  role: Role;
  dmName: string;
  code: string;
  memberCount: number;
  details: CampaignDetails;
  myCharacter: CharacterSummary | null;
  sessionCount: number;
  updatedAt: string;
}

export type RecordKind = 'session' | 'quest' | 'npc' | 'location' | 'loot' | 'thread' | 'encounter' | 'rumor';

export interface CampaignRecord {
  id: string;
  kind: RecordKind;
  data: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface Attack {
  id: string;
  name: string;
  bonus: string; // e.g. "+5"
  damage: string; // e.g. "1d8+3"
  damageType?: string;
  notes?: string;
}
export interface InventoryItem {
  id: string;
  name: string;
  qty: number;
  equipped?: boolean;
  notes?: string;
  /** SRD item this came from (for stats and descriptions). */
  srdId?: string;
}
export interface Spell {
  id: string;
  name: string;
  level: number; // 0 = cantrip
  prepared?: boolean;
  notes?: string;
  /** Id of the matching spell in the built-in SRD spell list. */
  srdId?: string;
}
export interface Feature {
  id: string;
  name: string;
  source?: string;
  text?: string;
  uses?: number;
  used?: number;
}

export interface CharacterData {
  name: string;
  species: string;
  className: string;
  subclass?: string;
  background: string;
  alignment?: string;
  level: number;
  xp?: number;
  abilities: Record<Ability, number>;
  saveProfs: Ability[];
  skillProfs: Skill[];
  expertise: Skill[];
  maxHp: number;
  hp: number;
  tempHp: number;
  ac: number;
  speed: number;
  initiativeBonus?: number; // extra on top of DEX
  hitDiceUsed: number;
  deathSaves: { successes: number; failures: number };
  conditions: string[];
  exhaustion: number;
  inspiration: boolean;
  slotsUsed: number[]; // index 0 = 1st level slots
  spells: Spell[];
  attacks: Attack[];
  inventory: InventoryItem[];
  coins: { cp: number; sp: number; ep: number; gp: number; pp: number };
  features: Feature[];
  languages?: string;
  proficiencies?: string; // armor, weapons, tools
  personality?: { traits?: string; ideals?: string; bonds?: string; flaws?: string };
  backstory?: string;
  appearance?: string;
  notes?: string;
  color: string;
  icon: string;
  /** Uploaded portrait image id (shown on the sheet and on map tokens). */
  portrait?: string;
}

export interface Character {
  id: string;
  ownerId: string;
  ownerName?: string;
  campaignId?: string | null;
  campaignName?: string | null;
  data: CharacterData;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
}

export type CombatSide = 'party' | 'enemy' | 'ally';

export interface Combatant {
  id: string;
  name: string;
  side: CombatSide;
  characterId?: string;
  initiative: number | null;
  initBonus: number;
  ac?: number;
  maxHp?: number;
  hp?: number;
  tempHp?: number;
  conditions: string[];
  hidden?: boolean;
  notes?: string;
  /** Player-facing health description for enemies. */
  status?: 'healthy' | 'bloodied' | 'down';
  color?: string;
  icon?: string;
  /** Id of the SRD monster this combatant was created from. */
  monsterId?: string;
  /** Token size in grid squares (1 = Medium or smaller, 2 = Large, ...). */
  size?: number;
  /** Portrait image id (filled in for party members). */
  portrait?: string;
}

export interface CombatState {
  active: boolean;
  round: number;
  currentId: string | null;
  combatants: Combatant[];
  updatedAt?: string;
}

export interface FeedItem {
  id: number;
  campaignId: string;
  userId: string;
  userName: string;
  type: 'roll' | 'chat' | 'system' | 'voice';
  /** 'dm' = private roll or message to the DM; 'whisper' = private chat between two people. */
  visibility: 'all' | 'dm' | 'whisper';
  toUserId?: string | null;
  toName?: string | null;
  data: {
    text?: string;
    label?: string;
    characterName?: string;
    roll?: RollResult;
    /** AI voice line: the clip to play and the voice used. */
    voice?: { clipId: string; voice: string; speaker?: string };
  };
  createdAt: string;
}

/** A spell from the built-in SRD 5.2 spell list. */
export interface SrdSpell {
  id: string;
  name: string;
  level: number;
  school: string;
  classes: string[];
  castingTime: string;
  range: string;
  components: string;
  material?: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  description: string;
  higherLevel?: string;
  attack?: 'melee' | 'ranged';
  damage?: { type?: string; bySlot?: Record<string, string>; byCharLevel?: Record<string, string> };
  homebrew?: HomebrewTag;
}

// ---------- battle maps ----------

export type MapBackground =
  | { kind: 'none' }
  | { kind: 'image'; imageId: string }
  | { kind: 'url'; url: string }
  | { kind: 'generated'; style: GeneratedMapStyle; seed: number };

export type GeneratedMapStyle = 'dungeon' | 'cavern' | 'forest' | 'tavern';

export interface MapToken {
  id: string;
  name: string;
  /** Top-left cell. */
  x: number;
  y: number;
  /** Size in cells (1 = medium, 2 = large, ...). */
  size: number;
  color: string;
  icon?: string;
  characterId?: string;
  combatantId?: string;
  hidden?: boolean;
  /** Enemy / ally / party - used for colour hints and player HP display. */
  side?: CombatSide;
}

export interface BattleMap {
  id: string;
  name: string;
  background: MapBackground;
  cols: number;
  rows: number;
  /** Pixels per grid cell in the source image (for image backgrounds). */
  cellPx: number;
  offsetX: number;
  offsetY: number;
  showGrid: boolean;
  gridOpacity: number;
  /** Feet per square, for the ruler. */
  feetPerCell: number;
  tokens: MapToken[];
  fog: { enabled: boolean; /** base64 bitset, one bit per cell, 1 = revealed */ revealed: string };
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

// ---------- SRD monsters & items ----------

export interface SrdMonsterAction {
  name: string;
  desc: string;
  /** Attack roll bonus. */
  hit?: number;
  dmg?: { dice: string; type: string }[];
  dc?: { ability: string; value: number };
  usage?: string;
}

/** A creature from the SRD 5.2 monster list. */
export interface SrdMonster {
  id: string;
  name: string;
  size: string;
  type: string;
  subtype?: string;
  alignment?: string;
  ac: number;
  acNote?: string;
  hp: number;
  hpRoll?: string;
  speed?: string;
  abilities: Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>;
  cr: string;
  crNum: number;
  xp: number;
  pb: number;
  senses?: string;
  passive: number;
  languages?: string;
  tokenSize: number;
  saves?: Record<string, number>;
  skills?: Record<string, number>;
  resist?: string;
  immune?: string;
  vuln?: string;
  condImmune?: string;
  traits?: SrdMonsterAction[];
  actions?: SrdMonsterAction[];
  bonus?: SrdMonsterAction[];
  reactions?: SrdMonsterAction[];
  legendary?: SrdMonsterAction[];
  homebrew?: HomebrewTag;
}

/** Equipment or a magic item from the SRD 5.2. */
export interface SrdItem {
  id: string;
  name: string;
  cat: 'Weapon' | 'Armor' | 'Tool' | 'Focus' | 'Ammunition' | 'Gear' | 'Magic';
  sub?: string;
  cost?: string;
  weight?: number;
  dmg?: string;
  dmgType?: string;
  versatile?: string;
  props?: string[];
  mastery?: string;
  range?: string;
  ranged?: boolean;
  ac?: number;
  acDex?: number;
  stealthDis?: boolean;
  strMin?: number;
  rarity?: string;
  attune?: boolean;
  meta?: string;
  desc?: string;
  homebrew?: HomebrewTag;
}

// ---------- scheduling ----------

export type RsvpAnswer = 'yes' | 'no' | 'maybe';

export interface ScheduleOption {
  id: string;
  /** Epoch milliseconds. */
  startsAt: number;
  durationMin: number;
  note: string;
  status: 'proposed' | 'confirmed' | 'cancelled';
  rsvps: { userId: string; answer: RsvpAnswer }[];
}

// ---------- handouts ----------

export interface Handout {
  id: string;
  title: string;
  body: string;
  imageId: string | null;
  /** 'all' = the whole party; otherwise the user ids it is shared with (empty = draft). */
  sharedWith: 'all' | string[];
  createdAt: string;
  updatedAt: string;
}

// ---------- homebrew ----------

export const HOMEBREW_KINDS = ['spell', 'item', 'monster', 'species', 'class', 'background', 'feat'] as const;
export type HomebrewKind = (typeof HOMEBREW_KINDS)[number];

/** Something a player or DM wrote themselves. `data` has the same shape as the matching SRD entry. */
export interface HomebrewEntry {
  id: string;
  kind: HomebrewKind;
  ownerId: string;
  ownerName: string;
  /** Visible to everyone who plays in a campaign with the author. Otherwise only the author sees it. */
  shared: boolean;
  data: Record<string, any> & { name: string };
  createdAt: string;
  updatedAt: string;
}

/** Marks a spell, item or monster in a list as homebrew. */
export interface HomebrewTag {
  ownerId: string;
  ownerName: string;
  shared: boolean;
}

export interface HomebrewFeat {
  id: string;
  name: string;
  category?: string;
  prerequisite?: string;
  repeatable?: boolean;
  description: string;
  homebrew?: HomebrewTag;
}

// ---------- AI voices ----------

export interface VoiceOption {
  id: string;
  label: string;
  group: 'Male' | 'Female' | 'Neutral';
  hint: string;
}

// ---------- notebook, storybook, art, sound, recordings ----------

export type JournalKind = 'note' | 'diary';
export interface JournalEntry {
  id: string;
  userId: string;
  userName: string;
  characterName: string | null;
  kind: JournalKind;
  title: string;
  body: string;
  /** Diary entries can be shared with the table. Notes are always private. */
  shared: boolean;
  sessionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Chapter {
  id: string;
  sessionId: string | null;
  position: number;
  title: string;
  body: string;
  /** Players only see published chapters. */
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export const ART_KINDS = ['portrait', 'npc', 'scene', 'item', 'handout'] as const;
export type ArtKind = (typeof ART_KINDS)[number];
export interface ArtPiece {
  id: string;
  imageId: string;
  kind: ArtKind;
  title: string;
  prompt: string;
  userId: string;
  userName: string;
  createdAt: string;
}

export interface Ambience {
  mood: string;
  /** 0..1, the DM's suggested loudness (each device can turn it down). */
  volume: number;
  since: number;
}

export interface RecordingInfo {
  id: string;
  status: 'recording' | 'done';
  userId: string;
  userName: string;
  chunks: number;
  seconds: number;
  words: number;
  sessionId: string | null;
  createdAt: string;
  updatedAt: string;
}

// ---------- session prep ----------

export interface PrepScene { title: string; goal: string; setup: string; beats: string; ifStuck: string }
export interface PrepNpc {
  name: string; role: string; look: string; personality: string; voiceStyle: string; voice: string;
  attitude: string; wants: string; secret: string; scene: number;
}
export interface SessionPrep {
  id: string;
  sessionNumber: number | null;
  wishes: string;
  plan: {
    title: string;
    premise: string;
    scenes: PrepScene[];
    encounter: {
      name: string; scene: number; setup: string; tactics: string; twist: string;
      monsters: { id: string; name: string; cr: string; qty: number; xp: number }[];
      xp: number; difficulty: string;
    };
    npcs: PrepNpc[];
    handout: { title: string; text: string; picture: string };
    loot: string;
    tips: string;
  };
  /** Which parts the DM already kept, e.g. { "npc-0": "<record id>", handout: "<handout id>" }. */
  kept: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

// ---------- between-session scenes ----------

export interface Scene {
  id: string;
  kind: 'scene' | 'letter';
  title: string;
  setting: string;
  /** 'all' or the user ids taking part (the DM always can see every scene). */
  participants: 'all' | string[];
  status: 'open' | 'closed';
  sessionId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  postCount: number;
  lastPost: { speaker: string; body: string; createdAt: string } | null;
}
export interface ScenePost {
  id: string;
  userId: string;
  userName: string;
  speaker: string;
  npc: boolean;
  body: string;
  voice: string | null;
  hasAudio: boolean;
  createdAt: string;
}

// ---------- campaign wrapped ----------

export interface WrappedCard {
  kind: 'intro' | 'stat' | 'award' | 'quote' | 'npc' | 'outro';
  title: string;
  big?: string;
  body?: string;
  who?: string;
  imageId?: string | null;
}
export interface Wrapped {
  id: string;
  title: string;
  cards: WrappedCard[];
  createdAt: string;
}
