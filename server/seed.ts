import { newId, one, run } from './db';
import type { RecordKind } from '../shared/types';

// Original example content so a new DM can see how everything fits together.
const SAMPLE: { kind: RecordKind; data: Record<string, any> }[] = [
  {
    kind: 'session',
    data: {
      number: 1, date: daysAgo(14), title: 'Smoke over Saltmere', location: 'Saltmere docks', revealed: true,
      summary: 'The party arrived in the fishing town of Saltmere just as the lighthouse went dark. They fought off brine-touched raiders on the pier and rescued the harbourmaster.',
      keyEvents: 'Party agreed to help Harbourmaster Odessa; Brann pocketed a strange black pearl.',
      npcsMet: 'Odessa Vane, Pip Marlowe', loot: '35 gp, potion of healing', xp: 'Milestone',
      cliffhanger: 'The lighthouse keeper is missing, and the lamp was put out from the inside.',
      absent: '', dmNotes: 'Prep the lighthouse map. Seed the drowned cult symbol somewhere visible.',
    },
  },
  {
    kind: 'session',
    data: {
      number: 2, date: daysAgo(7), title: 'The Dark Lighthouse', location: 'Gullrock Lighthouse', revealed: true,
      summary: 'The heroes climbed the lighthouse, found the keeper\'s journal and a tunnel leading down into the sea caves. A drowned acolyte ambushed them at the lamp room.',
      keyEvents: 'Journal mentions "the Tide Choir". The party relit the lamp, which angered something below.',
      npcsMet: 'Keeper Aldous (journal only)', loot: 'Silver bell (120 gp), +1 dagger', xp: 'Milestone: level 2',
      cliffhanger: 'From the sea caves below, a hundred voices begin to sing.',
      absent: '', dmNotes: 'Session 3: sea caves. Give the cult a reason to bargain. Bring back Pip.',
    },
  },
  {
    kind: 'quest',
    data: { code: 'Q1', title: 'Silence the Tide Choir', type: 'Main', givenBy: 'Harbourmaster Odessa Vane', location: 'Gullrock sea caves', reward: '200 gp + a ship of your own', status: 'Active', started: 1, completed: '', notes: 'Something beneath Saltmere is calling to the drowned.', dmNotes: 'The Choir leader is the missing keeper.', revealed: true },
  },
  {
    kind: 'quest',
    data: { code: 'Q2', title: 'Find Keeper Aldous', type: 'Side', givenBy: 'Pip Marlowe', location: 'Gullrock Lighthouse', reward: 'Pip owes you a favour', status: 'Active', started: 1, completed: '', notes: 'Pip says the keeper was his only family.', dmNotes: '', revealed: true },
  },
  {
    kind: 'quest',
    data: { code: 'Q3', title: 'Clear the pier of raiders', type: 'Side', givenBy: 'Saltmere town watch', location: 'Saltmere docks', reward: '35 gp', status: 'Completed', started: 1, completed: 1, notes: '', dmNotes: '', revealed: true },
  },
  {
    kind: 'npc',
    data: { name: 'Odessa Vane', role: 'Harbourmaster of Saltmere', location: 'Saltmere', attitude: 'Friendly', firstSeen: 1, status: 'Alive', voice: 'Clipped and practical; taps her pipe when thinking', known: 'Wants the lighthouse working before the trade fleet arrives.', secrets: 'Owes money to a smuggling ring.', revealed: true },
  },
  {
    kind: 'npc',
    data: { name: 'Pip Marlowe', role: 'Lighthouse apprentice, 14', location: 'Saltmere', attitude: 'Friendly', firstSeen: 1, status: 'Alive', voice: 'Talks too fast, always hungry', known: 'Grew up with Keeper Aldous.', secrets: 'Has been hearing the singing in his dreams.', revealed: true },
  },
  {
    kind: 'npc',
    data: { name: 'The Drowned Cantor', role: 'Leader of the Tide Choir', location: 'Gullrock sea caves', attitude: 'Hostile', firstSeen: 2, status: 'Alive', voice: 'Speaks in a wet, echoing whisper', known: 'Only a name in the journal.', secrets: 'Is Keeper Aldous, transformed.', revealed: false },
  },
  {
    kind: 'location',
    data: { name: 'Saltmere', type: 'Town', region: 'The Shattered Coast', visited: 'Yes', firstVisited: 1, keyNpcs: 'Odessa, Pip', happened: 'Fought raiders on the pier; rested at The Gilded Gull inn.', secrets: 'Smugglers use the old fish market cellars.', revealed: true },
  },
  {
    kind: 'location',
    data: { name: 'Gullrock Lighthouse', type: 'Landmark', region: 'The Shattered Coast', visited: 'Yes', firstVisited: 2, keyNpcs: 'Keeper Aldous (missing)', happened: 'Relit the lamp; found the keeper\'s journal.', secrets: 'A hidden stair leads to the sea caves.', revealed: true },
  },
  {
    kind: 'location',
    data: { name: 'Gullrock sea caves', type: 'Dungeon', region: 'The Shattered Coast', visited: 'No', firstVisited: '', keyNpcs: 'The Drowned Cantor', happened: '', secrets: 'Flooded chambers; the Choir\'s shrine is at high tide.', revealed: true },
  },
  { kind: 'loot', data: { session: 1, item: 'Raider purses', type: 'Gold', heldBy: 'Party fund', value: 35, attunement: 'No', status: 'Held', notes: '' } },
  { kind: 'loot', data: { session: 1, item: 'Black pearl', type: 'Gem/Art', heldBy: 'Brann', value: 100, attunement: 'No', status: 'Held', notes: 'Cold to the touch.', dmNotes: 'It lets the Cantor see through it.' } },
  { kind: 'loot', data: { session: 2, item: '+1 Dagger', type: 'Weapon', heldBy: 'Unassigned', value: 0, attunement: 'No', status: 'Held', notes: '' } },
  { kind: 'loot', data: { session: 2, item: 'Silver bell', type: 'Gem/Art', heldBy: 'Party fund', value: 120, attunement: 'No', status: 'Held', notes: '' } },
  {
    kind: 'thread',
    data: { thread: 'Who is buying the black pearls?', linkedTo: 'Q1 / Brann', introduced: 1, status: 'Open', payoff: 'A noble in the capital collects them for a ritual.', notes: '' },
  },
  {
    kind: 'thread',
    data: { thread: "Pip's dreams", linkedTo: 'Pip Marlowe', introduced: 2, status: 'Developing', payoff: 'Pip can hear the Choir; he could be the key to stopping it.', notes: '' },
  },
];

function daysAgo(n: number) {
  const d = new Date(Date.now() - n * 86400_000);
  return d.toISOString().slice(0, 10);
}

export async function seedSampleCampaign(campaignId: string) {
  for (const [i, r] of SAMPLE.entries()) {
    const ts = new Date(Date.now() - (SAMPLE.length - i) * 1000).toISOString();
    await run('INSERT INTO records (id, campaign_id, kind, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      newId(), campaignId, r.kind, JSON.stringify(r.data), ts, ts);
  }
  // A ready-made battle map so the DM can try the map tools straight away.
  await run('INSERT INTO maps (id, campaign_id, name, data) VALUES (?, ?, ?, ?)', newId(), campaignId, 'Gullrock sea caves', JSON.stringify({
    background: { kind: 'generated', style: 'cavern', seed: 7 }, cols: 30, rows: 22, cellPx: 64, offsetX: 0, offsetY: 0,
    showGrid: true, gridOpacity: 0.3, feetPerCell: 5, tokens: [], fog: { enabled: false, revealed: '' },
  }));
  const next = new Date(Date.now() + 5 * 86400_000);
  next.setHours(19, 0, 0, 0);
  const local = new Date(next.getTime() - next.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const cur = await one('SELECT details FROM campaigns WHERE id = ?', campaignId);
  const details = { ...JSON.parse(cur.details || '{}') };
  details.setting ||= 'The Shattered Coast';
  details.adventure ||= 'The Tide Choir';
  details.startDate ||= daysAgo(14);
  details.nextSession ||= local;
  details.usualTime ||= 'Fridays, 7pm';
  await run('UPDATE campaigns SET details = ? WHERE id = ?', JSON.stringify(details), campaignId);
}
