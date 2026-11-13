const router = require('express').Router();
const creation = require('../services/graduationPlanCreation');

const handle = work => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (Object.keys(req.query).length) return res.status(400).json({ message: 'This graduation-planning view does not accept query parameters.' });
    await work(req, res);
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'The graduation plan could not be loaded or created. Refresh and try again.', errors: error.errors || [] });
  }
};

// REQ103 only: options and creation. Draft editing, deletion, unfinished saves,
// submission and exit-exam request/decision actions are intentionally separate.
router.get('/students/:studentId/options', handle(async (req, res) => {
  res.json(creation.options(await creation.loadContext(req.params.studentId)));
}));
router.post('/students/:studentId', handle(async (req, res) => {
  res.status(201).json(await creation.create({ studentId: req.params.studentId, advisorId: req.user._id, body: req.body }));
}));

router.use(require('./graduationPlanDrafts'));

module.exports = router;
