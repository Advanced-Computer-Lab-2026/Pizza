const express = require('express');
const announcements = require('../services/advisingAnnouncements');

const router = express.Router();

function handle(work, fallback = 'The announcement request could not be completed.') {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await work(req, res);
    } catch (error) {
      const status = error.status || 500;
      if (!error.status) console.error('Advising announcement request failed:', error.message);
      res.status(status).json({
        message: error.status ? error.message : fallback,
        ...(error.code ? { code: error.code } : {})
      });
    }
  };
}

function queryCriteria(query) {
  const allowed = ['incompleteSchedule', 'pendingPayment', 'match'];
  if (Object.keys(query).some(key => !allowed.includes(key)) ||
    ['incompleteSchedule', 'pendingPayment'].some(key => query[key] !== undefined && !['true', 'false'].includes(query[key]))) {
    throw Object.assign(new Error('Invalid audience preview query.'), { status: 400 });
  }
  return {
    incompleteSchedule: query.incompleteSchedule === 'true',
    pendingPayment: query.pendingPayment === 'true',
    ...(query.match !== undefined ? { match: query.match } : {})
  };
}

router.get('/audience-preview', handle(async (req, res) => {
  res.json(await announcements.previewAudience(req.user, queryCriteria(req.query)));
}));

router.get('/', handle(async (req, res) => {
  res.json(await announcements.listAnnouncements(req.user));
}));

router.post('/', handle(async (req, res) => {
  const announcement = await announcements.createAnnouncement(req.user, req.body);
  res.status(201).json({ announcement, message: announcement.status === 'Scheduled' && new Date(announcement.scheduledAt) > new Date()
    ? 'Announcement scheduled.' : 'Announcement queued for delivery.' });
}, 'The announcement could not be created. Try again.'));

router.post('/:announcementId/cancel', handle(async (req, res) => {
  const announcement = await announcements.cancelAnnouncement(req.user, req.params.announcementId);
  res.json({ announcement, message: 'Announcement cancelled.' });
}));

module.exports = router;
