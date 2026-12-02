import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { userFromCookieHeader } from './auth';
import { one } from './db';
import type { User } from '../shared/types';

let io: Server;

export const rooms = {
  all: (cid: string) => `c:${cid}`,
  dm: (cid: string) => `c:${cid}:dm`,
  players: (cid: string) => `c:${cid}:players`,
  user: (uid: string) => `u:${uid}`,
};

async function roleIn(campaignId: string, userId: string): Promise<'dm' | 'player' | null> {
  const row = await one('SELECT role FROM members WHERE campaign_id = ? AND user_id = ?', campaignId, userId);
  return row?.role ?? null;
}

export async function presence(campaignId: string): Promise<string[]> {
  if (!io) return [];
  const sockets = await io.in(rooms.all(campaignId)).fetchSockets();
  return [...new Set(sockets.map((s) => (s.data.user as User).id))];
}

async function broadcastPresence(campaignId: string) {
  io.to(rooms.all(campaignId)).emit('presence', { campaignId, online: await presence(campaignId) });
}

function leaveCampaign(socket: Socket) {
  const cid = socket.data.campaignId as string | undefined;
  if (!cid) return;
  socket.leave(rooms.all(cid));
  socket.leave(rooms.dm(cid));
  socket.leave(rooms.players(cid));
  socket.data.campaignId = undefined;
  void broadcastPresence(cid);
}

export function initRealtime(server: HttpServer) {
  io = new Server(server, { path: '/socket.io', serveClient: false });

  io.use(async (socket, next) => {
    try {
      const user = await userFromCookieHeader(socket.handshake.headers.cookie);
      if (!user) return next(new Error('unauthorized'));
      socket.data.user = user;
      next();
    } catch {
      next(new Error('unavailable'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as User;
    socket.join(rooms.user(user.id));

    socket.on('campaign:join', async (campaignId: string, ack?: (r: any) => void) => {
      if (typeof campaignId !== 'string') return ack?.({ ok: false });
      const role = await roleIn(campaignId, user.id).catch(() => null);
      if (!role) return ack?.({ ok: false });
      if (socket.data.campaignId !== campaignId) leaveCampaign(socket);
      socket.data.campaignId = campaignId;
      socket.join(rooms.all(campaignId));
      socket.join(role === 'dm' ? rooms.dm(campaignId) : rooms.players(campaignId));
      socket.data.role = role;
      await broadcastPresence(campaignId);
      ack?.({ ok: true, online: await presence(campaignId) });
    });

    socket.on('campaign:leave', () => leaveCampaign(socket));

    // Lightweight "someone is typing / pinging" signal for the table.
    socket.on('ping:table', (payload: { campaignId: string; text?: string }) => {
      if (socket.data.campaignId !== payload?.campaignId) return;
      socket.to(rooms.all(payload.campaignId)).emit('ping:table', {
        from: user.displayName,
        text: String(payload.text || '').slice(0, 80),
      });
    });

    // Battle map: a ping (click-and-hold) that everyone sees for a moment.
    socket.on('map:ping', (p: { campaignId: string; mapId: string; x: number; y: number; color?: string }) => {
      if (!p || socket.data.campaignId !== p.campaignId) return;
      const x = Number(p.x);
      const y = Number(p.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      io.to(rooms.all(p.campaignId)).emit('map:ping', {
        mapId: String(p.mapId).slice(0, 40), x, y, from: user.displayName, userId: user.id,
        color: String(p.color || '').slice(0, 20),
      });
    });

    // Battle map: live ruler so others can see a measurement as it is drawn.
    socket.on('map:ruler', (p: { campaignId: string; mapId: string; from?: [number, number]; to?: [number, number] | null }) => {
      if (!p || socket.data.campaignId !== p.campaignId) return;
      socket.to(rooms.all(p.campaignId)).emit('map:ruler', {
        mapId: String(p.mapId).slice(0, 40), userId: user.id, from: p.from, to: p.to ?? null, name: user.displayName,
      });
    });

    socket.on('disconnect', () => {
      const cid = socket.data.campaignId as string | undefined;
      if (cid) void broadcastPresence(cid);
    });
  });
}

export function emitTo(room: string | string[], event: string, payload?: unknown) {
  io?.to(room).emit(event, payload);
}

/** Remove a user's sockets from a campaign (after being kicked or leaving). */
export async function evict(campaignId: string, userId: string) {
  if (!io) return;
  const sockets = await io.in(rooms.user(userId)).fetchSockets();
  for (const s of sockets) {
    if (s.data.campaignId === campaignId) {
      s.leave(rooms.all(campaignId));
      s.leave(rooms.dm(campaignId));
      s.leave(rooms.players(campaignId));
      s.data.campaignId = undefined;
    }
  }
  await broadcastPresence(campaignId);
}
