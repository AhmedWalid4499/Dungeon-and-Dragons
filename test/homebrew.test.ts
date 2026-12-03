import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { WebSocketServer } from 'ws';
import { Client, startServer } from './helpers';

/**
 * A stand-in for OpenAI: answers the Realtime API over WebSocket and the old
 * /audio/speech endpoint over HTTP, recording what it was asked.
 */
function fakeOpenAi(opts: { realtime: 'ok' | 'fail' }) {
  const seen: { realtime: any[]; speech: any[] } = { realtime: [], speech: [] };
  const http: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.url === '/v1/audio/speech' && req.headers.authorization === 'Bearer test-key') {
        seen.speech.push(JSON.parse(body));
        res.writeHead(200, { 'content-type': 'audio/mpeg' });
        return res.end(Buffer.from('ID3fake-mp3'));
      }
      res.writeHead(404).end('nope');
    });
  });
  const wss = new WebSocketServer({ noServer: true });
  http.on('upgrade', (req, socket, head) => {
    if (opts.realtime === 'fail' || req.headers.authorization !== 'Bearer test-key' || !req.url?.startsWith('/v1/realtime?model=')) {
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const events: any[] = [];
      seen.realtime.push(events);
      ws.send(JSON.stringify({ type: 'session.created', session: {} }));
      ws.on('message', (raw) => {
        const ev = JSON.parse(raw.toString());
        events.push(ev);
        if (ev.type === 'response.create') {
          const pcm = Buffer.alloc(4800, 1);
          ws.send(JSON.stringify({ type: 'response.output_audio.delta', delta: pcm.subarray(0, 2400).toString('base64') }));
          ws.send(JSON.stringify({ type: 'response.output_audio.delta', delta: pcm.subarray(2400).toString('base64') }));
          ws.send(JSON.stringify({ type: 'response.done', response: { status: 'completed' } }));
        }
      });
    });
  });
  return new Promise<{ url: string; seen: typeof seen; close: () => void }>((resolve) =>
    http.listen(0, '127.0.0.1', () => {
      const port = (http.address() as any).port;
      resolve({ url: `http://127.0.0.1:${port}/v1`, seen, close: () => { wss.close(); http.close(); } });
    }),
  );
}

describe('homebrew', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let DM: Client, PLAYER: Client, STRANGER: Client;
  before(async () => {
    srv = await startServer();
    DM = new Client(srv.base); PLAYER = new Client(srv.base); STRANGER = new Client(srv.base);
    await DM.register('Dm'); await PLAYER.register('Player'); await STRANGER.register('Stranger');
    const c = await DM.post('/campaigns', { name: 'Wisteria Lane' });
    await PLAYER.post('/campaigns/join', { code: c.data.code });
  });
  after(async () => srv?.stop());

  test('a player shares a homebrew spell with their table, not with strangers', async () => {
    const r = await PLAYER.post('/homebrew', { kind: 'spell', data: { name: 'Gossip Bolt', level: 1, school: 'Enchantment', description: 'Words hurt.' } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.match(r.data.id, /^hb-/);
    assert.equal(r.data.shared, true);
    const names = async (c: Client) => (await c.get('/homebrew')).data.map((e: any) => e.data.name);
    assert.ok((await names(DM)).includes('Gossip Bolt'));
    assert.ok(!(await names(STRANGER)).includes('Gossip Bolt'));
  });

  test('a private homebrew monster stays secret from players', async () => {
    const r = await DM.post('/homebrew', { kind: 'monster', shared: false, data: { name: 'Mrs. Huber Unleashed', cr: '5', hp: 90 } });
    assert.equal(r.status, 200);
    const players = (await PLAYER.get('/homebrew')).data.map((e: any) => e.data.name);
    assert.ok(!players.includes('Mrs. Huber Unleashed'));
    assert.ok((await DM.get('/homebrew')).data.some((e: any) => e.data.name === 'Mrs. Huber Unleashed'));
  });

  test('only the author can edit or delete', async () => {
    const r = await DM.post('/homebrew', { kind: 'species', data: { name: 'Suburbanite', speed: 30, traits: ['Keen Gossip'] } });
    assert.equal((await PLAYER.put(`/homebrew/${r.data.id}`, { data: { name: 'Hacked' } })).status, 404);
    assert.equal((await PLAYER.del(`/homebrew/${r.data.id}`)).status, 404);
    const u = await DM.put(`/homebrew/${r.data.id}`, { data: { name: 'Suburbanite', speed: 35 }, shared: true });
    assert.equal(u.data.data.speed, 35);
    assert.equal((await DM.del(`/homebrew/${r.data.id}`)).status, 200);
    assert.ok(!(await DM.get('/homebrew')).data.some((e: any) => e.id === r.data.id));
  });

  test('bad homebrew is rejected', async () => {
    assert.equal((await DM.post('/homebrew', { kind: 'nonsense', data: { name: 'x' } })).status, 400);
    assert.equal((await DM.post('/homebrew', { kind: 'item', data: { name: '   ' } })).status, 400);
    assert.equal((await DM.post('/homebrew', { kind: 'item', data: { name: 'Huge', desc: 'x'.repeat(70_000) } })).status, 413);
  });

  test('voices explain how to switch on when no key is set', async () => {
    assert.equal((await DM.get('/voice/status')).data.enabled, false);
    const camp = (await DM.get('/campaigns')).data[0].id;
    const r = await DM.post(`/campaigns/${camp}/voice`, { text: 'Hello', voice: 'ash' });
    assert.equal(r.status, 503);
    assert.match(r.data.error, /OPENAI_API_KEY/);
  });
});

for (const mode of ['realtime', 'fallback'] as const) {
  describe(`AI voices (${mode})`, () => {
    let srv: Awaited<ReturnType<typeof startServer>>;
    let openai: Awaited<ReturnType<typeof fakeOpenAi>>;
    let DM: Client, PLAYER: Client, STRANGER: Client;
    let campaignId = '';
    before(async () => {
      openai = await fakeOpenAi({ realtime: mode === 'realtime' ? 'ok' : 'fail' });
      // The DM is a site admin (so they can read the Errors page), even on a shared CI database.
      const dmName = `voicedm${Math.random().toString(36).slice(2, 8)}`;
      srv = await startServer({ OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: openai.url, ADMIN_USERNAMES: dmName });
      DM = new Client(srv.base); PLAYER = new Client(srv.base); STRANGER = new Client(srv.base);
      const reg = await DM.post('/auth/register', { username: dmName, password: 'correct horse battery', displayName: 'Dm' });
      assert.equal(reg.status, 200, JSON.stringify(reg.data));
      await PLAYER.register('Player'); await STRANGER.register('Stranger');
      const c = await DM.post('/campaigns', { name: 'Voices' });
      campaignId = c.data.id;
      await PLAYER.post('/campaigns/join', { code: c.data.code });
    });
    after(async () => { await srv?.stop(); openai?.close(); });

    test('the DM voices an NPC and everyone at the table can play it', async () => {
      assert.equal((await DM.get('/voice/status')).data.enabled, true);
      const r = await DM.post(`/campaigns/${campaignId}/voice`, { text: 'Welcome to Wisteria Lane, dearie.', voice: 'coral', style: 'Gossiping neighbour', speaker: 'Mrs. McCluskey' });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.equal(r.data.type, 'voice');
      assert.equal(r.data.visibility, 'all');
      assert.equal(r.data.data.characterName, 'Mrs. McCluskey');
      const clip = r.data.data.voice.clipId;
      const feed = (await PLAYER.get(`/campaigns/${campaignId}/feed`)).data;
      assert.ok(feed.some((f: any) => f.data?.voice?.clipId === clip));
      const audio = await fetch(`${srv.base}/api/campaigns/${campaignId}/voice/${clip}`, { headers: { cookie: PLAYER.cookie } });
      assert.equal(audio.status, 200);
      if (mode === 'realtime') {
        assert.equal(audio.headers.get('content-type'), 'audio/wav');
        const wav = Buffer.from(await audio.arrayBuffer());
        assert.equal(wav.subarray(0, 4).toString(), 'RIFF');
        assert.equal(wav.length, 44 + 4800);
        const events = openai.seen.realtime.at(-1)!;
        const update = events.find((e: any) => e.type === 'session.update');
        assert.equal(update.session.audio.output.voice, 'coral');
        assert.match(update.session.instructions, /Gossiping neighbour/);
        assert.ok(JSON.stringify(events).includes('Welcome to Wisteria Lane, dearie.'));
      } else {
        assert.equal(audio.headers.get('content-type'), 'audio/mpeg');
        const sent = openai.seen.speech.at(-1);
        assert.equal(sent.voice, 'coral');
        assert.equal(sent.input, 'Welcome to Wisteria Lane, dearie.');
        // Falling back is flagged to the site admin (the first account) before the old endpoint shuts down.
        const errors = await DM.get('/admin/errors');
        assert.match(JSON.stringify(errors.data), /old speech service/);
      }
      const outsider = await fetch(`${srv.base}/api/campaigns/${campaignId}/voice/${clip}`, { headers: { cookie: STRANGER.cookie } });
      assert.equal(outsider.status, 404);
    });

    test('a preview plays only for you and is not posted', async () => {
      const before = (await DM.get(`/campaigns/${campaignId}/feed`)).data.length;
      const r = await PLAYER.req('POST', `/campaigns/${campaignId}/voice/preview`, { text: 'Testing, testing.', voice: 'cedar' });
      assert.equal(r.status, 200);
      assert.equal((await DM.get(`/campaigns/${campaignId}/feed`)).data.length, before);
    });

    test('bad voice requests are refused', async () => {
      assert.equal((await DM.post(`/campaigns/${campaignId}/voice`, { text: '', voice: 'ash' })).status, 400);
      assert.equal((await DM.post(`/campaigns/${campaignId}/voice`, { text: 'Hi', voice: 'darth' })).status, 400);
      assert.equal((await DM.post(`/campaigns/${campaignId}/voice`, { text: 'x'.repeat(900), voice: 'ash' })).status, 400);
      assert.equal((await STRANGER.post(`/campaigns/${campaignId}/voice`, { text: 'Hi', voice: 'ash' })).status, 404);
    });
  });
}
