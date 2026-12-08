// Pure helpers for Feature 4 academic context (REQ 159-161, 167). Owner: Zeyad.
// Kept free of React so they can be unit tested with node:test.

export const CARD_KINDS = new Set(['RecordCard', 'ScheduleCard']);
export const THREAD_STATUS_LABELS = { AwaitingAdvisor: 'Awaiting advisor', AwaitingStudent: 'Awaiting student', Resolved: 'Resolved' };
export const CARD_GROUPS = [
  ['Schedule', 'Draft schedules'],
  ['Request', 'Academic requests'],
  ['GraduationPlan', 'Graduation plan'],
  ['Payment', 'Payments and installments']
];
const DAY_SHORT = { Saturday: 'Sat', Sunday: 'Sun', Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri' };
export const WEEK_ORDER = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

export const isCardMessage = message => Boolean(message?.reference?.entityType) && CARD_KINDS.has(message.kind);

export function cardGroup(entityType) {
  if (entityType === 'Schedule') return 'Schedule';
  if (entityType === 'GraduationPlan') return 'GraduationPlan';
  if (['PaymentTransaction', 'DeferredCharge'].includes(entityType)) return 'Payment';
  return 'Request';
}

// Groups shareable records for the picker, keeping server order inside each group.
export function groupShareable(records = []) {
  return CARD_GROUPS.map(([key, label]) => ({ key, label, records: records.filter(record => cardGroup(record.entityType) === key) }))
    .filter(group => group.records.length);
}

// Card message ids that still need their live details (sent messages only).
export function unresolvedCardIds(messages, cards) {
  return messages.filter(message => message.id && isCardMessage(message) && !cards[message.id]).map(message => message.id);
}

// Whose turn it is, phrased for the viewer.
export function awaitingLabel(thread, viewerRole) {
  if (!thread || thread.status === 'Resolved') return 'Resolved';
  if (thread.awaiting === viewerRole) return 'Awaiting your reply';
  return thread.awaiting === 'Advisor' ? 'Awaiting advisor' : 'Awaiting student';
}

export function threadTone(thread, viewerRole) {
  if (!thread || thread.status === 'Resolved') return 'success';
  return thread.awaiting === viewerRole ? 'attention' : 'pending';
}

export function filterThreads(threads = [], filter = 'open') {
  if (filter === 'resolved') return threads.filter(thread => thread.status === 'Resolved');
  if (filter === 'all') return threads;
  return threads.filter(thread => thread.status !== 'Resolved');
}

// The open discussion about a record, if any (at most one exists per record).
export function findOpenThread(threads = [], reference) {
  return threads.find(thread => thread.status !== 'Resolved' && thread.reference?.entityType === reference?.entityType &&
    thread.reference?.entityId === reference?.entityId) || null;
}

// Applies a `thread:read` receipt ({ readerId, messageIds, readAt }) to a message list.
export function applyThreadRead(messages, { readerId, messageIds = [], readAt }) {
  const ids = new Set(messageIds);
  if (!ids.size) return messages;
  return messages.map(message => message.id && ids.has(message.id) && message.sender !== readerId && !message.readAt
    ? { ...message, readAt } : message);
}

export const shortDay = day => DAY_SHORT[day] || day;

export function formatDuration(minutes) {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  if (minutes < 1) return '< 1 min';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  if (hours < 48) return `${Number(hours.toFixed(1))} h`;
  return `${Number((hours / 24).toFixed(1))} days`;
}

export const formatHours = hours => (hours === null || hours === undefined ? '—' : formatDuration(hours * 60));
export const formatPercent = value => (value === null || value === undefined ? '—' : `${value}%`);

export function formatFactValue(fact) {
  if (fact?.type === 'date') {
    const date = new Date(fact.value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }
  return fact?.value ?? '—';
}
