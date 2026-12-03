import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { PDFDocument } from 'pdf-lib';
import { Client, startServer } from './helpers';

/** A stand-in for OpenAI that answers in whatever shape the server's schema asks for. */
function fakeOpenAi() {
  const seen = { prompts: [] as string[], speech: 0 };
  const http: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      const json = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (req.headers.authorization !== 'Bearer test-key') return json(401, { error: { message: 'bad key' } });
      if (req.url === '/v1/audio/speech') {
        seen.speech++;
        res.writeHead(200, { 'content-type': 'audio/mpeg' });
        return res.end(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(400, 1)]));
      }
      if (req.url !== '/v1/responses') return json(404, { error: { message: 'not here' } });
      const body = JSON.parse(Buffer.concat(chunks).toString());
      if (body.model === 'gpt-6.2-sol') return json(404, { error: { message: 'no such model', code: 'model_not_found' } });
      const input = JSON.stringify(body.input ?? '');
      seen.prompts.push(input);
      const required: string[] = body.text?.format?.schema?.required ?? [];
      let answer: unknown = 'A cosy tale of lemonade, secrets and one very nosy neighbour.';
      if (required.includes('scenes')) {
        const scene = (t: string) => ({ title: t, goal: 'Find the letter writer', setup: 'Dusk on the lane.', beats: 'Bree spots a shadow.', ifStuck: 'A cat knocks over a vase.' });
        answer = {
          title: 'The Poison Pen', premise: 'Someone is writing anonymous letters.',
          scenes: [scene('The porch'), scene('The bake sale'), scene('The attic')],
          encounter: { name: 'Ambush in the hedges', scene: 2, setup: 'Goblins in the topiary.', monsters: [{ name: 'Goblin Warriors', count: 1 }, { name: 'Not A Real Monster', count: 3 }], tactics: 'Hit and run.', twist: 'One goblin wants to surrender.' },
          npcs: [
            { name: 'Orla Finch', role: 'Dressmaker', look: 'Pins in her mouth', personality: 'Nosy', voiceStyle: 'Gossiping neighbour, sweet but sly', voice: 'coral', attitude: 'Friendly', wants: 'Gossip', secret: 'Wrote one letter', scene: 1 },
            { name: 'Mr. Pell', role: 'Postman', look: 'Damp hat', personality: 'Grumpy', voiceStyle: 'Gruff', voice: 'not-a-voice', attitude: 'Weird', wants: 'Quiet', secret: 'Reads the mail', scene: 3 },
          ],
          handout: { title: 'A letter', text: 'I know what you did.', picture: 'A torn letter on lilac paper' },
          loot: '20 gp', tips: 'Keep it moving.',
        };
      } else if (required.includes('answer')) {
        answer = { answer: 'She would sniff and say something cutting.', speaker: 'Mrs. McCluskey', line: 'I saw everything, dear.', voice: '' };
      } else if (required.includes('awards')) {
        answer = {
          title: 'Season One: Lemonade Wars', intro: 'What a season.',
          awards: [{ award: 'Most likely to poison the punch', who: 'Bree', why: 'The lemonade incident.' }, { award: 'Best snoop', who: 'Bree', why: 'Found the letter.' }],
          quotes: [{ who: 'Bree', line: 'It is just lemonade!', context: 'Session 3' }], outro: 'Next season: the bake-off.',
        };
      } else if (required.includes('body')) {
        answer = { title: 'Chapter 4: An Interlude', body: 'Bree adjusted her gloves and smiled at the dressmaker. '.repeat(25) };
      }
      return json(200, { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }] }] });
    });
  });
  return new Promise<{ url: string; seen: typeof seen; close: () => void }>((resolve) =>
    http.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${(http.address() as any).port}/v1`, seen, close: () => http.close() })),
  );
}

async function download(c: Client, base: string, path: string) {
  const r = await fetch(`${base}/api${path}`, { headers: { cookie: c.cookie } });
  return { status: r.status, type: r.headers.get('content-type') ?? '', body: Buffer.from(await r.arrayBuffer()) };
}

describe('prep, ask, scenes, Wrapped and the printed book', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let openai: Awaited<ReturnType<typeof fakeOpenAi>>;
  let DM: Client, BREE: Client, GABBY: Client, STRANGER: Client;
  let bree = '', gabby = '';
  let camp = '';
  let sessionId = '';
  before(async () => {
    openai = await fakeOpenAi();
    srv = await startServer({ OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: openai.url, OPENAI_VOICE_ENGINE: 'speech' });
    DM = new Client(srv.base); BREE = new Client(srv.base); GABBY = new Client(srv.base); STRANGER = new Client(srv.base);
    await DM.register('Dm'); bree = (await BREE.register('Bree')).id; gabby = (await GABBY.register('Gabby')).id; await STRANGER.register('Stranger');
    const c = await DM.post('/campaigns', { name: 'Wisteria Lane' });
    camp = c.data.id;
    await BREE.post('/campaigns/join', { code: c.data.code });
    await GABBY.post('/campaigns/join', { code: c.data.code });
    for (const [cl, name] of [[BREE, 'Bree'], [GABBY, 'Gabby']] as const) {
      const ch = await cl.post('/characters', { data: { name, className: 'Fighter', level: 3 }, campaignId: camp });
      assert.equal(ch.status, 200, JSON.stringify(ch.data));
    }
    const s = await DM.post(`/campaigns/${camp}/records`, { kind: 'session', data: { number: 3, title: 'Lemonade', summary: 'Bree poured lemonade for the whole street and the party found a hidden letter in the pitcher.', cliffhanger: 'Who wrote it?', xp: 300 } });
    sessionId = s.data.id;
    await DM.post(`/campaigns/${camp}/records`, { kind: 'npc', data: { name: 'Mrs. McCluskey', role: 'Neighbour', voice: 'Grumpy and sharp', aiVoice: 'Sage (female)', revealed: true } });
    await DM.post(`/campaigns/${camp}/records`, { kind: 'loot', data: { item: 'Gold coins', value: 120 } });
  });
  after(async () => { await srv?.stop(); openai?.close(); });

  test('prep: the DM gets a plan with a balanced fight from real monsters; players cannot', async () => {
    assert.equal((await BREE.post(`/campaigns/${camp}/prep`, {})).status, 403);
    assert.equal((await STRANGER.post(`/campaigns/${camp}/prep`, {})).status, 404);
    const r = await DM.post(`/campaigns/${camp}/prep`, { wishes: 'A bake sale', difficulty: 'medium', length: 'short' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const p = r.data.plan;
    assert.equal(p.scenes.length, 3);
    assert.equal(r.data.sessionNumber, 4, 'plans the session after the last one');
    assert.deepEqual(p.encounter.monsters.map((m: any) => m.name), ['Goblin Warrior'], 'unknown monsters dropped, plural matched');
    assert.equal(p.encounter.difficulty, 'Medium', 'nudged to the wanted difficulty for two level-3 fighters');
    assert.ok(p.encounter.monsters[0].qty > 1);
    assert.equal(p.npcs[1].voice, 'alloy', 'unknown voices fall back');
    assert.equal(p.npcs[1].attitude, 'Unknown');
    const prompt = openai.seen.prompts.at(-1)!;
    assert.match(prompt, /Who wrote it\?/, 'the cliffhanger is in the prompt');
    assert.match(prompt, /Goblin Warrior \(CR/, 'the monster list is in the prompt');

    const k = await DM.patch(`/campaigns/${camp}/preps/${r.data.id}`, { kept: { 'npc-0': 'rec1', 'BAD KEY': 'x' }, plan: { title: 'Renamed', encounter: { xp: 1 } } });
    assert.equal(k.status, 200);
    assert.deepEqual(k.data.kept, { 'npc-0': 'rec1' });
    assert.equal(k.data.plan.title, 'Renamed');
    assert.equal(k.data.plan.encounter.xp, p.encounter.xp, 'the balanced encounter cannot be overwritten');
    assert.equal((await BREE.get(`/campaigns/${camp}/preps`)).status, 403);
    assert.equal((await DM.get(`/campaigns/${camp}/preps`)).data.length, 1);
    assert.equal((await DM.del(`/campaigns/${camp}/preps/${r.data.id}`)).status, 200);
    assert.equal((await DM.get(`/campaigns/${camp}/preps`)).data.length, 0);
  });

  test('ask: answers the DM with campaign knowledge and an in-character line', async () => {
    assert.equal((await BREE.post(`/campaigns/${camp}/ask`, { question: 'Rules?' })).status, 403);
    assert.equal((await DM.post(`/campaigns/${camp}/ask`, { question: '' })).status, 400);
    const r = await DM.post(`/campaigns/${camp}/ask`, { question: 'What would Mrs. McCluskey say?' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.line, 'I saw everything, dear.');
    assert.equal(r.data.voiceStyle, 'Grumpy and sharp', 'uses the NPC’s saved voice direction');
    assert.match(openai.seen.prompts.at(-1)!, /Mrs\. McCluskey/);
  });

  let sceneId = '';
  test('scenes: private scenes stay private; players speak as their character; the DM voices NPCs', async () => {
    const s = await DM.post(`/campaigns/${camp}/scenes`, { title: 'Dress fitting', setting: 'Madame Orla’s shop', participants: [bree], sessionId });
    assert.equal(s.status, 200, JSON.stringify(s.data));
    sceneId = s.data.id;
    assert.deepEqual(s.data.participants, [bree]);
    assert.equal((await GABBY.get(`/campaigns/${camp}/scenes/${sceneId}`)).status, 404);
    assert.equal((await GABBY.get(`/campaigns/${camp}/scenes`)).data.length, 0);
    assert.equal((await STRANGER.get(`/campaigns/${camp}/scenes`)).status, 404);
    assert.equal((await GABBY.post(`/campaigns/${camp}/scenes/${sceneId}/posts`, { body: 'Hi' })).status, 404);

    const npc = await DM.post(`/campaigns/${camp}/scenes/${sceneId}/posts`, { body: 'Stand still, darling.', speaker: 'Madame Orla', npc: true, voice: 'coral', style: 'French' });
    assert.equal(npc.status, 200, JSON.stringify(npc.data));
    assert.equal(npc.data.npc, true);
    assert.equal(npc.data.hasAudio, true);
    assert.equal(openai.seen.speech, 1);
    const audio = await download(BREE, srv.base, `/campaigns/${camp}/scenes/${sceneId}/posts/${npc.data.id}/audio`);
    assert.equal(audio.status, 200);
    assert.equal(audio.type, 'audio/mpeg');
    assert.equal((await download(GABBY, srv.base, `/campaigns/${camp}/scenes/${sceneId}/posts/${npc.data.id}/audio`)).status, 404);

    const mine = await BREE.post(`/campaigns/${camp}/scenes/${sceneId}/posts`, { body: 'I hold my breath.', speaker: 'Someone Else', npc: true });
    assert.equal(mine.data.npc, false, 'players cannot post as NPCs');
    assert.equal(mine.data.speaker, 'Bree', 'players speak as their own character');

    const list = await BREE.get(`/campaigns/${camp}/scenes`);
    assert.equal(list.data[0].postCount, 2);
    assert.equal(list.data[0].lastPost.speaker, 'Bree');
    assert.equal((await BREE.patch(`/campaigns/${camp}/scenes/${sceneId}`, { status: 'closed' })).status, 403);

    // A player's own scene always includes them; Gabby can't add herself to Bree's.
    const own = await GABBY.post(`/campaigns/${camp}/scenes`, { kind: 'letter', title: 'Letter home', participants: [] });
    assert.deepEqual(own.data.participants, [gabby]);
    assert.equal((await DM.get(`/campaigns/${camp}/scenes/${own.data.id}`)).status, 200, 'the DM sees every scene');
    assert.equal((await BREE.get(`/campaigns/${camp}/scenes/${own.data.id}`)).status, 404);

    assert.equal((await DM.patch(`/campaigns/${camp}/scenes/${sceneId}`, { status: 'closed' })).status, 200);
    assert.equal((await BREE.post(`/campaigns/${camp}/scenes/${sceneId}/posts`, { body: 'Wait!' })).status, 400, 'closed scenes take no more posts from players');
  });

  test('scenes become Storybook chapters, and are woven into the session chapter', async () => {
    assert.equal((await BREE.post(`/campaigns/${camp}/chapters/write`, { sceneId })).status, 403);
    const w = await DM.post(`/campaigns/${camp}/chapters/write`, { sceneId, length: 'short' });
    assert.equal(w.status, 200, JSON.stringify(w.data));
    assert.equal(w.data.sessionId, sessionId, 'placed with the session it followed');
    assert.match(openai.seen.prompts.at(-1)!, /between_sessions_scene/);
    assert.match(openai.seen.prompts.at(-1)!, /Stand still, darling/);
    const s = await DM.post(`/campaigns/${camp}/chapters/write`, { sessionId, length: 'short' });
    assert.equal(s.status, 200, JSON.stringify(s.data));
    assert.match(openai.seen.prompts.at(-1)!, /after_the_session/);
    const chapters = await DM.get(`/campaigns/${camp}/chapters`);
    assert.equal(chapters.data.length, 2);
  });

  test('the printed book: interior and wraparound cover PDFs', async () => {
    await DM.patch(`/campaigns/${camp}`, { details: { storyBlurb: 'A tale of lemonade.', printTrim: '5x8' } });
    const info = await DM.get(`/campaigns/${camp}/storybook-print?drafts=1`);
    assert.equal(info.status, 200, JSON.stringify(info.data));
    assert.equal(info.data.trim, '5x8');
    assert.ok(info.data.pages >= 24 && info.data.pages % 2 === 0, `pages ${info.data.pages}`);
    const pdf = await download(DM, srv.base, `/campaigns/${camp}/storybook-interior.pdf?drafts=1`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
    assert.equal((await PDFDocument.load(pdf.body)).getPageCount(), info.data.pages);
    const cover = await download(DM, srv.base, `/campaigns/${camp}/storybook-cover.pdf?drafts=1`);
    assert.equal(cover.status, 200);
    const coverDoc = await PDFDocument.load(cover.body);
    assert.equal(coverDoc.getPageCount(), 1);
    const trim = coverDoc.getPage(0).getTrimBox();
    assert.ok(Math.abs(trim.width / 72 - info.data.cover.width + 0.25) < 0.01, `trim ${trim.width / 72} vs ${info.data.cover.width}`);
    assert.equal((await download(STRANGER, srv.base, `/campaigns/${camp}/storybook-interior.pdf`)).status, 404);
    const blurb = await DM.post(`/campaigns/${camp}/storybook/blurb`, {});
    assert.equal(blurb.status, 200, JSON.stringify(blurb.data));
    assert.match(blurb.data.blurb, /lemonade/);
  });

  test('Wrapped: real stats plus AI awards, made by the DM and watched by everyone', async () => {
    for (let i = 0; i < 12; i++) await BREE.post(`/campaigns/${camp}/roll`, { expr: '1d20+2', characterName: 'Bree' });
    await GABBY.post(`/campaigns/${camp}/chat`, { text: 'Mrs. McCluskey is watching again', characterName: 'Gabby' });
    assert.equal((await BREE.post(`/campaigns/${camp}/wrapped`, {})).status, 403);
    const w = await DM.post(`/campaigns/${camp}/wrapped`, {});
    assert.equal(w.status, 200, JSON.stringify(w.data));
    assert.equal(w.data.title, 'Season One: Lemonade Wars');
    const kinds = w.data.cards.map((c: any) => c.kind);
    assert.equal(kinds[0], 'intro');
    assert.equal(kinds.at(-1), 'outro');
    const card = (t: string) => w.data.cards.find((c: any) => c.title === t);
    assert.equal(card('Dice rolled').big, '12');
    assert.equal(card('Treasure found').big, '120 gp');
    assert.equal(card('Favourite NPC').who, 'Mrs. McCluskey');
    assert.equal(card('Unluckiest roller').who, 'Bree');
    assert.ok(w.data.cards.some((c: any) => c.kind === 'quote' && c.big === 'It is just lemonade!'));
    const seen = await GABBY.get(`/campaigns/${camp}/wrapped`);
    assert.equal(seen.data.length, 1);
    assert.equal((await STRANGER.get(`/campaigns/${camp}/wrapped`)).status, 404);
    assert.equal((await BREE.del(`/campaigns/${camp}/wrapped/${w.data.id}`)).status, 403);
  });

  test('backups carry scenes; private ones come back for the DM only', async () => {
    const b = await download(DM, srv.base, `/campaigns/${camp}/backup`);
    const file = JSON.parse(b.body.toString());
    assert.equal(file.scenes.length, 2);
    const fitting = file.scenes.find((s: any) => s.title === 'Dress fitting');
    assert.equal(fitting.shared, false);
    assert.equal(fitting.posts.length, 2);
    const imp = await DM.req('POST', '/campaign-import', undefined, { data: b.body, type: 'application/octet-stream' });
    assert.equal(imp.status, 200, JSON.stringify(imp.data));
    assert.equal(imp.data.counts.scenes, 2);
    const scenes = await DM.get(`/campaigns/${imp.data.id}/scenes`);
    assert.equal(scenes.data.length, 2);
    assert.ok(scenes.data.every((s: any) => Array.isArray(s.participants) && s.participants.length === 0));
  });
});
