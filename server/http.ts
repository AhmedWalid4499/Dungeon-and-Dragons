import type { CampaignDetails } from '../shared/types';
import type { Request, Response } from 'express';
import { one, run, now } from './db';
import { emitTo, rooms } from './realtime';
import { reportError } from './errors';
import type { FeedItem, Role } from '../shared/types';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const fail = (status: number, message: string): never => {
  throw new HttpError(status, message);
};

type Handler = (req: Request, res: Response) => unknown;

/** Wrap an async route: JSON-encode the return value and turn thrown HttpErrors into responses. */
export const h = (fn: Handler) => async (req: Request, res: Response) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e: any) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    console.error(e);
    void reportError({ source: 'server', message: e?.message || String(e), stack: e?.stack, path: `${req.method} ${req.originalUrl.split('?')[0]}`, userId: req.user?.id });
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong on the server.' });
  }
};

export const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
export const jsonSize = (v: unknown) => JSON.stringify(v ?? null).length;

export interface MemberRow {
  campaign_id: string;
  user_id: string;
  role: Role;
  character_id: string | null;
  dm_notes: string;
}

export function membership(campaignId: string, userId: string) {
  return one<MemberRow>('SELECT * FROM members WHERE campaign_id = ? AND user_id = ?', campaignId, userId);
}

export async function requireMember(req: Request): Promise<MemberRow> {
  const m = await membership(String(req.params.id), req.user!.id);
  if (!m) fail(404, 'Campaign not found, or you are not a member.');
  return m!;
}

export async function requireDm(req: Request): Promise<MemberRow> {
  const m = await requireMember(req);
  if (m.role !== 'dm') fail(403, 'Only the Dungeon Master can do that.');
  return m;
}

export async function touchCampaign(id: string) {
  await run('UPDATE campaigns SET updated_at = ? WHERE id = ?', now(), id);
}

export async function addFeed(
  campaignId: string,
  userId: string,
  type: FeedItem['type'],
  data: FeedItem['data'],
  visibility: FeedItem['visibility'] = 'all',
  toUser: string | null = null,
) {
  const row = await one<{ id: number; created_at: string }>(
    'INSERT INTO feed (campaign_id, user_id, type, visibility, data, to_user) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, created_at',
    campaignId, userId, type, visibility, JSON.stringify(data), toUser,
  );
  const user = await one('SELECT display_name FROM users WHERE id = ?', userId);
  const to = toUser ? await one('SELECT display_name FROM users WHERE id = ?', toUser) : null;
  const item: FeedItem = {
    id: Number(row!.id),
    campaignId,
    userId,
    userName: user?.display_name ?? 'Someone',
    type,
    visibility,
    toUserId: toUser,
    toName: to?.display_name ?? null,
    data,
    createdAt: row!.created_at,
  };
  if (visibility === 'all') emitTo(rooms.all(campaignId), 'feed:new', item);
  else if (visibility === 'whisper' && toUser) emitTo([rooms.user(userId), rooms.user(toUser)], 'feed:new', item);
  else emitTo([rooms.dm(campaignId), rooms.user(userId)], 'feed:new', item);
  return item;
}

/** Public base URL from the environment (APP_URL, or Railway's public domain), if known. */
export function envSiteUrl() {
  const env = process.env.APP_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '');
  return env.replace(/\/+$/, '');
}

let lastSeenUrl = '';
/** Public base URL of the site, used in emails and reset links. */
export function siteUrl(req?: Request) {
  const env = envSiteUrl();
  if (env) return env;
  if (req) lastSeenUrl = `${req.protocol}://${req.get('host')}`;
  return lastSeenUrl || `http://localhost:${process.env.PORT || 3001}`;
}

/** Campaign details from untrusted input. */
export function cleanDetails(input: unknown): CampaignDetails {
  const d = isObj(input) ? input : {};
  return {
    setting: str(d.setting, 120),
    adventure: str(d.adventure, 120),
    startDate: str(d.startDate, 30),
    nextSession: str(d.nextSession, 30),
    usualTime: str(d.usualTime, 80),
    description: str(d.description, 2000),
    theme: str(d.theme, 20),
    storyTitle: str(d.storyTitle, 120),
    storyStyle: str(d.storyStyle, 600),
    artStyle: str(d.artStyle, 600),
    storyCover: str(d.storyCover, 40),
    storyBlurb: str(d.storyBlurb, 1500),
    printTrim: ['5x8', '5.5x8.5', '6x9'].includes(String(d.printTrim)) ? String(d.printTrim) : '',
    printPaper: d.printPaper === 'white' ? 'white' : d.printPaper === 'cream' ? 'cream' : '',
  };
}

/** Free-form record data from untrusted input (flat strings, numbers, booleans). */
export function cleanRecordData(input: unknown) {
  if (!isObj(input)) fail(400, 'Invalid record.');
  if (jsonSize(input) > 50_000) fail(413, 'That entry is too long.');
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(input as object)) {
    if (!/^[a-zA-Z0-9_]{1,40}$/.test(k)) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 10_000);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean' || v === null) out[k] = v;
  }
  return out;
}
