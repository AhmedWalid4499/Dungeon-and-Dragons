import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, startServer } from './helpers';

let srv: Awaited<ReturnType<typeof startServer>>;
const dm = () => new Client(srv.base);
let DM: Client, PLAYER: Client, OUTSIDER: Client;
let dmUser: { id: string }, playerUser: { id: string };
let campaignId = '';

before(async () => {
  srv = await startServer();
  DM = dm(); PLAYER = dm(); OUTSIDER = dm();
  dmUser = await DM.register('Dungeonmaster');
  playerUser = await PLAYER.register('Player');
  await OUTSIDER.register('Outsider');
});
after(async () => srv?.stop());

describe('accounts', () => {
  test('signed-out requests are refused', async () => {
    const r = await new Client(srv.base).get('/campaigns');
    assert.equal(r.status, 401);
  });
  test('wrong password is refused', async () => {
    const c = new Client(srv.base);
    const u = await c.register('Pw');
    const r = await new Client(srv.base).post('/auth/login', { username: u.username, password: 'nope nope nope' });
    assert.equal(r.status, 401);
  });
});

describe('campaigns', () => {
  test('DM creates a campaign and a player joins with the code', async () => {
    const c = await DM.post('/campaigns', { name: 'Test of Tides' });
    assert.equal(c.status, 200);
    campaignId = c.data.id;
    const j = await PLAYER.post('/campaigns/join', { code: c.data.code });
    assert.equal(j.status, 200, JSON.stringify(j.data));
    const view = await PLAYER.get(`/campaigns/${campaignId}`);
    assert.equal(view.data.role, 'player');
  });
  test('outsiders cannot read the campaign', async () => {
    const r = await OUTSIDER.get(`/campaigns/${campaignId}`);
    assert.ok([403, 404].includes(r.status));
  });
  test('players cannot use DM-only actions', async () => {
    const r = await PLAYER.patch(`/campaigns/${campaignId}`, { name: 'Hijacked' });
    assert.equal(r.status, 403);
  });
});

describe('records & secrets', () => {
  test('DM-only fields and hidden records never reach players', async () => {
    await DM.post(`/campaigns/${campaignId}/records`, { kind: 'npc', data: { name: 'Odessa', known: 'Harbourmaster', secrets: 'Smuggler queen' } });
    await DM.post(`/campaigns/${campaignId}/records`, { kind: 'npc', data: { name: 'Hidden Bob', revealed: false } });
    await DM.post(`/campaigns/${campaignId}/records`, { kind: 'thread', data: { thread: 'The black pearl' } });
    const r = await PLAYER.get(`/campaigns/${campaignId}/records`);
    const npcs = r.data.filter((x: any) => x.kind === 'npc');
    assert.deepEqual(npcs.map((n: any) => n.data.name), ['Odessa']);
    assert.equal(npcs[0].data.secrets, undefined);
    assert.ok(!r.data.some((x: any) => x.kind === 'thread'));
  });

  test('rumour truth stays secret until the DM stamps it', async () => {
    const p = await PLAYER.post(`/campaigns/${campaignId}/records`, { kind: 'rumor', data: { text: 'The mayor is a lizard', truth: 'true' } });
    assert.equal(p.status, 200);
    assert.equal(p.data.data.truth, undefined, 'players cannot set the truth');
    await DM.patch(`/campaigns/${campaignId}/records/${p.data.id}`, { data: { truth: 'false' } });
    let seen = (await PLAYER.get(`/campaigns/${campaignId}/records`)).data.find((x: any) => x.id === p.data.id);
    assert.equal(seen.data.truth, undefined);
    await DM.patch(`/campaigns/${campaignId}/records/${p.data.id}`, { data: { truthRevealed: true } });
    seen = (await PLAYER.get(`/campaigns/${campaignId}/records`)).data.find((x: any) => x.id === p.data.id);
    assert.equal(seen.data.truth, 'false');
  });
});

describe('table chat', () => {
  test('whispers are only visible to sender and recipient', async () => {
    const third = new Client(srv.base);
    await third.register('Third');
    const code = (await DM.get(`/campaigns/${campaignId}`)).data.code;
    await third.post('/campaigns/join', { code });
    const w = await DM.post(`/campaigns/${campaignId}/chat`, { text: 'psst, the door is trapped', to: playerUser.id });
    assert.equal(w.status, 200, JSON.stringify(w.data));
    const has = async (c: Client) => (await c.get(`/campaigns/${campaignId}/feed`)).data.some((f: any) => f.data?.text === 'psst, the door is trapped');
    assert.equal(await has(PLAYER), true);
    assert.equal(await has(DM), true);
    assert.equal(await has(third), false);
  });
  test('players can only whisper to the DM', async () => {
    const r = await PLAYER.post(`/campaigns/${campaignId}/chat`, { text: 'hi', to: 'someone-else' });
    assert.ok(r.status >= 400);
  });
  test('dice rolls are server-side and within range', async () => {
    const r = await PLAYER.post(`/campaigns/${campaignId}/roll`, { expr: '2d6+3' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const total = r.data.roll?.total ?? r.data.data?.roll?.total;
    assert.ok(total >= 5 && total <= 15, `total ${total}`);
  });
  test('every dice roll is visible to the whole table, even when asked to hide it', async () => {
    for (const [who, roller] of [['DM', DM], ['player', PLAYER]] as const) {
      const r = await roller.post(`/campaigns/${campaignId}/roll`, { expr: '1d20', label: `open ${who} roll`, private: true });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.equal(r.data.visibility, 'all');
      for (const viewer of [DM, PLAYER]) {
        const feed = (await viewer.get(`/campaigns/${campaignId}/feed`)).data;
        assert.ok(feed.some((f: any) => f.id === r.data.id), `${who} roll should be visible to everyone`);
      }
    }
  });
});

describe('handouts', () => {
  test('a handout is hidden until shared', async () => {
    const hd = await DM.post(`/campaigns/${campaignId}/handouts`, { title: 'Secret letter', body: 'Meet at midnight', sharedWith: [] });
    assert.equal(hd.status, 200);
    assert.equal((await PLAYER.get(`/campaigns/${campaignId}/handouts`)).data.length, 0);
    await DM.patch(`/campaigns/${campaignId}/handouts/${hd.data.id}`, { sharedWith: [playerUser.id] });
    const mine = (await PLAYER.get(`/campaigns/${campaignId}/handouts`)).data;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].body, 'Meet at midnight');
  });
});

describe('schedule', () => {
  test('DM proposes dates, players RSVP, DM confirms', async () => {
    const t = Date.now() + 7 * 86_400_000;
    const p = await DM.post(`/campaigns/${campaignId}/schedule`, { startsAt: [t, t + 86_400_000], durationMin: 180, note: 'Bring snacks' });
    assert.equal(p.status, 200, JSON.stringify(p.data));
    const list = (await PLAYER.get(`/campaigns/${campaignId}/schedule`)).data;
    assert.equal(list.length, 2);
    const r = await PLAYER.put(`/campaigns/${campaignId}/schedule/${list[0].id}/rsvp`, { answer: 'yes' });
    assert.equal(r.status, 200);
    const c = await DM.patch(`/campaigns/${campaignId}/schedule/${list[0].id}`, { status: 'confirmed' });
    assert.equal(c.status, 200, JSON.stringify(c.data));
    const after = (await PLAYER.get(`/campaigns/${campaignId}/schedule`)).data;
    assert.equal(after.filter((o: any) => o.status === 'confirmed').length, 1);
    const ics = await PLAYER.get(`/campaigns/${campaignId}/schedule/${list[0].id}/ics`);
    assert.match(String(ics.data), /BEGIN:VCALENDAR[\s\S]*BEGIN:VEVENT/);
  });
});

describe('characters & combat', () => {
  test('a player brings a character and the DM runs combat', async () => {
    const ch = await PLAYER.post('/characters', { data: { name: 'Mira', className: 'Bard', species: 'Elf', level: 3 }, campaignId });
    assert.equal(ch.status, 200, JSON.stringify(ch.data));
    const combat = await DM.put(`/campaigns/${campaignId}/combat`, {
      active: true, round: 1, currentId: null,
      combatants: [{ id: 'g1', name: 'Goblin', side: 'enemy', init: 12, hp: 7, maxHp: 7, ac: 15, monsterId: 'goblin-warrior' }],
    });
    assert.equal(combat.status, 200, JSON.stringify(combat.data));
    const seen = await PLAYER.get(`/campaigns/${campaignId}/combat`);
    assert.equal(seen.data.combatants.length, 1);
    const hack = await PLAYER.put(`/campaigns/${campaignId}/combat`, { active: false, combatants: [] });
    assert.equal(hack.status, 403);
  });
  test('other users cannot edit my character', async () => {
    const mine = (await PLAYER.get('/characters')).data[0];
    const r = await OUTSIDER.patch(`/characters/${mine.id}`, { data: { name: 'Stolen' } });
    assert.ok([403, 404].includes(r.status));
  });
});

describe('backup', () => {
  test('a campaign backup restores as a new campaign', async () => {
    const b = await DM.get(`/campaigns/${campaignId}/backup`);
    assert.equal(b.status, 200);
    assert.equal(b.data.format, 'dhd-campaign-backup');
    assert.ok(b.data.records.length >= 3);
    const r = await DM.req('POST', '/campaign-import', undefined, { data: JSON.stringify(b.data), type: 'application/octet-stream' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.notEqual(r.data.id, campaignId);
    const recs = (await DM.get(`/campaigns/${r.data.id}/records`)).data;
    assert.ok(recs.some((x: any) => x.data.name === 'Odessa'));
  });
  test('players cannot download backups', async () => {
    const r = await PLAYER.get(`/campaigns/${campaignId}/backup`);
    assert.equal(r.status, 403);
  });
  test('garbage files are rejected', async () => {
    const r = await DM.req('POST', '/campaign-import', undefined, { data: '{"hello":1}', type: 'application/octet-stream' });
    assert.equal(r.status, 400);
  });
});

describe('extras', () => {
  test('AI helpers explain how to switch on when no key is set', async () => {
    assert.equal((await DM.get('/ai/status')).data.enabled, false);
    const r = await DM.post(`/campaigns/${campaignId}/ai/npc`, {});
    assert.equal(r.status, 503);
    assert.match(r.data.error, /ANTHROPIC_API_KEY/);
  });
  test('client errors are recorded for admins only', async () => {
    const r = await PLAYER.post('/client-errors', { message: 'TypeError: x is undefined', stack: 'at Foo (app.js:1:2)', path: '/c/1' });
    assert.equal(r.status, 200);
    const asPlayer = await PLAYER.get('/admin/errors');
    assert.equal(asPlayer.status, 403);
    // The first account on a fresh server is the site admin.
    const admin = await DM.get('/admin/errors');
    if (admin.status === 200) assert.ok(admin.data.some((e: any) => e.message.includes('x is undefined')));
  });
  test('push key is served for notifications', async () => {
    const r = await PLAYER.get('/push/key');
    assert.equal(r.status, 200);
    assert.ok(typeof (r.data.key ?? r.data.publicKey) === 'string');
  });
});
