import { BookOpen, Coins, Map, ScrollText, Spline, UserRound, type LucideIcon } from 'lucide-react';
import type { CampaignRecord, RecordKind } from '@shared/types';
import type { Tone } from '../components/ui';
import { VOICES } from '@shared/voices';
import { formatDate } from '../lib/format';

export interface FieldDef {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'select' | 'date';
  options?: string[];
  dmOnly?: boolean;
  placeholder?: string;
  wide?: boolean;
}

export interface KindConfig {
  kind: RecordKind;
  path: string;
  title: string;
  playerTitle?: string;
  singular: string;
  icon: LucideIcon;
  description: string;
  playerDescription?: string;
  fields: FieldDef[];
  titleKey: string;
  subtitle: (d: Record<string, any>) => string;
  badges: (d: Record<string, any>) => { label: string; tone?: Tone }[];
  filterKey?: string;
  filterOptions?: string[];
  revealable: boolean;
  dmOnly?: boolean;
  layout: 'grid' | 'timeline' | 'table';
  defaults: (existing: CampaignRecord[]) => Record<string, any>;
  sort?: (a: CampaignRecord, b: CampaignRecord) => number;
  preview?: (d: Record<string, any>) => string;
}

const maxNum = (rs: CampaignRecord[], key: string) => rs.reduce((m, r) => Math.max(m, Number(r.data[key]) || 0), 0);
const QUEST_RANK = ['Active', 'Not started', 'Completed', 'Failed', 'Abandoned'];
const questRank = (s: string) => { const i = QUEST_RANK.indexOf(s); return i < 0 ? 9 : i; };

export const QUEST_STATUS = ['Not started', 'Active', 'Completed', 'Failed', 'Abandoned'];
export const ATTITUDES = ['Friendly', 'Neutral', 'Hostile', 'Unknown'];
export const THREAD_STATUS = ['Open', 'Developing', 'Resolved', 'Dropped'];
export const LOOT_TYPES = ['Gold', 'Weapon', 'Armor', 'Magic item', 'Potion', 'Scroll', 'Gem/Art', 'Gear', 'Other'];
export const LOOT_STATUS = ['Held', 'Sold', 'Spent', 'Lost', 'Given away'];

/** Record kinds shown on the generic list pages. */
export type ListKind = Exclude<RecordKind, 'encounter' | 'rumor'>;

export const CONFIGS: Record<ListKind, KindConfig> = {
  session: {
    kind: 'session', path: 'sessions', title: 'Session log', playerTitle: 'Journal', singular: 'session', icon: ScrollText,
    description: 'One entry per session. The newest one drives "Where we are now" on the dashboard.',
    playerDescription: 'The story so far, as recorded by your DM.',
    layout: 'timeline', revealable: true, titleKey: 'title',
    fields: [
      { key: 'number', label: 'Session #', type: 'number' },
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'title', label: 'Session title', type: 'text', placeholder: 'The Road to Saltmere', wide: true },
      { key: 'location', label: 'Location at end', type: 'text' },
      { key: 'xp', label: 'XP or milestone', type: 'text', placeholder: 'Milestone: level 2' },
      { key: 'summary', label: 'What happened', type: 'textarea', wide: true },
      { key: 'keyEvents', label: 'Key events / decisions', type: 'textarea', wide: true },
      { key: 'npcsMet', label: 'NPCs met', type: 'text' },
      { key: 'loot', label: 'Loot gained', type: 'text' },
      { key: 'cliffhanger', label: 'Cliffhanger / next hook', type: 'textarea', wide: true },
      { key: 'recap', label: 'Recap (read aloud)', type: 'textarea', wide: true },
      { key: 'absent', label: 'Players absent', type: 'text', dmOnly: true },
      { key: 'dmNotes', label: 'DM notes for next time', type: 'textarea', dmOnly: true, wide: true },
    ],
    subtitle: (d) => [d.date && formatDate(d.date), d.location].filter(Boolean).join(' · '),
    badges: (d) => (d.xp ? [{ label: d.xp, tone: 'gold' }] : []),
    defaults: (rs) => ({ number: maxNum(rs, 'number') + 1, date: new Date().toISOString().slice(0, 10), revealed: true }),
    sort: (a, b) => (Number(b.data.number) || 0) - (Number(a.data.number) || 0),
    preview: (d) => d.summary,
  },
  quest: {
    kind: 'quest', path: 'quests', title: 'Quests', singular: 'quest', icon: BookOpen,
    description: 'Main story, side jobs and personal quests. Active quests show on the dashboard.',
    playerDescription: 'Jobs, missions and promises your party has taken on.',
    layout: 'grid', revealable: true, titleKey: 'title', filterKey: 'status', filterOptions: QUEST_STATUS,
    fields: [
      { key: 'title', label: 'Quest', type: 'text', wide: true },
      { key: 'type', label: 'Type', type: 'select', options: ['Main', 'Side', 'Personal', 'Faction'] },
      { key: 'status', label: 'Status', type: 'select', options: QUEST_STATUS },
      { key: 'givenBy', label: 'Given by', type: 'text' },
      { key: 'location', label: 'Location', type: 'text' },
      { key: 'reward', label: 'Reward', type: 'text' },
      { key: 'code', label: 'ID', type: 'text', placeholder: 'Q1' },
      { key: 'started', label: 'Session started', type: 'number' },
      { key: 'completed', label: 'Session completed', type: 'number' },
      { key: 'notes', label: 'Notes (players see this)', type: 'textarea', wide: true },
      { key: 'dmNotes', label: 'DM-only notes', type: 'textarea', dmOnly: true, wide: true },
    ],
    subtitle: (d) => [d.givenBy && `From ${d.givenBy}`, d.location].filter(Boolean).join(' · '),
    badges: (d) => [{ label: d.status || 'Not started' }, ...(d.type ? [{ label: d.type }] : [])],
    defaults: (rs) => ({ code: `Q${rs.length + 1}`, type: 'Side', status: 'Active', revealed: true }),
    sort: (a, b) => questRank(a.data.status) - questRank(b.data.status),
    preview: (d) => d.notes,
  },
  npc: {
    kind: 'npc', path: 'npcs', title: 'NPCs', playerTitle: 'People', singular: 'NPC', icon: UserRound,
    description: 'Every named character the party has met, coloured by attitude. Secrets stay with you.',
    playerDescription: 'Allies, rivals and strangers your party has met.',
    layout: 'grid', revealable: true, titleKey: 'name', filterKey: 'attitude', filterOptions: ATTITUDES,
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'role', label: 'Role / who they are', type: 'text' },
      { key: 'location', label: 'Location', type: 'text' },
      { key: 'attitude', label: 'Attitude', type: 'select', options: ATTITUDES },
      { key: 'status', label: 'Status', type: 'select', options: ['Alive', 'Dead', 'Missing', 'Unknown'] },
      { key: 'firstSeen', label: 'First seen (session)', type: 'number' },
      { key: 'voice', label: 'Voice / mannerism', type: 'text', wide: true },
      { key: 'aiVoice', label: 'AI voice (for “Speak in character”)', type: 'select', options: ['', ...VOICES.map((v) => `${v.label} (${v.group.toLowerCase()})`)], dmOnly: true },
      { key: 'known', label: 'What the party knows', type: 'textarea', wide: true },
      { key: 'secrets', label: 'Secrets', type: 'textarea', dmOnly: true, wide: true },
    ],
    subtitle: (d) => [d.role, d.location].filter(Boolean).join(' · '),
    badges: (d) => [{ label: d.attitude || 'Unknown' }, ...(d.status && d.status !== 'Alive' ? [{ label: d.status }] : [])],
    defaults: () => ({ attitude: 'Neutral', status: 'Alive', revealed: true }),
    preview: (d) => d.known,
  },
  location: {
    kind: 'location', path: 'locations', title: 'Locations', playerTitle: 'Places', singular: 'location', icon: Map,
    description: 'Places visited (green) or only heard about.',
    playerDescription: 'Places you have been, or heard whispers of.',
    layout: 'grid', revealable: true, titleKey: 'name', filterKey: 'visited', filterOptions: ['Yes', 'No'],
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'type', label: 'Type', type: 'select', options: ['City', 'Town', 'Village', 'Dungeon', 'Wilderness', 'Landmark', 'Building', 'Plane', 'Other'] },
      { key: 'region', label: 'Region', type: 'text' },
      { key: 'visited', label: 'Visited?', type: 'select', options: ['Yes', 'No'] },
      { key: 'firstVisited', label: 'First visited (session)', type: 'number' },
      { key: 'keyNpcs', label: 'Key NPCs here', type: 'text' },
      { key: 'happened', label: 'What happened here', type: 'textarea', wide: true },
      { key: 'secrets', label: 'Unexplored / secrets', type: 'textarea', dmOnly: true, wide: true },
    ],
    subtitle: (d) => [d.type, d.region].filter(Boolean).join(' · '),
    badges: (d) => [{ label: d.visited === 'Yes' ? 'Visited' : 'Heard of', tone: d.visited === 'Yes' ? 'ok' : 'idle' }],
    defaults: () => ({ type: 'Town', visited: 'No', revealed: true }),
    preview: (d) => d.happened,
  },
  loot: {
    kind: 'loot', path: 'loot', title: 'Loot & gold', singular: 'item', icon: Coins,
    description: "Treasure and who carries it. Only 'Held' entries count towards totals.",
    playerDescription: "The party's treasure and who is carrying it.",
    layout: 'table', revealable: false, titleKey: 'item', filterKey: 'status', filterOptions: LOOT_STATUS,
    fields: [
      { key: 'item', label: 'Item', type: 'text', wide: true },
      { key: 'type', label: 'Type', type: 'select', options: LOOT_TYPES },
      { key: 'heldBy', label: 'Held by', type: 'text', placeholder: 'Party fund' },
      { key: 'value', label: 'Value (gp)', type: 'number' },
      { key: 'session', label: 'Session', type: 'number' },
      { key: 'attunement', label: 'Attunement?', type: 'select', options: ['No', 'Yes'] },
      { key: 'status', label: 'Status', type: 'select', options: LOOT_STATUS },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
      { key: 'dmNotes', label: 'DM-only notes', type: 'textarea', dmOnly: true, wide: true },
    ],
    subtitle: (d) => [d.type, d.heldBy].filter(Boolean).join(' · '),
    badges: (d) => [{ label: d.status || 'Held' }],
    defaults: () => ({ type: 'Gold', status: 'Held', attunement: 'No', heldBy: 'Party fund' }),
    sort: (a, b) => (Number(b.data.session) || 0) - (Number(a.data.session) || 0),
  },
  thread: {
    kind: 'thread', path: 'threads', title: 'Plot threads', singular: 'thread', icon: Spline, dmOnly: true,
    description: 'Loose ends, foreshadowing and backstory hooks waiting to pay off. Only you can see these.',
    layout: 'grid', revealable: false, titleKey: 'thread', filterKey: 'status', filterOptions: THREAD_STATUS,
    fields: [
      { key: 'thread', label: 'Thread', type: 'text', wide: true },
      { key: 'linkedTo', label: 'Linked to (character / quest)', type: 'text' },
      { key: 'introduced', label: 'Introduced (session)', type: 'number' },
      { key: 'status', label: 'Status', type: 'select', options: THREAD_STATUS },
      { key: 'payoff', label: 'Payoff idea', type: 'textarea', wide: true },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
    ],
    subtitle: (d) => [d.linkedTo, d.introduced && `Since session ${d.introduced}`].filter(Boolean).join(' · '),
    badges: (d) => [{ label: d.status || 'Open' }],
    defaults: () => ({ status: 'Open' }),
    preview: (d) => d.payoff,
  },
};

export const KIND_ORDER: RecordKind[] = ['session', 'quest', 'npc', 'location', 'loot', 'thread'];
