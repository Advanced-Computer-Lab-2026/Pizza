const router = require('express').Router();
const { getOwnPublication, getOwnTimetable } = require('../services/studentExaminations');
router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
function respondError(res, error) {
  if (error.status) return res.status(error.status).json({ message: error.message });
  console.error('Published examination read failed:', error.name);
  res.status(500).json({ message: 'Published examinations could not be loaded.' });
}
router.get('/', async (req, res) => {
  try { res.json(await getOwnTimetable(req.query, req.user)); }
  catch (error) { respondError(res, error); }
});
router.get('/:id', async (req, res) => {
  try {
    if (Object.keys(req.query).length) return res.status(400).json({ message: 'No student or revision selector is accepted.' });
    res.json(await getOwnPublication(req.params.id, req.user));
  } catch (error) { respondError(res, error); }
});
module.exports = router;
