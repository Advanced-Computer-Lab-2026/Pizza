export function emptyNotificationFeed() {
  return { notifications: [], nextCursor: null, unread: 0, loaded: false };
}

export function mergeNotificationPage(current, page, mode = 'replace') {
  const previous = new Map(current.notifications.map(item => [item._id, item]));
  let staleUnread = 0;
  const incoming = page.notifications.map(item => {
    const old = previous.get(item._id);
    if (old?.isRead && !item.isRead) {
      staleUnread++;
      return { ...item, isRead: true, readAt: old.readAt };
    }
    return item;
  });
  const overlaps = incoming.some(item => previous.has(item._id));
  const oldestIncoming = incoming.at(-1)?._id;
  const retained = mode === 'append' ? current.notifications
    : mode === 'background' && page.nextCursor && oldestIncoming
      ? current.notifications.filter(item => item._id < oldestIncoming)
      : [];
  const notifications = mode === 'replace' ? incoming
    : [...new Map([...retained, ...incoming].map(item => [item._id, item])).values()]
      .sort((a, b) => b._id.localeCompare(a._id));
  return {
    notifications,
    // Background refresh preserves pages already loaded. A burst of entirely
    // new items needs the server cursor so intermediate notifications aren't skipped.
    nextCursor: mode === 'background' && page.nextCursor && current.loaded && overlaps
      ? current.nextCursor : page.nextCursor,
    unread: Math.max(0, page.unreadCount - staleUnread), loaded: true
  };
}

export function markNotificationRead(current, notification) {
  const previous = current.notifications.find(item => item._id === notification._id);
  return { ...current,
    notifications: current.notifications.map(item => item._id === notification._id ? notification : item),
    unread: Math.max(0, current.unread - (previous && !previous.isRead && notification.isRead ? 1 : 0))
  };
}

export function startNotificationPolling({ refresh, onError, target = window, page = document, intervalMs = 30000 }) {
  let active = true;
  let running = false;
  const check = async () => {
    if (!active || running || page.visibilityState === 'hidden') return;
    running = true;
    try { await refresh(() => active); }
    catch (error) { if (active) onError(error); }
    finally { running = false; }
  };
  const onFocus = () => { void check(); };
  target.addEventListener('focus', onFocus);
  page.addEventListener('visibilitychange', onFocus);
  const interval = target.setInterval(onFocus, intervalMs);
  void check();
  return () => {
    active = false;
    target.clearInterval(interval);
    target.removeEventListener('focus', onFocus);
    page.removeEventListener('visibilitychange', onFocus);
  };
}
