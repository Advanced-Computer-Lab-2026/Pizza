const router = require('express').Router();
const { getOwnPublication } = require('../services/examTimetables');
router.get('/:id', async (req, res) => {
  try {
    if (Object.keys(req.query).length) return res.status(400).json({ message: 'No student or revision selector is accepted.' });
    res.json(await getOwnPublication(req.params.id, req.user));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    console.error('Published examination read failed:', error.name);
    res.status(500).json({ message: 'Published examinations could not be loaded.' });
  }
});
module.exports = router;
