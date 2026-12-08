import { formatInboxTime, initials } from './chatState';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';

// REQ 162: the advisor's unified inbox of currently assigned advising students.
export default function ChatInbox({ items, loading, error, search, onSearch, onRetry, selectedProfileId, onSelect, viewerId, totalAssigned }) {
  const unreadTotal = items.reduce((sum, item) => sum + (item.unreadCount || 0), 0);
  const searching = Boolean(search.trim());
  return <aside className="chat-inbox" aria-label="Student conversations">
    <div className="chat-inbox-header">
      <span className="chat-inbox-icon"><Icon name="inbox" size={19} /></span>
      <div>
        <h2>Inbox</h2>
        <p>{loading && !items.length ? 'Loading…' : `${items.length}${searching ? ` of ${totalAssigned}` : ''} assigned student${items.length === 1 ? '' : 's'}`}</p>
      </div>
      {unreadTotal > 0 && <span className="chat-inbox-unread">{unreadTotal > 99 ? '99+' : unreadTotal} unread</span>}
    </div>
    <div className="chat-search">
      <Icon name="search" size={16} />
      <label className="chat-sr-only" htmlFor="chat-inbox-search">Search assigned students</label>
      <input id="chat-inbox-search" type="search" value={search} maxLength={100} autoComplete="off"
        placeholder="Search name, ID or email" onChange={event => onSearch(event.target.value)} />
      {search && <button type="button" className="chat-icon-button" aria-label="Clear search" onClick={() => onSearch('')}><Icon name="close" size={14} /></button>}
    </div>

    {error ? <div className="chat-inbox-state">
      <p className="alert error" role="alert">{error}</p>
      <ActionButton type="button" className="secondary" onClick={onRetry}>Retry loading inbox</ActionButton>
    </div> : loading && !items.length ? <div className="chat-inbox-state"><LoadingIndicator label="Loading inbox" /></div>
      : !items.length ? <div className="chat-inbox-state">
        <Icon name="inbox" size={26} />
        {searching ? <>
          <p>No assigned student matches “{search.trim()}”.</p>
          <ActionButton type="button" className="secondary" onClick={() => onSearch('')}>Clear search</ActionButton>
        </> : <p>No advising students are assigned to you yet. They will appear here once a coordinator assigns them.</p>}
      </div> : <ul className="chat-inbox-list" aria-busy={loading}>
        {items.map(item => {
          const selected = item.student.profileId === selectedProfileId;
          const preview = item.lastMessage
            ? `${item.lastMessage.sender === viewerId ? 'You: ' : ''}${item.lastMessage.snippet}`
            : 'No messages yet';
          return <li key={item.student.profileId}>
            <button type="button" className="chat-inbox-item" aria-current={selected ? 'true' : undefined}
              data-unread={item.unreadCount > 0} onClick={() => onSelect(item)}
              aria-label={`${item.student.fullName}, ${item.student.studentId}${item.unreadCount ? `, ${item.unreadCount} unread message${item.unreadCount === 1 ? '' : 's'}` : ''}`}>
              <span className="chat-avatar" aria-hidden="true">{initials(item.student.fullName)}</span>
              <span className="chat-inbox-copy">
                <span className="chat-inbox-line">
                  <strong>{item.student.fullName}</strong>
                  {item.lastMessageAt && <time dateTime={item.lastMessageAt}>{formatInboxTime(item.lastMessageAt)}</time>}
                </span>
                <span className="chat-inbox-line">
                  <span className="chat-inbox-preview" data-empty={!item.lastMessage}>{preview}</span>
                  {item.unreadCount > 0 && <span className="chat-unread-badge" aria-hidden="true">{item.unreadCount > 99 ? '99+' : item.unreadCount}</span>}
                </span>
                <span className="chat-inbox-meta">{item.student.studentId} · {item.student.major} · Semester {item.student.currentSemester}</span>
              </span>
            </button>
          </li>;
        })}
      </ul>}
  </aside>;
}
