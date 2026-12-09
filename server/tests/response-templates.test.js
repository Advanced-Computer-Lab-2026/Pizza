const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const ResponseTemplate = require('../models/ResponseTemplate');
const createApp = require('../app');

const advisorId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const otherAdvisorId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const templateId = 'cccccccccccccccccccccccc';
const userFor = (role, overrides = {}) => ({
  _id: advisorId, role, accountStatus: 'Active', inAdvisingSystem: true, authVersion: 0,
  email: role === 'Student' ? 'student@student.guc.edu.eg' : 'advisor@guc.edu.eg', ...overrides
});

async function setup(t, user = userFor('Advisor')) {
  t.mock.method(AuthSession, 'findOne', async () => ({ user: advisorId, authVersion: 0 }));
  t.mock.method(User, 'findById', () => ({ select: async () => user }));
  const server = createApp({ secret: 'response-template-unit-test-secret-32chars', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const call = (path, { method = 'GET', body, loggedIn = true } = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/advising-chat/templates${path}`, {
    method,
    headers: {
      'X-Requested-With': 'GUC-Portal',
      Cookie: loggedIn ? `guc_session=${'a'.repeat(64)}` : '',
      'Content-Type': 'application/json'
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { call };
}

const record = (id, owner, title = 'Welcome', body = 'Hello there') => ({
  _id: id, advisor: owner, title, body, createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-02T00:00:00Z')
});

test('REQ163 lists only the authenticated advisor’s saved response templates', async t => {
  const owned = record(templateId, advisorId);
  const find = t.mock.method(ResponseTemplate, 'find', filter => {
    assert.deepEqual(filter, { advisor: advisorId });
    return { sort: sort => {
      assert.deepEqual(sort, { updatedAt: -1, _id: 1 });
      return { lean: async () => [owned] };
    } };
  });
  const { call } = await setup(t);
  const response = await call('/');
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).templates.map(item => ({ id: item.id, title: item.title, body: item.body })), [
    { id: templateId, title: 'Welcome', body: 'Hello there' }
  ]);
  assert.equal(find.mock.callCount(), 1);
});

test('REQ163 creates and edits templates with the advisor owner attached', async t => {
  const create = t.mock.method(ResponseTemplate, 'create', async docs => record(templateId, advisorId, docs.title, docs.body));
  const update = t.mock.method(ResponseTemplate, 'findOneAndUpdate', (filter, changes, options) => {
    assert.deepEqual(filter, { _id: templateId, advisor: advisorId });
    assert.deepEqual(changes, { $set: { title: 'Updated', body: 'Updated response' } });
    assert.equal(options.runValidators, true);
    return { lean: async () => record(templateId, advisorId, 'Updated', 'Updated response') };
  });
  const { call } = await setup(t);
  const created = await call('/', { method: 'POST', body: { title: '  Welcome  ', body: '  Hello there  ', advisor: otherAdvisorId } });
  assert.equal(created.status, 201);
  assert.deepEqual(create.mock.calls[0].arguments[0], { advisor: advisorId, title: 'Welcome', body: 'Hello there' });
  assert.equal((await created.json()).template.id, templateId);
  const edited = await call(`/${templateId}`, { method: 'PATCH', body: { title: 'Updated', body: 'Updated response', advisor: otherAdvisorId } });
  assert.equal(edited.status, 200);
  assert.deepEqual((await edited.json()).template, {
    id: templateId, title: 'Updated', body: 'Updated response',
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z'
  });
  assert.equal(update.mock.callCount(), 1);
});

test('REQ163 rejects blank, non-text, and overlong template fields before writing', async t => {
  const create = t.mock.method(ResponseTemplate, 'create', async () => { throw new Error('should not write'); });
  const update = t.mock.method(ResponseTemplate, 'findOneAndUpdate', async () => { throw new Error('should not write'); });
  const { call } = await setup(t);
  for (const body of [
    { title: ' ', body: 'Text' },
    { title: 'Title', body: '\n  ' },
    { title: 3, body: 'Text' },
    { title: 'Title', body: { $ne: '' } },
    { title: 'x'.repeat(81), body: 'Text' },
    { title: 'Title', body: 'x'.repeat(4001) }
  ]) {
    assert.equal((await call('/', { method: 'POST', body })).status, 400);
    assert.equal((await call(`/${templateId}`, { method: 'PATCH', body })).status, 400);
  }
  assert.equal(create.mock.callCount(), 0);
  assert.equal(update.mock.callCount(), 0);
  assert.equal((await call('/not-an-object-id', { method: 'PATCH', body: { title: 'T', body: 'B' } })).status, 404);
});

test('REQ163 cannot read or edit another advisor’s template', async t => {
  const findOneAndUpdate = t.mock.method(ResponseTemplate, 'findOneAndUpdate', filter => {
    assert.deepEqual(filter, { _id: templateId, advisor: advisorId });
    return { lean: async () => null };
  });
  const { call } = await setup(t);
  assert.equal((await call(`/${templateId}`, { method: 'PATCH', body: { title: 'Title', body: 'Body' } })).status, 404);
  assert.equal(findOneAndUpdate.mock.callCount(), 1);
});

test('REQ163 deletes only the selected template owned by the authenticated advisor', async t => {
  const records = [record(templateId, advisorId), record(otherAdvisorId, otherAdvisorId, 'Other', 'Keep me')];
  const remove = t.mock.method(ResponseTemplate, 'findOneAndDelete', filter => {
    assert.deepEqual(filter, { _id: templateId, advisor: advisorId });
    const index = records.findIndex(item => String(item._id) === filter._id && String(item.advisor) === filter.advisor);
    const [deleted] = index < 0 ? [] : records.splice(index, 1);
    return { lean: async () => deleted || null };
  });
  const { call } = await setup(t);
  const response = await call(`/${templateId}`, { method: 'DELETE' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { message: 'Saved response template deleted.' });
  assert.equal(remove.mock.callCount(), 1);
  assert.equal(records.length, 1);
  assert.equal(records[0].title, 'Other');
});

test('REQ163 rejects invalid and foreign template delete IDs without deleting a record', async t => {
  const remove = t.mock.method(ResponseTemplate, 'findOneAndDelete', filter => {
    assert.deepEqual(filter, { _id: templateId, advisor: advisorId });
    return { lean: async () => null };
  });
  const { call } = await setup(t);
  const invalid = await call('/not-an-object-id', { method: 'DELETE' });
  assert.equal(invalid.status, 404);
  assert.deepEqual(await invalid.json(), { message: 'Template not found.' });
  const foreign = await call(`/${templateId}`, { method: 'DELETE' });
  assert.equal(foreign.status, 404);
  assert.deepEqual(await foreign.json(), { message: 'Template not found.' });
  assert.equal(remove.mock.callCount(), 1, 'only a valid, owner-scoped delete reaches the database');
});

test('REQ163 returns a safe server error when template deletion fails', async t => {
  const remove = t.mock.method(ResponseTemplate, 'findOneAndDelete', () => { throw new Error('database details must not leak'); });
  const { call } = await setup(t);
  const response = await call(`/${templateId}`, { method: 'DELETE' });
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { message: 'Something went wrong. Please try again.' });
  assert.equal(remove.mock.callCount(), 1);
});

test('REQ163 requires a signed-in active advisor currently in the advising system', async t => {
  for (const user of [
    userFor('Student'),
    userFor('Coordinator'),
    userFor('Advisor', { accountStatus: 'Inactive' }),
    userFor('Advisor', { inAdvisingSystem: false })
  ]) {
    await t.test(`${user.role}/${user.accountStatus}/${user.inAdvisingSystem}`, async t2 => {
      const find = t2.mock.method(ResponseTemplate, 'find', () => { throw new Error('unauthorized read'); });
      const remove = t2.mock.method(ResponseTemplate, 'findOneAndDelete', () => { throw new Error('unauthorized delete'); });
      const { call } = await setup(t2, user);
      const expectedStatus = user.role === 'Advisor' ? 401 : 403;
      assert.equal((await call('/')).status, expectedStatus);
      assert.equal((await call('/', { method: 'POST', body: { title: 'Title', body: 'Body' } })).status, expectedStatus);
      assert.equal((await call(`/${templateId}`, { method: 'DELETE' })).status, expectedStatus);
      assert.equal(find.mock.callCount(), 0);
      assert.equal(remove.mock.callCount(), 0);
    });
  }
  await t.test('anonymous users are rejected by authentication', async t2 => {
    const find = t2.mock.method(ResponseTemplate, 'find', () => { throw new Error('unauthenticated read'); });
    const remove = t2.mock.method(ResponseTemplate, 'findOneAndDelete', () => { throw new Error('unauthenticated delete'); });
    const { call } = await setup(t2);
    assert.equal((await call('/', { loggedIn: false })).status, 401);
    assert.equal((await call(`/${templateId}`, { method: 'DELETE', loggedIn: false })).status, 401);
    assert.equal(find.mock.callCount(), 0);
    assert.equal(remove.mock.callCount(), 0);
  });
});
