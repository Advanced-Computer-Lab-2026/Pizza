const express = require('express');
const { readPolicy, publishPolicy } = require('../services/qualityPolicy');

const router = express.Router();

router.get('/:termId', async (req, res) => {
  try {
    res.json(await readPolicy(req.params.termId));
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to load the schedule quality policy.' });
  }
});

router.post('/:termId/publish', async (req, res) => {
  try {
    res.status(201).json(await publishPolicy(req.params.termId, req.body, req.user._id));
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to publish the schedule quality policy.' });
  }
});

module.exports = router;
