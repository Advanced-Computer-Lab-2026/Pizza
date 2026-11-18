const router = require('express').Router();
const exams = require('../services/studentExitExams');

const handle = (allowedQuery, work) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (Object.keys(req.query).some(key => !allowedQuery.includes(key))) return res.status(400).json({ message: 'Invalid personal exit-exam request query.' });
    const input = { user: req.user, requestId: req.params.requestId };
    if (req.query.page !== undefined) {
      if (typeof req.query.page !== 'string' || !/^[1-9]\d{0,5}$/.test(req.query.page)) return res.status(400).json({ message: 'Invalid exit-exam request page.' });
      input.page = Number(req.query.page);
    }
    await work(input, res);
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Your exit-exam requests could not be loaded. Refresh and try again.' });
  }
};

// REQ115 is a separate, read-only student API. The staff request/decision routes
// and their Advisor/Coordinator permissions remain unchanged.
router.get('/', handle(['page'], async (input, res) => res.json(await exams.list(input))));
router.get('/:requestId', handle([], async (input, res) => res.json(await exams.detail(input))));

module.exports = router;
