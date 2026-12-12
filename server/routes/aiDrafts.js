const router = require('express').Router();
const { OfferingError } = require('../services/courseOfferings');
const { generateAiDraft, refineAiDraft, applyAiDraft } = require('../services/aiDraftOptimizer');
const { readAiDraftAudit } = require('../services/aiDraftAudit');

function endpoint(roles, handler) {
  return async (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.status(403).json({ message: 'You do not have access to this AI draft action.' });
    try {
      return res.json(await handler(req));
    } catch (error) {
      if (error instanceof OfferingError) return res.status(error.status || 400).json({ message: error.message });
      if (error.code === 20) return res.status(503).json({ message: 'Applying drafts requires a MongoDB replica set or Atlas.' });
      if (['VersionError', 'DocumentNotFoundError'].includes(error.name) || error.code === 11000) {
        return res.status(409).json({ message: 'The draft or available seats changed. Reload the draft and try again.' });
      }
      return next(error);
    }
  };
}

const staff = ['Advisor', 'Coordinator'];
router.post('/students/:id/draft/ai/generate', endpoint(staff, req => generateAiDraft(req.params.id, req.user, req.body)));
router.post('/students/:id/draft/ai/refine', endpoint(staff, req => refineAiDraft(req.params.id, req.user, req.body)));
router.post(['/students/:id/draft/ai/apply', '/students/:id/draft/ai/apply-edited'], endpoint(staff, async req => {
  const edited = req.path.endsWith('/apply-edited');
  if (edited && !req.body?.edits) throw new OfferingError('Enter the draft changes you want to save.', 400);
  const schedule = await applyAiDraft(req.params.id, req.user, req.body);
  const message = edited ? `Edited AI draft saved as version ${schedule.version}.` : `AI option applied to draft version ${schedule.version}.`;
  return { message, version: schedule.version };
}));
router.get('/ai-draft-audit', endpoint(['Coordinator'], req => {
  const page = Math.min(10_000, Math.max(1, Number.parseInt(req.query.page, 10) || 1));
  return readAiDraftAudit(page, 20);
}));

module.exports = router;
