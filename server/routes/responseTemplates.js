const express = require('express');
const mongoose = require('mongoose');
const ResponseTemplate = require('../models/ResponseTemplate');

const router = express.Router();
const TITLE_MAX = 80;
const BODY_MAX = 4000;

function advisorOnly(req, res, next) {
  if (req.user?.role !== 'Advisor' || req.user.accountStatus !== 'Active' || req.user.inAdvisingSystem !== true) {
    return res.status(403).json({ message: 'Only active advisors in the advising system can manage response templates.' });
  }
  next();
}

function validate(input) {
  const title = typeof input?.title === 'string' ? input.title.trim() : '';
  const body = typeof input?.body === 'string' ? input.body.trim() : '';
  const errors = [];
  if (!title || title.length > TITLE_MAX) errors.push(`Title must be between 1 and ${TITLE_MAX} characters.`);
  if (!body || body.length > BODY_MAX) errors.push(`Response must be between 1 and ${BODY_MAX} characters.`);
  return { title, body, errors };
}

router.use(advisorOnly);

router.get('/', async (req, res) => {
  const items = await ResponseTemplate.find({ advisor: req.user._id }).sort({ updatedAt: -1, _id: 1 }).lean();
  res.set('Cache-Control', 'no-store').json({ templates: items.map(({ _id, title, body, createdAt, updatedAt }) => ({
    id: String(_id), title, body, createdAt, updatedAt
  })) });
});

router.post('/', async (req, res) => {
  const { title, body, errors } = validate(req.body);
  if (errors.length) return res.status(400).json({ message: 'Check the template title and response.', errors });
  const template = await ResponseTemplate.create({ advisor: req.user._id, title, body });
  res.status(201).json({ template: { id: String(template._id), title: template.title, body: template.body, createdAt: template.createdAt, updatedAt: template.updatedAt } });
});

router.patch('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Template not found.' });
  const { title, body, errors } = validate(req.body);
  if (errors.length) return res.status(400).json({ message: 'Check the template title and response.', errors });
  const template = await ResponseTemplate.findOneAndUpdate(
    { _id: req.params.id, advisor: req.user._id }, { $set: { title, body } }, { new: true, runValidators: true }
  ).lean();
  if (!template) return res.status(404).json({ message: 'Template not found.' });
  res.json({ template: { id: String(template._id), title: template.title, body: template.body, createdAt: template.createdAt, updatedAt: template.updatedAt } });
});

router.delete('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Template not found.' });
  const template = await ResponseTemplate.findOneAndDelete({ _id: req.params.id, advisor: req.user._id }).lean();
  if (!template) return res.status(404).json({ message: 'Template not found.' });
  res.set('Cache-Control', 'no-store').json({ message: 'Saved response template deleted.' });
});

module.exports = router;
