import { io, type Socket } from 'socket.io-client';
import { useEffect, useState } from 'react';

let socket: Socket | null = null;
const listeners = new Set<(connected: boolean) => void>();

export function getSocket(): Socket {
  if (!socket) {
    socket = io({ path: '/socket.io', withCredentials: true, transports: ['websocket', 'polling'] });
    socket.on('connect', () => listeners.forEach((l) => l(true)));
    socket.on('disconnect', () => listeners.forEach((l) => l(false)));
  }
  return socket;
}

export function resetSocket() {
  socket?.disconnect();
  socket = null;
}

export function useConnected() {
  const [connected, setConnected] = useState(() => socket?.connected ?? false);
  useEffect(() => {
    listeners.add(setConnected);
    setConnected(getSocket().connected);
    return () => void listeners.delete(setConnected);
  }, []);
  return connected;
}

export function useSocketEvent<T = any>(event: string, handler: (payload: T) => void) {
  useEffect(() => {
    const s = getSocket();
    s.on(event, handler);
    return () => void s.off(event, handler);
  }, [event, handler]);
}
