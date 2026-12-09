const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const AdvisingConversation = require('../models/AdvisingConversation');
const files = require('../services/advisingChatAttachments');
const chat = require('../services/advisingChat');
const { readSessionToken } = require('../services/sessionAuth');
const createApp = require('../app');

// REQ 156-158, 162 rules that need no database. Persisted behaviour, sockets, assignment checks
// and downloads are covered end to end in advising-chat.integration.test.js (isolated replica set).

const pdf = Buffer.from('%PDF-1.7\n%%EOF');
const zip = part => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(`[Content_Types].xml ${part}x.xml`)]);

test('REQ158 accepts each permitted document type when its content matches', () => {
  const cases = [
    [pdf, 'a.pdf', 'application/pdf'],
    [zip('word/'), 'a.docx', ''],
    [zip('xl/'), 'a.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    [zip('ppt/'), 'a.pptx', 'application/octet-stream'],
    [Buffer.from('Notes: café ✓'), 'notes.TXT', 'text/plain; charset=utf-8'],
    [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), 'shot.png', 'image/png'],
    [Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'photo.jpeg', 'image/jpeg']
  ];
  for (const [buffer, fileName, contentType] of cases) {
    const meta = files.validateAttachment({ buffer, fileName, contentType });
    assert.equal(meta.size, buffer.length, fileName);
    assert.match(meta.storedName, new RegExp(`^[0-9a-f-]{36}\\.${meta.extension}$`));
    assert.match(meta.sha256, /^[0-9a-f]{64}$/);
  }
});

test('REQ158 rejects unsupported, disguised, mismatched, empty and oversized files', () => {
  const rejects = (input, status) => assert.throws(() => files.validateAttachment(input), error => error.status === status, JSON.stringify(input.fileName));
  rejects({ buffer: Buffer.from('MZ'), fileName: 'run.exe', contentType: '' }, 415);
  rejects({ buffer: Buffer.from('<svg/>'), fileName: 'x.svg', contentType: 'image/svg+xml' }, 415);
  rejects({ buffer: Buffer.from('hello'), fileName: 'x.pdf', contentType: 'application/pdf' }, 415);
  rejects({ buffer: zip('xl/'), fileName: 'x.docx', contentType: '' }, 415);
  rejects({ buffer: pdf, fileName: 'x.pdf', contentType: 'text/html' }, 415);
  rejects({ buffer: Buffer.from([0xc3, 0x28]), fileName: 'bad.txt', contentType: 'text/plain' }, 415);
  rejects({ buffer: Buffer.alloc(0), fileName: 'x.pdf', contentType: 'application/pdf' }, 400);
  rejects({ buffer: pdf, fileName: 'noextension', contentType: '' }, 400);
  rejects({ buffer: null, fileName: 'x.pdf', contentType: '' }, 400);
  rejects({ buffer: Buffer.concat([pdf, Buffer.alloc(files.MAX_ATTACHMENT_BYTES)]), fileName: 'x.pdf', contentType: '' }, 413);
});

test('REQ158 sanitises display names and always downloads as an attachment', () => {
  assert.equal(files.sanitizeFileName(encodeURIComponent('..\\..\\etc/passwd<script>.pdf')), 'passwdscript.pdf');
  assert.equal(files.sanitizeFileName('%E0%A4%A'), '%E0%A4%A', 'malformed encoding is kept literally');
  assert.equal(files.sanitizeFileName('...hidden.pdf'), 'hidden.pdf');
  const long = files.sanitizeFileName('a'.repeat(300) + '.pdf');
  assert.equal(long.length, 120);
  assert.ok(long.endsWith('.pdf'));
  assert.equal(files.contentDisposition('Plan "v2" ✓.pdf'), `attachment; filename="Plan _v2_ _.pdf"; filename*=UTF-8''${encodeURIComponent('Plan "v2" ✓.pdf')}`);
});

test('REQ156 message bodies are normalised and bounded', () => {
  assert.equal(chat.normalizeBody('  Hi\r\nthere\u0000\u0007  '), 'Hi\nthere');
  assert.throws(() => chat.normalizeBody('   '), { status: 400 });
  assert.throws(() => chat.normalizeBody({ $gt: '' }), { status: 400 });
  assert.throws(() => chat.normalizeBody('x'.repeat(4001)), { status: 400 });
  assert.equal(chat.normalizeBody('', { required: false }), '');
  assert.throws(() => chat.normalizeClientMessageId('short'), { status: 400 });
  assert.equal(chat.normalizeClientMessageId('8b7f8a8e-1c2d-4e5f-9a0b-123456789abc'), '8b7f8a8e-1c2d-4e5f-9a0b-123456789abc');
});

test('historical automatic replies keep their content and message type in chat history', () => {
  const reply = chat.messageView({ kind: 'AutoReply', body: 'I will reply when I return.', automated: true });
  assert.equal(reply.kind, 'AutoReply');
  assert.equal(reply.body, 'I will reply when I return.');
  assert.equal(reply.automated, true);
});

test('REQ162 inbox order: most recent activity first, then students without messages by name', () => {
  const item = (fullName, lastMessageAt) => ({ student: { fullName }, lastMessageAt });
  const sorted = [item('Zed', null), item('Old', '2026-12-01T10:00:00Z'), item('Amy', null), item('New', '2026-12-05T10:00:00Z')]
    .sort(chat.compareInboxItems).map(entry => entry.student.fullName);
  assert.deepEqual(sorted, ['New', 'Old', 'Amy', 'Zed']);
});

test('REQ156 the shared session reader accepts only a well-formed session cookie', () => {
  const token = 'a'.repeat(64);
  assert.equal(readSessionToken(`theme=dark; guc_session=${token}`), token);
  assert.equal(readSessionToken('guc_session=short'), null);
  assert.equal(readSessionToken(undefined), null);
});

async function startApp(t, role, { loggedIn = true, studentType = 'Advising' } = {}) {
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: 'aaaaaaaaaaaaaaaaaaaaaaaa', authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role, accountStatus: 'Active', authVersion: 0,
    inAdvisingSystem: true, email: role === 'Student' ? 's@student.guc.edu.eg' : 'staff@guc.edu.eg' }) }));
  t.mock.method(StudentProfile, 'findOne', () => ({ select: () => ({ lean: async () => ({ _id: 'p1', user: 'aaaaaaaaaaaaaaaaaaaaaaaa', studentType }) }) }));
  const conversations = t.mock.method(AdvisingConversation, 'findById', () => { throw new Error('no database in this test'); });
  const server = createApp({ secret: 'advising-chat-unit-test-secret-32-characters!', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const call = (path, { method = 'GET', body } = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/advising-chat${path}`, {
    method,
    headers: { 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64), 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body)
  });
  return { call, conversations };
}

test('REQ156/162 coordinators and administrators cannot reach private messaging', async t => {
  for (const role of ['Coordinator', 'Administrator']) {
    await t.test(role, async t2 => {
      const { call, conversations } = await startApp(t2, role);
      for (const path of ['/inbox', '/unread-count', '/conversations/aaaaaaaaaaaaaaaaaaaaaaaa/messages', '/attachments/aaaaaaaaaaaaaaaaaaaaaaaa']) {
        assert.equal((await call(path)).status, 403, path);
      }
      assert.equal((await call('/conversations', { method: 'POST', body: {} })).status, 403);
      assert.equal(conversations.mock.callCount(), 0, 'no conversation was read');
    });
  }
});

test('REQ156 anonymous callers are rejected before any messaging logic', async t => {
  const { call, conversations } = await startApp(t, 'Student', { loggedIn: false });
  assert.equal((await call('/inbox')).status, 401);
  assert.equal((await call('/conversations/aaaaaaaaaaaaaaaaaaaaaaaa/messages')).status, 401);
  assert.equal(conversations.mock.callCount(), 0);
});

test('REQ156/162 normal students and advising students are refused where the feature does not apply', async t => {
  await t.test('normal student cannot open a conversation', async t2 => {
    const { call } = await startApp(t2, 'Student', { studentType: 'Normal' });
    const response = await call('/conversations', { method: 'POST', body: {} });
    assert.equal(response.status, 403);
  });
  await t.test('advising student has no advisor inbox', async t2 => {
    const { call } = await startApp(t2, 'Student');
    assert.equal((await call('/inbox')).status, 403);
  });
  await t.test('unknown query parameters and malformed ids are rejected', async t2 => {
    const { call } = await startApp(t2, 'Advisor');
    assert.equal((await call('/inbox?page=2')).status, 400);
    assert.equal((await call('/inbox?search=a&search=b')).status, 400);
    assert.equal((await call('/conversations/not-an-id/messages')).status, 404);
  });
});
