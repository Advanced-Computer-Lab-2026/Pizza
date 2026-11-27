import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyNotificationFeed, mergeNotificationPage, markNotificationRead, startNotificationPolling } from '../src/notificationFeed.js';

const item = (id, isRead = false) => ({_id:String(id).padStart(24,'0'),isRead,title:`Notification ${id}`});
const page = (items, nextCursor = null, unreadCount = items.filter(item=>!item.isRead).length) => ({notifications:items,nextCursor,unreadCount});
const flush = () => new Promise(resolve=>setImmediate(resolve));

test('background loading populates a restored session and adds new reminders without losing older pages', () => {
  let feed = mergeNotificationPage(emptyNotificationFeed(),page([item(4),item(3)],'next-page'),'background');
  assert.equal(feed.unread,2);assert.equal(feed.nextCursor,'next-page');
  feed = mergeNotificationPage(feed,page([item(2),item(1)],null,4),'append');
  feed = mergeNotificationPage(feed,page([item(5),item(4)],'server-head',5),'background');
  assert.deepEqual(feed.notifications.map(item=>Number(item._id)),[5,4,3,2,1]);
  assert.equal(feed.nextCursor,null);assert.equal(feed.unread,5);
});

test('a large new burst keeps a cursor for any gap between newly arrived and already loaded notifications', () => {
  const initial = mergeNotificationPage(emptyNotificationFeed(),page([item(2),item(1)]));
  const feed = mergeNotificationPage(initial,page([item(8),item(7)],'gap-cursor',8),'background');
  assert.equal(feed.nextCursor,'gap-cursor');
  const merged = mergeNotificationPage(feed,page([item(6),item(5),item(2)],'older-cursor',8),'append');
  assert.equal(merged.notifications.filter(value=>value._id === item(2)._id).length,1);
});

test('an in-flight stale refresh cannot turn a just-read reminder unread or increase its count', () => {
  let feed = mergeNotificationPage(emptyNotificationFeed(),page([item(2),item(1)]));
  feed = markNotificationRead(feed,{...item(2,true),readAt:'2026-11-18T12:00:00Z'});
  feed = mergeNotificationPage(feed,page([item(2),item(1)]),'background');
  assert.equal(feed.notifications[0].isRead,true);assert.equal(feed.unread,1);
  assert.equal(markNotificationRead(feed,item(2,true)).unread,1);
});

test('an authoritative background page removes deleted notifications instead of continuing to display them', () => {
  const initial = mergeNotificationPage(emptyNotificationFeed(), page([item(3), item(2), item(1)], 'older'));
  const afterDelete = mergeNotificationPage(initial, page([item(2)]), 'background');
  assert.deepEqual(afterDelete.notifications, [item(2)]);
  assert.equal(afterDelete.nextCursor, null);
});

function targets() {
  const target = new EventTarget();const document = new EventTarget();document.visibilityState = 'visible';
  const intervals = new Map();
  target.setInterval = (callback,delay)=>{intervals.set(1,{callback,delay});return 1;};
  target.clearInterval = id=>intervals.delete(id);
  return {target,page:document,intervals};
}

test('notifications refresh immediately, every 30 seconds and when returning to the app', async () => {
  const setup = targets();let requests = 0;
  const stop = startNotificationPolling({...setup,refresh:async()=>{requests++;},onError:error=>{throw error;}});
  await flush();assert.equal(requests,1);assert.equal(setup.intervals.get(1).delay,30000);
  setup.intervals.get(1).callback();await flush();assert.equal(requests,2);
  setup.target.dispatchEvent(new Event('focus'));await flush();assert.equal(requests,3);
  setup.page.visibilityState = 'hidden';setup.intervals.get(1).callback();await flush();assert.equal(requests,3);
  setup.page.visibilityState = 'visible';setup.page.dispatchEvent(new Event('visibilitychange'));await flush();assert.equal(requests,4);
  stop();assert.equal(setup.intervals.size,0);
  setup.target.dispatchEvent(new Event('focus'));await flush();assert.equal(requests,4);
});

test('polling prevents overlapping requests and invalidates a response when the account logs out', async () => {
  const setup = targets();let finish;let activeResponse;let requests = 0;
  const stop = startNotificationPolling({...setup,refresh:async isCurrent=>{
    requests++;activeResponse=isCurrent;await new Promise(resolve=>{finish=resolve;});
  },onError:()=>{}});
  setup.target.dispatchEvent(new Event('focus'));setup.intervals.get(1).callback();
  assert.equal(requests,1);assert.equal(activeResponse(),true);
  stop();assert.equal(activeResponse(),false);finish();await flush();
  assert.equal(setup.intervals.size,0);
});

test('a failed poll reports the error and a later poll can recover', async () => {
  const setup = targets();const errors=[];let requests=0;
  const stop = startNotificationPolling({...setup,refresh:async()=>{if(++requests === 1) throw new Error('Server unavailable');},onError:error=>errors.push(error.message)});
  await flush();assert.deepEqual(errors,['Server unavailable']);
  setup.intervals.get(1).callback();await flush();assert.equal(requests,2);stop();
});
