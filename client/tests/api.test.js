import assert from 'node:assert/strict';
import { test } from 'node:test';
import { api } from '../src/api.js';

test('submits JSON with credentials and required header and reads an offering response', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/course-offerings');
    assert.equal(options.method, 'POST');
    assert.equal(options.credentials, 'include');
    assert.equal(options.headers['X-Requested-With'], 'GUC-Portal');
    assert.deepEqual(JSON.parse(options.body), { course: 'course-id' });
    return new Response(JSON.stringify({ offering: { _id: 'offering-id' } }), { status: 201 });
  });
  assert.deepEqual(await api('/course-offerings', { method: 'POST', body: { course: 'course-id' } }), { offering: { _id: 'offering-id' } });
});

test('expected no-content responses return null', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  assert.equal(await api('/auth/logout', { method: 'POST' }), null);
});

for (const status of [200, 401, 500, 502, 503]) {
  test(`empty HTTP ${status} response gives a readable error while preserving status`, async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response('', { status }));
    await assert.rejects(api('/course-offerings'), error => {
      assert.equal(error.message, 'The server returned an empty response. Please try again.');
      assert.equal(error.status, status);
      assert.deepEqual(error.errors, []);
      return true;
    });
  });
}

for (const content of ['  \n ', '<html>Proxy error</html>', '{"offering":']) {
  test(`handles a non-JSON response: ${JSON.stringify(content)}`, async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response(content, { status: 502 }));
    await assert.rejects(api('/course-offerings'), error => {
      assert.equal(error.status, 502);
      assert.equal(error.name, 'Error');
      assert.match(error.message, /The server returned an (empty|invalid) response/);
      return true;
    });
  });
}

test('JSON server errors preserve their message and row-level validation details', async t => {
  const errors = [{ row: 2, message: 'Invalid course code.' }];
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ message: 'CSV validation failed.', errors }), { status: 400 }));
  await assert.rejects(api('/courses/import'), error => {
    assert.equal(error.message, 'CSV validation failed.');
    assert.equal(error.status, 400);
    assert.deepEqual(error.errors, errors);
    return true;
  });
});

test('origin rejection still displays the backend message', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ message: 'Request origin could not be verified.' }), { status: 403 }));
  await assert.rejects(api('/course-offerings'), error => error.status === 403 && error.message === 'Request origin could not be verified.');
});

test('JSON errors without a message receive a fallback message', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 500 }));
  await assert.rejects(api('/course-offerings'), error => error.status === 500 && error.message === 'Request failed. Please try again.');
});

test('a failed connection gives a readable error and retains its cause', async t => {
  const cause = new TypeError('Failed to fetch');
  t.mock.method(globalThis, 'fetch', async () => { throw cause; });
  await assert.rejects(api('/course-offerings'), error => {
    assert.equal(error.message, 'Cannot connect to the server. Please try again.');
    assert.equal(error.cause, cause);
    return true;
  });
});

test('an interrupted response body preserves the status and produces a readable error', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({ status: 401, ok: false, text: async () => { throw new TypeError('Terminated'); } }));
  await assert.rejects(api('/me'), error => error.status === 401 && error.message === 'The server response was interrupted. Please try again.');
});
