const assert = require('node:assert/strict');
const { test } = require('node:test');
const Schedule = require('../models/Schedule');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { runAdvisingDeadlineReminders, OPEN_ADVISING_STATUSES, REMINDER_WINDOW_MS } = require('../services/advisingDeadlineReminder');

const NOW = new Date('2026-11-18T12:00:00Z');
const hours = value => new Date(NOW.getTime() + value * 3600000);
const term = (id = 'term-1', deadline = hours(12)) => ({_id:id,termCode:id.toUpperCase(),advisingDeadline:deadline});
const advisor = (id, overrides = {}) => ({_id:id,fullName:`Advisor ${id}`,email:`${id}@guc.edu.eg`,role:'Advisor',accountStatus:'Active',inAdvisingSystem:true,...overrides});
const coordinator = (id = 'coordinator-1', overrides = {}) => ({...advisor(id),role:'Coordinator',...overrides});
const student = (id = 'student-1', assignedAdvisor = 'advisor-1', overrides = {}) => ({_id:id,studentId:'64-12345',studentType:'Advising',assignedAdvisor,user:{_id:`${id}-user`,fullName:'Test Student'},...overrides});
const schedule = (studentId = 'student-1', status = 'Draft', termId = 'term-1') => ({_id:`${termId}-${studentId}-schedule`,student:studentId,status,term:termId,scheduleType:'Advising'});
const query = value => ({select(){return this;},populate(){return this;},lean:async()=>value});

function setup(t, {terms = [term()], staff = [advisor('advisor-1'),coordinator()], students = [student()], schedules = [schedule()], failOnce = []} = {}) {
  const stored = new Map();
  const failures = new Set(failOnce);
  const calls = {writes:0,staff:0};
  t.mock.method(AcademicTerm,'find',filter=>query(terms.filter(item => (!filter._id || item._id === filter._id) && item.advisingDeadline > filter.advisingDeadline.$gt && item.advisingDeadline <= filter.advisingDeadline.$lte)));
  t.mock.method(User,'find',filter=>{
    calls.staff++;
    return query(staff.filter(item => item.accountStatus === filter.accountStatus && filter.$or.some(condition =>
      Object.entries(condition).every(([key,value])=>item[key] === value))));
  });
  t.mock.method(StudentProfile,'find',filter=>query(students.filter(item=>item.studentType === filter.studentType)));
  t.mock.method(Schedule,'find',filter=>query(schedules.filter(item=>item.term === filter.term && item.scheduleType === filter.scheduleType && filter.student.$in.includes(item.student))));
  t.mock.method(Notification,'exists',async ({dedupeKey})=>stored.has(dedupeKey));
  t.mock.method(Notification,'updateOne',async ({dedupeKey},update)=>{
    calls.writes++;
    if (failures.delete(update.$setOnInsert.recipient)) throw new Error('Simulated temporary delivery failure');
    if (stored.has(dedupeKey)) return {upsertedCount:0};
    stored.set(dedupeKey,{isRead:false,...update.$setOnInsert});
    return {upsertedCount:1};
  });
  return {stored,calls,students,schedules,terms,run:options=>runAdvisingDeadlineReminders({now:NOW,...options})};
}

test('REQ121 reminders reach only the assigned active Advisor and active Coordinators', async t => {
  const data = setup(t,{staff:[advisor('advisor-1'),advisor('other-advisor'),coordinator(),coordinator('coordinator-2'),
    coordinator('inactive',{accountStatus:'Inactive'}),{...advisor('admin'),role:'Administrator'},
    {...advisor('student-1-user'),role:'Student'}]});
  const result = await data.run();
  assert.equal(result.created,3);
  const notifications = [...data.stored.values()];
  assert.deepEqual(notifications.map(item=>item.recipient).sort(),['advisor-1','coordinator-1','coordinator-2']);
  assert.ok(notifications.every(item=>item.channel === 'InApp' && item.relatedEntityType === 'Schedule'));
  assert.match(notifications[0].message,/Test Student \(64-12345\)/);
  assert.match(notifications[0].message,/TERM-1.*Draft/);
  assert.match(notifications[0].message,/19 Nov 2026, 02:00 \(Africa\/Cairo\)/);
});

test('all open advising workflow stages are reminded, while processed schedules are excluded', async t => {
  const statuses = [...OPEN_ADVISING_STATUSES,'Processed'];
  const data = setup(t,{students:statuses.map((_,i)=>student(`student-${i}`)),schedules:statuses.map((status,i)=>schedule(`student-${i}`,status))});
  const result = await data.run();
  assert.equal(result.openSchedules,9);
  assert.equal(result.created,18);
  assert.ok([...data.stored.values()].every(item=>!item.message.includes('(Processed)')));
});

test('normal students receive no advising reminders and do not produce staff advising reminders', async t => {
  const data = setup(t,{students:[student('normal','advisor-1',{studentType:'Normal'})],schedules:[{...schedule('normal'),scheduleType:'Normal'}]});
  assert.equal((await data.run()).created,0);
});

test('assigned students without a saved draft are Not Started; creating their draft does not duplicate reminders', async t => {
  const data = setup(t,{schedules:[]});
  assert.equal((await data.run()).created,2);
  assert.ok([...data.stored.values()].every(item=>item.relatedEntityType === 'StudentProfile' && item.message.includes('Not Started')));
  data.schedules.push(schedule());
  assert.equal((await data.run()).created,0);
  assert.equal(data.stored.size,2);
});

test('missing, inactive, removed or incorrectly assigned Advisors leave reminders with active Coordinators', async t => {
  const data = setup(t,{staff:[coordinator(),advisor('inactive',{accountStatus:'Inactive'}),advisor('removed',{inAdvisingSystem:false})],
    students:[student('s1',undefined),student('s2','inactive'),student('s3','removed'),student('s4','coordinator-1')],schedules:[]});
  assert.equal((await data.run()).created,4);
  assert.ok([...data.stored.values()].every(item=>item.recipient === 'coordinator-1' && item.message.includes('No active assigned Advisor')));
});

test('deadlines are strictly in the future and at most 24 hours away, including the upper boundary', async t => {
  const data = setup(t,{terms:[term('past',hours(-1)),term('now',NOW),term('soon',hours(1)),term('boundary',hours(24)),term('later',new Date(hours(24).getTime()+1))],schedules:[]});
  const result = await data.run();
  assert.equal(REMINDER_WINDOW_MS,24*3600000);
  assert.equal(result.dueTerms,2);
  assert.equal(result.created,4);
  assert.deepEqual(new Set([...data.stored.values()].map(item=>item.message.match(/for (\S+)/)[1])),new Set(['SOON','BOUNDARY']));
});

test('no due term short-circuits without staff lookups', async t => {
  const data = setup(t,{terms:[term('later',hours(25))]});
  assert.equal((await data.run()).created,0);
  assert.equal(data.calls.staff,0);
});

test('hourly reruns preserve read state and do not create duplicate reminders', async t => {
  const data = setup(t);
  await data.run();
  const first = [...data.stored.values()][0]; first.isRead = true;
  const result = await data.run();
  assert.equal(result.created,0);
  assert.equal(result.alreadyReminded,2);
  assert.equal(first.isRead,true);
  assert.equal(data.stored.size,2);
});

test('reassignment notifies the new assigned Advisor without reminding unrelated Advisors', async t => {
  const data = setup(t,{staff:[advisor('advisor-1'),advisor('advisor-2'),coordinator()]});
  await data.run();
  data.students[0].assignedAdvisor = 'advisor-2';
  assert.equal((await data.run()).created,1);
  assert.deepEqual([...data.stored.values()].map(item=>item.recipient).sort(),['advisor-1','advisor-2','coordinator-1']);
});

test('a changed deadline creates a fresh reminder; processing stops further reminders', async t => {
  const data = setup(t); await data.run();
  data.terms[0].advisingDeadline = hours(15);
  assert.equal((await data.run()).created,2);
  data.schedules[0].status = 'Processed';
  data.terms[0].advisingDeadline = hours(16);
  assert.equal((await data.run()).created,0);
});

test('dry run previews exact staff recipients without writing notifications', async t => {
  const data = setup(t);
  const result = await data.run({dryRun:true});
  assert.equal(result.wouldCreate,2);
  assert.equal(data.calls.writes,0);
  assert.equal(data.stored.size,0);
  assert.deepEqual(result.reminders.map(item=>item.recipientRole).sort(),['Advisor','Coordinator']);
  assert.ok(result.reminders.every(item=>item.studentId === '64-12345' && item.deadline === hours(12).toISOString()));
});

test('one delivery failure does not stop other recipients and is retried on the next run', async t => {
  t.mock.method(console,'error',()=>{});
  const data = setup(t,{failOnce:['advisor-1']});
  const first = await data.run();
  assert.equal(first.failed,1);assert.equal(first.created,1);
  const retry = await data.run();
  assert.equal(retry.failed,0);assert.equal(retry.created,1);assert.equal(retry.alreadyReminded,1);
});

test('a unique-index race is treated as an existing reminder instead of a delivery failure', async t => {
  const data = setup(t);
  t.mock.method(Notification,'updateOne',async()=>{throw Object.assign(new Error('duplicate'),{code:11000});});
  const result = await data.run();
  assert.equal(result.failed,0);assert.equal(result.alreadyReminded,2);
});

test('invalid clocks cannot trigger a reminder scan', async () => {
  await assert.rejects(runAdvisingDeadlineReminders({now:'invalid'}),/Invalid reminder check time/);
});

test('a term-save check evaluates only the changed term', async t => {
  const data = setup(t,{terms:[term('term-a',hours(10)),term('term-b',hours(12))],schedules:[]});
  const result = await data.run({termId:'term-b'});
  assert.equal(result.created,2);assert.equal(result.dueTerms,1);
  assert.ok([...data.stored.values()].every(item=>item.message.includes('TERM-B')));
});
