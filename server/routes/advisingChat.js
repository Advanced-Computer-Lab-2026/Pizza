const express = require('express');
const chat = require('../services/advisingChat');
const files = require('../services/advisingChatAttachments');

// REQ 156-158, 162 REST API, mounted at /api/advising-chat for authenticated Students and Advisors.
// The service layer re-checks advising-student status and the current advisor assignment on every call.
const router = express.Router();

function fail(res, error, fallback) {
  const status = error.status || 500;
  if (status >= 500 && !error.status) console.error('Advising chat request failed:', error.message);
  res.status(status).json({
    message: status >= 500 && !error.status ? fallback : error.message,
    ...(error.code ? { code: error.code } : {})
  });
}

const handle = (allowedQuery, work, fallback = 'Messages could not be loaded. Refresh and try again.') => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const keys = Object.keys(req.query);
    if (keys.some(key => !allowedQuery.includes(key)) || keys.some(key => typeof req.query[key] !== 'string')) {
      return res.status(400).json({ message: 'Invalid messaging query.' });
    }
    await work(req, res);
  } catch (error) {
    fail(res, error, fallback);
  }
};

const body = req => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});

const decodeHeader = value => {
  if (typeof value !== 'string') return '';
  try { return decodeURIComponent(value); } catch { return value; }
};

// Raw upload body (no multipart parser needed). Size is enforced while reading the stream.
const rawUpload = express.raw({ type: () => true, limit: files.MAX_ATTACHMENT_BYTES });
function readUpload(req, res, next) {
  const declared = Number(req.get('Content-Length'));
  if (Number.isFinite(declared) && declared > files.MAX_ATTACHMENT_BYTES) {
    return res.status(413).json({ message: 'Attachments must be 10 MB or smaller.', code: 'ATTACHMENT_TOO_LARGE' });
  }
  rawUpload(req, res, error => {
    if (!error) return next();
    if (error.type === 'entity.too.large') return res.status(413).json({ message: 'Attachments must be 10 MB or smaller.', code: 'ATTACHMENT_TOO_LARGE' });
    res.status(400).json({ message: 'The file upload could not be read. Try again.' });
  });
}

// REQ 156: open the current-assignment conversation (idempotent).
router.post('/conversations', handle([], async (req, res) => {
  res.json(await chat.openConversation(req.user, body(req)));
}, 'The conversation could not be opened. Try again.'));

// REQ 157: paginated history.
router.get('/conversations/:conversationId/messages', handle(['before', 'after', 'limit'], async (req, res) => {
  res.json(await chat.listMessages(req.user, req.params.conversationId, req.query));
}));

// REQ 156: send a text message (the socket event `message:send` uses the same service).
router.post('/conversations/:conversationId/messages', handle([], async (req, res) => {
  const result = await chat.sendMessage(req.user, req.params.conversationId, body(req));
  res.status(result.duplicate ? 200 : 201).json(result);
}, 'The message could not be sent. Try again.'));

// REQ 157: mark messages as read.
router.post('/conversations/:conversationId/read', handle([], async (req, res) => {
  res.json(await chat.markRead(req.user, req.params.conversationId, body(req)));
}, 'Read status could not be saved. Try again.'));

// REQ 158: upload an attachment as a new message.
// Headers: X-File-Name (URI-encoded), X-Client-Message-Id, optional X-Message-Caption (URI-encoded).
router.post('/conversations/:conversationId/attachments', readUpload, handle([], async (req, res) => {
  const result = await chat.sendAttachment(req.user, req.params.conversationId, {
    buffer: Buffer.isBuffer(req.body) ? req.body : null,
    fileName: req.get('X-File-Name'),
    contentType: req.get('Content-Type'),
    caption: decodeHeader(req.get('X-Message-Caption')),
    clientMessageId: req.get('X-Client-Message-Id')
  });
  res.status(result.duplicate ? 200 : 201).json(result);
}, 'The attachment could not be shared. Try again.'));

// REQ 158: authorized download; access is re-checked on every request.
router.get('/attachments/:attachmentId', handle([], async (req, res) => {
  const attachment = await chat.findAttachmentForDownload(req.user, req.params.attachmentId);
  res.set({
    'Content-Type': attachment.mimeType,
    'Content-Length': String(attachment.size),
    'Content-Disposition': files.contentDisposition(attachment.originalName),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, no-store'
  });
  await new Promise(resolve => {
    const stream = files.openAttachmentStream(attachment.fileId);
    stream.once('error', error => {
      console.error('Chat attachment stream failed:', error.message);
      if (!res.headersSent) {
        res.removeHeader('Content-Disposition');
        res.removeHeader('Content-Length');
        res.status(410).json({ message: 'This file is no longer stored. Ask the sender to share it again.', code: 'FILE_MISSING' });
      } else res.destroy(error);
      resolve();
    });
    res.once('finish', resolve);
    res.once('close', resolve);
    stream.pipe(res);
  });
}, 'The attachment could not be downloaded. Try again.'));

// REQ 162: advisor inbox.
router.get('/inbox', handle(['search'], async (req, res) => {
  res.json(await chat.inbox(req.user, { search: req.query.search }));
}, 'Your inbox could not be loaded. Refresh and try again.'));

router.get('/unread-count', handle([], async (req, res) => {
  res.json(await chat.unreadTotal(req.user));
}));

module.exports = router;
