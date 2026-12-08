const express = require('express');
const { readPolicy, savePolicy } = require('../services/qualityPolicy');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    res.json(await readPolicy());
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to load the schedule quality policy.' });
  }
});

router.post('/', async (req, res) => {
  try {
    res.status(201).json(await savePolicy(req.body, req.user._id));
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to save the schedule quality policy.' });
  }
});

module.exports = router;
