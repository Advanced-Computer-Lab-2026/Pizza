const AcademicTerm = require('../models/AcademicTerm');

// A shared write serializes offering edits, creation and seat allocation per term.
// Sorted IDs keep cross-term edits from taking locks in opposite orders.
module.exports = async function lockTerms(termIds, session) {
  for (const term of [...new Set(termIds.map(String))].sort()) {
    const result = await AcademicTerm.updateOne({ _id: term }, { $inc: { schedulingRevision: 1 } }, { session });
    if (!result.matchedCount) throw Object.assign(new Error('Academic term not found.'), { code: 'TERM_NOT_FOUND' });
  }
};
