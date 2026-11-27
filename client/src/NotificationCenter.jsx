import { useEffect, useId, useRef, useState } from 'react';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' });

function NotificationTime({ createdAt }) {
  const timestamp = new Date(createdAt);
  if (!createdAt || Number.isNaN(timestamp.getTime())) return <span className="notification-time">Date unavailable</span>;
  return <time className="notification-time" dateTime={createdAt}>{dateFormat.format(timestamp)} Cairo time</time>;
}

function NotificationIcon({ type }) {
  return <span className="notification-icon"><Icon name={type === 'AdvisingDeadlineReminder' ? 'clock' : 'notification'} size={18} /></span>;
}

function MarkReadButton({ item, busy, onMarkRead, focusTarget }) {
  return <ActionButton type="button" className="notification-mark-read" icon="check" disabled={busy}
    aria-label={`Mark ${item.title || 'notification'} as read`} title="Mark as read" onClick={event => {
      if (event.detail === 0) focusTarget.current?.focus({ preventScroll: true });
      onMarkRead(item._id);
    }} />;
}

export function NotificationDropdown({ notifications, unread, busy, loaded, loadFailed, active, onMarkRead, onViewAll }) {
  const [open, setOpen] = useState(false);
  const dropdown = useRef(null);
  const trigger = useRef(null);
  const previewBody = useRef(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event) {
      if (!dropdown.current?.contains(event.target)) setOpen(false);
    }
    function dismissOnEscape(event) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [open]);

  const preview = open ? notifications.filter(item => !item.isRead).slice(0, 4) : [];
  return <div className="notification-dropdown" ref={dropdown}>
    <button type="button" ref={trigger} className="account-notifications" data-active={active}
      title="Notifications" aria-label={unread > 0 ? `Notifications (${unread} unread)` : 'Notifications'}
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(current => !current)}>
      <Icon name="bell" size={20} />
      {unread > 0 && <span className="notification-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
    </button>
    {open && <section className="notification-popover" id={id} aria-labelledby={id + '-title'}>
      <div className="notification-popover-header">
        <h2 id={id + '-title'}>Notifications</h2>
        {loaded && <span className="notification-unread-count">{unread} unread</span>}
      </div>
      <div className="notification-preview-body" role="group" aria-label="Unread notifications" ref={previewBody}
        tabIndex={preview.length ? 0 : -1}>
        {preview.length ? <ul className="notification-preview-list">
          {preview.map(item => <li key={item._id} className="notification-preview-item">
            <NotificationIcon type={item.type} />
            <div className="notification-preview-copy">
              <h3>{item.title || 'University update'}</h3>
              <p>{item.message}</p>
              <NotificationTime createdAt={item.createdAt} />
            </div>
            <MarkReadButton item={item} busy={busy} onMarkRead={onMarkRead} focusTarget={previewBody} />
          </li>)}
        </ul> : <div className="notification-popover-status">
          {!loaded && !loadFailed ? <LoadingIndicator label="Loading notifications" /> :
            <p role="status">{!loaded ? 'Notifications could not be loaded.' : unread ? 'Your unread notifications are in older updates.' : 'You’re all caught up.'}</p>}
        </div>}
      </div>
      <div className="notification-popover-footer">
        <ActionButton type="button" className="notification-view-all" icon="forward" onClick={() => {
          setOpen(false);
          onViewAll();
        }}>View all</ActionButton>
      </div>
    </section>}
  </div>;
}

export default function NotificationCenter({ notifications, unread, busy, loaded, loadFailed, nextCursor, onRefresh, onMarkRead }) {
  const [filter, setFilter] = useState('all');
  const inboxBody = useRef(null);
  const visible = filter === 'all'
    ? notifications
    : notifications.filter(item => Boolean(item.isRead) === (filter === 'read'));
  const moreMayMatch = filter === 'read' ? Boolean(nextCursor) : filter === 'unread' && unread > 0;
  let emptyTitle = 'You’re all caught up';
  let emptyMessage = 'New university updates will appear here.';

  if (!loaded) {
    emptyTitle = 'Notifications could not be loaded';
    emptyMessage = 'Select Refresh to try again.';
  } else if (moreMayMatch) {
    emptyTitle = `No ${filter} notifications in the loaded results`;
    if (nextCursor) emptyMessage = 'Load older notifications to see more.';
  } else if (filter === 'read') {
    emptyTitle = 'No read notifications';
    emptyMessage = 'Updates you mark as read will appear here.';
  } else if (filter === 'unread') {
    emptyTitle = 'No unread notifications';
  }

  return <section className="notification-inbox" aria-label="Notification inbox" aria-busy={busy}>
    <div className="notification-inbox-header">
      <NotificationIcon />
      <div className="notification-inbox-filters" role="group" aria-label="Show notifications">
        <button type="button" aria-label="All updates" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button>
        <button type="button" aria-pressed={filter === 'unread'} aria-live="polite" aria-atomic="true" onClick={() => setFilter('unread')}>
          Unread {loaded && <span>{unread}</span>}
        </button>
        <button type="button" aria-pressed={filter === 'read'} onClick={() => setFilter('read')}>Read</button>
      </div>
      <ActionButton type="button" className="notification-refresh" icon="refresh" disabled={busy} onClick={() => onRefresh()}>Refresh</ActionButton>
    </div>
    <div className="notification-inbox-body" ref={inboxBody} tabIndex={-1}>
      {!visible.length && (busy || (!loaded && !loadFailed) ? <LoadingIndicator label="Loading notifications" /> :
        <div className="notification-inbox-empty" role="status">
          <NotificationIcon />
          <h2>{emptyTitle}</h2>
          <p>{emptyMessage}</p>
        </div>)}
      {visible.length > 0 && <ul className="notification-inbox-list">
        {visible.map(item => <li key={item._id} className="notification-inbox-item" data-unread={!item.isRead}>
          <NotificationIcon type={item.type} />
          <div className="notification-inbox-copy">
            <div className="notification-inbox-title">
              <h2>{item.title || 'University update'}</h2>
              <span className="notification-item-status">{item.isRead ? 'Read' : 'Unread'}</span>
            </div>
            <p>{item.message}</p>
            <NotificationTime createdAt={item.createdAt} />
          </div>
          {!item.isRead && <MarkReadButton item={item} busy={busy} onMarkRead={onMarkRead} focusTarget={inboxBody} />}
        </li>)}
      </ul>}
      {nextCursor && <div className="notification-inbox-older">
        <ActionButton type="button" className="secondary" disabled={busy} onClick={() => onRefresh(nextCursor)}>Load older notifications</ActionButton>
      </div>}
    </div>
  </section>;
}
