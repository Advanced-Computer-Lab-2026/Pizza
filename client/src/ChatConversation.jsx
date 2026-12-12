import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, apiDownload, apiUpload, saveFile } from './api';
import { emitWithAck } from './chatSocket';
import {
  ATTACHMENT_ACCEPT, MESSAGE_MAX_LENGTH, applyReadReceipt, attachmentProblem, canPreviewAttachment, formatDayLabel,
  formatFileSize, formatMessageTime, groupByDay, initials, lastConfirmedId, latestIncomingUnreadId, markPendingFailed,
  markPendingSending, mergeMessages, messageStatus, newClientMessageId, pendingMessage, removePending, unreadIncoming
} from './chatState';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { askToConfirm, showToast } from './ui/feedback';
import { deleteSavedResponseTemplate } from './responseTemplateActions';
// REQ 159-161 (Zeyad): live record/schedule cards and request-specific discussion threads.
import { applyThreadRead, findOpenThread, isCardMessage } from './chatContext';
import { RecordCard, SchedulePreviewDialog, SharePicker } from './ChatContextUI';
import ThreadsDrawer from './ChatThreads';
import { useResolvedCards, useThreads } from './chatContextHooks';

// REQ 156-158: one private advising conversation (history, live messages, read receipts,
// typing indicators and document attachments).

const PAGE_SIZE = 30;
const CAPTION_MAX = 500;
const TYPING_REFRESH_MS = 3000;
const TYPING_IDLE_MS = 2500;

const connectionLabels = {
  connected: 'Live',
  connecting: 'Connecting…',
  reconnecting: 'Reconnecting…',
  offline: 'Offline',
  ended: 'Session ended'
};

function DeliveryStatus({ message, onRetry, onDiscard }) {
  const status = messageStatus(message);
  if (status === 'sending') return <span className="chat-status" data-status="sending">Sending…</span>;
  if (status === 'failed') {
    return <span className="chat-status" data-status="failed" role="alert">
      <span>{message.error || 'Not sent.'}</span>
      <button type="button" className="chat-link-button" onClick={() => onRetry(message)}>Retry</button>
      <button type="button" className="chat-link-button" onClick={() => onDiscard(message)}>Discard</button>
    </span>;
  }
  if (status === 'read') {
    return <span className="chat-status" data-status="read" title={`Read ${formatMessageTime(message.readAt)}`}>
      <Icon name="check" size={13} /><Icon name="check" size={13} className="chat-second-tick" />Read {formatMessageTime(message.readAt)}
    </span>;
  }
  return <span className="chat-status" data-status="sent"><Icon name="check" size={13} />Sent</span>;
}

function AttachmentCard({ attachment, onOpen, onDownload }) {
  if (!attachment.id) {
    return <div className="chat-attachment" data-pending="true"><Icon name="file" size={20} /><span className="chat-attachment-name">{attachment.name}</span></div>;
  }
  return <div className="chat-attachment">
    <Icon name="file" size={20} />
    <span className="chat-attachment-copy">
      <span className="chat-attachment-name" title={attachment.name}>{attachment.name}</span>
      <span className="chat-attachment-meta">{(attachment.extension || '').toUpperCase()} · {formatFileSize(attachment.size)}</span>
    </span>
    <span className="chat-attachment-actions">
      {canPreviewAttachment(attachment) && <button type="button" className="chat-icon-button" onClick={() => onOpen(attachment)}
        aria-label={`Open ${attachment.name}`} title="Open in a new tab"><Icon name="external" size={16} /></button>}
      <button type="button" className="chat-icon-button" onClick={() => onDownload(attachment)}
        aria-label={`Download ${attachment.name}`} title="Download"><Icon name="download" size={16} /></button>
    </span>
  </div>;
}

export default function ChatConversation({ conversation, viewer, socket, connection, onUnavailable, onBack, onOpenRecord }) {
  const conversationId = conversation.id;
  const counterpart = conversation.counterpart;
  const basePath = `/advising-chat/conversations/${conversationId}`;
  const [messages, setMessages] = useState([]);
  const [view, setView] = useState({ loading: true, error: '', unavailable: false });
  const [hasMoreBefore, setHasMoreBefore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [firstUnreadId, setFirstUnreadId] = useState(null);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templateForm, setTemplateForm] = useState(null);
  const [templateError, setTemplateError] = useState('');
  const [templateSaving, setTemplateSaving] = useState(false);
  const [templateDeleting, setTemplateDeleting] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const listRef = useRef(null);
  const fileInputRef = useRef(null);
  const composerRef = useRef(null);
  const uploads = useRef(new Map());
  const typingSignal = useRef({ active: false, lastStart: 0, stopTimer: null });
  const readRequested = useRef(null);
  const scrollMode = useRef(null);
  const latestMessages = useRef(messages);
  const live = connection === 'connected';
  const ended = connection === 'ended';
  // REQ 159-161 context state.
  const [picker, setPicker] = useState(null);
  const [previewId, setPreviewId] = useState(null);
  const [panel, setPanel] = useState(null);
  const threadsState = useThreads(conversationId, socket);
  const { cards } = useResolvedCards(conversationId, messages);
  const threadTitles = new Map(threadsState.threads.map(thread => [thread.id, thread.title]));

  useEffect(() => { latestMessages.current = messages; }, [messages]);

  const markUnavailable = useCallback(() => {
    setView({ loading: false, error: '', unavailable: true });
    onUnavailable?.();
  }, [onUnavailable]);

  // Latest page of history (also used by Retry).
  useEffect(() => {
    let active = true;
    api(`${basePath}/messages?limit=${PAGE_SIZE}`).then(data => {
      if (!active) return;
      scrollMode.current = 'bottom';
      setMessages(current => mergeMessages(current, data.messages));
      setHasMoreBefore(Boolean(data.hasMoreBefore));
      setFirstUnreadId(unreadIncoming(data.messages, viewer.id)[0]?.id || null);
      setView({ loading: false, error: '', unavailable: false });
    }).catch(error => {
      if (!active) return;
      if (error.status === 404) markUnavailable();
      else setView({ loading: false, error: error.message || 'Messages could not be loaded.', unavailable: false });
    });
    return () => { active = false; };
  }, [basePath, viewer.id, reloadKey, markUnavailable]);

  const stopTypingSignal = useCallback(() => {
    const signal = typingSignal.current;
    clearTimeout(signal.stopTimer);
    if (signal.active && socket?.connected) socket.emit('typing:stop', { conversationId });
    signal.active = false;
  }, [socket, conversationId]);

  // Join on every (re)connection, then fetch anything sent while this tab was disconnected.
  useEffect(() => {
    if (!live || !socket) return undefined;
    let active = true;
    emitWithAck(socket, 'conversation:join', { conversationId }).then(async () => {
      // A typing state from before a disconnect may be stale, so it is cleared on (re)join.
      if (active) setTyping(false);
      let after = lastConfirmedId(latestMessages.current);
      for (let page = 0; after && active && page < 10; page++) {
        const data = await api(`${basePath}/messages?after=${after}&limit=50`);
        if (!active) return;
        setMessages(current => mergeMessages(current, data.messages));
        if (!data.hasMoreAfter || !data.messages.length) break;
        after = data.messages[data.messages.length - 1].id;
      }
    }).catch(error => { if (active && error.status === 404) markUnavailable(); });
    return () => {
      active = false;
      stopTypingSignal();
      if (socket.connected) socket.emit('conversation:leave', { conversationId });
    };
  }, [live, socket, conversationId, basePath, markUnavailable, stopTypingSignal]);

  // Live events for this conversation (delivered only to its verified participants).
  useEffect(() => {
    if (!socket) return undefined;
    const nearBottom = () => {
      const list = listRef.current;
      return !list || list.scrollHeight - list.scrollTop - list.clientHeight < 140;
    };
    const onNew = ({ conversationId: id, message }) => {
      if (id !== conversationId) return;
      if (message.sender === viewer.id || nearBottom()) scrollMode.current = 'bottom';
      setMessages(current => mergeMessages(current, [message]));
      if (message.sender === counterpart.id) setTyping(false);
    };
    const onRead = payload => {
      if (payload.conversationId === conversationId) setMessages(current => applyReadReceipt(current, payload));
    };
    // REQ 161: a thread-only read receipt marks just those messages as read.
    const onThreadRead = payload => {
      if (payload.conversationId === conversationId) setMessages(current => applyThreadRead(current, payload));
    };
    const onTyping = payload => {
      if (payload.conversationId !== conversationId || payload.userId !== counterpart.id) return;
      if (payload.isTyping && nearBottom()) scrollMode.current = 'bottom';
      setTyping(Boolean(payload.isTyping));
    };
    socket.on('message:new', onNew);
    socket.on('message:read', onRead);
    socket.on('typing', onTyping);
    socket.on('thread:read', onThreadRead);
    return () => {
      socket.off('thread:read', onThreadRead);
      socket.off('message:new', onNew);
      socket.off('message:read', onRead);
      socket.off('typing', onTyping);
    };
  }, [socket, conversationId, counterpart.id, viewer.id]);

  // REQ 157: mark the counterpart's messages as read only while this conversation is actually visible.
  useEffect(() => {
    if (view.loading || view.unavailable) return undefined;
    const markRead = () => {
      if (document.visibilityState !== 'visible') return;
      const upToMessageId = latestIncomingUnreadId(latestMessages.current, viewer.id);
      if (!upToMessageId || readRequested.current === upToMessageId) return;
      readRequested.current = upToMessageId;
      const request = socket?.connected
        ? emitWithAck(socket, 'message:read', { conversationId, upToMessageId })
        : api(`${basePath}/read`, { method: 'POST', body: { upToMessageId }, notify: false });
      request.then(result => {
        setMessages(current => applyReadReceipt(current, { readerId: viewer.id, upToMessageId, readAt: result.readAt || new Date().toISOString() }));
      }).catch(error => {
        readRequested.current = null;
        if (error.status === 404) markUnavailable();
      });
    };
    markRead();
    document.addEventListener('visibilitychange', markRead);
    window.addEventListener('focus', markRead);
    return () => {
      document.removeEventListener('visibilitychange', markRead);
      window.removeEventListener('focus', markRead);
    };
  }, [messages, view.loading, view.unavailable, socket, live, conversationId, basePath, viewer.id, markUnavailable]);

  useLayoutEffect(() => {
    const list = listRef.current;
    const mode = scrollMode.current;
    if (!list || !mode) return;
    list.scrollTop = mode === 'bottom' ? list.scrollHeight : list.scrollHeight - mode.fromBottom;
    scrollMode.current = null;
  }, [messages, typing]);

  useEffect(() => () => clearTimeout(typingSignal.current.stopTimer), []);

  async function loadOlder() {
    const oldest = messages.find(message => message.id)?.id;
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    const list = listRef.current;
    try {
      const data = await api(`${basePath}/messages?limit=${PAGE_SIZE}&before=${oldest}`);
      if (list) scrollMode.current = { fromBottom: list.scrollHeight - list.scrollTop };
      setMessages(current => mergeMessages(current, data.messages));
      setHasMoreBefore(Boolean(data.hasMoreBefore));
    } catch (error) {
      if (error.status === 404) markUnavailable();
      else showToast(error.message, 'error');
    } finally {
      setLoadingOlder(false);
    }
  }

  function noteTyping() {
    if (!socket?.connected) return;
    const signal = typingSignal.current;
    const now = Date.now();
    if (!signal.active || now - signal.lastStart > TYPING_REFRESH_MS) {
      socket.emit('typing:start', { conversationId });
      signal.active = true;
      signal.lastStart = now;
    }
    clearTimeout(signal.stopTimer);
    signal.stopTimer = setTimeout(stopTypingSignal, TYPING_IDLE_MS);
  }

  function sendFailed(clientMessageId, error) {
    if (error.status === 404) {
      markUnavailable();
      return;
    }
    setMessages(current => markPendingFailed(current, clientMessageId, error.message || 'Not sent.'));
  }

  async function deliverText(clientMessageId, body) {
    try {
      const result = socket?.connected
        ? await emitWithAck(socket, 'message:send', { conversationId, clientMessageId, body })
        : await api(`${basePath}/messages`, { method: 'POST', body: { body, clientMessageId }, notify: false });
      scrollMode.current = 'bottom';
      setMessages(current => mergeMessages(current, [result.message]));
    } catch (error) {
      sendFailed(clientMessageId, error);
    }
  }

  async function deliverAttachment(clientMessageId) {
    const upload = uploads.current.get(clientMessageId);
    if (!upload) return;
    try {
      const result = await apiUpload(`${basePath}/attachments`, upload.file, {
        'X-File-Name': encodeURIComponent(upload.file.name),
        'X-Client-Message-Id': clientMessageId,
        ...(upload.caption ? { 'X-Message-Caption': encodeURIComponent(upload.caption) } : {})
      });
      uploads.current.delete(clientMessageId);
      scrollMode.current = 'bottom';
      setMessages(current => mergeMessages(current, [result.message]));
    } catch (error) {
      sendFailed(clientMessageId, error);
    }
  }

  function addPending(message) {
    scrollMode.current = 'bottom';
    setMessages(current => mergeMessages([...current, message], []));
    setFirstUnreadId(null);
  }

  function submit(event) {
    event.preventDefault();
    if (ended || view.unavailable) return;
    const body = draft.trim();
    const clientMessageId = newClientMessageId();
    if (file) {
      if (body.length > CAPTION_MAX) {
        showToast(`A caption can be at most ${CAPTION_MAX} characters. Send longer text as a separate message.`, 'error');
        return;
      }
      uploads.current.set(clientMessageId, { file, caption: body });
      addPending(pendingMessage({ clientMessageId, body, sender: viewer.id, senderRole: viewer.role, attachmentName: file.name }));
      setFile(null);
      setDraft('');
      stopTypingSignal();
      deliverAttachment(clientMessageId);
      return;
    }
    if (!body) return;
    if (body.length > MESSAGE_MAX_LENGTH) {
      showToast(`Messages can be at most ${MESSAGE_MAX_LENGTH} characters.`, 'error');
      return;
    }
    addPending(pendingMessage({ clientMessageId, body, sender: viewer.id, senderRole: viewer.role }));
    setDraft('');
    stopTypingSignal();
    deliverText(clientMessageId, body);
    composerRef.current?.focus();
  }

  function retry(message) {
    setMessages(current => markPendingSending(current, message.clientMessageId));
    if (uploads.current.has(message.clientMessageId)) deliverAttachment(message.clientMessageId);
    else deliverText(message.clientMessageId, message.body);
  }

  function discard(message) {
    uploads.current.delete(message.clientMessageId);
    setMessages(current => removePending(current, message.clientMessageId));
  }

  function chooseFile(event) {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen) return;
    const problem = attachmentProblem(chosen);
    setFileError(problem);
    setFile(problem ? null : chosen);
  }

  async function downloadAttachment(attachment) {
    try {
      saveFile(await apiDownload(`/advising-chat/attachments/${attachment.id}`, { filename: attachment.name }));
    } catch (error) {
      showToast(error.message, 'error');
    }
  }

  async function openAttachment(attachment) {
    // Opened synchronously so the browser does not block the tab; filled once the authorized download completes.
    const preview = window.open('', '_blank');
    try {
      const { blob, filename } = await apiDownload(`/advising-chat/attachments/${attachment.id}`, { type: attachment.mimeType, filename: attachment.name });
      if (!preview || preview.closed) {
        saveFile({ blob, filename });
        return;
      }
      const url = URL.createObjectURL(blob);
      preview.opener = null;
      preview.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) {
      preview?.close();
      showToast(error.message, 'error');
    }
  }

  // REQ 159-161 actions.
  function addSharedMessage(message) {
    if (!message) return;
    scrollMode.current = 'bottom';
    setMessages(current => mergeMessages(current, [message]));
  }

  const openRecord = card => { if (card?.open) onOpenRecord?.(card.open); };
  const previewSchedule = card => setPreviewId(card.entityId);

  function discussRecord(card) {
    const reference = { entityType: card.entityType, entityId: card.entityId };
    const existing = findOpenThread(threadsState.threads, reference);
    setPanel(existing ? { threadId: existing.id } : { view: 'new', reference });
  }

  function threadOpened(result) {
    threadsState.reload();
    if (typeof result === 'string') { setPanel({ threadId: result }); return; }
    const existing = findOpenThread(threadsState.threads, result.reference);
    setPanel(existing ? { threadId: existing.id } : { view: 'list' });
  }

  function onComposerKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
  }

  const groups = groupByDay(messages);
  const counterpartSubtitle = counterpart.role === 'Student'
    ? `Advising student · ${counterpart.studentId}`
    : 'Your assigned advisor';
  const showTyping = typing && live;
  const composerDisabled = ended || view.unavailable || view.loading;
  const remaining = MESSAGE_MAX_LENGTH - draft.length;

  async function openTemplates() {
    setTemplatesOpen(true);
    setTemplateError('');
    setTemplatesLoading(true);
    try {
      const data = await api('/advising-chat/templates', { notify: false, readOnly: true });
      setTemplates(data.templates || []);
    } catch (error) {
      setTemplateError(error.message || 'Templates could not be loaded.');
    } finally {
      setTemplatesLoading(false);
    }
  }

  function insertTemplate(template) {
    setDraft(template.body);
    setTemplatesOpen(false);
    setTemplateForm(null);
    requestAnimationFrame(() => composerRef.current?.focus());
  }

  async function saveTemplate() {
    if (!templateForm?.title?.trim() || !templateForm?.body?.trim() || templateSaving) return;
    const editing = templateForm?.id;
    setTemplateSaving(true);
    try {
      const data = await api(editing ? `/advising-chat/templates/${editing}` : '/advising-chat/templates', {
        method: editing ? 'PATCH' : 'POST', body: { title: templateForm.title, body: templateForm.body }, notify: false
      });
      setTemplates(current => editing ? current.map(item => item.id === editing ? data.template : item) : [data.template, ...current]);
      setTemplateForm(null);
      setTemplateError('');
    } catch (error) {
      setTemplateError(error.message || 'Template could not be saved.');
    } finally {
      setTemplateSaving(false);
    }
  }

  async function deleteTemplate(template) {
    if (templateSaving || templateDeleting) return;
    setTemplateDeleting(template.id);
    setTemplateError('');
    try {
      await deleteSavedResponseTemplate(template, {
        confirmDelete: item => askToConfirm(`Delete “${item.title}”? This cannot be undone.`, {
          title: 'Delete saved response?', destructive: true, confirmLabel: 'Delete template'
        }),
        deleteRequest: id => api(`/advising-chat/templates/${id}`, { method: 'DELETE', notify: false }),
        removeTemplate: id => {
          setTemplates(current => current.filter(item => item.id !== id));
          if (templateForm?.id === id) setTemplateForm(null);
        },
        onSuccess: () => showToast('Saved response template deleted.'),
        onError: message => {
          setTemplateError(message);
          showToast(message, 'error');
        }
      });
    } finally {
      setTemplateDeleting(null);
    }
  }

  return <section className="chat-conversation" data-drawer={Boolean(panel)} aria-label={`Conversation with ${counterpart.fullName}`}>
    <header className="chat-conversation-header">
      {onBack && <ActionButton type="button" className="secondary chat-back" icon="arrow" aria-label="Back to inbox" title="Back to inbox" onClick={onBack}><span className="chat-back-label">Back to inbox</span></ActionButton>}
      <span className="chat-avatar" aria-hidden="true">{initials(counterpart.fullName)}</span>
      <div className="chat-conversation-title">
        <h2>{counterpart.fullName}</h2>
        <p>{counterpartSubtitle} · <a href={`mailto:${counterpart.email}`}>{counterpart.email}</a></p>
      </div>
      <div className="chat-conversation-actions">
        <button type="button" className="ctx-header-button" aria-pressed={Boolean(panel)} disabled={view.unavailable}
          onClick={() => setPanel(current => current ? null : { view: 'list' })}
          title={threadsState.counts.unread ? `${threadsState.counts.unread} unread discussion messages` : threadsState.counts.awaitingYou ? `${threadsState.counts.awaitingYou} discussions awaiting your reply` : 'Request-specific discussions'}
          aria-label={`Discussions${threadsState.counts.unread ? `, ${threadsState.counts.unread} unread` : ''}${threadsState.counts.awaitingYou ? `, ${threadsState.counts.awaitingYou} awaiting your reply` : ''}`}>
          <Icon name="chat" size={16} /><span>Discussions</span>
          {(threadsState.counts.unread || 0) > 0
            ? <span className="ctx-badge" data-attention="true">{threadsState.counts.unread}</span>
            : threadsState.counts.awaitingYou > 0 && <span className="ctx-badge" data-dot="true" aria-hidden="true" />}
        </button>
        <span className="chat-connection" data-status={connection} role="status">{connectionLabels[connection] || connection}</span>
      </div>
    </header>

    {ended && <p className="alert error chat-banner" role="alert">Your session has ended. Log in again to continue messaging.</p>}
    {!ended && ['reconnecting', 'offline'].includes(connection) && <p className="chat-banner chat-banner-warning" role="status">
      Live updates are paused. Messages you send are still saved, and new ones will appear when the connection returns.
    </p>}

    {view.unavailable ? <div className="chat-empty">
      <Icon name="shield" size={28} />
      <h3>This conversation is no longer available</h3>
      <p>Private messages are limited to an advising student and their currently assigned advisor.</p>
    </div> : view.loading ? <div className="chat-empty"><LoadingIndicator label="Loading conversation" /></div>
      : view.error ? <div className="chat-empty">
        <p className="alert error" role="alert">{view.error}</p>
        <ActionButton type="button" className="secondary" onClick={() => { setView({ loading: true, error: '', unavailable: false }); setReloadKey(key => key + 1); }}>Retry loading messages</ActionButton>
      </div> : <div className="chat-messages" ref={listRef} role="log" aria-live="polite" aria-relevant="additions" aria-label="Messages">
        {hasMoreBefore && <div className="chat-load-older">
          <ActionButton type="button" className="secondary" onClick={loadOlder} loading={loadingOlder} disabled={loadingOlder} icon="refresh">Load earlier messages</ActionButton>
        </div>}
        {!messages.length && <div className="chat-empty chat-empty-inline">
          <Icon name="chat" size={28} />
          <h3>No messages yet</h3>
          <p>{counterpart.role === 'Student' ? `Start the conversation with ${counterpart.fullName}.` : 'Send your advisor a question about your schedule, requests or plan.'}</p>
        </div>}
        {groups.map(group => <div className="chat-day" key={group.key + group.date}>
          <p className="chat-day-label"><span>{group.key === 'pending' ? 'Sending' : formatDayLabel(group.date)}</span></p>
          {group.messages.map(message => {
            const own = message.sender === viewer.id;
            return <div key={message.id || message.clientMessageId}>
              {message.id && message.id === firstUnreadId && <p className="chat-unread-divider"><span>New messages</span></p>}
              <article className="chat-message" data-own={own} data-state={message.id ? 'saved' : message.state}>
                <div className="chat-bubble">
                  {(message.automated || message.kind === 'AutoReply') && <span className="chat-automated-label">Automatic response</span>}
                  {message.thread && <button type="button" className="ctx-thread-chip" onClick={() => setPanel({ threadId: message.thread })}
                    title="Open this discussion"><Icon name="chat" size={12} />{threadTitles.get(message.thread) || 'Discussion'}</button>}
                  {isCardMessage(message) && <RecordCard card={cards[message.id]} onOpen={openRecord} onPreview={previewSchedule}
                    onDiscuss={message.thread ? undefined : discussRecord} />}
                  {message.attachments.map(attachment => <AttachmentCard key={attachment.id || attachment.name} attachment={attachment}
                    onOpen={openAttachment} onDownload={downloadAttachment} />)}
                  {message.body && <p className="chat-body">{message.body}</p>}
                </div>
                <footer className="chat-meta">
                  <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
                  {own && <DeliveryStatus message={message} onRetry={retry} onDiscard={discard} />}
                </footer>
              </article>
            </div>;
          })}
        </div>)}
        {showTyping && <p className="chat-typing" aria-live="polite"><span className="chat-typing-dots" aria-hidden="true"><i /><i /><i /></span>{counterpart.fullName} is typing…</p>}
      </div>}

    <form className="chat-composer" onSubmit={submit} aria-label="Write a message">
      {(file || fileError) && <div className="chat-file-chip" data-error={Boolean(fileError)}>
        <Icon name={fileError ? 'close' : 'paperclip'} size={16} />
        <span>{fileError || <>{file.name} <small>{formatFileSize(file.size)}</small></>}</span>
        <button type="button" className="chat-icon-button" aria-label={fileError ? 'Dismiss file error' : 'Remove selected file'}
          onClick={() => { setFile(null); setFileError(''); }}><Icon name="close" size={14} /></button>
      </div>}
      <div className="chat-composer-box">
        <input ref={fileInputRef} type="file" accept={ATTACHMENT_ACCEPT} hidden onChange={chooseFile} />
        <label className="chat-sr-only" htmlFor={`chat-input-${conversationId}`}>Message</label>
        <textarea id={`chat-input-${conversationId}`} ref={composerRef} value={draft} rows={1} disabled={composerDisabled}
          maxLength={file ? CAPTION_MAX : MESSAGE_MAX_LENGTH}
          placeholder={file ? 'Add an optional caption…' : `Message ${counterpart.fullName}…`}
          onChange={event => { setDraft(event.target.value); if (event.target.value) noteTyping(); else stopTypingSignal(); }}
          onKeyDown={onComposerKeyDown} onBlur={stopTypingSignal} />
        <div className="chat-composer-actions">
          <div className="chat-tools" role="group" aria-label="Message tools">
            <button type="button" className="chat-tool" data-tool="attach" disabled={composerDisabled}
              onClick={() => fileInputRef.current?.click()} aria-label="Attach a document" title="Attach a PDF, Word, Excel, PowerPoint, text or image file (max 10 MB)">
              <Icon name="paperclip" size={17} /><span>Attach</span>
            </button>
            <button type="button" className="chat-tool" data-tool="record" disabled={composerDisabled}
              onClick={() => setPicker({ group: 'all' })} aria-label="Share an academic record" title="Share a request, payment or graduation-plan card">
              <Icon name="inbox" size={17} /><span>Record</span>
            </button>
            <button type="button" className="chat-tool" data-tool="schedule" disabled={composerDisabled}
              onClick={() => setPicker({ group: 'Schedule' })} aria-label="Share a draft schedule" title="Share a draft schedule card">
              <Icon name="calendar" size={17} /><span>Schedule</span>
            </button>
            {viewer.role === 'Advisor' && <button type="button" className="chat-tool" data-tool="template" disabled={composerDisabled}
              onClick={openTemplates} aria-label="Use a saved response template" title="Use a saved response template">
              <Icon name="book" size={17} /><span>Templates</span>
            </button>}
          </div>
          <button type="submit" className="chat-send chat-send-main" disabled={composerDisabled || (!draft.trim() && !file)} aria-label="Send message" title="Send (Enter)">
            <Icon name="send" size={17} /><span>Send</span>
          </button>
        </div>
      </div>
      <p className="chat-composer-hint">
        <span>Enter to send · Shift+Enter for a new line</span>
        {!file && remaining < 500 && <span data-warning={remaining < 100}>{remaining} characters left</span>}
      </p>
    </form>

    {templatesOpen && <div className="chat-template-panel" role="dialog" aria-label="Saved response templates" aria-busy={templatesLoading || templateSaving || Boolean(templateDeleting)}>
      <div className="chat-template-header"><strong><Icon name="book" size={16} />Saved responses</strong>
        <button type="button" className="chat-link-button" disabled={templatesLoading || templateSaving || Boolean(templateDeleting)} onClick={() => { setTemplateForm({ title: '', body: '' }); setTemplateError(''); }}>New template</button>
        <button type="button" className="chat-icon-button" aria-label="Close templates" onClick={() => { setTemplatesOpen(false); setTemplateForm(null); }}><Icon name="close" size={16} /></button>
      </div>
      {templateError && <p className="alert error" role="alert">{templateError}</p>}
      {templateForm ? <div className="chat-template-form">
        <label>Title<input required maxLength={80} disabled={templateSaving} value={templateForm.title} onChange={event => setTemplateForm(current => ({ ...current, title: event.target.value }))} /></label>
        <label>Response<textarea required maxLength={MESSAGE_MAX_LENGTH} rows={5} disabled={templateSaving} value={templateForm.body} onChange={event => setTemplateForm(current => ({ ...current, body: event.target.value }))} /></label>
        <div className="chat-template-actions"><button type="button" className="chat-link-button" disabled={templateSaving} onClick={() => setTemplateForm(null)}>Cancel</button><button type="button" className="chat-send" disabled={templateSaving || !templateForm.title.trim() || !templateForm.body.trim()} onClick={saveTemplate}>{templateSaving ? 'Saving…' : 'Save template'}</button></div>
      </div> : templatesLoading ? <p className="chat-template-empty" role="status">Loading saved responses…</p>
        : templates.length ? <ul className="chat-template-list">{templates.map(template => <li key={template.id}>
          <div><strong>{template.title}</strong><p>{template.body}</p></div>
          <button type="button" className="chat-link-button" disabled={templateSaving || Boolean(templateDeleting)} onClick={() => insertTemplate(template)}>Insert</button>
          <button type="button" className="chat-link-button" disabled={templateSaving || Boolean(templateDeleting)} onClick={() => { setTemplateForm({ ...template }); setTemplateError(''); }}>Edit</button>
          <button type="button" className="chat-link-button chat-template-delete" disabled={templateSaving || Boolean(templateDeleting)} onClick={() => deleteTemplate(template)}>
            {templateDeleting === template.id ? 'Deleting…' : 'Delete'}
          </button>
        </li>)}</ul> : !templateError && <p className="chat-template-empty">No saved responses yet.</p>}
    </div>}

    {panel && <ThreadsDrawer conversation={conversation} viewer={viewer} socket={socket} threadsState={threadsState} panel={panel}
      onPanel={setPanel} onClose={() => setPanel(null)} onOpenRecord={openRecord} onPreview={previewSchedule}
      onShareInThread={threadId => setPicker({ group: 'all', threadId })} onMessage={addSharedMessage} />}
    {picker && <SharePicker conversationId={conversationId} threadId={picker.threadId} initialGroup={picker.group} threads={threadsState.threads}
      onClose={() => setPicker(null)} onShared={addSharedMessage} onThreadOpened={threadOpened} />}
    {previewId && <SchedulePreviewDialog conversationId={conversationId} scheduleId={previewId} onClose={() => setPreviewId(null)}
      onOpen={onOpenRecord ? () => { setPreviewId(null); onOpenRecord(viewer.role === 'Student' ? { page: 'weeklySchedule' } : { page: 'advisingDraft', student: conversation.student.profileId }); } : undefined} />}
  </section>;
}
