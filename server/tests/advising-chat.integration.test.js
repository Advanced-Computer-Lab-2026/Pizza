const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const http = require('node:http');
const { test } = require('node:test');
const mongoose = require('mongoose');
const { io: connectSocket } = require('socket.io-client');

require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const AdvisingConversation = require('../models/AdvisingConversation');
const AdvisingMessage = require('../models/AdvisingMessage');
const chat = require('../services/advisingChat');
const files = require('../services/advisingChatAttachments');
const { sessionTokenHash } = require('../services/sessionAuth');
const { attachAdvisingChat, detachAdvisingChat, TYPING_TIMEOUT_MS } = require('../services/advisingChatRealtime');
const createApp = require('../app');

// REQ 156, 157, 158 and 162 end to end: real routes, real Socket.IO clients, a throwaway MongoDB replica set.
// Opt-in only: RUN_ISOLATED_DB_TEST=1 and ADVISING_CHAT_TEST_MONGO_URI (never the application database).

const ORIGIN = 'http://localhost:5173';
const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << >>\n%%EOF\n');
const docxBytes = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('....[Content_Types].xml....word/document.xml....')]);

test('REQ156-158,162 advising chat on an isolated MongoDB', {
  skip: process.env.RUN_ISOLATED_DB_TEST !== '1' || !process.env.ADVISING_CHAT_TEST_MONGO_URI,
  timeout: 300000
}, async t => {
  assert.notEqual(process.env.ADVISING_CHAT_TEST_MONGO_URI, process.env.MONGO_URI, 'The test database must not be the application database.');
  await mongoose.connect(process.env.ADVISING_CHAT_TEST_MONGO_URI);
  t.after(() => mongoose.disconnect());
  await Promise.all([User.init(), AuthSession.init(), StudentProfile.init(), AdvisingConversation.init(), AdvisingMessage.init()]);

  // ---- fixtures -------------------------------------------------------------------------------------------
  const suffix = randomBytes(3).toString('hex');
  const user = (fullName, role, local, extra = {}) => User.create({
    fullName, role, password: 'IntegrationTest123!', email: `${local}.${suffix}@${role === 'Student' ? 'student.' : ''}guc.edu.eg`, ...extra
  });
  const advisorA = await user('Dr Alpha Advisor', 'Advisor', 'alpha');
  const advisorB = await user('Dr Beta Advisor', 'Advisor', 'beta');
  const coordinator = await user('Coord Person', 'Coordinator', 'coord');
  const studentAUser = await user('Laila Student', 'Student', 'laila');
  const studentBUser = await user('Mira Unrelated', 'Student', 'mira');
  const studentCUser = await user('Karim Second', 'Student', 'karim');
  const normalUser = await user('Nadia Normal', 'Student', 'nadia');
  const profile = (userDoc, studentId, studentType, assignedAdvisor) => StudentProfile.create({
    user: userDoc._id, studentId, studentType, faculty: 'MET', major: 'CS', currentSemester: 5, assignedAdvisor
  });
  const ids = randomBytes(2).readUInt16BE(0) % 9000 + 1000;
  const studentA = await profile(studentAUser, `64-${ids}1`, 'Advising', advisorA._id);
  const studentB = await profile(studentBUser, `64-${ids}2`, 'Advising', advisorB._id);
  const studentC = await profile(studentCUser, `64-${ids}3`, 'Advising', advisorA._id);
  await profile(normalUser, `64-${ids}4`, 'Normal');

  const tokens = new Map();
  async function login(userDoc) {
    const token = randomBytes(32).toString('hex');
    await AuthSession.create({ tokenHash: sessionTokenHash(token), user: userDoc._id, authVersion: 0, expiresAt: new Date(Date.now() + 3600000) });
    tokens.set(String(userDoc._id), token);
    return token;
  }
  const tok = {
    advisorA: await login(advisorA), advisorB: await login(advisorB), coordinator: await login(coordinator),
    studentA: await login(studentAUser), studentB: await login(studentBUser), studentC: await login(studentCUser), normal: await login(normalUser)
  };

  // ---- server ---------------------------------------------------------------------------------------------
  const app = createApp({ secret: 'advising-chat-integration-secret-32-chars!!', origin: ORIGIN, rateLimit: false, remindAdvisingDeadlines: async () => ({}) });
  const server = http.createServer(app);
  const ioServer = attachAdvisingChat(server, { origin: ORIGIN });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const sockets = new Set();
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    detachAdvisingChat();
    await new Promise(resolve => ioServer.close(() => resolve()));
    server.closeAllConnections?.();
  });

  async function api(token, method, path, { body, headers = {}, raw } = {}) {
    const response = await fetch(base + '/api/advising-chat' + path, {
      method,
      headers: {
        'X-Requested-With': 'GUC-Portal',
        ...(token ? { Cookie: 'guc_session=' + token } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers
      },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined)
    });
    const buffer = Buffer.from(await response.arrayBuffer());
    let json = null;
    if ((response.headers.get('content-type') || '').includes('application/json')) json = JSON.parse(buffer.toString('utf8'));
    return { status: response.status, json, buffer, headers: response.headers };
  }

  function connect(token, { auth = true } = {}) {
    const socket = connectSocket(base + '/advising-chat', {
      transports: ['websocket'], forceNew: true, reconnection: false,
      extraHeaders: auth && token ? { Cookie: 'guc_session=' + token } : {}
    });
    socket.events = [];
    socket.onAny((event, payload) => socket.events.push({ event, payload }));
    sockets.add(socket);
    return socket;
  }
  async function connected(token) {
    const socket = connect(token);
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    return socket;
  }
  const emit = (socket, event, payload, ms = 5000) => Promise.race([
    socket.emitWithAck(event, payload),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`No ack for ${event}`)), ms))
  ]);
  // Resolves on the next matching event received AFTER this call (register before triggering it).
  function waitFor(socket, event, predicate = () => true, ms = 5000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { socket.offAny(listener); reject(new Error(`Timed out waiting for ${event}`)); }, ms);
      const listener = (name, payload) => {
        if (name === event && predicate(payload)) { clearTimeout(timer); socket.offAny(listener); resolve(payload); }
      };
      socket.onAny(listener);
    });
  }
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const eventsOf = (socket, event, conversationId) => socket.events.filter(entry => entry.event === event &&
    (!conversationId || entry.payload?.conversationId === conversationId));
  const cid = () => randomUUID();
  let studentSocket;

  // Conversations
  const openedByStudent = await api(tok.studentA, 'POST', '/conversations', { body: {} });
  assert.equal(openedByStudent.status, 200, JSON.stringify(openedByStudent.json));
  const conversationId = openedByStudent.json.conversation.id;

  const sA = await connected(tok.studentA);
  const aA = await connected(tok.advisorA);
  const sB = await connected(tok.studentB);
  const aB = await connected(tok.advisorB);

  // =========================================== REQ 156 ===========================================
  await t.test('REQ156 unauthenticated and staff socket connections are rejected', async () => {
    for (const [token, auth, code] of [[null, false, 'UNAUTHENTICATED'], ['f'.repeat(64), true, 'UNAUTHENTICATED'], [tok.coordinator, true, 'FORBIDDEN']]) {
      const socket = connect(token, { auth });
      const error = await new Promise((resolve, reject) => {
        socket.once('connect', () => reject(new Error('connected without authorization')));
        socket.once('connect_error', resolve);
      });
      assert.equal(error.data?.code, code);
      socket.disconnect();
    }
    // The default namespace is closed.
    const plain = connectSocket(base, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { Cookie: 'guc_session=' + tok.studentA } });
    sockets.add(plain);
    await new Promise((resolve, reject) => { plain.once('connect', () => reject(new Error('default namespace open'))); plain.once('connect_error', resolve); });
    plain.disconnect();
  });

  await t.test('REQ156 the student and the assigned advisor open the same private conversation', async () => {
    const byAdvisor = await api(tok.advisorA, 'POST', '/conversations', { body: { studentProfileId: String(studentA._id) } });
    assert.equal(byAdvisor.status, 200);
    assert.equal(byAdvisor.json.conversation.id, conversationId);
    assert.equal(byAdvisor.json.conversation.counterpart.studentId, studentA.studentId);
    assert.equal(openedByStudent.json.conversation.counterpart.fullName, 'Dr Alpha Advisor');
    assert.equal(await AdvisingConversation.countDocuments({ student: studentA._id }), 1, 'opening is idempotent');
    // Spoofed identity fields in the body are ignored for students.
    const spoof = await api(tok.studentA, 'POST', '/conversations', { body: { studentProfileId: String(studentB._id) } });
    assert.equal(spoof.json.conversation.id, conversationId);
  });

  await t.test('REQ156 student → assigned advisor in real time, persisted before broadcast', async () => {
    let persistedWhenBroadcast;
    const received = new Promise(resolve => aA.once('message:new', async payload => {
      persistedWhenBroadcast = await AdvisingMessage.exists({ _id: payload.message.id });
      resolve(payload);
    }));
    const ack = await emit(sA, 'message:send', { conversationId, clientMessageId: cid(), body: '  Hello Dr Alpha, can we review my draft?  ' });
    assert.equal(ack.ok, true, JSON.stringify(ack));
    assert.equal(ack.message.body, 'Hello Dr Alpha, can we review my draft?');
    const payload = await received;
    assert.equal(payload.message.id, ack.message.id);
    assert.ok(persistedWhenBroadcast, 'message existed in MongoDB when the advisor received it');
    assert.equal(payload.message.readAt, null, 'delivery is not reading');
  });

  await t.test('REQ156 assigned advisor → student in real time', async () => {
    const received = waitFor(sA, 'message:new', payload => payload.message.body === 'Sure, I will check it today.');
    const ack = await emit(aA, 'message:send', { conversationId, clientMessageId: cid(), body: 'Sure, I will check it today.' });
    assert.equal(ack.ok, true);
    const payload = await received;
    assert.equal(payload.message.senderRole, 'Advisor');
  });

  await t.test('REQ156 a failed persistence is never broadcast', async t2 => {
    const before = await AdvisingMessage.countDocuments({ conversation: conversationId });
    const marker = aA.events.length;
    t2.mock.method(AdvisingConversation, 'updateOne', async () => { throw Object.assign(new Error('simulated write failure'), { code: 1 }); });
    const ack = await emit(sA, 'message:send', { conversationId, clientMessageId: cid(), body: 'This write fails' });
    t2.mock.restoreAll();
    assert.equal(ack.ok, false);
    assert.equal(ack.status, 500);
    await pause(300);
    assert.equal(await AdvisingMessage.countDocuments({ conversation: conversationId }), before, 'transaction rolled back');
    assert.equal(aA.events.slice(marker).filter(entry => entry.event === 'message:new').length, 0, 'nothing was broadcast');
  });

  await t.test('REQ156 unrelated students and unassigned advisors cannot read, join or send', async () => {
    for (const token of [tok.studentB, tok.advisorB]) {
      assert.equal((await api(token, 'GET', `/conversations/${conversationId}/messages`)).status, 404);
      assert.equal((await api(token, 'POST', `/conversations/${conversationId}/messages`, { body: { body: 'x', clientMessageId: cid() } })).status, 404);
      assert.equal((await api(token, 'POST', `/conversations/${conversationId}/read`, { body: { upToMessageId: conversationId } })).status, 404);
    }
    for (const socket of [sB, aB]) {
      const join = await emit(socket, 'conversation:join', { conversationId });
      assert.deepEqual([join.ok, join.status, join.code], [false, 404, 'NOT_FOUND']);
      const send = await emit(socket, 'message:send', { conversationId, clientMessageId: cid(), body: 'intrusion' });
      assert.deepEqual([send.ok, send.status], [false, 404]);
    }
    const advisorBOpen = await api(tok.advisorB, 'POST', '/conversations', { body: { studentProfileId: String(studentA._id) } });
    assert.equal(advisorBOpen.status, 404);
    assert.equal(eventsOf(sB, 'message:new').length + eventsOf(aB, 'message:new').length, 0, 'no foreign events were delivered');
    assert.equal(await AdvisingMessage.countDocuments({ body: 'intrusion' }), 0);
  });

  await t.test('REQ156 staff, normal students and anonymous callers are refused by the REST API', async () => {
    assert.equal((await api(tok.coordinator, 'GET', `/conversations/${conversationId}/messages`)).status, 403);
    assert.equal((await api(tok.normal, 'POST', '/conversations', { body: {} })).status, 403);
    assert.equal((await api(null, 'GET', `/conversations/${conversationId}/messages`)).status, 401);
  });

  await t.test('REQ156 invalid message payloads are rejected', async () => {
    for (const payload of [
      { conversationId, clientMessageId: cid(), body: '   ' },
      { conversationId, clientMessageId: cid(), body: 'x'.repeat(4001) },
      { conversationId, clientMessageId: cid(), body: { $ne: '' } },
      { conversationId, body: 'no client id' },
      { conversationId, clientMessageId: 'bad id!', body: 'x' }
    ]) {
      const ack = await emit(sA, 'message:send', payload);
      assert.deepEqual([ack.ok, ack.status], [false, 400], JSON.stringify(payload).slice(0, 80));
    }
    for (const payload of [null, 'text', ['array']]) {
      const ack = await emit(sA, 'message:send', payload);
      assert.deepEqual([ack.ok, ack.status], [false, 400]);
    }
    assert.equal((await emit(sA, 'message:send', { conversationId: 'not-an-id', clientMessageId: cid(), body: 'x' })).status, 404);
    const rest = await api(tok.studentA, 'POST', `/conversations/${conversationId}/messages`, { body: { body: '', clientMessageId: cid() } });
    assert.equal(rest.status, 400);
  });

  await t.test('REQ156 a retried message is stored and broadcast once', async () => {
    const clientMessageId = cid();
    const marker = aA.events.length;
    const first = await emit(sA, 'message:send', { conversationId, clientMessageId, body: 'Retry-safe message' });
    const second = await emit(sA, 'message:send', { conversationId, clientMessageId, body: 'Retry-safe message' });
    const third = await api(tok.studentA, 'POST', `/conversations/${conversationId}/messages`, { body: { clientMessageId, body: 'Retry-safe message' } });
    assert.deepEqual([first.duplicate, second.duplicate, third.json.duplicate, third.status], [false, true, true, 200]);
    assert.equal(second.message.id, first.message.id);
    assert.equal(await AdvisingMessage.countDocuments({ conversation: conversationId, clientMessageId }), 1);
    await pause(300);
    assert.equal(aA.events.slice(marker).filter(entry => entry.event === 'message:new').length, 1);
  });

  await t.test('REQ156/157 history is restored after a reconnect, including messages sent while offline', async () => {
    const history = await api(tok.studentA, 'GET', `/conversations/${conversationId}/messages`);
    const lastSeen = history.json.messages.at(-1).id;
    sA.disconnect();
    await emit(aA, 'message:send', { conversationId, clientMessageId: cid(), body: 'Sent while you were offline' });
    const again = await connected(tok.studentA);
    const gap = await api(tok.studentA, 'GET', `/conversations/${conversationId}/messages?after=${lastSeen}`);
    assert.equal(gap.status, 200);
    assert.deepEqual(gap.json.messages.map(message => message.body), ['Sent while you were offline']);
    assert.equal(gap.json.unreadCount, 2, 'unread count survives the reconnect');
    const join = await emit(again, 'conversation:join', { conversationId });
    assert.equal(join.ok, true);
    assert.equal(join.conversation.unreadCount, 2);
    studentSocket = again;
  });

  // =========================================== REQ 157 ===========================================
  await t.test('REQ157 chronological history with cursor pagination', async () => {
    const other = (await api(tok.studentC, 'POST', '/conversations', { body: {} })).json.conversation.id;
    const base = Date.now() - 3600000;
    await AdvisingMessage.insertMany(Array.from({ length: 25 }, (_, index) => ({
      conversation: other, sender: index % 2 ? advisorA._id : studentCUser._id, senderRole: index % 2 ? 'Advisor' : 'Student',
      body: `History ${String(index + 1).padStart(2, '0')}`, createdAt: new Date(base + index * 1000), readAt: new Date()
    })));
    const latest = await api(tok.studentC, 'GET', `/conversations/${other}/messages?limit=10`);
    assert.deepEqual(latest.json.messages.map(message => message.body), Array.from({ length: 10 }, (_, i) => `History ${16 + i}`));
    assert.equal(latest.json.hasMoreBefore, true);
    const older = await api(tok.studentC, 'GET', `/conversations/${other}/messages?limit=10&before=${latest.json.messages[0].id}`);
    assert.deepEqual(older.json.messages.map(message => message.body), Array.from({ length: 10 }, (_, i) => `History ${String(6 + i).padStart(2, '0')}`));
    const oldest = await api(tok.studentC, 'GET', `/conversations/${other}/messages?limit=10&before=${older.json.messages[0].id}`);
    assert.equal(oldest.json.messages.length, 5);
    assert.equal(oldest.json.hasMoreBefore, false);
    for (const query of ['?limit=0', '?limit=51', '?before=x', `?before=${conversationId}&after=${conversationId}`, '?unknown=1']) {
      assert.equal((await api(tok.studentC, 'GET', `/conversations/${other}/messages${query}`)).status, 400, query);
    }
  });

  await t.test('REQ157 unread counts, read receipts and persisted read state', async () => {
    const before = await api(tok.studentA, 'GET', '/unread-count');
    assert.equal(before.json.unreadCount, 2);
    const advisorUnread = await api(tok.advisorA, 'GET', '/unread-count');
    assert.ok(advisorUnread.json.unreadCount >= 2, 'advisor has unread student messages');
    const history = await api(tok.studentA, 'GET', `/conversations/${conversationId}/messages`);
    const latestId = history.json.messages.at(-1).id;
    const receipt = waitFor(aA, 'message:read', payload => payload.conversationId === conversationId && payload.readerId === String(studentAUser._id));
    const ack = await emit(studentSocket, 'message:read', { conversationId, upToMessageId: latestId });
    assert.deepEqual([ack.ok, ack.updated, ack.unreadCount], [true, 2, 0]);
    const event = await receipt;
    assert.equal(event.upToMessageId, latestId);
    // Only the advisor's messages were marked; the student's own messages are still unread by the advisor.
    assert.equal(await AdvisingMessage.countDocuments({ conversation: conversationId, sender: advisorA._id, readAt: null }), 0);
    assert.ok(await AdvisingMessage.countDocuments({ conversation: conversationId, sender: studentAUser._id, readAt: null }) >= 2);
    // A refresh/reconnect reads the same state from MongoDB.
    assert.equal((await api(tok.studentA, 'GET', '/unread-count')).json.unreadCount, 0);
    const repeat = await emit(studentSocket, 'message:read', { conversationId, upToMessageId: latestId });
    assert.deepEqual([repeat.updated, repeat.readAt], [0, null], 'reading twice changes nothing');
    assert.equal((await emit(studentSocket, 'message:read', { conversationId, upToMessageId: 'nope' })).status, 400);
    // Advisor reads via REST; the student's sockets get the receipt.
    const studentReceipt = waitFor(studentSocket, 'message:read', payload => payload.readerId === String(advisorA._id));
    const rest = await api(tok.advisorA, 'POST', `/conversations/${conversationId}/read`, { body: { upToMessageId: latestId } });
    assert.equal(rest.json.unreadCount, 0);
    await studentReceipt;
    assert.equal(await AdvisingMessage.countDocuments({ conversation: conversationId, readAt: null }), 0);
    assert.equal(eventsOf(sB, 'message:read').length + eventsOf(aB, 'message:read').length, 0);
  });

  await t.test('REQ157 typing indicators appear, stop, expire and clear on disconnect', async () => {
    assert.equal((await emit(aA, 'typing:start', { conversationId })).code, 'NOT_JOINED', 'typing requires a joined conversation');
    assert.equal((await emit(aA, 'conversation:join', { conversationId })).ok, true);
    const typing = waitFor(studentSocket, 'typing', payload => payload.isTyping && payload.userId === String(advisorA._id));
    assert.equal((await emit(aA, 'typing:start', { conversationId })).ok, true);
    await typing;
    const stopped = waitFor(studentSocket, 'typing', payload => !payload.isTyping && payload.userId === String(advisorA._id));
    await emit(aA, 'typing:stop', { conversationId });
    await stopped;
    // Student → advisor, then the indicator expires without a stop event.
    const studentTyping = waitFor(aA, 'typing', payload => payload.isTyping && payload.userId === String(studentAUser._id));
    await emit(studentSocket, 'typing:start', { conversationId });
    await studentTyping;
    await waitFor(aA, 'typing', payload => !payload.isTyping && payload.userId === String(studentAUser._id), TYPING_TIMEOUT_MS + 3000);
    // Disconnecting while typing clears the indicator.
    const temp = await connected(tok.studentA);
    await emit(temp, 'conversation:join', { conversationId });
    const tempTyping = waitFor(aA, 'typing', payload => payload.isTyping && payload.userId === String(studentAUser._id), 5000);
    await emit(temp, 'typing:start', { conversationId });
    await tempTyping;
    const cleared = waitFor(aA, 'typing', payload => !payload.isTyping && payload.userId === String(studentAUser._id));
    temp.disconnect();
    await cleared;
    // Leaving clears it too.
    const resumed = waitFor(studentSocket, 'typing', payload => payload.isTyping && payload.userId === String(advisorA._id));
    await emit(aA, 'typing:start', { conversationId });
    await resumed;
    const left = waitFor(studentSocket, 'typing', payload => !payload.isTyping && payload.userId === String(advisorA._id));
    await emit(aA, 'conversation:leave', { conversationId });
    await left;
  });

  await t.test('REQ157 typing events cannot target unauthorized conversations', async () => {
    const markerA = aA.events.length;
    const markerS = studentSocket.events.length;
    for (const socket of [sB, aB]) {
      assert.equal((await emit(socket, 'typing:start', { conversationId })).code, 'NOT_JOINED');
      assert.equal((await emit(socket, 'conversation:join', { conversationId })).status, 404);
    }
    await pause(200);
    assert.equal(aA.events.slice(markerA).filter(entry => entry.event === 'typing').length, 0);
    assert.equal(studentSocket.events.slice(markerS).filter(entry => entry.event === 'typing').length, 0);
  });

  // =========================================== REQ 158 ===========================================
  const upload = (token, conversation, bytes, name, type, extra = {}) => api(token, 'POST', `/conversations/${conversation}/attachments`, {
    raw: bytes, headers: { 'Content-Type': type, 'X-File-Name': encodeURIComponent(name), 'X-Client-Message-Id': cid(), ...extra }
  });
  let pdfAttachmentId;

  await t.test('REQ158 a valid attachment uploads into a persisted, broadcast message', async () => {
    const received = waitFor(aA, 'message:new', payload => payload.message.kind === 'Attachment');
    const response = await upload(tok.studentA, conversationId, pdfBytes, '../Transcript Fall 2026.pdf', 'application/pdf',
      { 'X-Message-Caption': encodeURIComponent('My transcript') });
    assert.equal(response.status, 201, JSON.stringify(response.json));
    const [attachment] = response.json.message.attachments;
    assert.deepEqual([attachment.name, attachment.mimeType, attachment.size], ['Transcript Fall 2026.pdf', 'application/pdf', pdfBytes.length]);
    assert.equal(response.json.message.body, 'My transcript');
    for (const hidden of ['fileId', 'storedName', 'sha256']) assert.equal(hidden in attachment, false, `${hidden} is not exposed`);
    const stored = await AdvisingMessage.findById(response.json.message.id).lean();
    assert.match(stored.attachments[0].storedName, /^[0-9a-f-]{36}\.pdf$/, 'server-generated file name');
    assert.equal(String(stored.conversation), conversationId);
    assert.equal((await received).message.id, response.json.message.id);
    pdfAttachmentId = attachment.id;
    const docx = await upload(tok.advisorA, conversationId, docxBytes, 'Plan.docx', 'application/octet-stream');
    assert.equal(docx.status, 201, 'generic browser MIME is accepted when the content matches');
    assert.equal(docx.json.message.attachments[0].mimeType, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  });

  await t.test('REQ158 invalid, disguised, empty and oversized files are rejected', async () => {
    const before = await AdvisingMessage.countDocuments({ kind: 'Attachment' });
    const cases = [
      [Buffer.from('MZ executable'), 'virus.exe', 'application/octet-stream', 415],
      [Buffer.from('not really a pdf'), 'fake.pdf', 'application/pdf', 415],
      [pdfBytes, 'doc.pdf', 'text/html', 415],
      [Buffer.from('<html>'), 'page.html', 'text/html', 415],
      [Buffer.from([0x00, 0x01, 0x02]), 'binary.txt', 'text/plain', 415],
      [Buffer.from('no extension'), 'README', 'text/plain', 400],
      [Buffer.alloc(0), 'empty.pdf', 'application/pdf', 400],
      [Buffer.concat([pdfBytes, Buffer.alloc(files.MAX_ATTACHMENT_BYTES)]), 'huge.pdf', 'application/pdf', 413]
    ];
    for (const [bytes, name, type, status] of cases) {
      const response = await upload(tok.studentA, conversationId, bytes, name, type);
      assert.equal(response.status, status, `${name}: ${JSON.stringify(response.json)}`);
    }
    assert.equal(await AdvisingMessage.countDocuments({ kind: 'Attachment' }), before);
    const bucketFiles = await mongoose.connection.db.collection(`${files.BUCKET_NAME}.files`).countDocuments();
    assert.equal(bucketFiles, 2, 'rejected uploads leave no stored files');
    assert.equal((await upload(tok.studentB, conversationId, pdfBytes, 'x.pdf', 'application/pdf')).status, 404, 'unrelated users cannot upload');
    const longCaption = await upload(tok.studentA, conversationId, pdfBytes, 'x.pdf', 'application/pdf', { 'X-Message-Caption': 'c'.repeat(501) });
    assert.equal(longCaption.status, 400, 'captions are limited to 500 characters');
  });

  await t.test('REQ158 only current participants can download, on every request', async () => {
    for (const token of [tok.studentA, tok.advisorA]) {
      const response = await api(token, 'GET', `/attachments/${pdfAttachmentId}`);
      assert.equal(response.status, 200);
      assert.deepEqual(response.buffer, pdfBytes);
      assert.equal(response.headers.get('content-type'), 'application/pdf');
      assert.match(response.headers.get('content-disposition'), /^attachment; filename="Transcript Fall 2026.pdf"/);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    }
    assert.equal((await api(tok.studentB, 'GET', `/attachments/${pdfAttachmentId}`)).status, 404);
    assert.equal((await api(tok.advisorB, 'GET', `/attachments/${pdfAttachmentId}`)).status, 404);
    assert.equal((await api(tok.coordinator, 'GET', `/attachments/${pdfAttachmentId}`)).status, 403);
    assert.equal((await api(null, 'GET', `/attachments/${pdfAttachmentId}`)).status, 401);
  });

  await t.test('REQ158 missing attachments are handled and files are never publicly reachable', async () => {
    assert.equal((await api(tok.studentA, 'GET', `/attachments/${new mongoose.Types.ObjectId()}`)).status, 404);
    assert.equal((await api(tok.studentA, 'GET', '/attachments/not-an-id')).status, 404);
    const stored = await AdvisingMessage.findOne({ 'attachments._id': pdfAttachmentId }).lean();
    const fileId = stored.attachments[0].fileId;
    assert.equal((await api(tok.studentA, 'GET', `/attachments/${fileId}`)).status, 404, 'the storage id is not a download key');
    for (const path of [`/advisingChatFiles/${fileId}`, `/uploads/${stored.attachments[0].storedName}`, `/${stored.attachments[0].storedName}`]) {
      const response = await fetch(base + path);
      assert.notEqual(response.status, 200, path);
    }
    await files.deleteStoredAttachment(fileId);
    const gone = await api(tok.studentA, 'GET', `/attachments/${pdfAttachmentId}`);
    assert.equal(gone.status, 410);
    assert.equal(gone.json.code, 'FILE_MISSING');
  });

  // =========================================== REQ 162 ===========================================
  await t.test('REQ162 the inbox lists only the advisor’s assigned students with unread counts', async () => {
    const inbox = await api(tok.advisorA, 'GET', '/inbox');
    assert.equal(inbox.status, 200);
    assert.deepEqual(inbox.json.items.map(item => item.student.studentId).sort(), [studentA.studentId, studentC.studentId].sort());
    assert.equal(inbox.json.items.some(item => item.student.studentId === studentB.studentId), false);
    const itemA = inbox.json.items.find(item => item.student.studentId === studentA.studentId);
    assert.equal(itemA.conversationId, conversationId);
    assert.equal(itemA.unreadCount, await AdvisingMessage.countDocuments({ conversation: conversationId, sender: { $ne: advisorA._id }, readAt: null }));
    const inboxB = await api(tok.advisorB, 'GET', '/inbox');
    assert.deepEqual(inboxB.json.items.map(item => item.student.studentId), [studentB.studentId]);
  });

  await t.test('REQ162 new messages reorder the inbox and update unread indicators live', async () => {
    const conversationC = (await api(tok.studentC, 'POST', '/conversations', { body: {} })).json.conversation.id;
    const sC = await connected(tok.studentC);
    const updated = waitFor(aA, 'conversation:updated', payload => payload.conversationId === conversationC && payload.unreadCount >= 1);
    await emit(sC, 'message:send', { conversationId: conversationC, clientMessageId: cid(), body: 'Question about my electives' });
    const event = await updated;
    assert.equal(event.lastMessage.snippet, 'Question about my electives');
    let order = (await api(tok.advisorA, 'GET', '/inbox')).json.items.map(item => item.conversationId);
    assert.equal(order[0], conversationC);
    await pause(20);
    await emit(studentSocket, 'message:send', { conversationId, clientMessageId: cid(), body: 'One more thing' });
    order = (await api(tok.advisorA, 'GET', '/inbox')).json.items.map(item => item.conversationId);
    assert.deepEqual(order, [conversationId, conversationC]);
    // Reading updates the advisor's own indicator.
    const lastC = (await api(tok.advisorA, 'GET', `/conversations/${conversationC}/messages`)).json.messages.at(-1).id;
    const cleared = waitFor(aA, 'conversation:updated', payload => payload.conversationId === conversationC && payload.unreadCount === 0);
    await emit(aA, 'message:read', { conversationId: conversationC, upToMessageId: lastC });
    await cleared;
    const item = (await api(tok.advisorA, 'GET', '/inbox')).json.items.find(entry => entry.conversationId === conversationC);
    assert.equal(item.unreadCount, 0);
  });

  await t.test('REQ162 inbox search by name, student ID and email', async () => {
    const search = async term => (await api(tok.advisorA, 'GET', '/inbox?search=' + encodeURIComponent(term))).json.items.map(item => item.student.studentId);
    assert.deepEqual(await search('laila'), [studentA.studentId]);
    assert.deepEqual(await search(studentC.studentId), [studentC.studentId]);
    assert.deepEqual(await search(`karim.${suffix}@student`), [studentC.studentId]);
    assert.deepEqual(await search('Mira'), [], 'another advisor’s student is never found');
    assert.deepEqual(await search('.*'), [], 'search text is literal');
    assert.equal((await api(tok.advisorA, 'GET', '/inbox?search=' + 'x'.repeat(101))).status, 400);
  });

  await t.test('REQ162 only advisors can use the inbox', async () => {
    assert.equal((await api(tok.studentA, 'GET', '/inbox')).status, 403);
    assert.equal((await api(tok.coordinator, 'GET', '/inbox')).status, 403);
    assert.equal((await api(null, 'GET', '/inbox')).status, 401);
  });

  // ============================ assignment changes and session revocation ============================
  await t.test('REQ156 reassignment immediately ends the previous advisor’s access', async () => {
    await StudentProfile.updateOne({ _id: studentA._id }, { $set: { assignedAdvisor: advisorB._id } });
    try {
      assert.equal((await api(tok.advisorA, 'GET', `/conversations/${conversationId}/messages`)).status, 404);
      assert.equal((await emit(aA, 'message:send', { conversationId, clientMessageId: cid(), body: 'old advisor' })).status, 404);
      assert.equal((await api(tok.studentA, 'GET', `/conversations/${conversationId}/messages`)).status, 404, 'the old pair is closed for both sides');
      const inboxA = (await api(tok.advisorA, 'GET', '/inbox')).json.items.map(item => item.student.studentId);
      assert.equal(inboxA.includes(studentA.studentId), false);
      const fresh = await api(tok.studentA, 'POST', '/conversations', { body: {} });
      assert.notEqual(fresh.json.conversation.id, conversationId);
      assert.equal(fresh.json.conversation.counterpart.fullName, 'Dr Beta Advisor');
      const marker = aA.events.length;
      const toB = waitFor(aB, 'message:new', payload => payload.conversationId === fresh.json.conversation.id);
      await emit(studentSocket, 'message:send', { conversationId: fresh.json.conversation.id, clientMessageId: cid(), body: 'Hello new advisor' });
      await toB;
      await pause(200);
      assert.equal(aA.events.slice(marker).filter(entry => entry.event === 'message:new').length, 0, 'old advisor receives nothing');
    } finally {
      await StudentProfile.updateOne({ _id: studentA._id }, { $set: { assignedAdvisor: advisorA._id } });
    }
  });

  await t.test('REQ156 a revoked session cannot keep using its socket', async () => {
    const socket = await connected(tok.studentC);
    await AuthSession.deleteOne({ tokenHash: sessionTokenHash(tok.studentC) });
    const disconnected = once(socket, 'disconnect');
    const ack = await emit(socket, 'message:send', { conversationId, clientMessageId: cid(), body: 'after logout' });
    assert.deepEqual([ack.ok, ack.code], [false, 'UNAUTHENTICATED']);
    await disconnected;
  });
});
