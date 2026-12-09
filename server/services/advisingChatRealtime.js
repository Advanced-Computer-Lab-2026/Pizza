const { Server } = require('socket.io');
const { readSessionToken, resolveSession, resolveSessionHash, sessionFailureMessage } = require('./sessionAuth');
const chat = require('./advisingChat');

// REQ 156/157 real-time transport on the Socket.IO namespace `/advising-chat`.
//
// - The handshake authenticates the httpOnly session cookie with the same rules as REST.
// - Each socket is placed ONLY in its own private `user:<id>` room by the server; there is no
//   client-controlled room joining. Conversation events are routed to the verified CURRENT
//   participants' user rooms, so a reassigned advisor or any other user never receives them.
// - Every client event re-validates the session and the conversation assignment.
// - Messages are persisted (advisingChat.postMessage) before any broadcast.

const NAMESPACE = '/advising-chat';
const TYPING_TIMEOUT_MS = 6000;
const userRoom = userId => `user:${userId}`;

let namespace = null;

function socketError(status, message, code) {
  return new chat.ChatError(status, message, code);
}

function ackPayload(error) {
  const status = error.status || 500;
  return {
    ok: false,
    status,
    code: error.code || 'ERROR',
    message: status >= 500 ? 'Something went wrong. Please try again.' : error.message
  };
}

const conversationIdFrom = payload => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw socketError(400, 'Invalid event payload.');
  return payload.conversationId;
};

function attachAdvisingChat(httpServer, { origin = process.env.CLIENT_ORIGIN || 'http://localhost:5173' } = {}) {
  const io = new Server(httpServer, {
    cors: { origin, credentials: true },
    // Browsers omit Origin on same-origin polling; a cross-site Origin is refused (the session
    // cookie is also SameSite=strict, so cross-site pages cannot authenticate).
    allowRequest: (req, callback) => callback(null, !req.headers.origin || req.headers.origin === origin),
    maxHttpBufferSize: 64 * 1024,
    serveClient: false
  });

  // The default namespace is not used by the portal.
  io.of('/').use((socket, next) => next(socketError(403, 'Use the advising chat namespace.', 'FORBIDDEN')));

  const nsp = io.of(NAMESPACE);
  nsp.use(async (socket, next) => {
    try {
      const { user, reason, tokenHash } = await resolveSession(readSessionToken(socket.handshake.headers.cookie));
      if (!user) {
        const error = new Error(sessionFailureMessage(reason));
        error.data = { code: 'UNAUTHENTICATED' };
        return next(error);
      }
      if (!['Student', 'Advisor'].includes(user.role)) {
        const error = new Error('Private advising messages are available only to advising students and advisors.');
        error.data = { code: 'FORBIDDEN' };
        return next(error);
      }
      socket.data.userId = String(user._id);
      socket.data.role = user.role;
      socket.data.tokenHash = tokenHash;
      socket.data.joined = new Set();
      socket.data.typing = new Map();
      next();
    } catch (error) {
      console.error('Advising chat handshake failed:', error.message);
      const failure = new Error('Messaging is unavailable right now. Try again.');
      failure.data = { code: 'ERROR' };
      next(failure);
    }
  });

  nsp.on('connection', socket => {
    socket.join(userRoom(socket.data.userId));

    // Re-checks the session for every event (logout, deactivation or advisor removal take effect immediately).
    async function currentUser() {
      const { user } = await resolveSessionHash(socket.data.tokenHash);
      if (!user || String(user._id) !== socket.data.userId) throw socketError(401, 'Your session has ended. Log in again.', 'UNAUTHENTICATED');
      return user;
    }

    const on = (event, work) => socket.on(event, async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const user = await currentUser();
        reply({ ok: true, ...(await work(user, payload)) });
      } catch (error) {
        if (!error.status) console.error(`Advising chat ${event} failed:`, error.message);
        reply(ackPayload(error));
        if (error.status === 401) socket.disconnect(true);
      }
    });

    on('conversation:join', async (user, payload) => {
      const conversationId = conversationIdFrom(payload);
      const context = await chat.authorizeConversation(user, conversationId);
      socket.data.joined.add(String(context.conversation._id));
      return { conversation: chat.conversationView(context, user, await chat.unreadFor(context.conversation._id, user._id)) };
    });

    on('conversation:leave', async (user, payload) => {
      const conversationId = String(conversationIdFrom(payload));
      socket.data.joined.delete(conversationId);
      stopTyping(socket, conversationId);
      return {};
    });

    on('message:send', async (user, payload) => {
      const conversationId = conversationIdFrom(payload);
      return chat.sendMessage(user, conversationId, payload);
    });

    on('message:read', async (user, payload) => chat.markRead(user, conversationIdFrom(payload), payload));

    on('typing:start', async (user, payload) => {
      const conversationId = String(conversationIdFrom(payload));
      if (!socket.data.joined.has(conversationId)) throw socketError(403, 'Open the conversation before typing.', 'NOT_JOINED');
      const context = await chat.authorizeConversation(user, conversationId);
      startTyping(socket, conversationId, counterpartOf(context.conversation, socket.data.userId));
      return {};
    });

    on('typing:stop', async (user, payload) => {
      stopTyping(socket, String(conversationIdFrom(payload)));
      return {};
    });

    socket.on('disconnect', () => {
      for (const conversationId of [...socket.data.typing.keys()]) stopTyping(socket, conversationId);
      socket.data.joined.clear();
    });
  });

  chat.advisingChatEvents.on('message:created', publishMessage);
  chat.advisingChatEvents.on('messages:read', publishRead);
  namespace = nsp;
  return io;
}

const counterpartOf = (conversation, userId) =>
  String(conversation.studentUser) === userId ? String(conversation.advisor) : String(conversation.studentUser);

function emitTyping(socket, conversationId, counterpartId, isTyping) {
  namespace?.to(userRoom(counterpartId)).emit('typing', { conversationId, userId: socket.data.userId, isTyping });
}

function startTyping(socket, conversationId, counterpartId) {
  const current = socket.data.typing.get(conversationId);
  if (current) clearTimeout(current.timer);
  const timer = setTimeout(() => stopTyping(socket, conversationId), TYPING_TIMEOUT_MS);
  timer.unref?.();
  socket.data.typing.set(conversationId, { timer, counterpartId });
  if (!current) emitTyping(socket, conversationId, counterpartId, true);
}

function stopTyping(socket, conversationId) {
  const current = socket.data.typing.get(conversationId);
  if (!current) return;
  clearTimeout(current.timer);
  socket.data.typing.delete(conversationId);
  emitTyping(socket, conversationId, current.counterpartId, false);
}

// Called only after the message has been committed to MongoDB.
async function publishMessage({ message, conversationId, participants, senderId }) {
  if (!namespace) return;
  // The sender's typing indicator ends with the message it was typing.
  for (const socket of namespace.sockets.values()) {
    if (socket.data.userId === senderId) stopTyping(socket, conversationId);
  }
  for (const participant of participants) namespace.to(userRoom(participant)).emit('message:new', { conversationId, message });
  await Promise.all(participants.map(async participant => {
    namespace.to(userRoom(participant)).emit('conversation:updated', {
      conversationId,
      lastMessage: { id: message.id, sender: message.sender, kind: message.kind, createdAt: message.createdAt,
        snippet: chat.snippetFor(message.kind, message.body, message.attachments.map(file => file.name)) },
      lastMessageAt: message.createdAt,
      unreadCount: await chat.unreadFor(conversationId, participant)
    });
  }));
}

async function publishRead({ conversationId, readerId, upToMessageId, readAt, participants }) {
  if (!namespace) return;
  for (const participant of participants) {
    namespace.to(userRoom(participant)).emit('message:read', { conversationId, readerId, upToMessageId, readAt });
  }
  namespace.to(userRoom(readerId)).emit('conversation:updated', {
    conversationId, unreadCount: await chat.unreadFor(conversationId, readerId)
  });
}

// Disconnects every chat socket opened with a session (used by logout).
function disconnectSession(tokenHash) {
  if (!namespace || !tokenHash) return;
  for (const socket of namespace.sockets.values()) {
    if (socket.data.tokenHash === tokenHash) socket.disconnect(true);
  }
}

// For teammates: emit a custom event to a user's private room (e.g. 'thread:updated').
function emitToUser(userId, event, payload) {
  namespace?.to(userRoom(String(userId))).emit(event, payload);
}

function detachAdvisingChat() {
  chat.advisingChatEvents.off('message:created', publishMessage);
  chat.advisingChatEvents.off('messages:read', publishRead);
  namespace = null;
}

module.exports = { NAMESPACE, TYPING_TIMEOUT_MS, attachAdvisingChat, detachAdvisingChat, disconnectSession, emitToUser };
