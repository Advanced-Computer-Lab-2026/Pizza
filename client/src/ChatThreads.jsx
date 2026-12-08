import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from './api';
import { formatDayLabel, formatMessageTime, latestIncomingUnreadId, mergeMessages, newClientMessageId } from './chatState';
import { applyThreadRead, awaitingLabel, filterThreads, findOpenThread, groupShareable, isCardMessage, threadTone } from './chatContext';
import { RecordCard } from './ChatContextUI';
import { useResolvedCards } from './chatContextHooks';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { showToast } from './ui/feedback';

// Feature 4 — request-specific discussion threads alongside the general chat (REQ 161). Owner: Zeyad.
// A thread tracks whose reply is awaited and can be resolved or reopened by either participant.
// Its status is separate from the formal request decision: resolving never approves anything.

const sameRecord = (a, b) => Boolean(a && b && a.entityType === b.entityType && a.entityId === b.entityId);

function ThreadStatus({ thread, viewerRole }) {
  return <span className="ctx-status" data-tone={threadTone(thread, viewerRole)}>{awaitingLabel(thread, viewerRole)}</span>;
}

function ThreadList({ threadsState, viewer, onSelect, onCreate }) {
  const [filter, setFilter] = useState('open');
  const shown = filterThreads(threadsState.threads, filter);
  const { counts } = threadsState;
  return <>
    <div className="ctx-drawer-toolbar">
      <div className="ctx-segmented" role="group" aria-label="Show discussions">
        {[['open', `Open (${counts.open})`], ['resolved', `Resolved (${counts.resolved})`], ['all', 'All']].map(([value, label]) =>
          <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
      </div>
      <ActionButton type="button" className="primary" icon="plus" showLabel onClick={onCreate}>New discussion</ActionButton>
    </div>
    {threadsState.loading ? <LoadingIndicator label="Loading discussions" />
      : threadsState.error ? <p className="alert error" role="alert">{threadsState.error}</p>
        : !shown.length ? <div className="ctx-empty">
          <Icon name="chat" size={26} />
          <p>{filter === 'resolved' ? 'No resolved discussions yet.' : 'No open discussions. Start one about a request, payment or schedule to keep it separate from the general chat.'}</p>
        </div>
          : <ul className="ctx-thread-list">
            {shown.map(thread => <li key={thread.id}>
              <button type="button" className="ctx-thread-item" onClick={() => onSelect(thread.id)} data-unread={thread.unreadCount > 0}>
                <span className="ctx-thread-row">
                  <strong>{thread.title}</strong>
                  {thread.unreadCount > 0 && <span className="ctx-badge" aria-label={`${thread.unreadCount} unread`}>{thread.unreadCount}</span>}
                </span>
                <span className="ctx-thread-row">
                  <small>{thread.categoryLabel} · {thread.messageCount} message{thread.messageCount === 1 ? '' : 's'}
                    {thread.lastMessageAt ? ` · ${formatDayLabel(thread.lastMessageAt)}` : ''}</small>
                  <ThreadStatus thread={thread} viewerRole={viewer.role} />
                </span>
              </button>
            </li>)}
          </ul>}
  </>;
}

function NewThreadForm({ conversationId, preset, threads, onCancel, onCreated, onExisting }) {
  const [records, setRecords] = useState({ loading: true, items: [] });
  const [reference, setReference] = useState(preset ? `${preset.entityType}:${preset.entityId}` : '');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api(`/advising-context/conversations/${conversationId}/shareable`)
      .then(data => { if (active) setRecords({ loading: false, items: (data.records || []).filter(record => record.shareable) }); })
      .catch(() => { if (active) setRecords({ loading: false, items: [] }); });
    return () => { active = false; };
  }, [conversationId]);

  async function submit(event) {
    event.preventDefault();
    if (!body.trim()) return;
    const [entityType, entityId] = reference ? reference.split(':') : [];
    if (!entityType && !title.trim()) {
      showToast('Give a general discussion a short title, or choose a record to discuss.', 'error');
      return;
    }
    setBusy(true);
    try {
      const data = await api(`/advising-context/conversations/${conversationId}/threads`, {
        method: 'POST', notify: false,
        body: { title: title.trim(), body: body.trim(), clientMessageId: newClientMessageId(), ...(entityType ? { reference: { entityType, entityId } } : {}) }
      });
      showToast('Discussion started.');
      onCreated(data.thread.id, data.message);
    } catch (error) {
      if (error.status === 409 && entityType && /already exists/i.test(error.message)) {
        showToast('An open discussion about this record already exists, so it was opened instead.');
        onExisting({ entityType, entityId });
      } else showToast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const groups = groupShareable(records.items);
  const [chosenType, chosenId] = reference ? reference.split(':') : [];
  // REQ 161: one open discussion per record. Point to it instead of letting the user start a second one.
  const existing = chosenType ? findOpenThread(threads, { entityType: chosenType, entityId: chosenId }) : null;
  return <form className="ctx-new-thread" onSubmit={submit}>
    <button type="button" className="ctx-link" onClick={onCancel}><Icon name="arrow" size={14} />All discussions</button>
    <h3>New discussion</h3>
    <label className="ctx-field">
      <span>About</span>
      <select value={reference} onChange={event => setReference(event.target.value)} disabled={records.loading}>
        <option value="">General advising question (no record)</option>
        {groups.map(group => <optgroup key={group.key} label={group.label}>
          {group.records.map(record => <option key={`${record.entityType}:${record.entityId}`} value={`${record.entityType}:${record.entityId}`}>
            {record.title} — {record.statusLabel}{findOpenThread(threads, record) ? ' (open discussion)' : ''}
          </option>)}
        </optgroup>)}
      </select>
    </label>
    {existing && <div className="ctx-existing" role="status">
      <Icon name="chat" size={16} />
      <span>This record already has an open discussion, “{existing.title}”. Continue it there instead of starting another.</span>
      <ActionButton type="button" className="secondary" icon="forward" showLabel onClick={() => onExisting({ entityType: chosenType, entityId: chosenId })}>Go to discussion</ActionButton>
    </div>}
    <label className="ctx-field">
      <span>Title {reference ? '(optional — defaults to the record name)' : ''}</span>
      <input type="text" maxLength={120} value={title} onChange={event => setTitle(event.target.value)}
        placeholder={reference ? 'e.g. Lab timing for this request' : 'e.g. Question about next semester'} />
    </label>
    <label className="ctx-field">
      <span>First message</span>
      <textarea rows={4} maxLength={4000} required value={body} onChange={event => setBody(event.target.value)}
        placeholder="Describe what you want to discuss…" />
    </label>
    <p className="ctx-hint">The other participant is notified immediately. Resolving a discussion later does not approve or reject the record.</p>
    <div className="ctx-form-actions">
      <ActionButton type="button" className="secondary" onClick={onCancel}>Cancel</ActionButton>
      <ActionButton type="submit" className="primary" icon="send" showLabel loading={busy} disabled={busy || !body.trim() || Boolean(existing)}>Start discussion</ActionButton>
    </div>
  </form>;
}

function ThreadDetail({ threadId, conversationId, viewer, socket, onBack, onOpenRecord, onPreview, onShareInThread, onChanged }) {
  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [view, setView] = useState({ loading: true, error: '' });
  const [hasMore, setHasMore] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const listRef = useRef(null);
  const readRequested = useRef(null);
  const stickBottom = useRef(true);
  const { cards } = useResolvedCards(conversationId, messages);

  const loadThread = useCallback(() => api(`/advising-context/threads/${threadId}`)
    .then(data => setThread(data.thread)), [threadId]);

  useEffect(() => {
    let active = true;
    Promise.all([api(`/advising-context/threads/${threadId}`), api(`/advising-context/threads/${threadId}/messages`)])
      .then(([threadData, messageData]) => {
        if (!active) return;
        setThread(threadData.thread);
        stickBottom.current = true;
        setMessages(mergeMessages([], messageData.messages));
        setHasMore(Boolean(messageData.hasMoreBefore));
        setView({ loading: false, error: '' });
        // Sync the list's unread count even when the main chat already marked these messages read.
        onChanged?.();
      })
      .catch(error => { if (active) setView({ loading: false, error: error.message }); });
    return () => { active = false; };
    // onChanged is a stable reload callback; reloading only when the thread changes is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);

  // Live: new thread messages, status changes and read receipts.
  useEffect(() => {
    if (!socket) return undefined;
    const onNew = ({ message }) => {
      if (message?.thread !== threadId) return;
      stickBottom.current = true;
      setMessages(current => mergeMessages(current, [message]));
    };
    const onUpdated = payload => { if (payload.threadId === threadId) loadThread().catch(() => {}); };
    const onRead = payload => { if (payload.threadId === threadId) setMessages(current => applyThreadRead(current, payload)); };
    const onConnect = () => {
      api(`/advising-context/threads/${threadId}/messages`).then(data => setMessages(current => mergeMessages(current, data.messages))).catch(() => {});
      loadThread().catch(() => {});
    };
    socket.on('message:new', onNew);
    socket.on('thread:updated', onUpdated);
    socket.on('thread:read', onRead);
    socket.on('connect', onConnect);
    return () => {
      socket.off('message:new', onNew);
      socket.off('thread:updated', onUpdated);
      socket.off('thread:read', onRead);
      socket.off('connect', onConnect);
    };
  }, [socket, threadId, loadThread]);

  // Read receipts for this thread only, while it is visible.
  useEffect(() => {
    if (view.loading) return;
    const upToMessageId = latestIncomingUnreadId(messages, viewer.id);
    if (!upToMessageId || readRequested.current === upToMessageId || document.visibilityState !== 'visible') return;
    readRequested.current = upToMessageId;
    api(`/advising-context/threads/${threadId}/read`, { method: 'POST', body: { upToMessageId }, notify: false })
      .then(result => {
        if (result.readAt) setMessages(current => current.map(message => message.id && message.sender !== viewer.id && !message.readAt && message.id <= upToMessageId ? { ...message, readAt: result.readAt } : message));
        onChanged?.();
      })
      .catch(() => { readRequested.current = null; });
  }, [messages, view.loading, threadId, viewer.id, onChanged]);

  useLayoutEffect(() => {
    if (stickBottom.current && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    stickBottom.current = false;
  }, [messages]);

  async function loadOlder() {
    const oldest = messages.find(message => message.id)?.id;
    if (!oldest) return;
    try {
      const data = await api(`/advising-context/threads/${threadId}/messages?before=${oldest}`);
      setMessages(current => mergeMessages(current, data.messages));
      setHasMore(Boolean(data.hasMoreBefore));
    } catch (error) {
      showToast(error.message, 'error');
    }
  }

  async function send(event) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const data = await api(`/advising-context/threads/${threadId}/messages`, {
        method: 'POST', notify: false, body: { body, clientMessageId: newClientMessageId() }
      });
      stickBottom.current = true;
      setMessages(current => mergeMessages(current, [data.message]));
      setDraft('');
      loadThread().catch(() => {});
    } catch (error) {
      showToast(error.message, 'error');
      if (error.status === 409) loadThread().catch(() => {});
    } finally {
      setSending(false);
    }
  }

  async function changeStatus(action) {
    setStatusBusy(true);
    try {
      const data = await api(`/advising-context/threads/${threadId}/${action}`, { method: 'POST', notify: false });
      setThread(data.thread);
      showToast(action === 'resolve' ? 'Discussion marked as resolved.' : 'Discussion reopened.');
      onChanged?.();
    } catch (error) {
      showToast(error.message, 'error');
      loadThread().catch(() => {});
    } finally {
      setStatusBusy(false);
    }
  }

  if (view.loading) return <LoadingIndicator label="Opening discussion" />;
  if (view.error) {
    return <div className="ctx-empty">
      <p className="alert error" role="alert">{view.error}</p>
      <ActionButton type="button" className="secondary" icon="arrow" onClick={onBack}>Back to discussions</ActionButton>
    </div>;
  }
  const resolved = thread.status === 'Resolved';
  return <div className="ctx-thread">
    <header className="ctx-thread-head">
      <button type="button" className="ctx-link" onClick={onBack}><Icon name="arrow" size={14} />All discussions</button>
      <div className="ctx-thread-title">
        <h3>{thread.title}</h3>
        <p>{thread.categoryLabel} · opened by {thread.openedByName} · {formatDayLabel(thread.createdAt)}</p>
      </div>
      <div className="ctx-thread-state">
        <ThreadStatus thread={thread} viewerRole={viewer.role} />
        {resolved
          ? <ActionButton type="button" className="secondary" icon="refresh" showLabel loading={statusBusy} disabled={statusBusy} onClick={() => changeStatus('reopen')}>Reopen</ActionButton>
          : <ActionButton type="button" className="primary" icon="check" showLabel loading={statusBusy} disabled={statusBusy} onClick={() => changeStatus('resolve')}>Resolve</ActionButton>}
      </div>
    </header>
    {thread.card && <div className="ctx-thread-record">
      <RecordCard card={thread.card} onOpen={onOpenRecord} onPreview={onPreview} compact />
    </div>}
    <p className="ctx-hint ctx-thread-note">
      <Icon name="shield" size={13} /> Discussion status is separate from the request decision{resolved && thread.resolvedByName ? ` · resolved by ${thread.resolvedByName}` : ''}.
      <button type="button" className="ctx-link" onClick={() => setShowHistory(value => !value)}>{showHistory ? 'Hide history' : 'Show history'}</button>
    </p>
    {showHistory && <ol className="ctx-history">
      {thread.history.map((event, index) => <li key={index}>
        <time dateTime={event.at}>{formatDayLabel(event.at)} {formatMessageTime(event.at)}</time>
        <span>{({ Opened: 'Opened', AwaitingAdvisor: 'Now awaiting the advisor', AwaitingStudent: 'Now awaiting the student', Resolved: 'Resolved', Reopened: 'Reopened' })[event.action] || event.action} · {event.byName}</span>
      </li>)}
    </ol>}
    <div className="ctx-thread-messages" ref={listRef} role="log" aria-label="Discussion messages">
      {hasMore && <button type="button" className="ctx-link ctx-older" onClick={loadOlder}>Load earlier messages</button>}
      {messages.map(message => {
        const own = message.sender === viewer.id;
        return <article key={message.id || message.clientMessageId} className="chat-message" data-own={own}>
          <div className="chat-bubble">
            {isCardMessage(message) && (sameRecord(message.reference, thread.reference)
              // The discussion's own record is already shown live above the messages.
              ? <p className="ctx-shared-note"><Icon name="inbox" size={13} />Shared the record above</p>
              : <RecordCard card={cards[message.id]} onOpen={onOpenRecord} onPreview={onPreview} compact />)}
            {message.body && <p className="chat-body">{message.body}</p>}
          </div>
          <footer className="chat-meta">
            <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
            {own && <span className="chat-status" data-status={message.readAt ? 'read' : 'sent'}>{message.readAt ? `Read ${formatMessageTime(message.readAt)}` : 'Sent'}</span>}
          </footer>
        </article>;
      })}
    </div>
    {resolved ? <div className="ctx-resolved-bar">
      <Icon name="check" size={16} /><span>This discussion is resolved. Reopen it to add messages.</span>
    </div> : <form className="ctx-thread-composer" onSubmit={send}>
      <button type="button" className="chat-icon-button" title="Share a record in this discussion" aria-label="Share a record in this discussion"
        onClick={() => onShareInThread(threadId)}><Icon name="inbox" size={18} /></button>
      <label className="chat-sr-only" htmlFor={`thread-input-${threadId}`}>Reply in discussion</label>
      <textarea id={`thread-input-${threadId}`} rows={1} maxLength={4000} value={draft} placeholder="Reply in this discussion…"
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) send(event); }} />
      <button type="submit" className="chat-send" disabled={!draft.trim() || sending} aria-label="Send reply"><Icon name="send" size={17} /></button>
    </form>}
  </div>;
}

// Side drawer hosting the list, the new-discussion form and a single discussion.
export default function ThreadsDrawer({ conversation, viewer, socket, threadsState, panel, onPanel, onClose, onOpenRecord, onPreview, onShareInThread, onMessage }) {
  const closeRef = useRef(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape' && !document.querySelector('dialog[open]')) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  function openExisting(reference) {
    const match = findOpenThread(threadsState.threads, reference);
    threadsState.reload();
    onPanel(match ? { threadId: match.id } : { view: 'list' });
  }

  return <aside className="ctx-drawer" aria-label="Discussions">
    <header className="ctx-drawer-head">
      <div>
        <h2><Icon name="chat" size={18} />Discussions</h2>
        <p>Request-specific threads with {conversation.counterpart.fullName}</p>
      </div>
      <button ref={closeRef} type="button" className="chat-icon-button" aria-label="Close discussions" onClick={onClose}><Icon name="close" size={18} /></button>
    </header>
    <div className="ctx-drawer-body">
      {panel.threadId ? <ThreadDetail key={panel.threadId} threadId={panel.threadId} conversationId={conversation.id} viewer={viewer} socket={socket}
        onBack={() => onPanel({ view: 'list' })} onOpenRecord={onOpenRecord} onPreview={onPreview} onShareInThread={onShareInThread}
        onChanged={threadsState.reload} />
        : panel.view === 'new' ? <NewThreadForm conversationId={conversation.id} preset={panel.reference} threads={threadsState.threads}
          onCancel={() => onPanel({ view: 'list' })} onExisting={openExisting}
          onCreated={(threadId, message) => { onMessage?.(message); threadsState.reload(); onPanel({ threadId }); }} />
          : <ThreadList threadsState={threadsState} viewer={viewer} onSelect={threadId => onPanel({ threadId })}
            onCreate={() => onPanel({ view: 'new' })} />}
    </div>
  </aside>;
}

