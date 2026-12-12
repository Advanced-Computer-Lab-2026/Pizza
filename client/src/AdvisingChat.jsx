import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { useChatConnection } from './chatSocket';
import { applyConversationUpdate, sortInbox } from './chatState';
import ChatConversation from './ChatConversation';
import ChatInbox from './ChatInbox';
import CommunicationHeader from './CommunicationHeader';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import './AdvisingChat.css';

// Messages page (REQ 156-158, 162). Advising students see their one private conversation with their
// assigned advisor; advisors get a searchable inbox of their assigned students beside the conversation.
export default function AdvisingChat({ profile, socket, onOpenRecord }) {
  const connection = useChatConnection(socket);
  const viewer = { id: profile.id, role: profile.role };
  const advisor = profile.role === 'Advisor';
  return <section className="chat-workspace" aria-labelledby="chat-workspace-title">
    <CommunicationHeader title="Messages" titleId="chat-workspace-title" icon="chat"
      description={advisor ? 'Conversations with your assigned students' : 'Conversation with your assigned advisor'}>
      <span className="chat-privacy"><Icon name="shield" size={15} />Private advising</span>
    </CommunicationHeader>
    {advisor ? <AdvisorMessages viewer={viewer} socket={socket} connection={connection} onOpenRecord={onOpenRecord} />
      : <StudentMessages viewer={viewer} socket={socket} connection={connection} onOpenRecord={onOpenRecord} />}
  </section>;
}

function StudentMessages({ viewer, socket, connection, onOpenRecord }) {
  const [state, setState] = useState({ loading: true, conversation: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api('/advising-chat/conversations', { method: 'POST', body: {}, notify: false, readOnly: true })
      .then(data => { if (active) setState({ loading: false, conversation: data.conversation, error: null }); })
      .catch(error => { if (active) setState({ loading: false, conversation: null, error }); });
    return () => { active = false; };
  }, [attempt]);

  // A reassignment closes the old conversation; reopening finds the current advisor (or explains why not).
  const reopen = useCallback(() => {
    setState({ loading: true, conversation: null, error: null });
    setAttempt(value => value + 1);
  }, []);

  if (state.loading) return <div className="chat-shell chat-shell-single"><div className="chat-empty"><LoadingIndicator label="Opening your conversation" /></div></div>;
  if (state.error) {
    const expected = [403, 409].includes(state.error.status);
    return <div className="chat-shell chat-shell-single"><div className="chat-empty">
      <Icon name={expected ? 'people' : 'chat'} size={30} />
      <h3>{expected ? 'Messaging is not available yet' : 'Your conversation could not be opened'}</h3>
      <p>{state.error.message}</p>
      {!expected && <ActionButton type="button" className="secondary" onClick={reopen}>Retry</ActionButton>}
    </div></div>;
  }
  return <div className="chat-shell chat-shell-single">
    <ChatConversation key={state.conversation.id} conversation={state.conversation} viewer={viewer} socket={socket}
      connection={connection} onUnavailable={reopen} onOpenRecord={onOpenRecord} />
  </div>;
}

function AdvisorMessages({ viewer, socket, connection, onOpenRecord }) {
  const [inbox, setInbox] = useState({ items: [], totalAssigned: 0, loading: true, error: '' });
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState(null);
  const itemsRef = useRef(inbox.items);

  useEffect(() => { itemsRef.current = inbox.items; }, [inbox.items]);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    api('/advising-chat/inbox' + (query ? '?search=' + encodeURIComponent(query) : ''))
      .then(data => { if (active) setInbox({ items: sortInbox(data.items), totalAssigned: data.totalAssigned, loading: false, error: '' }); })
      .catch(error => { if (active) setInbox(current => ({ ...current, loading: false, error: error.message || 'Your inbox could not be loaded.' })); });
    return () => { active = false; };
  }, [query, reloadKey]);

  const reloadInbox = useCallback(() => setReloadKey(value => value + 1), []);

  // REQ 162: live ordering, previews and unread counts.
  useEffect(() => {
    if (!socket) return undefined;
    let timer = null;
    const refetch = () => {
      clearTimeout(timer);
      timer = setTimeout(reloadInbox, 200);
    };
    const onUpdated = update => {
      if (!itemsRef.current.some(item => item.conversationId === update.conversationId)) {
        refetch();
        return;
      }
      setInbox(current => ({ ...current, items: applyConversationUpdate(current.items, update) || current.items }));
    };
    socket.on('conversation:updated', onUpdated);
    socket.on('connect', refetch);
    return () => {
      clearTimeout(timer);
      socket.off('conversation:updated', onUpdated);
      socket.off('connect', refetch);
    };
  }, [socket, reloadInbox]);

  function changeSearch(value) {
    setSearch(value);
    setInbox(current => ({ ...current, loading: true, error: '' }));
  }

  async function select(item) {
    const profileId = item.student.profileId;
    setSelected({ profileId, conversation: null, loading: true, error: '' });
    try {
      const data = await api('/advising-chat/conversations', { method: 'POST', body: { studentProfileId: profileId }, notify: false, readOnly: true });
      setSelected(current => current?.profileId === profileId ? { profileId, conversation: data.conversation, loading: false, error: '' } : current);
      if (!item.conversationId) reloadInbox();
    } catch (error) {
      setSelected(current => current?.profileId === profileId ? { profileId, conversation: null, loading: false, error: error.message } : current);
      if (error.status === 404) reloadInbox();
    }
  }

  return <div className="chat-shell" data-view={selected ? 'conversation' : 'inbox'}>
    <ChatInbox items={inbox.items} loading={inbox.loading} error={inbox.error} totalAssigned={inbox.totalAssigned}
      search={search} onSearch={changeSearch} onRetry={() => { setInbox(current => ({ ...current, loading: true, error: '' })); reloadInbox(); }}
      selectedProfileId={selected?.profileId} onSelect={select} viewerId={viewer.id} />
    <div className="chat-pane">
      {!selected ? <div className="chat-empty">
        <Icon name="chat" size={32} />
        <h3>Select a student</h3>
        <p>Choose an assigned advising student from the inbox to read and reply to your private conversation.</p>
      </div> : selected.loading ? <div className="chat-empty"><LoadingIndicator label="Opening conversation" /></div>
        : selected.error ? <div className="chat-empty">
          <p className="alert error" role="alert">{selected.error}</p>
          <ActionButton type="button" className="secondary" icon="arrow" onClick={() => setSelected(null)}>Back to inbox</ActionButton>
        </div> : <ChatConversation key={selected.conversation.id} conversation={selected.conversation} viewer={viewer}
          socket={socket} connection={connection} onUnavailable={reloadInbox} onBack={() => setSelected(null)} onOpenRecord={onOpenRecord} />}
    </div>
  </div>;
}
