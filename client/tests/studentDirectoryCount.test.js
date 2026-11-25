import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countDirectoryResults } from '../src/studentDirectoryCount.js';

test('uses the server total, including zero, in one request', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, '/api/students?standing=Probation&countOnly=true');
    return Response.json({ total: 0 });
  });

  assert.equal(await countDirectoryResults('/students', 'standing=Probation', () => true), 0);
  assert.equal(fetch.mock.callCount(), 1);
});

test('counts every legacy staff page with the active search and filters', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url);
    const cursor = new URL(url, 'http://localhost').searchParams.get('cursor');
    return Response.json(cursor ? { students: [{}], nextCursor: null } :
      { students: Array(20).fill({}), nextCursor: 'second-page' });
  });

  assert.equal(await countDirectoryResults('/students', 'search=Dina&semester=7', () => true), 21);
  assert.deepEqual(urls, [
    '/api/students?search=Dina&semester=7&countOnly=true',
    '/api/students?search=Dina&semester=7&cursor=second-page'
  ]);
});

test('uses the regular list when an older advising API rejects count-only queries', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url);
    return url.includes('countOnly') ? Response.json({}, { status: 400 })
      : Response.json({ students: [{}, {}], nextCursor: null });
  });

  assert.equal(await countDirectoryResults('/advising-students', 'scheduleStatus=Draft', () => true), 2);
  assert.deepEqual(urls, [
    '/api/advising-students?scheduleStatus=Draft&countOnly=true',
    '/api/advising-students?scheduleStatus=Draft'
  ]);
});

test('stops following legacy pages when the filter preview is no longer current', async t => {
  let current = true;
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    current = false;
    return Response.json({ students: [{}], nextCursor: 'second-page' });
  });

  assert.equal(await countDirectoryResults('/students', '', () => current), null);
  assert.equal(fetch.mock.callCount(), 1);
});
