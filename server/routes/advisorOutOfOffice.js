const express = require('express');
const outOfOffice = require('../services/advisorOutOfOffice');

const router = express.Router();

function handle(work, fallback = 'Out-of-office settings could not be saved.') {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { await work(req, res); }
    catch (error) {
      const status = error.status || 500;
      if (!error.status) console.error('Advisor out-of-office request failed:', error.message);
      res.status(status).json({
        message: error.status ? error.message : fallback,
        ...(error.code ? { code: error.code } : {})
      });
    }
  };
}

router.get('/', handle(async (req, res) => res.json(await outOfOffice.getConfig(req.user)), 'Out-of-office settings could not be loaded.'));
router.put('/', handle(async (req, res) => res.json(await outOfOffice.saveConfig(req.user, req.body))));
router.patch('/enabled', handle(async (req, res) => res.json(await outOfOffice.setEnabled(req.user, req.body))));

module.exports = router;
