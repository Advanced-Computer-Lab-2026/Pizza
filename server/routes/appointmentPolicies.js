const express = require('express');
const { getPolicy, savePolicy } = require('../services/appointmentPolicy');

const router = express.Router();

router.get('/current', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json({ policy: await getPolicy() });
  } catch {
    res.status(500).json({ message: 'Appointment policy could not be loaded. Please try again.' });
  }
});

router.put('/current', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const policy = await savePolicy(req.user._id, req.body);
    res.json({ policy, message: 'Appointment policy saved.' });
  } catch (error) {
    res.status(error.status || 500).json({
      message: error.status ? error.message : 'Appointment policy could not be saved. Please try again.'
    });
  }
});

module.exports = router;
