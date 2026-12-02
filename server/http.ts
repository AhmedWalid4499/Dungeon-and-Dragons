import type { Request, Response } from 'express';
import { one, run, now } from './db';
import { emitTo, rooms } from './realtime';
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
  visibility: 'all' | 'dm' = 'all',
) {
  const row = await one<{ id: number; created_at: string }>(
    'INSERT INTO feed (campaign_id, user_id, type, visibility, data) VALUES (?, ?, ?, ?, ?) RETURNING id, created_at',
    campaignId, userId, type, visibility, JSON.stringify(data),
  );
  const user = await one('SELECT display_name FROM users WHERE id = ?', userId);
  const item: FeedItem = {
    id: Number(row!.id),
    campaignId,
    userId,
    userName: user?.display_name ?? 'Someone',
    type,
    visibility,
    data,
    createdAt: row!.created_at,
  };
  if (visibility === 'all') emitTo(rooms.all(campaignId), 'feed:new', item);
  else emitTo([rooms.dm(campaignId), rooms.user(userId)], 'feed:new', item);
  return item;
}

/** Public base URL of the site, used in emails and reset links. */
export function siteUrl(req: Request) {
  const env = process.env.APP_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '');
  if (env) return env.replace(/\/+$/, '');
  return `${req.protocol}://${req.get('host')}`;
}
