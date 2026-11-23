import { useState } from 'react';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' });

export default function NotificationCenter({ notifications, unread, busy, nextCursor, onRefresh, onMarkRead }) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const visible = unreadOnly ? notifications.filter(item => !item.isRead) : notifications;
  return <section className="notification-section inbox-panel" aria-busy={busy}>
    <div className="inbox-toolbar">
      <div role="group" aria-label="Show notifications" className="inbox-filters">
        <button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>All updates</button>
        <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>Unread <span>{unread}</span></button>
      </div>
      <ActionButton type="button" className="secondary" disabled={busy} onClick={() => onRefresh()}><Icon name="refresh" size={16} />Refresh</ActionButton>
    </div>
    {!visible.length && (busy ? <LoadingIndicator label="Loading notifications" /> :
      <div className="inbox-empty" role="status"><Icon name="bell" size={25} /><h2>{unreadOnly ? 'No unread updates on this page' : 'You are all caught up'}</h2><p className="muted">{unreadOnly && nextCursor ? 'Load older notifications to see more.' : 'New university updates will appear here.'}</p></div>)}
    <ul className="notification-list inbox-list">{visible.map(item => {
      const timestamp = new Date(item.createdAt);
      return <li className={item.isRead ? '' : 'unread'} key={item._id}>
        <span className="inbox-item-icon"><Icon name={item.type === 'AdvisingDeadlineReminder' ? 'clock' : 'bell'} size={19} /></span>
        <div className="inbox-item-copy"><div className="notification-title"><h2>{item.title || 'University update'}</h2><span>{item.isRead ? 'Read' : 'Unread'}</span></div>
          <p>{item.message}</p><time dateTime={item.createdAt}>{Number.isNaN(timestamp.getTime()) ? 'Date unavailable' : `${dateFormat.format(timestamp)} Cairo time`}</time>
        </div>
        {!item.isRead && <ActionButton type="button" className="secondary" disabled={busy} onClick={() => onMarkRead(item._id)}>Mark as read</ActionButton>}
      </li>;
    })}</ul>
    {nextCursor && <div className="inbox-older"><ActionButton type="button" className="secondary" disabled={busy} onClick={() => onRefresh(nextCursor)}>Load older notifications</ActionButton></div>}
  </section>;
}
