const express = require('express');
const StudentProfile = require('../models/StudentProfile');
const { getCurrentTerm } = require('../utils/currentTerm');

const router = express.Router();
const pageSize = 25;
const studentIdFormat = /^\d{2}-\d{5}$/;

// REQ 50: every advising student, including those assigned to other Advisors.
// The workflow status is derived from the current-term schedule rather than stored by hand.
function listPipeline({ termId, cursor }) {
  return [
    { $match: { studentType: 'Advising', ...(cursor ? { studentId: { $gt: cursor } } : {}) } },
    { $sort: { studentId: 1 } },
    { $lookup: { from: 'users', localField: 'user', foreignField: '_id', as: 'user',
      pipeline: [{ $project: { fullName: 1, email: 1 } }] } },
    { $unwind: '$user' },
    { $lookup: { from: 'users', localField: 'assignedAdvisor', foreignField: '_id', as: 'advisor',
      pipeline: [{ $project: { fullName: 1, email: 1 } }] } },
    { $lookup: { from: 'schedules', let: { student: '$_id' }, as: 'schedule', pipeline: [
      { $match: { $expr: { $and: [{ $eq: ['$student', '$$student'] }, { $eq: ['$term', termId] }] } } },
      { $project: { status: 1, updatedAt: 1 } }
    ] } },
    { $limit: pageSize + 1 },
    { $project: { studentId: 1, blockingStep: 1, lastUpdate: 1, user: 1,
      advisor: { $arrayElemAt: ['$advisor', 0] }, schedule: { $arrayElemAt: ['$schedule', 0] } } }
  ];
}

router.get('/', async (req, res) => {
  const cursor = req.query.cursor;
  if (Object.keys(req.query).some(key => key !== 'cursor') ||
      (cursor !== undefined && (typeof cursor !== 'string' || !studentIdFormat.test(cursor)))) {
    return res.status(400).json({ message: 'Invalid advising student list query. Refresh the list and try again.' });
  }
  const term = await getCurrentTerm();
  const rows = await StudentProfile.aggregate(listPipeline({ termId: term?._id ?? null, cursor }));
  const page = rows.slice(0, pageSize);
  res.json({
    term: term ? { termCode: term.termCode, year: term.year, season: term.season } : null,
    students: page.map(row => {
      const updates = [row.lastUpdate, row.schedule?.updatedAt].filter(Boolean).map(value => new Date(value));
      return {
        id: String(row._id), studentId: row.studentId, fullName: row.user.fullName, email: row.user.email,
        assignedAdvisor: row.advisor ? { id: String(row.advisor._id), fullName: row.advisor.fullName, email: row.advisor.email } : null,
        workflowStatus: row.schedule?.status || 'Not Started',
        blockingStep: row.blockingStep || null,
        lastUpdatedAt: updates.length ? new Date(Math.max(...updates)) : null
      };
    }),
    nextCursor: rows.length > pageSize ? page.at(-1).studentId : null
  });
});

module.exports = router;
