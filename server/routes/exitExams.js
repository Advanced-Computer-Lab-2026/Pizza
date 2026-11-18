const router = require('express').Router();
const exams = require('../services/exitExams');

const handle = (allowedQuery, work) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (Object.keys(req.query).some(key => !allowedQuery.includes(key))) return res.status(400).json({ message: 'Invalid exit-exam query.' });
    const input = { ...req.params, user: req.user, body: req.body };
    if (req.query.planId !== undefined) input.planId = req.query.planId;
    if (req.query.page !== undefined) {
      if (typeof req.query.page !== 'string' || !/^[1-9]\d{0,5}$/.test(req.query.page)) return res.status(400).json({ message: 'Invalid exit-exam request page.' });
      input.page = Number(req.query.page);
    }
    await work(input, res);
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'The exit-exam operation could not be completed. Refresh and try again.' });
  }
};

router.get('/', handle(['page'], async (input, res) => res.json(await exams.list(input))));
router.get('/students/:studentId/options', handle(['planId'], async (input, res) => res.json(await exams.options(input))));
router.get('/students/:studentId/requests', handle(['page'], async (input, res) => res.json(await exams.list(input))));
router.post('/students/:studentId/requests', handle([], async (input, res) => res.status(201).json(await exams.submit(input))));
router.get('/:requestId', handle([], async (input, res) => res.json(await exams.detail(input))));
router.post('/:requestId/decision', handle([], async (input, res) => res.json(await exams.decide(input))));

module.exports = router;
