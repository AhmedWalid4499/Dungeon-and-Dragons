import type { Ability, Skill } from './rules';
import type { RollResult } from './dice';

export interface User {
  id: string;
  username: string;
  displayName: string;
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

export type RecordKind = 'session' | 'quest' | 'npc' | 'location' | 'loot' | 'thread';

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
}
export interface Spell {
  id: string;
  name: string;
  level: number; // 0 = cantrip
  prepared?: boolean;
  notes?: string;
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
  type: 'roll' | 'chat' | 'system';
  visibility: 'all' | 'dm';
  data: {
    text?: string;
    label?: string;
    characterName?: string;
    roll?: RollResult;
  };
  createdAt: string;
}
