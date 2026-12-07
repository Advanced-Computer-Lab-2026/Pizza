# Feature 4: Academic context cards, discussion threads and oversight (REQ 159, 160, 161, 167)

Owner: Zeyad. Built on Adam's messaging engine (`docs/feature-4-messaging.md`): every operation calls `authorizeConversation` (current assignment), and every card or thread message is stored and broadcast through `postMessage`, so it appears in the same history, inbox order and unread counts.

## What users get

| Requirement | Where | What it does |
|---|---|---|
| 159 Record cards | Messages → composer **inbox icon** | Share an extra-hours, slot-change, mandatory-removal/makeup or exit-exam request, a graduation plan, a payment or a deferred charge. The card shows the record's **live** status each time it is displayed and has **Open record**, which goes to the original page. |
| 160 Schedule cards | Messages → composer **calendar icon** | Share an advising draft schedule: course count, credit hours and a meetings-per-day strip. **Preview timetable** opens a read-only weekly calendar. Sharing never changes or approves the schedule. |
| 161 Discussion threads | Messages → header **Discussions** | Start a discussion about a record, or a general one with a title. The status shows who must reply next (*Awaiting advisor* / *Awaiting student*). Either participant can **Resolve** or **Reopen**. Thread status is independent of the request decision. Thread messages also appear in the main chat with a gold chip that opens the thread. |
| 167 Oversight | Communication → **Communication oversight** (Coordinator, Administrator) | Response times, unresolved/resolved counts, resolution rate, time to resolve, stale discussions, a weekly trend, and breakdowns by category and advisor. Metadata only. |

## Data model

- `AdvisingMessage` (Adam's): new kinds `RecordCard` and `ScheduleCard`; new fields `reference { entityType, entityId }` and `thread` (null for the general chat). `messageView` now also returns `reference` and `thread`, as IDs only.
- `DiscussionThread` (new): `conversation`, `student`, `studentUser`, `advisor`, `title`, `category`, optional `reference`, `status` (`AwaitingAdvisor` | `AwaitingStudent` | `Resolved`), `openedBy`/`openedByRole`, `messageCount`, `lastMessageAt`, `firstResponseAt`, `resolvedAt`/`resolvedBy`, `resolutionCount`, `reopenCount` and `history[]`. A unique `activeKey` allows only one **open** discussion per record per conversation.

`entityType` is one of `ExtraHourRequest`, `SlotChangeRequest`, `MandatoryRemovalRequest`, `ExitExamRequest`, `GraduationPlan`, `PaymentTransaction`, `DeferredCharge` or `Schedule`.

## Access rules (re-checked on every read)

- The record must belong to the conversation's student; otherwise the card is "unavailable", with the same message whether the record is missing, foreign or hidden.
- Graduation plans: students see only an **Accepted** plan; advisors see Accepted plans and plans they created.
- Schedules: students see only a validated review-ready or processed schedule (`studentCanView`, REQ 31). Advisors see their assigned student's advising schedule.
- **Sharing** requires that **both** participants may see the record. For example, a draft that is not Ready for Student Review cannot be shared with the student (409).
- Coordinators and Administrators get 403 on every `/api/advising-context` route.

## REST API (`/api/advising-context`, Student and Advisor)

| Method and path | Purpose |
|---|---|
| `GET /conversations/:id/shareable` | Records that can be shared, as card views with `shareable` set. |
| `POST /conversations/:id/cards` | `{ reference: { entityType, entityId }, body?, clientMessageId, threadId? }` posts a card. |
| `POST /conversations/:id/cards/resolve` | `{ messageIds }` (≤ 60) returns `{ cards: { [messageId]: cardView } }` resolved for the viewer. |
| `GET /conversations/:id/schedules/:scheduleId` | Read-only timetable: events, courses, credit hours, days off. |
| `GET /conversations/:id/threads` | `{ threads, counts: { open, awaitingYou, resolved } }` |
| `POST /conversations/:id/threads` | `{ title?, body, clientMessageId, reference? }` opens a thread and posts its first message. 409 `THREAD_EXISTS` if the record already has an open thread. |
| `GET /threads/:id` and `GET /threads/:id/messages?before=&limit=` | Thread details and history. |
| `POST /threads/:id/messages` | `{ body, clientMessageId }`. 409 `THREAD_RESOLVED` if the thread is resolved. |
| `POST /threads/:id/read` | `{ upToMessageId }` marks only that thread's messages as read. |
| `POST /threads/:id/resolve` and `POST /threads/:id/reopen` | Lifecycle changes, recorded in `history`. |

`GET /api/communication-oversight/metrics?range=7d|30d|90d|all` (Coordinator, Administrator) returns aggregates only. Its queries select `conversation`, `senderRole`, `createdAt`, and thread `status`/`category`/timestamps, and never `body`, attachments, titles or references.

## Socket events (via `emitToUser`)

| Event | Payload |
|---|---|
| `thread:updated` | `{ conversationId, threadId, status? }`. Clients re-read the thread through the API. |
| `thread:read` | `{ conversationId, threadId, readerId, messageIds, readAt }` |

The reader also receives Adam's `conversation:updated` with the new `unreadCount`.

## For Mohamed Khaled (REQ 163–166)

- Templates: the thread composer is a plain textarea in `ChatThreads.jsx` (`ThreadDetail`). A "Use template" button can set `draft` there, just like the main composer.
- Auto-replies: card and thread messages fire Adam's `message:created`. `message.kind` and `message.thread` tell you what was sent. Post your reply through `postMessage` with no `thread`, so it lands in the general chat.

## Tests

- `server/tests/advising-context.test.js` needs no database. It covers access rules, card views, reference validation, thread status rules, response-time maths, staff 403s, and metrics that never select message bodies.
- `client/tests/chatContext.test.js` covers card and thread helpers. `workspaceNavigation.test.js` covers the oversight page access.
