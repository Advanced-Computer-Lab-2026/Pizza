const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const zlib = require('node:zlib');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicHistory = require('../models/AcademicHistory');
const StudentProfile = require('../models/StudentProfile');
const transcriptPdf = require('../services/transcriptPdf');
const createApp = require('../app');

const oid = value => new mongoose.Types.ObjectId(value);
const ids = { user: '333333333333333333333333', student: 'aaaaaaaaaaaaaaaaaaaaaaaa' };

function query(value) {
  const chain = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['populate', 'select', 'sort', 'lean']) chain[method] = () => chain;
  return chain;
}

// The text drawn in a PDF: pdfkit writes each run as WinAnsi hex strings inside compressed TJ arrays.
function pdfText(buffer) {
  const raw = buffer.toString('latin1');
  const runs = [];
  for (const [, stream] of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content;
    try { content = zlib.inflateSync(Buffer.from(stream, 'latin1')).toString('latin1'); } catch { continue; }
    for (const [, array] of content.matchAll(/\[([^\]]*)\] TJ/g)) {
      runs.push([...array.matchAll(/<([0-9a-fA-F]*)>/g)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1')).join(''));
    }
  }
  return { runs, all: runs.join(''), pages: (raw.match(/\/Type \/Page\b/g) || []).length };
}

const course = (n, code, title, credits) => ({ _id: oid(String(n).padStart(24, 'c')), courseCode: code, title, credits });
const intro = course(1, 'CSEN102', 'Introduction to Computer Science', 6);
const maths = course(2, 'MATH103', 'Maths', 8);
const german = course(3, 'DE101', 'German 1', 4);
const structures = course(4, 'CSEN301', 'Data Structures and Algorithms', 6);
const term = (n, year, season, code, start) => ({ _id: oid(String(n).padStart(24, 'e')), termCode: code, year, season, termStart: new Date(start) });
const winter24 = term(1, 2024, 'Winter', 'W2024', '2024-09-01');
const spring24 = term(2, 2024, 'Spring', 'S2024', '2025-02-01');
const summer24 = term(3, 2024, 'Summer', 'SU2024', '2025-06-15');
const winter25 = term(4, 2025, 'Winter', 'W2025', '2025-09-01');
const record = (n, courseDoc, termDoc, grade, resultStatus, attemptType = 'Regular') => ({ _id: oid(String(n).padStart(24, 'd')),
  course: courseDoc, term: termDoc, grade, resultStatus, attemptType, creditsEarned: resultStatus === 'Passed' ? courseDoc.credits : 0 });
const sampleHistory = () => ({ student: oid(ids.student), records: [
  record(1, intro, winter24, 'A-', 'Passed'), record(2, maths, winter24, 'F', 'Failed'),
  record(3, maths, spring24, 'C+', 'Passed', 'FirstMakeup'), record(4, german, summer24, null, 'Unattended'),
  record(5, structures, winter25, 'F', 'Failed'), record(6, structures, winter25, 'B', 'Passed', 'SecondMakeup')
] });
const profile = (overrides = {}) => ({ _id: oid(ids.student), studentId: '64-10008', studentType: 'Advising',
  major: 'Computer Science', user: { _id: oid(ids.user), fullName: 'Transcript Student' }, ...overrides });

async function endpoint(t, { role = 'Advisor', loggedIn = true, student = profile(), history = sampleHistory() } = {}) {
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: ids.user, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({
    select: async () => ({ _id: oid(ids.user), fullName: 'Signed In User',
      email: role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
      role, accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true })
  }));
  t.mock.method(StudentProfile, 'findOne', filter => query(student && (!filter.studentType || filter.studentType === student.studentType) &&
    (!filter._id || String(filter._id) === String(student._id)) && (!filter.user || String(filter.user) === String(student.user._id)) ? student : null));
  t.mock.method(AcademicHistory, 'findOne', filter => query(history && String(filter.student) === String(history.student) ? history : null));

  const app = createApp({ secret: 'academic-transcript-pdf-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return async path => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/academic-history${path}`, {
      headers: { Cookie: 'guc_session=' + 'a'.repeat(64) }
    });
    const type = response.headers.get('content-type') || '';
    return { status: response.status, type, disposition: response.headers.get('content-disposition'),
      body: type.startsWith('application/pdf') ? Buffer.from(await response.arrayBuffer()) : await response.json() };
  };
}

const student = '/students/' + ids.student;

test('the PDF of the selected year contains the displayed transcript, for the selected student', async t => {
  const request = await endpoint(t);
  const displayed = (await request(student + '/transcripts/2024')).body;
  const result = await request(student + '/transcripts/2024/pdf');

  assert.equal(result.status, 200);
  assert.equal(result.type, 'application/pdf');
  assert.equal(result.disposition, 'attachment; filename="transcript-64-10008-2024.pdf"');
  assert.equal(result.body.subarray(0, 5).toString(), '%PDF-');
  const { all } = pdfText(result.body);
  for (const expected of ['Academic transcript', 'Academic year 2024', 'Transcript Student', '64-10008', 'Computer Science',
    'Winter 2024', '(W2024)', 'Spring 2024', 'Summer 2024', 'Regular results', 'First-makeup results',
    'Credit hours earned in Winter 2024: 6', 'Credit hours earned in Spring 2024: 8', 'Credit hours earned in Summer 2024: 0']) {
    assert.ok(all.includes(expected), `missing ${expected}`);
  }
  // Every row the page displays for this year is in the PDF, with its grade and result.
  for (const term of displayed.terms) for (const sitting of term.sittings) for (const row of sitting.results) {
    assert.ok(all.includes(`${row.courseCode}${row.title}${row.creditHours}${row.grade || 'Not recorded'}${row.resultStatus}`),
      `missing row ${row.courseCode} ${sitting.attemptType}`);
  }
  assert.ok(!all.includes('CSEN301') && !all.includes('2025'), 'another year is not included');
});

test('selecting another year downloads that year\'s transcript', async t => {
  const request = await endpoint(t);
  const result = await request(student + '/transcripts/2025/pdf');
  assert.equal(result.status, 200);
  assert.equal(result.disposition, 'attachment; filename="transcript-64-10008-2025.pdf"');
  const { all } = pdfText(result.body);
  assert.ok(all.includes('Academic year 2025'));
  assert.ok(all.includes('CSEN301Data Structures and Algorithms6FFailed'));
  assert.ok(all.includes('Second-makeup results'));
  assert.ok(all.includes('CSEN301Data Structures and Algorithms6BPassed'));
  assert.ok(!all.includes('CSEN102') && !all.includes('First-makeup results'));
});

test('invalid, unattended and missing transcripts are not downloaded', async t => {
  const request = await endpoint(t);
  const invalid = await request(student + '/transcripts/20x4/pdf');
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.message, 'Choose a valid academic year (for example, 2025).');
  const unattended = await request(student + '/transcripts/2023/pdf');
  assert.equal(unattended.status, 404);
  assert.equal(unattended.body.message, 'No transcript exists for academic year 2023. Choose one of the attended academic years.');

  t.mock.restoreAll();
  const empty = await endpoint(t, { history: null });
  assert.equal((await empty(student + '/transcripts/2024/pdf')).status, 404);
});

test('an advising student downloads only their own transcript; Advisors and Coordinators any advising student', async t => {
  const own = await endpoint(t, { role: 'Student' });
  const mine = await own('/me/transcripts/2024/pdf');
  assert.equal(mine.status, 200);
  assert.ok(pdfText(mine.body).all.includes('Transcript Student'));
  const other = await own(student + '/transcripts/2024/pdf');
  assert.equal(other.status, 403);
  assert.equal(other.body.message, 'You may view only your own academic transcript.');

  t.mock.restoreAll();
  const coordinator = await endpoint(t, { role: 'Coordinator' });
  assert.equal((await coordinator(student + '/transcripts/2024/pdf')).status, 200);
  assert.equal((await coordinator('/me/transcripts/2024/pdf')).status, 403);

  t.mock.restoreAll();
  const nonAdvising = await endpoint(t, { student: profile({ studentType: 'Normal' }) });
  assert.equal((await nonAdvising(student + '/transcripts/2024/pdf')).status, 404);

  t.mock.restoreAll();
  const normal = await endpoint(t, { role: 'Student', student: profile({ studentType: 'Normal' }) });
  assert.equal((await normal('/me/transcripts/2024/pdf')).status, 403);

  t.mock.restoreAll();
  const admin = await endpoint(t, { role: 'Administrator' });
  assert.equal((await admin(student + '/transcripts/2024/pdf')).status, 403);

  t.mock.restoreAll();
  const signedOut = await endpoint(t, { loggedIn: false });
  const refused = await signedOut('/me/transcripts/2024/pdf');
  assert.equal(refused.status, 401);
  assert.notEqual(refused.type, 'application/pdf');
});

test('a PDF generation failure returns a readable error instead of a broken file', async t => {
  const request = await endpoint(t);
  t.mock.method(transcriptPdf, 'renderTranscriptPdf', async () => { throw new Error('font failure'); });
  t.mock.method(console, 'error', () => {});
  const result = await request(student + '/transcripts/2024/pdf');
  assert.equal(result.status, 500);
  assert.equal(result.body.message, 'The transcript PDF could not be generated. Please try again.');
});

test('long transcripts continue on numbered pages with repeated column headings', async () => {
  const results = Array.from({ length: 70 }, (_, index) => ({ id: String(index), courseCode: `C${100 + index}`,
    title: 'A long course title that needs more than one line in the course name column of the table',
    creditHours: 4, grade: 'B', resultStatus: 'Passed', creditsEarned: 4 }));
  const pdf = await transcriptPdf.renderTranscriptPdf({ student: { studentId: '64-10008', fullName: 'Transcript Student', major: 'DMET' },
    year: 2024, terms: [{ term: { termCode: 'W2024', year: 2024, season: 'Winter' }, creditHoursEarned: 280,
      sittings: [{ attemptType: 'Regular', results }] }] });
  const { runs, pages, all } = pdfText(pdf);
  assert.ok(pages > 1);
  assert.ok(all.includes(`Page ${pages} of ${pages}`));
  assert.equal(runs.filter(run => run === 'Course code').length, pages, 'each page repeats the table headings');
  assert.ok(all.includes('C169') && all.includes('Credit hours earned in Winter 2024: 280'));
});
