const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const createApp = require('../app');
const id = '111111111111111111111111';

async function endpoint(t,{role='Administrator',reminderFailure=false}={}) {
  const checks=[];let saved=false;
  t.mock.method(AuthSession,'findOne',async()=>({user:id,authVersion:0}));
  t.mock.method(User,'findById',()=>({select:async()=>({_id:id,role,email:`${role.toLowerCase()}@guc.edu.eg`,accountStatus:'Active',inAdvisingSystem:true,authVersion:0})}));
  t.mock.method(AcademicTerm,'findOne',async()=>null);
  t.mock.method(AcademicTerm,'create',async body=>{saved=true;return {_id:id,...body};});
  t.mock.method(AcademicTerm,'findByIdAndUpdate',async(termId,updates)=>{saved=true;return {_id:termId,...updates};});
  const app = createApp({secret:'term-reminder-test-secret-at-least-32-characters',rateLimit:false,
    remindAdvisingDeadlines:async options=>{
      assert.equal(saved,true,'The term is persisted before reminder delivery.');checks.push(options);
      if(reminderFailure) throw new Error('Temporary reminder failure');return {created:2,failed:0};
    }});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  return {checks,async request(method,body) {
    const response=await fetch(`http://127.0.0.1:${server.address().port}/api/academic-terms${method === 'PATCH' ? '/'+id : ''}`,{
      method,headers:{'Content-Type':'application/json','X-Requested-With':'GUC-Portal',Cookie:'guc_session='+'a'.repeat(64)},body:JSON.stringify(body)
    });
    return {status:response.status,body:await response.json()};
  }};
}

test('creating a term checks its approaching deadline immediately',async t=>{
  const api=await endpoint(t);
  const response=await api.request('POST',{year:2026,season:'Winter',termCode:'W2026',termStart:'2026-09-01',termEnd:'2027-01-01',
    teachingStart:'2026-09-01',teachingEnd:'2026-12-31',advisingDeadline:'2026-11-19',swapDeadline:'2026-12-01'});
  assert.equal(response.status,201);assert.deepEqual(api.checks,[{termId:id}]);assert.equal(response.body.reminderCheck.created,2);
});

test('saving an advising deadline checks reminders without waiting for the hourly worker',async t=>{
  const api=await endpoint(t);const response=await api.request('PATCH',{advisingDeadline:'2026-11-19'});
  assert.equal(response.status,200);assert.deepEqual(api.checks,[{termId:id}]);assert.equal(response.body.reminderCheck.created,2);
});

test('editing an unrelated term field does not dispatch reminders',async t=>{
  const api=await endpoint(t);assert.equal((await api.request('PATCH',{termCode:'NEW_CODE'})).status,200);assert.equal(api.checks.length,0);
});

test('a reminder failure cannot undo a saved academic deadline and is reported for retry',async t=>{
  t.mock.method(console,'error',()=>{});const api=await endpoint(t,{reminderFailure:true});
  const response=await api.request('PATCH',{advisingDeadline:'2026-11-19'});
  assert.equal(response.status,200);assert.equal(response.body.reminderCheck.failed,1);
});

test('Coordinators cannot change academic deadlines to trigger reminders',async t=>{
  const api=await endpoint(t,{role:'Coordinator'});assert.equal((await api.request('PATCH',{advisingDeadline:'2026-11-19'})).status,403);
  assert.equal(api.checks.length,0);
});
