const AcademicTerm = require('../models/AcademicTerm');

/**
 * Resolves the "current" academic term automatically based on today's date.
 *
 * Resolution order:
 *   1. A term whose termStart <= today <= termEnd  (we are inside it)
 *   2. The most recently started term whose termStart <= today  (between terms, use the last one)
 *   3. The next upcoming term whose termStart > today  (nothing has started yet)
 *
 * This replaces the manual `isCurrent` flag approach so the active term is
 * always derived from the calendar rather than a database toggle.
 */
async function getCurrentTerm(session = null) {  const now = new Date();

  // 1. Term that contains today
 const active = await AcademicTerm.findOne({
  termStart: { $lte: now },
  termEnd: { $gte: now }
}).sort({ termStart: -1 }).session(session);

  if (active) return active;

  // 2. Most recently started term (we are in a gap between terms)
  const past = await AcademicTerm.findOne({
  termStart: { $lte: now }
}).sort({ termStart: -1 }).session(session);

  if (past) return past;

  // 3. Next upcoming term (no term has started yet)
 const upcoming = await AcademicTerm.findOne({
  termStart: { $gt: now }
}).sort({ termStart: 1 }).session(session);

  return upcoming || null;
}

module.exports = { getCurrentTerm };
