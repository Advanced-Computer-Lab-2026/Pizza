const express = require('express');
const discussions = require('../services/advisingDiscussions');

// Feature 4 — academic context cards and discussion threads (REQ 159, 160, 161). Owner: Zeyad.
// Mounted at /api/advising-context for authenticated Students and Advisors. Every handler re-checks
// the current advisor/student assignment through the messaging engine's authorizeConversation.
const router = express.Router();

function fail(res, error, fallback) {
  const status = error.status || 500;
  if (!error.status) console.error('Advising context request failed:', error.message);
  res.status(status).json({
    message: error.status ? error.message : fallback,
    ...(error.code ? { code: error.code } : {}),
    ...(error.threadId ? { threadId: error.threadId } : {})
  });
}

const handle = (allowedQuery, work, fallback = 'This could not be loaded. Refresh and try again.') => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const keys = Object.keys(req.query);
    if (keys.some(key => !allowedQuery.includes(key)) || keys.some(key => typeof req.query[key] !== 'string')) {
      return res.status(400).json({ message: 'Invalid request query.' });
    }
    await work(req, res);
  } catch (error) {
    fail(res, error, fallback);
  }
};

const body = req => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});
const created = (res, result) => res.status(result.duplicate ? 200 : 201).json(result);

// REQ 159/160: records of this conversation's student that can be shared as cards.
router.get('/conversations/:conversationId/shareable', handle([], async (req, res) => {
  res.json(await discussions.listShareable(req.user, req.params.conversationId));
}));

// REQ 159/160: share a record card (general chat, or a thread with `threadId`).
router.post('/conversations/:conversationId/cards', handle([], async (req, res) => {
  created(res, await discussions.shareRecord(req.user, req.params.conversationId, body(req)));
}, 'The record could not be shared. Try again.'));

// REQ 159/160: live, viewer-specific details for card messages ({ messageIds }).
router.post('/conversations/:conversationId/cards/resolve', handle([], async (req, res) => {
  res.json(await discussions.resolveCards(req.user, req.params.conversationId, body(req)));
}));

// REQ 160: read-only timetable behind a schedule card.
router.get('/conversations/:conversationId/schedules/:scheduleId', handle([], async (req, res) => {
  res.json(await discussions.schedulePreview(req.user, req.params.conversationId, req.params.scheduleId));
}, 'The schedule could not be loaded. Try again.'));

// REQ 161: discussion threads.
router.get('/conversations/:conversationId/threads', handle([], async (req, res) => {
  res.json(await discussions.listThreads(req.user, req.params.conversationId));
}));

router.post('/conversations/:conversationId/threads', handle([], async (req, res) => {
  created(res, await discussions.openThread(req.user, req.params.conversationId, body(req)));
}, 'The discussion could not be started. Try again.'));

router.get('/threads/:threadId', handle([], async (req, res) => {
  res.json(await discussions.getThread(req.user, req.params.threadId));
}));

router.get('/threads/:threadId/messages', handle(['before', 'limit'], async (req, res) => {
  res.json(await discussions.listThreadMessages(req.user, req.params.threadId, req.query));
}));

router.post('/threads/:threadId/messages', handle([], async (req, res) => {
  created(res, await discussions.sendThreadMessage(req.user, req.params.threadId, body(req)));
}, 'The message could not be sent. Try again.'));

router.post('/threads/:threadId/read', handle([], async (req, res) => {
  res.json(await discussions.markThreadRead(req.user, req.params.threadId, body(req)));
}, 'Read status could not be saved. Try again.'));

router.post('/threads/:threadId/resolve', handle([], async (req, res) => {
  res.json(await discussions.resolveThread(req.user, req.params.threadId));
}, 'The discussion could not be resolved. Try again.'));

router.post('/threads/:threadId/reopen', handle([], async (req, res) => {
  res.json(await discussions.reopenThread(req.user, req.params.threadId));
}, 'The discussion could not be reopened. Try again.'));

module.exports = router;
