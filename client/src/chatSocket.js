import { useEffect, useState, useSyncExternalStore } from 'react';
import { io } from 'socket.io-client';
import { api } from './api';

// One shared Socket.IO connection to the `/advising-chat` namespace per signed-in account (REQ 156).
// The session cookie authenticates the handshake; no identity is ever sent by the client.

let current = { socket: null, ownerId: null };
const listeners = new Set();
const notify = () => listeners.forEach(listener => listener());

function openChatSocket(ownerId) {
  if (current.socket && current.ownerId === ownerId) return current.socket;
  closeChatSocket();
  const socket = io('/advising-chat', { withCredentials: true, reconnectionDelayMax: 10000 });
  current = { socket, ownerId };
  notify();
  return socket;
}

export function closeChatSocket() {
  if (!current.socket) return;
  current.socket.disconnect();
  current = { socket: null, ownerId: null };
  notify();
}

const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
const getSocket = () => current.socket;

// Keeps the shared connection open while `ownerId` is set (null closes it).
export function useChatSocket(ownerId) {
  useEffect(() => {
    if (!ownerId) return undefined;
    openChatSocket(ownerId);
    return () => closeChatSocket();
  }, [ownerId]);
  return useSyncExternalStore(subscribe, getSocket, () => null);
}

// 'connecting' | 'connected' | 'reconnecting' | 'ended' (session over) | 'offline'
export function useChatConnection(socket) {
  const [state, setState] = useState({ socket: null, status: 'connecting' });
  useEffect(() => {
    if (!socket) return undefined;
    const set = status => setState({ socket, status });
    const onConnect = () => set('connected');
    const onDisconnect = reason => set(reason === 'io server disconnect' ? 'ended' : reason === 'io client disconnect' ? 'offline' : 'reconnecting');
    const onError = error => set(socket.active ? 'reconnecting' : error?.data?.code === 'UNAUTHENTICATED' ? 'ended' : 'offline');
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onError);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onError);
    };
  }, [socket]);
  if (!socket) return 'offline';
  if (state.socket !== socket) return socket.connected ? 'connected' : 'connecting';
  return socket.connected ? 'connected' : state.status;
}

// Emits with an acknowledgement; rejects on timeout so callers can mark a message as failed and retry
// (retries reuse the same clientMessageId, so the server never stores a duplicate).
export function emitWithAck(socket, event, payload, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (!socket?.connected) {
      reject(Object.assign(new Error('Not connected to messaging.'), { offline: true }));
      return;
    }
    socket.timeout(timeoutMs).emit(event, payload, (error, ack) => {
      if (error) reject(Object.assign(new Error('The server did not respond. Try again.'), { offline: true }));
      else if (!ack?.ok) reject(Object.assign(new Error(ack?.message || 'The request failed.'), { status: ack?.status, code: ack?.code }));
      else resolve(ack);
    });
  });
}

// REQ 157/162: total unread private messages for the navigation badge, refreshed on live events.
export function useChatUnread(socket, enabled) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!socket || !enabled) return undefined;
    let active = true;
    let timer = null;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        api('/advising-chat/unread-count').then(data => {
          if (active && Number.isFinite(data?.unreadCount)) setUnread(data.unreadCount);
        }).catch(() => {});
      }, 250);
    };
    const events = ['connect', 'conversation:updated', 'message:read'];
    events.forEach(event => socket.on(event, refresh));
    refresh();
    return () => {
      active = false;
      clearTimeout(timer);
      events.forEach(event => socket.off(event, refresh));
    };
  }, [socket, enabled]);
  return socket && enabled ? unread : 0;
}
