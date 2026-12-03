import { Router } from 'express';
import { all, newId, one, parseJson, run } from './db';
import { rateLimit } from './auth';
import { emitTo, rooms } from './realtime';
import { fail, h, requireMember, str } from './http';
import { makeImage, type ImageShape } from './openai';
import { ART_KINDS, type Ambience, type ArtKind, type ArtPiece, type CampaignDetails } from '../shared/types';
import { MOOD_IDS } from '../shared/ambience';

/**
 * The art gallery: AI pictures (OpenAI) for characters, NPCs, places, items and
 * handouts, all drawn in one style the DM picks for the campaign.
 * Players can make pictures too (handy for portraits); the DM can delete any.
 */
export const art = Router();

export const DEFAULT_ART_STYLE = 'Painterly storybook fantasy illustration, warm candlelit colours, soft brush texture, expressive faces, a touch of whimsy and suburban drama';
const MAX_ART_BYTES = 150 * 1024 * 1024; // shared with the campaign's other images

const SUBJECT: Record<ArtKind, { shape: ImageShape; lead: string }> = {
  portrait: { shape: 'portrait', lead: 'Character portrait, head and shoulders, of' },
  npc: { shape: 'portrait', lead: 'Character portrait, head and shoulders, of' },
  scene: { shape: 'landscape', lead: 'Wide establishing scene of' },
  item: { shape: 'square', lead: 'A single object on a plain softly lit background:' },
  handout: { shape: 'portrait', lead: 'An in-world prop handout, seen flat from above:' },
};

const toPiece = (r: any): ArtPiece => ({
  id: r.id, imageId: r.image_id, kind: r.kind, title: r.title, prompt: r.prompt,
  userId: r.user_id, userName: r.display_name ?? 'Someone', createdAt: r.created_at,
});
const SELECT = 'SELECT a.*, u.display_name FROM art a LEFT JOIN users u ON u.id = a.user_id';

art.get(
  '/campaigns/:id/art',
  h(async (req) => {
    const m = await requireMember(req);
    // Handout pictures are the DM's secret until they are turned into a handout and shared.
    const hide = m.role === 'dm' ? '' : "AND a.kind <> 'handout'";
    return (await all(`${SELECT} WHERE a.campaign_id = ? ${hide} ORDER BY a.created_at DESC LIMIT 500`, m.campaign_id)).map(toPiece);
  }),
);

art.post(
  '/campaigns/:id/art',
  h(async (req) => {
    const m = await requireMember(req);
    const kind = req.body?.kind as ArtKind;
    if (!ART_KINDS.includes(kind)) fail(400, 'Pick what kind of picture to make.');
    if (m.role !== 'dm' && kind === 'handout') fail(403, 'Only the Dungeon Master can make handouts.');
    const prompt = str(req.body?.prompt, 1500);
    if (prompt.length < 4) fail(400, 'Describe the picture first.');
    const title = str(req.body?.title, 120) || prompt.slice(0, 60);
    const perUser = m.role === 'dm' ? 40 : 12;
    if (!rateLimit(`art:${m.user_id}`, perUser, 60 * 60_000)) fail(429, `That’s ${perUser} pictures in an hour. Have a break and try again later.`);
    if (!rateLimit(`art-campaign:${m.campaign_id}`, 150, 24 * 60 * 60_000)) fail(429, 'This campaign has made a lot of pictures today. Try again tomorrow.');
    const used = await one('SELECT COALESCE(SUM(size), 0)::bigint AS n FROM images WHERE campaign_id = ?', m.campaign_id);
    if (Number(used.n) > MAX_ART_BYTES - 3 * 1024 * 1024) fail(400, 'This campaign is out of image space (150 MB). Delete some old pictures, maps or handouts first.');

    const c = await one('SELECT details FROM campaigns WHERE id = ?', m.campaign_id);
    const style = parseJson<CampaignDetails>(c.details, {}).artStyle || DEFAULT_ART_STYLE;
    const s = SUBJECT[kind];
    const full = `${s.lead} ${prompt}\n\nStyle: ${style}.\nNo text, captions, letters, signatures or watermarks${kind === 'handout' ? ' (except as unreadable decorative marks)' : ''}.`;
    const bytes = await makeImage(full, s.shape);
    const mime = bytes[0] === 0x89 ? 'image/png' : bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : 'image/jpeg';

    const imageId = newId();
    const id = newId();
    await run('INSERT INTO images (id, campaign_id, mime, bytes, size, kind, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?)', imageId, m.campaign_id, mime, bytes, bytes.length, 'art', m.user_id);
    await run('INSERT INTO art (id, campaign_id, user_id, image_id, kind, title, prompt) VALUES (?, ?, ?, ?, ?, ?, ?)', id, m.campaign_id, m.user_id, imageId, kind, title, prompt);
    emitTo(rooms.all(m.campaign_id), 'art:changed', { campaignId: m.campaign_id });
    return toPiece(await one(`${SELECT} WHERE a.id = ?`, id));
  }),
);

art.patch(
  '/campaigns/:id/art/:aid',
  h(async (req) => {
    const m = await requireMember(req);
    const row = await one('SELECT * FROM art WHERE id = ? AND campaign_id = ?', String(req.params.aid), m.campaign_id);
    if (!row || (row.user_id !== m.user_id && m.role !== 'dm')) fail(404, 'Picture not found.');
    const title = str(req.body?.title, 120);
    if (!title) fail(400, 'Give it a name.');
    await run('UPDATE art SET title = ? WHERE id = ?', title, row.id);
    emitTo(rooms.all(m.campaign_id), 'art:changed', { campaignId: m.campaign_id });
    return toPiece(await one(`${SELECT} WHERE a.id = ?`, row.id));
  }),
);

art.delete(
  '/campaigns/:id/art/:aid',
  h(async (req) => {
    const m = await requireMember(req);
    const row = await one('SELECT * FROM art WHERE id = ? AND campaign_id = ?', String(req.params.aid), m.campaign_id);
    if (!row || (row.user_id !== m.user_id && m.role !== 'dm')) fail(404, 'Picture not found.');
    await run('DELETE FROM art WHERE id = ?', row.id);
    await run(`DELETE FROM images WHERE id = ? AND kind = 'art'`, row.image_id);
    emitTo(rooms.all(m.campaign_id), 'art:changed', { campaignId: m.campaign_id });
    return { ok: true };
  }),
);

/**
 * Copy a picture so it can be used elsewhere: as a character portrait (portraits belong
 * to a person, not a campaign) or as a handout image (hidden until the handout is shared).
 */
art.post(
  '/campaigns/:id/art/:aid/copy',
  h(async (req) => {
    const m = await requireMember(req);
    const as = req.body?.as === 'handout' ? 'handout' : 'portrait';
    if (as === 'handout' && m.role !== 'dm') fail(403, 'Only the Dungeon Master can make handouts.');
    const row = await one('SELECT a.id, i.mime, i.bytes, i.size FROM art a JOIN images i ON i.id = a.image_id WHERE a.id = ? AND a.campaign_id = ?', String(req.params.aid), m.campaign_id);
    if (!row) fail(404, 'Picture not found.');
    const id = newId();
    if (as === 'portrait') {
      const used = await one(`SELECT COUNT(*)::int AS n, COALESCE(SUM(size), 0)::bigint AS b FROM images WHERE owner_id = ? AND kind = 'portrait'`, m.user_id);
      if (used.n >= 60 || Number(used.b) + Number(row.size) > 30 * 1024 * 1024) fail(400, 'You have a lot of portraits. Remove some characters first.');
      await run(`INSERT INTO images (id, campaign_id, mime, bytes, size, kind, owner_id) VALUES (?, NULL, ?, ?, ?, 'portrait', ?)`, id, row.mime, row.bytes, row.size, m.user_id);
    } else {
      await run(`INSERT INTO images (id, campaign_id, mime, bytes, size, kind, owner_id) VALUES (?, ?, ?, ?, ?, 'handout', ?)`, id, m.campaign_id, row.mime, row.bytes, row.size, m.user_id);
    }
    return { imageId: id };
  }),
);

// ---------- background sound (lives here to keep the small routes together) ----------

art.post(
  '/campaigns/:id/ambience',
  h(async (req) => {
    const m = await requireMember(req);
    if (m.role !== 'dm') fail(403, 'Only the Dungeon Master can change the background sound.');
    const mood = str(req.body?.mood, 30);
    let ambience: Ambience | null = null;
    if (mood) {
      if (!MOOD_IDS.includes(mood)) fail(400, 'Unknown mood.');
      const v = Number(req.body?.volume);
      ambience = { mood, volume: Number.isFinite(v) ? Math.max(0.05, Math.min(1, v)) : 0.6, since: Date.now() };
    }
    await run('UPDATE campaigns SET ambience = ? WHERE id = ?', ambience ? JSON.stringify(ambience) : null, m.campaign_id);
    emitTo(rooms.all(m.campaign_id), 'ambience', { campaignId: m.campaign_id, ambience });
    return { ambience };
  }),
);
