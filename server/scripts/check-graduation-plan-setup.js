// Read-only REQ103 diagnostic. Uses the same .env and term selector as the app;
// never seeds records, publishes offerings, or creates indexes/collections.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const { nextTerms } = require('../services/graduationPlanCreation');

async function main() {
  const codes = [...new Set(process.argv.slice(2))];
  if (codes.includes('--help')) {
    console.log('Usage: node scripts/check-graduation-plan-setup.js [courseCode ...]');
    return;
  }
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not configured.');
  await mongoose.connect(process.env.MONGO_URI, {
    autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000
  });
  const now = new Date();
  const cutoff = new Date(now); cutoff.setUTCFullYear(cutoff.getUTCFullYear() + 1);
  const terms = await AcademicTerm.find({}).select('termCode season termStart termEnd').sort({ termStart: 1 }).lean();
  const selected = nextTerms(terms, now);
  const selectedIds = new Set(selected.map(term => String(term._id)));
  const counts = await CourseOffering.aggregate([
    { $group: { _id: { term: '$term', published: '$isPublished' }, count: { $sum: 1 } } }
  ]);
  const offeringCount = (term, published) => counts.filter(row => String(row._id.term) === String(term._id) &&
    Boolean(row._id.published) === published).reduce((sum, row) => sum + row.count, 0);
  const selectedTerms = selected.map(term => ({ termCode: term.termCode, season: term.season }));
  const termReport = terms.map(term => ({
    termCode: term.termCode, season: term.season, termStart: term.termStart, termEnd: term.termEnd,
    selected: selectedIds.has(String(term._id)),
    reason: selectedIds.has(String(term._id)) ? 'Selected for planning'
      : new Date(term.termStart) < now ? 'Already started'
        : new Date(term.termStart) >= cutoff ? 'Outside the coming-year start window' : 'A nearer occurrence of this season is selected',
    publishedOfferings: offeringCount(term, true), draftOfferings: offeringCount(term, false)
  }));

  // Case-insensitive literal matching diagnoses display/casing differences;
  // actual offering relationships are always matched by course ObjectId.
  const literal = code => new RegExp('^' + code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
  const courses = codes.length ? await Course.find({ courseCode: { $in: codes.map(literal) } })
    .select('courseCode offeringSeason').lean() : [];
  const offerings = courses.length ? await CourseOffering.find({ course: { $in: courses.map(course => course._id) } })
    .select('course term isPublished').lean() : [];
  const courseReport = courses.map(course => {
    const related = offerings.filter(offering => String(offering.course) === String(course._id));
    return {
      courseCode: course.courseCode, offeringSeason: course.offeringSeason || null,
      availablePlanningTerms: selected.filter(term => term.season === course.offeringSeason &&
        related.some(offering => offering.isPublished && String(offering.term) === String(term._id))).map(term => term.termCode),
      existingOfferings: related.map(offering => ({
        termCode: terms.find(term => String(term._id) === String(offering.term))?.termCode || 'Missing term reference',
        isPublished: offering.isPublished
      }))
    };
  });
  console.log(JSON.stringify({
    checkedAt: now, planningStartBefore: cutoff, selectedTerms,
    missingSeasons: ['Winter', 'Spring', 'Summer'].filter(season => !selected.some(term => term.season === season)),
    terms: termReport,
    missingCourseCodes: codes.filter(code => !courses.some(course => course.courseCode.toLowerCase() === code.toLowerCase())),
    courses: courseReport
  }, null, 2));
}

main().catch(error => {
  // Do not echo connection strings, credentials or database-driver diagnostics.
  console.error(error.name === 'MongooseServerSelectionError'
    ? 'Could not connect to the configured MongoDB. Check your database connection and network access.'
    : 'Setup check failed. Check server/.env and the database configuration.');
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
