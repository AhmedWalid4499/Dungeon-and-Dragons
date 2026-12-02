import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { userFromCookieHeader } from './auth';
import { db } from './db';
import type { User } from '../shared/types';

let io: Server;

export const rooms = {
  all: (cid: string) => `c:${cid}`,
  dm: (cid: string) => `c:${cid}:dm`,
  players: (cid: string) => `c:${cid}:players`,
  user: (uid: string) => `u:${uid}`,
};

function roleIn(campaignId: string, userId: string): 'dm' | 'player' | null {
  const row = db.prepare('SELECT role FROM members WHERE campaign_id = ? AND user_id = ?').get(campaignId, userId) as any;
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

  io.use((socket, next) => {
    const user = userFromCookieHeader(socket.handshake.headers.cookie);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as User;
    socket.join(rooms.user(user.id));

    socket.on('campaign:join', async (campaignId: string, ack?: (r: any) => void) => {
      if (typeof campaignId !== 'string') return ack?.({ ok: false });
      const role = roleIn(campaignId, user.id);
      if (!role) return ack?.({ ok: false });
      if (socket.data.campaignId !== campaignId) leaveCampaign(socket);
      socket.data.campaignId = campaignId;
      socket.join(rooms.all(campaignId));
      socket.join(role === 'dm' ? rooms.dm(campaignId) : rooms.players(campaignId));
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
