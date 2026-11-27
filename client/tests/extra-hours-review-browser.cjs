const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const advisor = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', fullName: 'Dr. Mona El-Sayed', email: 'mona.elsayed@guc.edu.eg' };
const eligibility = { allowedHours: 24, maximumTotalHours: 27, projectedTotalHours: 24, baseHours: 20, gpa: 2.85, probation: false, eligibleCourses: true, fullCourseHours: true, withinOneYear: false, checkedAt: '2026-11-11T12:00:00Z' };
const row = (id, studentId, status = 'Pending') => ({ _id: id, __v: 0, status, coordinatorDecision: status === 'Pending' ? 'Pending' : 'Approved',
  settlementStage: status === 'Paid' ? 'Paid' : status === 'Pending' ? 'NotApproved' : 'AwaitingPaymentChoice', settlementOption: status === 'Paid' ? 'Wallet' : null,
  student: { studentId, user: { fullName: studentId === '64-10009' ? 'Mostafa Ibrahim' : 'Hana Mostafa', email: 'sample@student.guc.edu.eg' } },
  submittedBy: advisor, term: { termCode: 'W2026' }, submittedAt: '2026-11-11T12:00:00Z', totalHours: 4, additionalHours: 0, totalCost: 3200, eligibility,
  items: [{ course: { _id: 'cccccccccccccccccccccccc', courseCode: 'CSEN703', title: 'Analysis and Design of Algorithms', credits: 4 }, courseCredits: 4, hours: 4, courseCategory: 'New', pricePerHour: 800, subtotal: 3200 }] });
async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    let role = 'Coordinator'; const requests = [row('r1', '64-10009'), row('r2', '64-10007', 'Paid'), row('r3', '64-10007')];
    requests[2].items[0].hours = 3; requests[2].totalHours = 3;
    const queries = [], decisions = [], errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const req = route.request(), url = new URL(req.url()), endpoint = url.pathname.replace('/api', '');
      let data = {};
      if (endpoint === '/me') data = { profile: { id: 'user', role, fullName: role === 'Student' ? 'Mostafa Ibrahim' : 'Coordinator', email: role === 'Student' ? 'mostafa@student.guc.edu.eg' : 'coordinator@guc.edu.eg', ...(role === 'Student' ? { student: { studentType: 'Advising' } } : {}) } };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/pending-work-dashboard') data = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint === '/schedules/extra-hours-requests') {
        const query = Object.fromEntries(url.searchParams); queries.push(query);
        const shown = requests.filter(row => (role !== 'Student' || row.student.studentId === '64-10009' && row.coordinatorDecision === 'Approved') &&
          (!query.search || row.student.studentId.includes(query.search)) && (!query.advisor || row.submittedBy._id === query.advisor) &&
          (!query.decision || row.coordinatorDecision === query.decision) && (!query.settlementStatus || row.settlementStage === query.settlementStatus) &&
          (!query.settlementOption || (query.settlementOption === 'None' ? !row.settlementOption : row.settlementOption === query.settlementOption)));
        data = { requests: shown, total: shown.length, page: Number(query.page || 1), hasMore: false, advisors: [advisor] };
      } else if (/\/extra-hours-requests\/[^/]+\/decision$/.test(endpoint)) {
        const record = requests.find(row => endpoint.includes(`/${row._id}/`)); const body = req.postDataJSON(); decisions.push(body);
        Object.assign(record, { status: body.status, coordinatorDecision: body.status, settlementStage: body.status === 'Approved' ? 'AwaitingPaymentChoice' : 'NotApproved', responseNote: body.responseNote, resolvedAt: '2026-11-11T13:00:00Z', resolvedBy: { fullName: 'Coordinator' }, __v: record.__v + 1 });
        data = { message: `Request ${body.status.toLowerCase()}. Hours remain inactive until settlement.` };
      } else if (/\/extra-hours-requests\/[^/]+$/.test(endpoint)) {
        const record = requests.find(row => endpoint.endsWith(`/${row._id}`));
        data = { request: record, review: role === 'Coordinator' && record.status === 'Pending' ? record._id === 'r3' ?
          { canApprove: false, quote: null, issues: ['Partial course hours must be corrected before approval.'] } : { canApprove: true, issues: [], quote: { ...record } } : null };
      }
      if (endpoint.endsWith('/history')) data = [];
      await route.fulfill({ json: data });
    });
    const open = async () => {
      await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:5174');
      await page.getByRole('button', { name: 'Advising requests', exact: true }).first().click();
      if (role === 'Coordinator') await page.getByRole('button', { name: 'Extra hours', exact: true }).click();
    };
    await open(); const screen = page.locator('.extra-hours-review-page');
    await screen.getByText('3 requests found · Page 1').waitFor();
    await screen.getByLabel('Search by student ID').fill('64-10009'); await screen.getByRole('combobox', { name: /^Requesting Advisor/ }).selectOption(advisor._id);
    await screen.getByRole('combobox', { name: /^Coordinator decision/ }).selectOption('Pending');
    await screen.getByRole('combobox', { name: /^Settlement option/ }).selectOption('None'); await screen.getByRole('combobox', { name: /^Settlement status/ }).selectOption('NotApproved');
    await screen.getByRole('button', { name: 'Apply filters' }).click(); await screen.getByText('1 request found · Page 1').waitFor();
    assert.deepEqual(queries.at(-1), { page: '1', search: '64-10009', advisor: advisor._id, decision: 'Pending', settlementOption: 'None', settlementStatus: 'NotApproved' });
    await screen.getByRole('button', { name: 'Open extra-hours request for 64-10009' }).click();
    await screen.getByRole('heading', { name: 'Requested courses and itemized cost' }).waitFor();
    assert(await screen.getByRole('button', { name: 'Approve request' }).isDisabled());
    await screen.getByRole('button', { name: 'Back to results' }).click();
    assert.equal(await screen.getByLabel('Search by student ID').inputValue(), '64-10009'); assert.equal(await screen.getByRole('combobox', { name: /^Settlement status/ }).inputValue(), 'NotApproved');
    await screen.getByRole('button', { name: 'Open extra-hours request for 64-10009' }).click();
    await screen.getByLabel('Response note', { exact: true }).fill('Approved after checking the full four-credit companion course.');
    const output = path.resolve(__dirname, '../../.cache/req84-88'); fs.mkdirSync(output, { recursive: true });
    await screen.locator('.extra-hours-detail').evaluate(node => window.scrollTo(0, window.scrollY + node.getBoundingClientRect().top - 90));
    await page.screenshot({ path: path.join(output, 'coordinator-desktop.png'), animations: 'disabled' });
    await screen.getByRole('button', { name: 'Approve request' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Confirm action' }).click();
    await screen.getByText('Approved after checking the full four-credit companion course.', { exact: true }).waitFor();
    assert.equal(decisions[0].expectedTotalCost, 3200); assert.equal(await screen.getByRole('button', { name: 'Approve request' }).count(), 0);
    await screen.getByRole('button', { name: 'Back to results' }).click(); await screen.getByRole('button', { name: 'Clear filters' }).click();
    await screen.getByRole('button', { name: 'Open extra-hours request for 64-10007' }).last().click();
    await screen.getByText('Partial course hours must be corrected before approval.').waitFor(); assert(await screen.getByRole('button', { name: 'Approve request' }).isDisabled());
    await screen.getByLabel('Response note', { exact: true }).fill('Please resubmit with full course credits.'); await screen.getByRole('button', { name: 'Reject request' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm action' }).click(); await screen.getByText('Please resubmit with full course credits.', { exact: true }).waitFor();
    assert.equal(decisions[1].status, 'Rejected');
    role = 'Student'; await open(); await screen.getByText('1 request found · Page 1').waitFor();
    assert.equal(await screen.getByLabel('Requesting Advisor').count(), 0);
    await screen.getByRole('button', { name: 'Open extra-hours request for 64-10009' }).click(); await screen.getByRole('heading', { name: 'Requested courses and itemized cost' }).waitFor();
    assert.equal(await screen.getByRole('button', { name: 'Approve request' }).count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(300, 20);
    await page.waitForFunction(() => document.querySelector('#workspace-navigation').getBoundingClientRect().width <= 65);
    await screen.locator('.extra-hours-detail h4').first().scrollIntoViewIfNeeded();
    await screen.locator('.extra-hours-detail h4').first().evaluate(node => window.scrollTo(0, window.scrollY + node.getBoundingClientRect().top - 90));
    await page.screenshot({ path: path.join(output, 'student-mobile.png'), animations: 'disabled' });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)); assert.deepEqual(errors, []);
    console.log('PASS: Coordinator details/search/all four filters, reversible navigation, approval/rejection notes and student approved-only desktop/mobile view. Mock APIs only.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
