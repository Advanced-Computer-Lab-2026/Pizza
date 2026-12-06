# Feature 4: Private advising messages (REQ 156, 157, 158, 162)

This is the messaging foundation of the Context-Aware Academic Communication Center. It covers real-time private messages between an advising student and their **currently assigned** advisor, message history, unread counts, read receipts, typing indicators, document attachments, and the advisor inbox.

Owner: Adam (REQ 156, 157, 158, 162). It is built so Zeyad (REQ 159–161) and Mohamed Khaled (REQ 163–166) can add to it without changing how messages are stored or broadcast.

## Who can use it

| Account | Access |
|---|---|
| Advising student | Their own conversation with their current `StudentProfile.assignedAdvisor` |
| Advisor (active, in the advising system) | Conversations with advising students currently assigned to them, plus the inbox |
| Normal student, Coordinator, Administrator | No access (403). REQ 167 oversight must use metadata only and never these endpoints. |

Access is rechecked against the **current** assignment on every REST call, socket event and download. After a reassignment, the old (student, advisor) conversation is kept in MongoDB but neither side can open it, and the student starts a new conversation with the new advisor. A conversation the user cannot access returns the same 404 as one that doesn't exist, so it gives nothing away.

## Data model

**`AdvisingConversation`** (`server/models/AdvisingConversation.js`)

- `student` (StudentProfile), `studentUser` (User), `advisor` (User). Unique on `{ student, advisor }`.
- `lastMessageAt` and `lastMessage { message, sender, kind, snippet, createdAt }` drive the inbox order and preview.

**`AdvisingMessage`** (`server/models/AdvisingMessage.js`)

- `conversation`, `sender`, `senderRole` (`Student` | `Advisor`), `kind` (`Text` | `Attachment`), `body` (≤ 4000 characters, plain text).
- `clientMessageId`: unique per (conversation, sender). A retried send is stored once.
- `attachments[]`: `{ _id, fileId, storedName, originalName, extension, mimeType, size, sha256 }`. Only `id`, `name`, `mimeType`, `size` and `extension` are ever sent to clients.
- `readAt`: `null` until the **other** participant reads the message. Delivery never sets it.
- `createdAt` / `updatedAt`.

**Files** are stored in MongoDB GridFS, bucket `advisingChatFiles`, under random server-side names. Nothing is served from a static folder, and every download goes through the authorized API.

## REST API (`/api/advising-chat`)

All routes need the session cookie. Writes also need the usual `X-Requested-With: GUC-Portal` header.

| Method and path | Purpose |
|---|---|
| `POST /conversations` | Opens the conversation and creates it the first time; repeat calls are safe. Students send `{}`, advisors send `{ studentProfileId }`. Returns `{ conversation }`. A student with no usable advisor gets 409 with a clear message. |
| `GET /conversations/:id/messages?limit=&before=&after=` | Oldest-first page (default 30, max 50). Use `before=<messageId>` for older pages and `after=<messageId>` to catch up after a reconnect. Returns `{ messages, hasMoreBefore, hasMoreAfter, unreadCount }`. |
| `POST /conversations/:id/messages` | `{ body, clientMessageId }` sends a text message. Returns 201, or 200 with `duplicate: true`. |
| `POST /conversations/:id/read` | `{ upToMessageId }` marks the other participant's messages read. Returns `{ updated, readAt, unreadCount }`. |
| `POST /conversations/:id/attachments` | The raw file is the request body. Headers: `Content-Type`, `X-File-Name` (URI-encoded), `X-Client-Message-Id`, and optionally `X-Message-Caption` (URI-encoded, ≤ 500 characters). |
| `GET /attachments/:attachmentId` | Authorized download. Always sent with `Content-Disposition: attachment`, `nosniff` and `no-store`. 404 when not permitted or unknown; 410 if the stored file is missing. |
| `GET /inbox?search=` | Advisors only. Returns `{ items, totalAssigned, totalUnread }`. Search matches name, student ID or email. |
| `GET /unread-count` | Total unread messages for the current user (used for the sidebar badge). |

**Permitted attachments:** PDF, DOCX, XLSX, PPTX, TXT, PNG and JPEG, up to 10 MB. The server checks the extension, the declared MIME type and the actual file signature. Office files must be a ZIP that contains `[Content_Types].xml` and `word/`, `xl/` or `ppt/`. Text must be valid UTF-8. Anything else gets 415.

## Socket.IO contract (namespace `/advising-chat`)

The browser connects with `io('/advising-chat', { withCredentials: true })`. The handshake authenticates the httpOnly session cookie with the same rules as REST. Coordinators, Administrators and anonymous users are refused, and the default `/` namespace is closed.

Each socket is put in its own private `user:<userId>` room by the server. There is no event that lets a client join an arbitrary room. Conversation events are routed only to the verified current participants.

### Client → server (every event takes an acknowledgement callback)

Each event rechecks the session and the assignment. Acks are `{ ok: true, ... }` or `{ ok: false, status, code, message }`.

| Event | Payload | Ack data |
|---|---|---|
| `conversation:join` | `{ conversationId }` | `{ conversation }`. Required before typing events. |
| `conversation:leave` | `{ conversationId }` | `{}`. Also clears this socket's typing state. |
| `message:send` | `{ conversationId, clientMessageId, body }` | `{ message, duplicate }` |
| `message:read` | `{ conversationId, upToMessageId }` | `{ updated, readAt, unreadCount }` |
| `typing:start` / `typing:stop` | `{ conversationId }` | `{}` |

### Server → client

| Event | Payload |
|---|---|
| `message:new` | `{ conversationId, message }`. Sent only after the message is committed to MongoDB. |
| `message:read` | `{ conversationId, readerId, upToMessageId, readAt }` |
| `typing` | `{ conversationId, userId, isTyping }`. `false` is sent on stop, after 6 seconds of silence, on leave, on disconnect, or when that user's message arrives. |
| `conversation:updated` | `{ conversationId, lastMessage?, lastMessageAt?, unreadCount }`. Each recipient gets their own unread count. |

**Error codes:** `UNAUTHENTICATED` (the socket is then disconnected), `FORBIDDEN`, `NOT_FOUND`, `NOT_JOINED`, `INVALID_REQUEST`, `RATE_LIMITED` (more than 30 sends per minute per user), `CONFLICT`.

## Integration guide for Zeyad (REQ 159–161) and Mohamed Khaled (REQ 163–166)

Please reuse the engine instead of creating a second message store.

1. **Authorize first.** `const context = await chat.authorizeConversation(req.user, conversationId);` from `server/services/advisingChat.js`. It throws `ChatError` with `status` 404, 403, and so on. Never trust a user ID sent by the client.
2. **Send through the pipeline.** `await chat.postMessage({ context, sender: req.user, kind, body, clientMessageId, extraFields })`. It saves the message and updates the inbox order in one transaction, then broadcasts `message:new` and `conversation:updated` to both participants.
   - Add your new `kind` values (for example `RecordCard`, `ScheduleCard`, `AutoReply`) to `MESSAGE_KINDS` in `AdvisingMessage.js`, and add your fields to that schema.
   - Pass those fields through `extraFields`, for example `{ reference: { entityType, entityId } }` or `{ thread: threadId }`.
   - Store **references** (entity type and ID), not copies of sensitive records. Resolve live status when the card is read.
3. **React to messages** without editing my code: `chat.advisingChatEvents.on('message:created', ({ message, conversationId, participants, senderId }) => { ... })`. This suits out-of-office auto-replies. Mark automated replies so they never trigger another auto-reply, which prevents loops.
4. **Custom real-time events:** `emitToUser(userId, 'thread:updated', payload)` from `advisingChatRealtime.js` sends to that user's private room. Use your own prefixes (`thread:*`, `announcement:*`) and authorize the recipients first.
5. **Client:**
   - Reuse the shared socket from `useChatSocket` (App owns it) and `emitWithAck` from `client/src/chatSocket.js`.
   - The composer in `ChatConversation.jsx` has a toolbar row (the attach button). Add "Use template", "Share record" or "Share schedule" buttons there and insert text through the draft state.
   - The sidebar has a **Communication** group in `workspaceNavigation.js` for Announcements or Templates pages.
6. **Reserved names:**
   - Mine: `AdvisingConversation`, `AdvisingMessage`, `/api/advising-chat`, the `/advising-chat` namespace, and the `conversation:*`, `message:*` and `typing*` events.
   - Free for you, as named in the spec: `DiscussionThread`, `ResponseTemplate`, `Announcement`, `AnnouncementReceipt`, `AdvisorAvailabilityStatus`.
   - Feature 3 already uses `/api/advisor-availability` and `/api/appointments`.
7. **REQ 167 metadata:** use `createdAt`, `senderRole`, `readAt` and the conversation and thread status fields only. Never read `body` or attachments.

## Running locally

```
cd server && npm install && npm run dev      # REST + Socket.IO on :5000
cd client && npm install && npm run dev      # Vite on :5173 (proxies /api and /socket.io)
```

In production, put the API and the client on the same origin, or proxy both `/api` and `/socket.io` (with WebSocket upgrade) to the server. `CLIENT_ORIGIN` must match the browser origin.

## Tests

- `server/tests/advising-chat.test.js` needs no database and runs with `node --test tests/*.test.js`.
- `server/tests/advising-chat.integration.test.js` runs real routes and real Socket.IO clients against a **throwaway** replica set. It only runs when you opt in with `RUN_ISOLATED_DB_TEST=1` and `ADVISING_CHAT_TEST_MONGO_URI=<replica-set URI>`. Never point it at the shared `.env` database.
- `client/tests/chatState.test.js` covers client merge, read-receipt, inbox and attachment rules.
