import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutDayEvents, meetingsForCampusDate } from '../src/calendarLayout.js';
import { offeringConflicts, calendarConflicts, offeringResourceConflicts } from '../src/scheduleConflicts.js';
import { schedulePreview } from '../src/schedulePreview.js';

test('today’s meetings follow the Cairo calendar day and sort by start time', () => {
  const events = [
    { day: 'Sunday', startTime: '14:00', endTime: '15:00' },
    { day: 'Saturday', startTime: '09:00', endTime: '10:00' },
    { day: 'Sunday', startTime: '08:00', endTime: '09:00' }
  ];
  assert.deepEqual(meetingsForCampusDate(events, new Date('2026-11-21T22:30:00Z')), [events[2], events[0]]);
  assert.deepEqual(meetingsForCampusDate(events, new Date('2026-11-21T21:30:00Z')), [events[1]]);
  assert.deepEqual(meetingsForCampusDate(events, new Date('2026-11-23T09:00:00Z')), []);
});

test('chained overlaps receive separate lanes without hiding any meeting', () => {
  const events = [{startTime:'08:00',endTime:'10:00'}, {startTime:'09:00',endTime:'11:00'}, {startTime:'10:00',endTime:'12:00'}, {startTime:'12:00',endTime:'13:00'}];
  const layout = layoutDayEvents(events);
  assert.equal(layout.length,4);
  assert.deepEqual(layout.map(event => [event.column,event.columns]), [[0,2],[1,2],[0,2],[0,1]]);
  assert.equal(events[0].column,undefined);
});
test('simultaneous meetings occupy three lanes and preserve all entries', () => {
  assert.deepEqual(layoutDayEvents(Array.from({length:3},()=>({startTime:'09:00',endTime:'10:00'}))).map(event => [event.column,event.columns]), [[0,3],[1,3],[2,3]]);
  assert.deepEqual(layoutDayEvents([]),[]);
});
const meeting = {day:'Monday',startTime:'09:00',endTime:'10:00',room:'C1'};
const slot = (room, instructor='a') => ({type:'Lecture',groupNumber:1,instructor,meetings:[{...meeting,room}]});
test('offering preflight catches room and instructor clashes but allows independent groups', () => {
  assert.equal(offeringConflicts([slot('C1'),slot(' c1 ','b')]).length,1);
  assert.equal(offeringConflicts([slot('C1'),slot('C2')]).length,1);
  assert.equal(offeringConflicts([slot('C1'),slot('C2','b')]).length,0);
  assert.equal(offeringConflicts([slot('C1'),{...slot('C1'),meetings:[{...meeting,startTime:'10:00',endTime:'11:00'}]}]).length,0);
});
test('offering preflight applies offering instructors and catches overlaps inside one group', () => {
  assert.equal(offeringConflicts([slot('C1',''),slot('C2','')],['a']).length,1);
  assert.equal(offeringConflicts([{...slot('C1'),meetings:[meeting,{...meeting,room:'C2'}]}]).length,1);
});
test('calendar conflicts distinguish days and adjacent meetings', () => {
  assert.deepEqual([...calendarConflicts([meeting,{...meeting,day:'Tuesday'},{...meeting,startTime:'10:00',endTime:'11:00'}])],[]);
  assert.deepEqual([...calendarConflicts([meeting,{...meeting,startTime:'09:30'}])],[0,1]);
});

test('resource preflight finds other offerings with populated instructor references', () => {
  const existing = [{course:{courseCode:'CSEN301'},instructors:[{_id:'a'}],slots:[slot('C2','')]}];
  assert.match(offeringResourceConflicts([slot('C1','')],['a'],existing)[0],/CSEN301/);
  assert.equal(offeringResourceConflicts([slot('C1','b')],[],existing).length,0);
});

test('resource preflight ignores conflicts between two unrelated existing offerings', () => {
  const existing = [1,2].map(()=>({instructors:['a'],slots:[slot('C2')]}));
  assert.deepEqual(offeringResourceConflicts([slot('C1','b')],[],existing),[]);
});

test('draft preview resolves populated IDs, multiple meetings and missing selections', () => {
  const result = schedulePreview([{offering:{_id:'off1'},lectureSlotId:'lec1'}, {offering:'missing'}], [{_id:'off1',course:{courseCode:'CSEN301',title:'Algorithms'},slots:[{slotId:'lec1',type:'Lecture',groupNumber:1,meetings:[meeting,{...meeting,day:'Tuesday'}]}]}]);
  assert.equal(result.events.length,2);
  assert.equal(result.events[0].courseCode,'CSEN301');
  assert.equal(new Set(result.events.map(event=>event.id)).size,2);
  assert.equal(result.daysOff.length,5);
  assert.equal(result.daysOff.includes('Tuesday'),false);
});
