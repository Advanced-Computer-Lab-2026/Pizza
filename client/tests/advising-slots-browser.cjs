// Browser verification with intercepted APIs. No live scheduling records are changed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const studentId = '111111111111111111111111';
const course = { _id: '222222222222222222222222', courseCode: 'CSEN301', title: 'Data Structures and Algorithms', credits: 6, courseType: 'Core' };
const student = { id: studentId, _id: studentId, studentId: '64-12345', fullName: 'Test Student', email: 'test@student.guc.edu.eg', major: 'CS', currentSemester: 3, studentType: 'Advising', advisingReasons: ['UnattendedCourses'], pendingRequests: [], workflowStatus: 'Draft', assignedAdvisor: null };
const slot = (slotId, type, groupNumber, day, startTime, assignedCount = 0, maxCapacity = 2) => ({ slotId, type, groupNumber, maxCapacity, assignedCount,
  meetings: [{ day, startTime, endTime: `${String(Number(startTime.slice(0, 2)) + 1).padStart(2, '0')}:00`, room: `C-${slotId}` }] });
const offering = { _id: '333333333333333333333333', course, slots: [
  slot('L1', 'Lecture', 1, 'Monday', '08:00', 0, 1), slot('L2', 'Lecture', 2, 'Tuesday', '08:00'),
  slot('L3', 'Lecture', 3, 'Wednesday', '08:00', 1, 1), slot('L4', 'Lecture', 4, 'Friday', '08:00'),
  slot('LCLASH', 'Lecture', 5, 'Tuesday', '10:00'), slot('T1', 'Tutorial', 1, 'Tuesday', '10:00'), slot('B1', 'Lab', 1, 'Thursday', '12:00')
] };
const rules = { allowed: 34, approvedHours: 0, reasons: ['UnattendedCourses'], workflowStatus: 'Draft', bachelorEligible: false,
  bachelorExplanation: 'Complete English and foundation courses.', mandatory: [course._id], mandatoryCourses: [{ ...course, removalCases: ['FirstMakeup'] }] };
const fields = ['lectureSlotId', 'tutorialSlotId', 'labSlotId'];

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  const output = path.resolve('../.cache/req75-78'); fs.mkdirSync(output, { recursive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
    const errors = []; const writes = []; const slotRequests = [];
    let schedule = null; let race = false; let expired = false; let pendingSlotChange = false; let role = 'Advisor';
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(); const endpoint = new URL(request.url()).pathname.replace('/api', '');
      const term = { _id: 'term', termCode: 'W2026', year: 2026, season: 'Winter', advisingDeadline: expired ? '2000-01-01' : '2099-12-31' };
      let data = {};
      if (endpoint === '/me') data = { profile: { id: 'test-user', fullName: 'Test User', email: 'test@guc.edu.eg', role, student, accountStatus: 'Active' } };
      else if (endpoint === '/advising-students/filters') data = { advisors: [], majors: ['CS'], advisingReasons: [], scheduleStatuses: [], pendingRequestTypes: [] };
      else if (endpoint === '/advising-students') data = { students: [student], term };
      else if (endpoint === `/advising-students/${studentId}`) data = { student, term };
      else if (endpoint === '/students') data = { students: [{ ...student, user: { fullName: student.fullName, email: student.email, role: 'Student', accountStatus: 'Active' } }], term };
      else if (endpoint === `/students/${studentId}`) data = { student, user: { fullName: student.fullName, email: student.email, role: 'Student' } };
      else if (endpoint.endsWith('/advising-summary')) data = rules;
      else if (endpoint.endsWith('/draft-options')) data = { offerings: [{ ...offering, slots: offering.slots.map(slot => ({ ...slot, remainingCapacity: slot.maxCapacity - slot.assignedCount,
        isAssignedToStudent: (schedule?.courses || []).some(c => fields.some(field => c[field] === slot.slotId)) })) }] };
      else if (endpoint.endsWith('/draft/ready')) {
        assert.deepEqual(request.postDataJSON(), { scheduleId: schedule._id, expectedVersion: schedule.version });
        if (fields.some(field => !schedule.courses[0][field])) {
          return route.fulfill({ status: 409, json: { message: 'Resolve the validation issues before marking this draft ready.',
            errors: ['CSEN301: assign a required tutorial group.'] } });
        }
        schedule = { ...schedule, status: 'ReadyForReview', version: schedule.version + 1 };
        data = { schedule, message: 'Schedule is ready for student review.' };
      } else if (endpoint.endsWith('/draft/process')) {
        assert.deepEqual(request.postDataJSON(), { scheduleId: schedule._id, expectedVersion: schedule.version });
        if (pendingSlotChange) return route.fulfill({ status: 409, json: {
          message: 'Resolve the blocking issues before processing this schedule.',
          errors: ['Resolve all pending slot-change requests before processing.']
        } });
        schedule = { ...schedule, status: 'Processed', version: schedule.version + 1 };
        data = { schedule, message: 'Schedule processed. The student can view and download the final schedule.' };
      } else if (endpoint.endsWith('/draft/reopen')) {
        const { reason, ...reference } = request.postDataJSON();
        assert.deepEqual(reference, { scheduleId: schedule._id, expectedVersion: schedule.version });
        assert.equal(reason, 'Correct the tutorial assignment.');
        assert.equal(schedule.status, 'Processed');
        schedule = { ...schedule, status: 'Draft', version: schedule.version + 1, reopenReason: reason };
        data = { schedule, message: 'Schedule reopened as a draft. Mark it ready for student review when it is complete.' };
      } else if (endpoint === '/schedules/me') {
        const isFinal = schedule?.status === 'Processed';
        const slots = offering.slots.filter(slot => fields.some(field => schedule?.courses[0][field] === slot.slotId));
        const options = slots.map(slot => ({ offering: offering._id, course: course._id, courseCode: course.courseCode, type: slot.type,
          groupNumber: slot.groupNumber, slotId: slot.slotId }));
        data = { student, term, schedule: isFinal || schedule?.status === 'ReadyForReview' ? {
          status: schedule.status, version: schedule.version, isFinal, issues: [], daysOff: [],
          registeredCourses: isFinal ? { courses: [{ id: course._id, courseCode: course.courseCode,
            courseName: course.title, creditHours: course.credits }], totalCreditHours: course.credits } : null,
          events: slots.flatMap(slot => slot.meetings.map(meeting => ({ ...meeting, ...options.find(option => option.slotId === slot.slotId), courseName: course.title }))),
          ...(!isFinal && !expired && { slotChange: { scheduleId: schedule._id, options } })
        } : null, message: 'Your schedule is not available yet.' };
      } else if (endpoint === '/schedules/me/slot-changes') {
        assert.equal(role, 'Student');
        if (request.method() === 'GET') return route.fulfill({ json: { requests: [], hasMore: false } });
        slotRequests.push(request.postDataJSON());
        pendingSlotChange = true;
        return route.fulfill({ status: 201, json: { message: 'Slot-change request submitted.' } });
      }
      else if (endpoint.endsWith('/draft/validate')) {
        assert.equal(request.method(), 'POST');
        const selected = request.postDataJSON().courses[0];
        data = { issues: selected?.tutorialSlotId ? [] : ['CSEN301: assign a required tutorial group.', 'CSEN301: assign a required lab group.'] };
      } else if (endpoint.endsWith('/draft')) {
        if (request.method() === 'PUT') {
          const body = request.postDataJSON(); writes.push(body);
          if (race) { race = false; offering.slots.find(s => s.slotId === 'L1').assignedCount = 1;
            return route.fulfill({ status: 409, json: { message: 'Seat availability changed. Refresh availability or reload the draft.' } }); }
          const desired = body.courses[0]; const previous = schedule?.courses[0] || {};
          for (const field of fields) if (previous[field] !== desired[field]) {
            if (previous[field]) offering.slots.find(s => s.slotId === previous[field]).assignedCount--;
            if (desired[field]) offering.slots.find(s => s.slotId === desired[field]).assignedCount++;
          }
          await new Promise(resolve => setTimeout(resolve, 120));
          schedule = { ...schedule, _id: 'draft', status: 'Draft', version: (schedule?.version || 0) + 1, courses: [{ ...desired, category: 'Mandatory' }] };
        }
        const requiresReviewAfterReopen = Boolean(schedule?.status === 'Draft' && schedule.reopenReason);
        data = { student, term, schedule: schedule && { ...schedule, canReopen: schedule.status === 'Processed',
          canProcess: schedule.status !== 'Processed' && !requiresReviewAfterReopen, requiresReviewAfterReopen }, preferences: { items: [] } };
      } else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      await route.fulfill({ json: data });
    });
    const openDraft = async () => {
      await page.getByRole('button', { name: role === 'Advisor' ? 'Advising students' : 'Students', exact: true }).first().click();
      await page.getByRole('button', { name: role === 'Advisor' ? 'Open advising details for Test Student (64-12345)' : 'Open details for Test Student (64-12345)' }).click();
      await page.getByRole('button', { name: 'Edit draft schedule', exact: true }).click();
      await page.getByRole('heading', { name: 'Draft courses', exact: true }).waitFor();
    };
    await page.goto(process.env.TEST_BASE_URL || 'http://localhost:5174'); await openDraft();
    await page.getByRole('button', { name: 'Select mandatory course', exact: true }).click();
    const lecture = () => page.getByLabel('Lecture group for CSEN301', { exact: true });
    const tutorial = () => page.getByLabel('Tutorial group for CSEN301', { exact: true });
    const lab = () => page.getByLabel('Lab group for CSEN301', { exact: true });
    const validation = page.getByRole('region', { name: 'Draft validation' });
    const checkDraft = () => validation.getByRole('button', { name: 'Check draft for issues' }).click();
    await checkDraft();
    await validation.getByText('2 issues found', { exact: true }).waitFor();
    await validation.getByText('CSEN301: assign a required tutorial group.').waitFor();
    await validation.getByText('CSEN301: assign a required lab group.').waitFor();
    assert(await lecture().locator('option[value="L3"]').isDisabled());
    assert.match(await lecture().locator('option[value="L1"]').textContent(), /1 of 1 seats remaining/);
    await lecture().selectOption('L1'); await tutorial().selectOption('T1'); await lab().selectOption('B1');
    assert.equal(await validation.getByText('2 issues found', { exact: true }).count(), 0);
    await checkDraft();
    await validation.getByText('No validation issues found in the current selections.').waitFor();
    assert.equal(writes.length, 0);
    assert(await lecture().locator('option[value="LCLASH"]').isDisabled());
    await page.getByRole('button', { name: 'Create draft', exact: true }).click();
    await page.getByRole('button', { name: 'Save draft changes', exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('select[id] option[value="L1"]')?.textContent.includes('Your saved group'));
    assert.deepEqual(fields.map(field => schedule.courses[0][field]), ['L1', 'T1', 'B1']);
    assert(await lecture().locator('option[value="L1"]').isEnabled());
    assert.match(await lecture().locator('option[value="L1"]').textContent(), /0 of 1 seats remaining/);
    await page.getByText('View all 5 lecture groups and capacities', { exact: true }).click();
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await page.screenshot({ path: path.join(output, 'desktop-assignments.png'), fullPage: true, animations: 'disabled' });

    await lecture().selectOption('L2'); await page.getByRole('button', { name: 'Remove tutorial assignment', exact: true }).click();
    await page.getByText('Removal pending', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Cancel changes', exact: true }).click();
    assert.equal(await lecture().inputValue(), 'L1'); assert.equal(await tutorial().inputValue(), 'T1'); assert.equal(writes.length, 1);
    await lecture().selectOption('L2'); await page.getByRole('button', { name: 'Refresh seat availability', exact: true }).click();
    await page.getByText('Latest seat availability loaded. Your unsaved choices were kept.', { exact: true }).waitFor();
    assert.equal(await lecture().inputValue(), 'L2');
    const save = async () => { const version = schedule.version; await page.getByRole('button', { name: 'Save draft changes', exact: true }).click(); await page.waitForFunction(version => document.querySelector('select[id] option[value="L2"]') && document.querySelector('button[title="No changes to save"]'), version); };
    await save(); assert.equal(offering.slots.find(s => s.slotId === 'L1').assignedCount, 0); assert.equal(offering.slots.find(s => s.slotId === 'L2').assignedCount, 1);
    race = true; await lecture().selectOption('L1'); await page.getByRole('button', { name: 'Save draft changes', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Seat availability changed' }).first().waitFor();
    await page.getByText('Latest seat availability loaded. Your unsaved choices were kept.', { exact: true }).waitFor();
    assert.equal(await lecture().inputValue(), 'L1'); assert(await page.getByRole('button', { name: 'Save draft changes', exact: true }).isDisabled());
    await lecture().selectOption('L4'); await save();
    assert.equal(schedule.courses[0].lectureSlotId, 'L4');
    await page.getByRole('button', { name: 'Remove tutorial assignment', exact: true }).click(); await save();
    assert.equal(schedule.courses.length, 1); assert.equal(schedule.courses[0].tutorialSlotId, undefined); assert.equal(offering.slots.find(s => s.slotId === 'T1').assignedCount, 0);
    assert.equal(schedule.courses[0].labSlotId, 'B1'); assert(await page.getByRole('button', { name: 'Remove', exact: true }).isDisabled());
    await page.setViewportSize({ width: 390, height: 844 });
    const collapse = page.getByRole('button', { name: 'Collapse navigation', exact: true }); if (await collapse.count()) await collapse.click();
    await page.waitForFunction(() => document.querySelector('.account-layout > aside').getBoundingClientRect().width <= 65);
    const picker = page.getByRole('group', { name: 'Lecture assignment', exact: true });
    await picker.screenshot({ path: path.join(output, 'mobile-lecture-groups.png'), animations: 'disabled' });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal page overflow');
    await page.getByRole('button', { name: 'Remove lecture assignment', exact: true }).click();
    await page.getByRole('button', { name: 'Remove lab assignment', exact: true }).click(); await save();
    assert(fields.every(field => !schedule.courses[0][field])); assert.equal(schedule.courses.length, 1);

    role = 'Coordinator'; await page.setViewportSize({ width: 1440, height: 1050 }); await page.reload(); await openDraft();
    assert(await lecture().isEnabled());
    expired = true; await page.reload(); await openDraft();
    assert(await lecture().isDisabled()); await page.getByText('The advising deadline has passed.', { exact: false }).waitFor();

    expired = false; await page.reload(); await openDraft();
    const markReady = () => page.getByRole('button', { name: 'Mark ready for student review', exact: true });
    await markReady().click();
    await validation.getByText('CSEN301: assign a required tutorial group.', { exact: true }).waitFor();
    assert.equal(schedule.status, 'Draft');
    await lecture().selectOption('L4'); await tutorial().selectOption('T1'); await lab().selectOption('B1');
    assert(await markReady().isDisabled());
    assert(await page.getByRole('button', { name: 'Process schedule', exact: true }).isDisabled());
    await save(); await markReady().click();
    await page.getByText('The student can view it in Weekly Schedule.', { exact: false }).waitFor();
    assert.equal(schedule.status, 'ReadyForReview');
    assert(await lecture().isDisabled());

    role = 'Student'; await page.reload();
    await page.getByRole('button', { name: 'My weekly schedule', exact: true }).first().click();
    await page.getByText('Ready for student review', { exact: true }).waitFor();
    const form = page.getByRole('region', { name: 'Request a slot change' });
    await form.getByLabel('Assigned group').selectOption({ label: 'CSEN301 · Lecture · Group 4' });
    await form.getByLabel('Preference note (optional)').fill('Prefer Monday');
    await form.getByRole('button', { name: 'Submit slot-change request' }).click();
    await form.getByText('Slot-change request submitted.', { exact: true }).waitFor();
    assert.deepEqual(slotRequests, [{ scheduleId: schedule._id, expectedVersion: schedule.version, course: course._id,
      componentType: 'Lecture', offering: offering._id, fromSlotId: 'L4', preferenceNote: 'Prefer Monday' }]);
    assert.equal(schedule.courses[0].lectureSlotId, 'L4');
    expired = true;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.getByText('Ready for student review', { exact: true }).waitFor();
    assert.equal(await form.count(), 0);

    expired = false; role = 'Coordinator'; await page.reload(); await openDraft();
    const processing = page.getByRole('region', { name: 'Schedule processing' });
    const processButton = processing.getByRole('button', { name: 'Process schedule', exact: true });
    const confirm = page.getByRole('dialog', { name: 'Process advising schedule' });
    await processButton.click();
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(schedule.status, 'ReadyForReview');
    await processButton.click();
    await confirm.getByRole('button', { name: 'Confirm action' }).click();
    await processing.getByText('Resolve all pending slot-change requests before processing.').waitFor();
    assert.equal(schedule.status, 'ReadyForReview');
    pendingSlotChange = false;
    await processButton.click();
    await confirm.getByRole('button', { name: 'Confirm action' }).click();
    await page.getByText('The student can view and download it in Weekly Schedule.', { exact: false }).waitFor();
    assert.equal(schedule.status, 'Processed');
    assert(await lecture().isDisabled());

    role = 'Student'; await page.reload();
    await page.getByRole('button', { name: 'My weekly schedule', exact: true }).first().click();
    const downloadButton = page.getByRole('button', { name: 'Download schedule (HTML)', exact: true });
    const downloadEvent = page.waitForEvent('download');
    await downloadButton.click();
    const download = await downloadEvent;
    assert.equal(download.suggestedFilename(), 'schedule-64-12345-W2026.html');
    assert.match(fs.readFileSync(await download.path(), 'utf8'), /Processed weekly schedule[\s\S]*CSEN301/);
    assert.equal(await form.count(), 0);

    role = 'Coordinator'; await page.reload(); await openDraft();
    const reopen = page.getByRole('region', { name: 'Reopen processed schedule' });
    const reopenButton = reopen.getByRole('button', { name: 'Reopen schedule', exact: true });
    assert(await reopenButton.isDisabled());
    await reopen.getByLabel('Reopening reason').fill('   ');
    assert(await reopenButton.isDisabled());
    await reopen.getByLabel('Reopening reason').fill('  Correct the tutorial assignment.  ');
    await reopenButton.click();
    await page.getByText('This reopened draft is hidden from the student.', { exact: false }).waitFor();
    assert.equal(schedule.status, 'Draft');
    assert(await tutorial().isEnabled());
    assert.equal(await page.getByRole('button', { name: 'Process schedule', exact: true }).count(), 0);
    await page.getByText('Student information and saved version', { exact: true }).click();
    await page.getByText('Correct the tutorial assignment.', { exact: true }).waitFor();

    role = 'Student'; await page.reload();
    await page.getByRole('button', { name: 'My weekly schedule', exact: true }).first().click();
    await page.getByText('Your schedule is not available yet.', { exact: true }).waitFor();
    assert.equal(await downloadButton.count(), 0);
    assert.equal(await form.count(), 0);

    role = 'Coordinator'; await page.reload(); await openDraft();
    await page.getByRole('button', { name: 'Remove tutorial assignment', exact: true }).click(); await save();
    await markReady().click();
    await validation.getByText('CSEN301: assign a required tutorial group.', { exact: true }).waitFor();
    await tutorial().selectOption('T1'); await save();
    await markReady().click();
    await page.getByText('The student can view it in Weekly Schedule.', { exact: false }).waitFor();
    role = 'Student'; await page.reload();
    await page.getByRole('button', { name: 'My weekly schedule', exact: true }).first().click();
    await page.getByText('Ready for student review', { exact: true }).waitFor();
    assert.equal(await downloadButton.count(), 0);
    assert.equal(await form.count(), 1);
    assert.deepEqual(errors, []);
    console.log('PASS: slot assignments, review, processing, download, reopening and validated student-review release.');
    console.log('Screenshots: ' + output);
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
