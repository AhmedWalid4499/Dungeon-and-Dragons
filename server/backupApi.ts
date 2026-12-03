import express, { Router } from 'express';
import { all, newId, newJoinCode, one, parseJson, run, tx } from './db';
import { cleanDetails, cleanRecordData, fail, h, isObj, requireDm, str } from './http';
import { MAX_IMAGES_TOTAL, cleanImportedMap, sniffImage } from './mapsApi';
import { rateLimit } from './auth';
import { ART_KINDS } from '../shared/types';

/**
 * Campaign backups: one JSON file with the campaign's notes, maps, handouts, Storybook,
 * art gallery, between-session scenes and images (players' private notebooks are left out on purpose),
 * which can be imported again as a brand-new campaign (players re-join with the new code).
 */
export const backup = Router();

const FORMAT = 'dhd-campaign-backup';
const MAX_BACKUP = 220 * 1024 * 1024;

backup.get(
  '/campaigns/:id/backup',
  h(async (req, res) => {
    const m = await requireDm(req);
    const c = await one('SELECT * FROM campaigns WHERE id = ?', m.campaign_id);
    const records = await all('SELECT id, kind, data, created_at FROM records WHERE campaign_id = ? ORDER BY created_at', c.id);
    const mapRows = await all('SELECT id, name, data FROM maps WHERE campaign_id = ? ORDER BY created_at', c.id);
    const handouts = await all('SELECT title, body, image_id, shared_with, created_at FROM handouts WHERE campaign_id = ? ORDER BY created_at', c.id);
    const images = await all('SELECT id, mime, kind, bytes FROM images WHERE campaign_id = ?', c.id);
    const chapters = await all('SELECT title, body, published, session_id FROM chapters WHERE campaign_id = ? ORDER BY position', c.id);
    const art = await all('SELECT id, image_id, kind, title, prompt, created_at FROM art WHERE campaign_id = ? ORDER BY created_at', c.id);
    const sceneRows = await all('SELECT id, kind, title, setting, participants, status, session_id FROM scenes WHERE campaign_id = ? ORDER BY created_at', c.id);
    const scenePosts = await all('SELECT p.scene_id, p.speaker, p.npc, p.body, p.created_at FROM scene_posts p JOIN scenes s ON s.id = p.scene_id WHERE s.campaign_id = ? ORDER BY p.created_at, p.id', c.id);
    const party = await all(
      `SELECT u.display_name, ch.data FROM members m JOIN users u ON u.id = m.user_id
       LEFT JOIN characters ch ON ch.id = m.character_id WHERE m.campaign_id = ? AND m.role = 'player'`, c.id,
    );
    const out = {
      format: FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      campaign: { name: c.name, details: parseJson(c.details, {}), createdAt: c.created_at },
      records: records.map((r) => ({ id: r.id, kind: r.kind, data: parseJson(r.data, {}), createdAt: r.created_at })),
      maps: mapRows.map((r) => ({ id: r.id, name: r.name, active: r.id === c.active_map_id, data: parseJson(r.data, {}) })),
      handouts: handouts.map((r) => ({ title: r.title, body: r.body, imageId: r.image_id, shared: parseJson<unknown>(r.shared_with, []) === 'all', createdAt: r.created_at })),
      chapters: chapters.map((r) => ({ title: r.title, body: r.body, published: !!r.published, sessionId: r.session_id })),
      art: art.map((r) => ({ id: r.id, imageId: r.image_id, kind: r.kind, title: r.title, prompt: r.prompt, createdAt: r.created_at })),
      scenes: sceneRows.map((r) => ({
        kind: r.kind, title: r.title, setting: r.setting, shared: parseJson<unknown>(r.participants, 'all') === 'all', status: r.status, sessionId: r.session_id,
        posts: scenePosts.filter((p) => p.scene_id === r.id).map((p) => ({ speaker: p.speaker, npc: !!p.npc, body: p.body, createdAt: p.created_at })),
      })),
      images: images.map((r) => ({ id: r.id, mime: r.mime, kind: r.kind, data: Buffer.from(r.bytes).toString('base64') })),
      // For the record only: characters belong to their players and are not restored on import.
      party: party.map((p) => ({ player: p.display_name, character: p.data ? parseJson(p.data, null) : null })),
    };
    const safe = c.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'campaign';
    res.setHeader('Content-Disposition', `attachment; filename="${safe}-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.send(JSON.stringify(out));
    return undefined;
  }),
);

backup.post(
  '/campaign-import',
  (req, res, next) => (rateLimit(`import:${req.user!.id}`, 6, 60 * 60_000) ? next() : res.status(429).json({ error: 'Too many imports. Try again in an hour.' })),
  express.raw({ type: () => true, limit: MAX_BACKUP }),
  h(async (req) => {
    const user = req.user!;
    let file: any;
    try {
      file = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '');
    } catch {
      fail(400, 'That file is not a campaign backup (could not read it).');
    }
    if (!isObj(file) || file.format !== FORMAT || !isObj(file.campaign)) fail(400, 'That file is not a Desperate Housewives D&D campaign backup.');
    const count = await one('SELECT COUNT(*)::int AS n FROM campaigns WHERE dm_id = ?', user.id);
    if (count.n >= 30) fail(400, 'You can run up to 30 campaigns at once. Delete an old one first.');

    const name = (str(req.query.name, 80) || str(file.campaign.name, 70) || 'Imported campaign') + (req.query.name ? '' : ' (restored)');
    const id = newId();
    const code = await newJoinCode();

    // Images first (validated by their bytes), remembering old id -> new id.
    const imageIds = new Map<string, string>();
    const imgs: { id: string; mime: string; kind: string; buf: Buffer }[] = [];
    let total = 0;
    for (const img of Array.isArray(file.images) ? file.images : []) {
      if (!isObj(img) || typeof img.data !== 'string') continue;
      const buf = Buffer.from(img.data, 'base64');
      const mime = sniffImage(buf);
      if (!mime || buf.length > 15 * 1024 * 1024) continue;
      total += buf.length;
      if (total > MAX_IMAGES_TOTAL) fail(400, 'The backup has more than 150 MB of images.');
      const nid = newId();
      imageIds.set(String(img.id), nid);
      imgs.push({ id: nid, mime, kind: img.kind === 'handout' || img.kind === 'art' ? img.kind : 'map', buf });
    }

    let activeMap: string | null = null;
    const counts = { records: 0, maps: 0, handouts: 0, images: imgs.length, chapters: 0, art: 0, scenes: 0 };
    const recordIds = new Map<string, string>();
    const artIds = new Map<string, string>();
    await tx(async () => {
      await run('INSERT INTO campaigns (id, name, code, dm_id, details) VALUES (?, ?, ?, ?, ?)', id, name, code, user.id, JSON.stringify(cleanDetails(file.campaign.details)));
      await run("INSERT INTO members (campaign_id, user_id, role) VALUES (?, ?, 'dm')", id, user.id);
      for (const im of imgs) {
        await run('INSERT INTO images (id, campaign_id, mime, bytes, size, kind, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?)', im.id, id, im.mime, im.buf, im.buf.length, im.kind, user.id);
      }
      for (const r of (Array.isArray(file.records) ? file.records : []).slice(0, 5000)) {
        const kind = str(r?.kind, 20);
        if (!/^[a-z]+$/.test(kind)) continue;
        let data: Record<string, any>;
        try { data = cleanRecordData(r.data); } catch { continue; }
        delete data.authorId; // rumour authors belonged to the old campaign's accounts
        const rid = newId();
        if (r.id) recordIds.set(String(r.id), rid);
        await run('INSERT INTO records (id, campaign_id, kind, data, created_at) VALUES (?, ?, ?, ?, ?)', rid, id, kind, JSON.stringify(data), str(r.createdAt, 40) || new Date().toISOString());
        counts.records++;
      }
      for (const mp of (Array.isArray(file.maps) ? file.maps : []).slice(0, 40)) {
        const mid = newId();
        await run('INSERT INTO maps (id, campaign_id, name, data) VALUES (?, ?, ?, ?)', mid, id, str(mp?.name, 80) || 'Map', JSON.stringify(cleanImportedMap(mp?.data, imageIds)));
        if (mp?.active) activeMap = mid;
        counts.maps++;
      }
      if (activeMap) await run('UPDATE campaigns SET active_map_id = ? WHERE id = ?', activeMap, id);
      for (const ho of (Array.isArray(file.handouts) ? file.handouts : []).slice(0, 300)) {
        const title = str(ho?.title, 120);
        if (!title) continue;
        const img = ho.imageId ? imageIds.get(String(ho.imageId)) ?? null : null;
        // Handouts shared with specific players come back hidden: those players aren't in the new campaign yet.
        await run('INSERT INTO handouts (id, campaign_id, title, body, image_id, shared_with) VALUES (?, ?, ?, ?, ?, ?)',
          newId(), id, title, str(ho.body, 20_000), img, JSON.stringify(ho.shared ? 'all' : []));
        counts.handouts++;
      }
      for (const [i, ch] of (Array.isArray(file.chapters) ? file.chapters : []).slice(0, 300).entries()) {
        if (!isObj(ch) || typeof ch.body !== 'string') continue;
        await run('INSERT INTO chapters (id, campaign_id, session_id, position, title, body, published) VALUES (?, ?, ?, ?, ?, ?, ?)',
          newId(), id, recordIds.get(String(ch.sessionId)) ?? null, i + 1, str(ch.title, 160) || 'Chapter', ch.body.slice(0, 200_000), ch.published === true);
        counts.chapters++;
      }
      for (const a of (Array.isArray(file.art) ? file.art : []).slice(0, 2000)) {
        const img = isObj(a) ? imageIds.get(String(a.imageId)) : undefined;
        if (!img || !ART_KINDS.includes(a.kind)) continue;
        const aid = newId();
        artIds.set(String(a.id), aid);
        await run('INSERT INTO art (id, campaign_id, user_id, image_id, kind, title, prompt) VALUES (?, ?, ?, ?, ?, ?, ?)', aid, id, user.id, img, a.kind, str(a.title, 120) || 'Picture', str(a.prompt, 1500));
        counts.art++;
      }
      for (const sc of (Array.isArray(file.scenes) ? file.scenes : []).slice(0, 300)) {
        const title = isObj(sc) ? str(sc.title, 120) : '';
        if (!title) continue;
        const sid = newId();
        // Private scenes come back visible to the DM only: their players aren't in the new campaign yet.
        await run('INSERT INTO scenes (id, campaign_id, created_by, kind, title, setting, participants, status, session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          sid, id, user.id, sc.kind === 'letter' ? 'letter' : 'scene', title, str(sc.setting, 1500), JSON.stringify(sc.shared ? 'all' : []),
          sc.status === 'closed' ? 'closed' : 'open', recordIds.get(String(sc.sessionId)) ?? null);
        for (const p of (Array.isArray(sc.posts) ? sc.posts : []).slice(0, 500)) {
          if (!isObj(p) || typeof p.body !== 'string' || !p.body.trim()) continue;
          await run('INSERT INTO scene_posts (id, scene_id, user_id, speaker, npc, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            newId(), sid, user.id, str(p.speaker, 60), p.npc === true, p.body.slice(0, 4000), str(p.createdAt, 40) || new Date().toISOString());
        }
        counts.scenes++;
      }
      // The Storybook cover points at a picture in the gallery.
      const details = cleanDetails(file.campaign.details);
      if (details.storyCover) {
        details.storyCover = artIds.get(details.storyCover) ?? '';
        await run('UPDATE campaigns SET details = ? WHERE id = ?', JSON.stringify(details), id);
      }
    });
    return { id, code, name, counts };
  }),
);
