const router = require('express').Router();
const drafts = require('../services/graduationPlanDrafts');

const handle = work => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (Object.keys(req.query).length) return res.status(400).json({ message: 'This graduation-plan view does not accept query parameters.' });
    const input = { studentId: req.params.studentId, planId: req.params.planId, advisorId: req.user._id, body: req.body };
    await work(input, res);
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'The graduation-plan operation could not be completed. Refresh and try again.', errors: error.errors || [] });
  }
};

// Authentication and the Advisor role guard are inherited from the existing
// /api/graduation-plans mount. Every record query also checks its creating Advisor.
router.get('/students/:studentId/drafts', handle(async (input, res) => res.json(await drafts.list(input))));
router.post('/students/:studentId/drafts', handle(async (input, res) => res.status(201).json(await drafts.saveNew(input))));
router.get('/students/:studentId/plans/:planId', handle(async (input, res) => res.json(await drafts.detail(input))));
router.put('/students/:studentId/plans/:planId', handle(async (input, res) => res.json(await drafts.update(input))));
router.delete('/students/:studentId/plans/:planId', handle(async (input, res) => res.json(await drafts.remove(input))));
router.post('/students/:studentId/plans/:planId/submit', handle(async (input, res) => res.json(await drafts.submit(input))));

module.exports = router;
