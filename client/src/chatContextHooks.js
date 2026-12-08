import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { unresolvedCardIds } from './chatContext';

// Feature 4 (Zeyad) data hooks for record cards (REQ 159/160) and discussion threads (REQ 161).

const REFRESH_AFTER_MS = 30000;

// Resolves card messages in batches and refreshes them when the tab regains focus (live status).
export function useResolvedCards(conversationId, messages) {
  const [cards, setCards] = useState({});
  const inFlight = useRef(new Set());
  const lastRefresh = useRef(0);
  const latest = useRef(messages);
  useEffect(() => { latest.current = messages; }, [messages]);

  const resolve = useCallback(async ids => {
    const wanted = ids.filter(id => !inFlight.current.has(id)).slice(0, 60);
    if (!wanted.length) return;
    wanted.forEach(id => inFlight.current.add(id));
    try {
      const data = await api(`/advising-context/conversations/${conversationId}/cards/resolve`, {
        method: 'POST', body: { messageIds: wanted }, notify: false, readOnly: true
      });
      setCards(current => ({ ...current, ...(data.cards || {}) }));
    } catch {
      // Cards fall back to a "could not load" state; the next refresh retries.
      setCards(current => ({ ...current, ...Object.fromEntries(wanted.map(id => [id, current[id] || { failed: true }])) }));
    } finally {
      wanted.forEach(id => inFlight.current.delete(id));
    }
  }, [conversationId]);

  useEffect(() => {
    const ids = unresolvedCardIds(messages, cards);
    if (ids.length) resolve(ids);
  }, [messages, cards, resolve]);

  const refresh = useCallback(() => {
    const ids = latest.current.filter(message => message.id && message.reference).map(message => message.id);
    lastRefresh.current = Date.now();
    if (ids.length) resolve(ids.slice(-60));
  }, [resolve]);

  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRefresh.current > REFRESH_AFTER_MS) refresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refresh]);

  return { cards, refresh };
}

// Thread list for one conversation, kept live from socket events.
export function useThreads(conversationId, socket) {
  const [state, setState] = useState({ loading: true, threads: [], counts: { open: 0, awaitingYou: 0, resolved: 0, unread: 0 }, error: '' });
  const [key, setKey] = useState(0);
  const reload = useCallback(() => setKey(value => value + 1), []);

  useEffect(() => {
    let active = true;
    api(`/advising-context/conversations/${conversationId}/threads`)
      .then(data => { if (active) setState({ loading: false, threads: data.threads, counts: data.counts, error: '' }); })
      .catch(error => { if (active) setState(current => ({ ...current, loading: false, error: error.message })); });
    return () => { active = false; };
  }, [conversationId, key]);

  useEffect(() => {
    if (!socket) return undefined;
    let timer = null;
    const soon = () => { clearTimeout(timer); timer = setTimeout(reload, 150); };
    const onThread = payload => { if (payload.conversationId === conversationId) soon(); };
    const onMessage = ({ conversationId: id, message }) => { if (id === conversationId && message?.thread) soon(); };
    socket.on('thread:updated', onThread);
    socket.on('thread:read', onThread);
    // Messages read in the main chat include thread messages, so unread counts must refresh then too.
    socket.on('message:read', onThread);
    socket.on('conversation:updated', onThread);
    socket.on('message:new', onMessage);
    socket.on('connect', soon);
    return () => {
      clearTimeout(timer);
      socket.off('thread:updated', onThread);
      socket.off('thread:read', onThread);
      socket.off('message:read', onThread);
      socket.off('conversation:updated', onThread);
      socket.off('message:new', onMessage);
      socket.off('connect', soon);
    };
  }, [socket, conversationId, reload]);

  return { ...state, reload };
}

