// Built-client fixtures only. Uses the real pure validator, never MongoDB/Ollama.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateTimetable } = require('../../server/services/examTimetableValidation');
const id = n => n.toString(16).padStart(24, '0');
const term = { id: id(1), termCode: 'W2027', season: 'Winter', year: 2027 };
const period = { id: id(10), term, type: 'Midterm', startDate: '2027-01-10', endDate: '2027-01-21', defaultDuration: 120, version: 0 };
const courses = Array.from({ length: 7 }, (_, index) => ({ id: id(100 + index), courseCode: `CS${100 + index}`, title: `Examination course ${index + 1}`, registrations: 1 }));
const source = { courses, registrations: [...courses.map((course, i) => ({ studentId: id(800 + i), courseId: course.id })),
  { studentId: id(800), courseId: courses[1].id }],
  configuration: { term: term.id, type: 'Midterm', startDate: period.startDate, endDate: period.endDate,
    allowedDays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'], timeSlots: [{ startTime: '09:00', endTime: '11:00' }], defaultDuration: 120 } };
const entries = courses.map(course => ({ courseId: course.id, courseCode: course.courseCode, title: course.title,
  date: '2027-01-10', startTime: '09:00', endTime: '11:00', duration: 120 }));
const priorities = { mode: 'AI', model: 'qwen3:1.7b', strategy: 'balanced' };
const candidates = [
  { id: id(20), candidateId: 'candidate-1', label: 'Balanced candidate', entries: entries.map((entry, index) => index === 0 ? { ...entry, date: '2027-01-11' } : entry) },
  { id: id(21), candidateId: 'candidate-2', label: 'Compact candidate', entries },
].map(candidate => {
  const report = validateTimetable(source, candidate.entries);
  return { ...candidate, metrics: report.metrics, validation: { complete: true, validSlots: true, zeroStudentClashes: !report.metrics.studentClashes },
    unscheduledCourses: report.unscheduledCourses, unresolvedClashes: report.unresolvedClashes };
});

async function main() {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } }), errors = [], writes = [];
    page.on('pageerror', error => errors.push(error.message));
    const output = path.resolve(__dirname, '../../.cache/exam-review'); fs.mkdirSync(output, { recursive: true });
    let draft = null, published = null, revision = 0, publicationRevision = 0, stale = false, reviewed = false, unavailable = false;
    const summary = row => row && { ...row, validation: validateTimetable({ ...source, sourceError: unavailable ? 'A confirmed registration references an unpublished offering.' : null }, row.entries) };
    const context = () => ({ periodVersion: 0, publicationRevision, draft: summary(draft), published: summary(published),
      courses, configuration: source.configuration, sourceError: unavailable ? 'A confirmed registration references an unpublished offering.' : null,
      review: reviewed ? { needsReview: true, courseIds: [courses[0].id], validation: summary(published).validation } : null });
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname.replace('/api', '');
      const root = `/exam-preparation/${period.id}`, reviewPath = root + '/timetable';
      let data = {}, status = 200;
      if (endpoint === '/me') data = { profile: { id: 'coordinator', role: 'Coordinator', fullName: 'Test Coordinator', email: 'staff@guc.edu.eg' } };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/pending-work-dashboard') data = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint === '/exam-preparation/periods') data = { periods: [period] };
      else if (endpoint === root) data = { period, courses, conflictEdges: [], totals: { courses: 7, normalStudents: 7, advisingStudents: 0, registrations: 7, studentsWithExams: 7, exemptCourses: 0, conflictPairs: 0 } };
      else if (endpoint === root + '/candidates') data = { generationRevision: 1, generation: { isCurrent: true, candidates } };
      else if (endpoint.startsWith(reviewPath)) {
        if (request.method() !== 'GET') {
          const body = request.postDataJSON(); writes.push({ endpoint, body });
          assert.equal(body.expectedDraftId, draft?.id || null); assert.equal(body.expectedDraftVersion, draft?.version || 0);
          assert.equal(body.expectedPublicationRevision, publicationRevision); assert.equal(body.expectedPeriodVersion, 0);
          const action = endpoint.slice(reviewPath.length);
          if (action === '/draft') {
            assert.equal(body.candidateId, id(21)); assert.equal(body.expectedGenerationRevision, 1);
            draft = { id: id(900 + ++revision), revision, version: 0, label: 'Compact candidate', priorities, status: 'Draft', entries: structuredClone(entries) };
          } else if (action === '/revise') draft = { ...structuredClone(published), id: id(900 + ++revision), revision, version: 0, status: 'Draft' };
          else if (action.startsWith('/entries/')) {
            const courseId = action.split('/').pop();
            if (request.method() === 'DELETE') draft.entries = draft.entries.filter(entry => entry.courseId !== courseId);
            else {
              assert.deepEqual(Object.keys(body.entry).sort(), ['date', 'duration', 'startTime']);
              const course = courses.find(course => course.id === courseId), [h, m] = body.entry.startTime.split(':').map(Number);
              const end = h * 60 + m + body.entry.duration;
              draft.entries = draft.entries.filter(entry => entry.courseId !== courseId);
              draft.entries.push({ courseId, courseCode: course.courseCode, title: course.title, ...body.entry,
                endTime: `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}` });
              draft.entries.sort((a, b) => a.courseCode.localeCompare(b.courseCode));
            } draft.version++;
          } else if (action === '/validate') draft.version++;
          else if (action === '/publish') {
            if (stale) { stale = false; status = 409; data = { message: 'Registrations changed after review. Reload and validate before publishing.' }; }
            else {
              assert.equal(body.expectedValidationFingerprint, validateTimetable(source, draft.entries).fingerprint);
              assert.equal(validateTimetable(source, draft.entries).canPublish, true);
              published = { ...structuredClone(draft), status: 'Published', publicationRevision: ++publicationRevision, publishedAt: new Date().toISOString() };
              draft = null; reviewed = false;
            }
          }
        }
        if (status === 200) data = { ...context(), message: request.method() === 'GET' ? undefined : 'Timetable action completed.' };
      }
      if (unavailable && [root, root + '/candidates'].includes(endpoint)) { status = 409; data = { message: 'A confirmed registration references an unpublished offering.' }; }
      await route.fulfill({ status, json: data });
    });
    await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5189') + '/?page=examPreparation');
    await page.getByRole('navigation', { name: 'Exam preparation steps' }).getByRole('button', { name: 'Choose a draft', exact: true }).click();
    await page.getByRole('button', { name: /^Compact candidate/ }).click();
    await page.getByRole('button', { name: 'Edit selected draft', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Timetable review and publication', exact: true });
    await panel.getByRole('table', { name: 'Review draft examinations', exact: true }).waitFor();
    const publish = panel.getByRole('button', { name: 'Publish timetable', exact: true });
    assert(await publish.isDisabled());
    assert.equal(await panel.getByRole('table', { name: 'Review draft examinations' }).locator('tbody tr').count(), 6);
    const pager = panel.getByRole('navigation', { name: 'Review draft examinations pages' });
    await pager.getByRole('button', { name: 'Next', exact: true }).click();
    assert.equal(await panel.getByRole('table', { name: 'Review draft examinations' }).locator('tbody tr').count(), 1);
    await pager.getByRole('button', { name: 'Previous', exact: true }).click();
    await panel.getByRole('button', { name: 'Edit CS100', exact: true }).click();
    let form = panel.getByRole('form', { name: 'Edit draft examination', exact: true });
    await form.getByLabel('Examination date', { exact: true }).fill('2027-01-11');
    await form.getByLabel('Duration (minutes)', { exact: true }).fill('60');
    assert.equal(await form.getByLabel('End time', { exact: true }).inputValue(), '10:00');
    assert.equal(await form.getByLabel('End time', { exact: true }).getAttribute('readonly'), '');
    assert.equal(await form.getByLabel('Location', { exact: true }).count(), 0);
    await form.getByRole('button', { name: 'Save examination', exact: true }).click();
    await panel.getByText('Ready to publish', { exact: true }).waitFor();
    await panel.getByRole('button', { name: 'Validate', exact: true }).click();
    await publish.click(); await page.getByRole('button', { name: 'Confirm publication', exact: true }).click();
    await panel.getByText(/Published · Revision 1/).waitFor();
    await panel.getByRole('button', { name: 'Revise publication', exact: true }).click();
    await panel.getByRole('button', { name: 'Edit CS100', exact: true }).click();
    form = panel.getByRole('form', { name: 'Edit draft examination' });
    await form.getByRole('button', { name: 'Remove from draft', exact: true }).click();
    await page.getByRole('button', { name: 'Remove examination', exact: true }).click();
    await panel.getByText('CS100 has no examination.', { exact: true }).waitFor();
    assert(await publish.isDisabled());
    await panel.getByRole('button', { name: 'Place unscheduled course', exact: true }).click();
    form = panel.getByRole('form', { name: 'Edit draft examination' });
    await form.getByLabel('Examination date', { exact: true }).fill('2027-01-11');
    await form.getByLabel('Duration (minutes)', { exact: true }).fill('75');
    await form.getByRole('button', { name: 'Save examination', exact: true }).click();
    await panel.getByText('Ready to publish', { exact: true }).waitFor();
    assert.equal(published.entries[0].duration, 60, 'private edit preserves published snapshot');
    await panel.locator('summary').filter({ hasText: 'Published · Revision' }).click();
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    stale = true; await publish.click(); await page.getByRole('button', { name: 'Confirm publication', exact: true }).click();
    await panel.getByRole('alert').filter({ hasText: 'Registrations changed after review' }).waitFor();
    assert.equal(publicationRevision, 1, 'failed publication preserves old publication');
    await panel.getByRole('button', { name: 'Reload timetable', exact: true }).click();
    await publish.click(); await page.getByRole('button', { name: 'Confirm publication', exact: true }).click();
    await panel.getByText(/Published · Revision 2/).waitFor();
    reviewed = true;
    await panel.getByRole('button', { name: 'Reload timetable', exact: true }).click();
    await panel.getByText('Published timetable needs review', { exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    const publishedDetails = panel.locator('.exam-current-publication');
    if (!await publishedDetails.evaluate(node => node.open)) await publishedDetails.locator('summary').click();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'mobile has no horizontal page scrollbar');
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true, animations: 'disabled' });
    unavailable = true; await page.reload();
    await page.getByRole('button', { name: 'Edit & publish', exact: true }).click();
    await panel.getByRole('alert').filter({ hasText: 'A confirmed registration references an unpublished offering' }).waitFor();
    assert(await panel.getByRole('button', { name: 'Revise publication', exact: true }).isDisabled());
    await panel.getByText(/Published · Revision 2/).waitFor();
    assert.deepEqual(errors, []); assert(writes.some(write => /\/publish$/.test(write.endpoint)));
    console.log('Passed review selection, pagination, editing/auto-end, validation, publication, revision, manual placement, stale rejection and mobile layout.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
