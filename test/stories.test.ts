import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { inflateRawSync } from 'node:zlib';
import { Client, startServer } from './helpers';

/**
 * A stand-in for OpenAI's writing, picture and transcription endpoints. The first
 * model name in each list is "unknown", so the server's try-the-next-model logic runs.
 */
function fakeOpenAi() {
  const seen = { responses: [] as any[], images: [] as any[], transcriptions: [] as string[], models: [] as string[] };
  const http: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      const json = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (req.headers.authorization !== 'Bearer test-key') return json(401, { error: { message: 'bad key' } });
      if (req.url === '/v1/responses') {
        const body = JSON.parse(raw.toString());
        seen.models.push(body.model);
        if (body.model === 'gpt-6.2-sol') return json(404, { error: { message: 'The model `gpt-6.2-sol` does not exist', code: 'model_not_found' } });
        seen.responses.push(body);
        const required: string[] = body.text?.format?.schema?.required ?? [];
        const answer = required.includes('body')
          ? { title: 'Chapter 3: Lemonade and Lies', body: 'Bree poured the lemonade with a steady hand. '.repeat(20) + '\n\n* * *\n\nThe *door* creaked open.' }
          : { title: 'The Lemonade Heist', location: 'Wisteria Lane', summary: 'Bree poured lemonade and the party found the hidden letter.', keyEvents: '- Found the letter', npcsMet: 'Mrs. McCluskey', loot: '50 gp', cliffhanger: 'Who wrote the letter?', xp: '300' };
        return json(200, { status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(answer) }] }] });
      }
      if (req.url === '/v1/images/generations') {
        const body = JSON.parse(raw.toString());
        if (body.model === 'gpt-image-2.5-flare') return json(404, { error: { message: 'model not found' } });
        seen.images.push(body);
        const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
        return json(200, { data: [{ b64_json: jpeg.toString('base64') }] });
      }
      if (req.url === '/v1/audio/transcriptions') {
        const text = raw.toString('latin1');
        seen.transcriptions.push(text);
        return json(200, { text: 'Bree pours the lemonade while Mrs. McCluskey watches from her porch. '.repeat(8) });
      }
      json(404, { error: { message: 'not here' } });
    });
  });
  return new Promise<{ url: string; seen: typeof seen; close: () => void }>((resolve) =>
    http.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${(http.address() as any).port}/v1`, seen, close: () => http.close() })),
  );
}

/** Read the file names (and text of small files) out of a zip, to check EPUB/Word downloads. */
function unzip(buf: Buffer) {
  const files = new Map<string, string>();
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const method = buf.readUInt16LE(i + 8);
    const size = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const extra = buf.readUInt16LE(i + 28);
    const name = buf.toString('utf8', i + 30, i + 30 + nameLen);
    const start = i + 30 + nameLen + extra;
    const data = buf.subarray(start, start + size);
    files.set(name, (method === 8 ? inflateRawSync(data) : data).toString('utf8'));
    i = start + size;
  }
  return files;
}

async function download(c: Client, base: string, path: string) {
  const r = await fetch(`${base}/api${path}`, { headers: { cookie: c.cookie } });
  return { status: r.status, type: r.headers.get('content-type') ?? '', body: Buffer.from(await r.arrayBuffer()) };
}

describe('story features with OpenAI', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let openai: Awaited<ReturnType<typeof fakeOpenAi>>;
  let DM: Client, PLAYER: Client, STRANGER: Client;
  let camp = '';
  let sessionId = '';
  before(async () => {
    openai = await fakeOpenAi();
    srv = await startServer({ OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: openai.url });
    DM = new Client(srv.base); PLAYER = new Client(srv.base); STRANGER = new Client(srv.base);
    await DM.register('Dm'); await PLAYER.register('Player'); await STRANGER.register('Stranger');
    const c = await DM.post('/campaigns', { name: 'Wisteria Lane' });
    camp = c.data.id;
    await PLAYER.post('/campaigns/join', { code: c.data.code });
    const s = await DM.post(`/campaigns/${camp}/records`, { kind: 'session', data: { number: 3, title: 'Lemonade', summary: 'Bree poured lemonade for the whole street and the party found a hidden letter in the pitcher.', revealed: true } });
    assert.equal(s.status, 200, JSON.stringify(s.data));
    sessionId = s.data.id;
  });
  after(async () => { await srv?.stop(); openai?.close(); });

  test('AI helpers say they work with just an OpenAI key', async () => {
    const r = await DM.get('/ai/status');
    assert.deepEqual(r.data, { enabled: true, writer: 'openai', openai: true });
  });

  test('a private note stays private; a shared diary entry reaches the table', async () => {
    const note = await PLAYER.post(`/campaigns/${camp}/journal`, { kind: 'note', title: 'Secret', body: 'I stole the pie.', shared: true });
    assert.equal(note.status, 200, JSON.stringify(note.data));
    assert.equal(note.data.shared, false, 'notes can never be shared');
    const diary = await PLAYER.post(`/campaigns/${camp}/journal`, { kind: 'diary', title: 'Dear diary', body: 'Today the lemonade tasted of secrets.', shared: true, sessionId });
    assert.equal(diary.data.shared, true);
    const dm = await DM.get(`/campaigns/${camp}/journal`);
    assert.equal(dm.data.mine.length, 0);
    assert.deepEqual(dm.data.shared.map((e: any) => e.body), ['Today the lemonade tasted of secrets.']);
    assert.equal((await DM.put(`/campaigns/${camp}/journal/${note.data.id}`, { body: 'hacked' })).status, 404);
    assert.equal((await DM.del(`/campaigns/${camp}/journal/${note.data.id}`)).status, 404);
    assert.equal((await STRANGER.get(`/campaigns/${camp}/journal`)).status, 404);
    const mine = await PLAYER.get(`/campaigns/${camp}/journal`);
    assert.equal(mine.data.mine.length, 2);
  });

  test('the AI writes a chapter; players only see it once published; the book downloads', async () => {
    assert.equal((await PLAYER.post(`/campaigns/${camp}/chapters/write`, { sessionId })).status, 403);
    const w = await DM.post(`/campaigns/${camp}/chapters/write`, { sessionId, length: 'short' });
    assert.equal(w.status, 200, JSON.stringify(w.data));
    assert.equal(w.data.title, 'Lemonade and Lies', 'the "Chapter 3:" prefix is removed');
    assert.equal(w.data.published, false);
    // The prompt used the session notes and the shared diary, and the first model was skipped.
    const sent = openai.seen.responses.at(-1);
    assert.match(sent.input, /hidden letter/);
    assert.match(sent.input, /tasted of secrets/);
    assert.equal(sent.text.format.type, 'json_schema');
    assert.ok(openai.seen.models.includes('gpt-6.2-sol') && sent.model === 'gpt-6.2-astra');

    assert.deepEqual((await PLAYER.get(`/campaigns/${camp}/chapters`)).data, []);
    assert.equal((await download(PLAYER, srv.base, `/campaigns/${camp}/storybook.epub`)).status, 400);
    const p = await DM.put(`/campaigns/${camp}/chapters/${w.data.id}`, { published: true });
    assert.equal(p.data.published, true);
    assert.equal((await PLAYER.get(`/campaigns/${camp}/chapters`)).data.length, 1);

    const ep = await download(PLAYER, srv.base, `/campaigns/${camp}/storybook.epub`);
    assert.equal(ep.status, 200);
    assert.match(ep.type, /epub/);
    const ef = unzip(ep.body);
    assert.equal([...ef.keys()][0], 'mimetype');
    assert.equal(ef.get('mimetype'), 'application/epub+zip');
    assert.ok([...ef.values()].some((v) => v.includes('Lemonade and Lies') && v.includes('<i>door</i>') && v.includes('class="break"')));

    const dx = await download(PLAYER, srv.base, `/campaigns/${camp}/storybook.docx`);
    assert.equal(dx.status, 200);
    const df = unzip(dx.body);
    assert.ok(df.has('[Content_Types].xml'));
    assert.match(df.get('word/document.xml')!, /Lemonade and Lies/);
    assert.equal((await download(STRANGER, srv.base, `/campaigns/${camp}/storybook.docx`)).status, 404);
  });

  test('pictures: players make portraits, only the DM makes handouts, copies work', async () => {
    assert.equal((await PLAYER.post(`/campaigns/${camp}/art`, { kind: 'handout', prompt: 'a letter' })).status, 403);
    assert.equal((await PLAYER.post(`/campaigns/${camp}/art`, { kind: 'dragon', prompt: 'a dragon' })).status, 400);
    assert.equal((await DM.patch(`/campaigns/${camp}`, { details: { artStyle: 'Watercolour storybook' } })).status, 200);
    const a = await PLAYER.post(`/campaigns/${camp}/art`, { kind: 'portrait', prompt: 'a red-haired housewife with a frying pan' });
    assert.equal(a.status, 200, JSON.stringify(a.data));
    const img = openai.seen.images.at(-1);
    assert.equal(img.model, 'gpt-image-2');
    assert.equal(img.size, '1024x1536');
    assert.match(img.prompt, /frying pan[\s\S]*Watercolour storybook/);
    const pic = await download(DM, srv.base, `/images/${a.data.imageId}`);
    assert.equal(pic.status, 200);
    assert.equal(pic.type, 'image/jpeg');

    const copy = await PLAYER.post(`/campaigns/${camp}/art/${a.data.id}/copy`, { as: 'portrait' });
    assert.equal(copy.status, 200);
    assert.notEqual(copy.data.imageId, a.data.imageId);
    assert.equal((await PLAYER.post(`/campaigns/${camp}/art/${a.data.id}/copy`, { as: 'handout' })).status, 403);
    const h = await DM.post(`/campaigns/${camp}/art/${a.data.id}/copy`, { as: 'handout' });
    assert.equal(h.status, 200);
    // A handout copy stays hidden from players until it is shared.
    assert.equal((await download(PLAYER, srv.base, `/images/${h.data.imageId}`)).status, 404);

    assert.equal((await STRANGER.get(`/campaigns/${camp}/art`)).status, 404);
    // A handout picture is the DM's secret: players can't list it or open it.
    const secret = await DM.post(`/campaigns/${camp}/art`, { kind: 'handout', prompt: 'the blackmail letter' });
    assert.ok(!(await PLAYER.get(`/campaigns/${camp}/art`)).data.some((p: any) => p.id === secret.data.id));
    assert.equal((await download(PLAYER, srv.base, `/images/${secret.data.imageId}`)).status, 404);
    assert.equal((await download(DM, srv.base, `/images/${secret.data.imageId}`)).status, 200);
    assert.equal((await DM.del(`/campaigns/${camp}/art/${secret.data.id}`)).status, 200);
    const d = await DM.post(`/campaigns/${camp}/art`, { kind: 'scene', prompt: 'the cul-de-sac at dusk' });
    assert.equal(openai.seen.images.at(-1).size, '1536x1024');
    assert.equal((await PLAYER.del(`/campaigns/${camp}/art/${d.data.id}`)).status, 404);
    assert.equal((await PLAYER.patch(`/campaigns/${camp}/art/${a.data.id}`, { title: 'Me!' })).data.title, 'Me!');
    assert.equal((await DM.del(`/campaigns/${camp}/art/${a.data.id}`)).status, 200);
    assert.equal((await DM.get(`/campaigns/${camp}/art`)).data.length, 1);
  });

  test('background sound: the DM picks a mood and everyone gets it', async () => {
    assert.equal((await PLAYER.post(`/campaigns/${camp}/ambience`, { mood: 'rain' })).status, 403);
    assert.equal((await DM.post(`/campaigns/${camp}/ambience`, { mood: 'disco' })).status, 400);
    const r = await DM.post(`/campaigns/${camp}/ambience`, { mood: 'rain', volume: 5 });
    assert.equal(r.data.ambience.mood, 'rain');
    assert.equal(r.data.ambience.volume, 1);
    assert.equal((await PLAYER.get(`/campaigns/${camp}`)).data.ambience.mood, 'rain');
    await DM.post(`/campaigns/${camp}/ambience`, { mood: '' });
    assert.equal((await PLAYER.get(`/campaigns/${camp}`)).data.ambience, null);
  });

  test('recording: everyone sees it running, the DM gets a transcript and notes', async () => {
    assert.equal((await PLAYER.post(`/campaigns/${camp}/recordings`)).status, 403);
    await DM.post(`/campaigns/${camp}/records`, { kind: 'npc', data: { name: 'Mrs. McCluskey' } });
    const r = await DM.post(`/campaigns/${camp}/recordings`, {});
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.status, 'recording');
    assert.equal((await DM.post(`/campaigns/${camp}/recordings`, {})).data.id, r.data.id, 'only one recording at a time');
    const players = await PLAYER.get(`/campaigns/${camp}/recordings`);
    assert.deepEqual(players.data.map((x: any) => x.status), ['recording']);
    assert.equal((await PLAYER.get(`/campaigns/${camp}/recordings/${r.data.id}`)).status, 403);
    assert.match(JSON.stringify((await PLAYER.get(`/campaigns/${camp}/feed`)).data), /started recording/, 'players are told in the chat');

    const audio = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(4000, 3)]);
    const c = await DM.req('POST', `/campaigns/${camp}/recordings/${r.data.id}/chunk?seconds=240`, undefined, { data: audio, type: 'audio/webm;codecs=opus' });
    assert.equal(c.status, 200, JSON.stringify(c.data));
    assert.ok(c.data.added > 50);
    assert.equal(c.data.seconds, 240);
    const form = openai.seen.transcriptions.at(-1)!;
    assert.match(form, /gpt-4o-transcribe/);
    assert.match(form, /Mrs\. McCluskey/, 'campaign names are sent as a spelling hint');
    assert.equal((await DM.req('POST', `/campaigns/${camp}/recordings/${r.data.id}/chunk`, undefined, { data: 'hello', type: 'text/plain' })).data.added, 0);

    await DM.post(`/campaigns/${camp}/recordings/${r.data.id}/stop`);
    assert.deepEqual((await PLAYER.get(`/campaigns/${camp}/recordings`)).data, []);
    const full = await DM.get(`/campaigns/${camp}/recordings/${r.data.id}`);
    assert.match(full.data.transcript, /^\[0:00\] Bree pours/);

    const n = await DM.post(`/campaigns/${camp}/recordings/${r.data.id}/notes`);
    assert.equal(n.status, 200, JSON.stringify(n.data));
    assert.equal(n.data.notes.title, 'The Lemonade Heist');
    assert.match(openai.seen.responses.at(-1).input, /<transcript>/);

    assert.equal((await DM.patch(`/campaigns/${camp}/recordings/${r.data.id}`, { sessionId: 'nope' })).status, 400);
    const p = await DM.patch(`/campaigns/${camp}/recordings/${r.data.id}`, { sessionId });
    assert.equal(p.data.sessionId, sessionId);
    assert.equal((await DM.del(`/campaigns/${camp}/recordings/${r.data.id}`)).status, 200);
    assert.deepEqual((await DM.get(`/campaigns/${camp}/recordings`)).data, []);
  });
  test('a backup keeps the Storybook and art gallery, but not private notebooks', async () => {
    const art = (await DM.get(`/campaigns/${camp}/art`)).data;
    assert.equal(art.length, 1);
    await DM.patch(`/campaigns/${camp}`, { details: { storyCover: art[0].id, storyTitle: 'The Lemonade Chronicles' } });
    const b = await download(DM, srv.base, `/campaigns/${camp}/backup`);
    assert.equal(b.status, 200);
    const file = JSON.parse(b.body.toString());
    assert.equal(file.chapters.length, 1);
    assert.ok(!b.body.toString().includes('I stole the pie'), 'private notes stay out of backups');
    const r = await DM.req('POST', '/campaign-import', undefined, { data: b.body, type: 'application/octet-stream' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.counts.chapters, 1);
    assert.equal(r.data.counts.art, 1);
    const newArt = (await DM.get(`/campaigns/${r.data.id}/art`)).data;
    const chapters = (await DM.get(`/campaigns/${r.data.id}/chapters`)).data;
    assert.equal(chapters[0].title, 'Lemonade and Lies');
    assert.equal(chapters[0].published, true);
    const sessions = (await DM.get(`/campaigns/${r.data.id}/records`)).data.filter((x: any) => x.kind === 'session');
    assert.equal(chapters[0].sessionId, sessions[0].id, 'chapters stay linked to their session');
    const details = (await DM.get(`/campaigns/${r.data.id}`)).data.details;
    assert.equal(details.storyCover, newArt[0].id);
    assert.equal((await download(DM, srv.base, `/images/${newArt[0].imageId}`)).status, 200);
    const book = await download(DM, srv.base, `/campaigns/${r.data.id}/storybook.epub`);
    assert.ok([...unzip(book.body).keys()].some((k) => /cover/.test(k)), 'the cover comes back too');
  });
});

describe('story features without any AI key', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let DM: Client;
  let camp = '';
  before(async () => {
    srv = await startServer();
    DM = new Client(srv.base);
    await DM.register('Dm');
    camp = (await DM.post('/campaigns', { name: 'Offline' })).data.id;
  });
  after(async () => srv?.stop());

  test('explain how to switch the AI on, while the rest still works', async () => {
    assert.deepEqual((await DM.get('/ai/status')).data, { enabled: false, writer: null, openai: false });
    const a = await DM.post(`/campaigns/${camp}/art`, { kind: 'scene', prompt: 'a cul-de-sac' });
    assert.equal(a.status, 503);
    assert.match(a.data.error, /OPENAI_API_KEY/);
    const s = await DM.post(`/campaigns/${camp}/records`, { kind: 'session', data: { number: 1, summary: 'A long enough summary of what happened in this session.' } });
    const w = await DM.post(`/campaigns/${camp}/chapters/write`, { sessionId: s.data.id });
    assert.equal(w.status, 503);
    // Hand-written chapters, the notebook and sound need no AI.
    const ch = await DM.post(`/campaigns/${camp}/chapters`, { title: 'By hand', body: 'Once upon a time.', published: true });
    assert.equal(ch.status, 200);
    assert.equal((await download(DM, srv.base, `/campaigns/${camp}/storybook.epub`)).status, 200);
    assert.equal((await DM.post(`/campaigns/${camp}/journal`, { kind: 'note', body: 'hi' })).status, 200);
    assert.equal((await DM.post(`/campaigns/${camp}/ambience`, { mood: 'tavern' })).status, 200);
  });
});
