const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const googleOAuth = require('@googleapis/oauth2');
const googleCalendar = require('@googleapis/calendar');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const CalendarIntegration = require('../models/CalendarIntegration');
const GoogleOAuthState = require('../models/GoogleOAuthState');
const { encryptToken } = require('../services/tokenEncryption');
const createApp = require('../app');

async function endpoint(t, {type = 'Normal', status = 'SwapCompleted', email = '', accountId = 'account-a', teachingEnd = '2026-11-30', day = 'Monday',
  scopes = ['openid','email','https://www.googleapis.com/auth/calendar.events'], callbackScopes = scopes.join(' '), calendarFailure} = {}) {
  for (const [key, value] of Object.entries({GOOGLE_CLIENT_ID:'test-client', GOOGLE_CLIENT_SECRET:'test-secret',
    GOOGLE_REDIRECT_URI:'http://localhost:5000/api/calendar/google/callback', GOOGLE_TOKEN_ENCRYPTION_KEY:'ab'.repeat(32)})) {
    const previous = process.env[key]; process.env[key] = value;
    t.after(() => previous === undefined ? delete process.env[key] : process.env[key] = previous);
  }
  const integration = {provider:'Google',providerAccountId:'account-a',providerAccountEmail:email, calendarId:'primary',
    accessToken:encryptToken('access'),refreshToken:encryptToken('refresh'),syncedEvents:[],save:async()=>{}};
  const writes = [];
  const savedConnections = [];
  t.mock.method(googleOAuth.auth, 'OAuth2', function() {
    return {credentials:{access_token:'access',refresh_token:'refresh'},setCredentials(){},getAccessToken:async()=>({token:'access'}),
      getTokenInfo:async()=>({scopes}),getToken:async()=>({tokens:{access_token:'access',refresh_token:'refresh',scope:callbackScopes}})};
  });
  t.mock.method(googleOAuth, 'oauth2', () => ({userinfo:{get:async()=>({data:{id:accountId,email:'chosen@example.com'}})}}));
  t.mock.method(googleCalendar, 'calendar', () => ({events:{
    insert:async ({requestBody}) => {if (calendarFailure) throw calendarFailure;writes.push(requestBody);return {data:{id:`event-${writes.length}`}};}
  }}));
  t.mock.method(AuthSession, 'findOne', async () => ({user:'user-1',authVersion:0}));
  t.mock.method(User, 'findById', () => ({select:async()=>({_id:'user-1',email:'student@student.guc.edu.eg',role:'Student',accountStatus:'Active',authVersion:0})}));
  t.mock.method(CalendarIntegration, 'findOne', () => ({select:async()=>integration}));
  t.mock.method(CalendarIntegration, 'findOneAndUpdate', async (filter,update)=>{savedConnections.push(update.$set);return update.$set;});
  t.mock.method(GoogleOAuthState, 'findOneAndDelete', async()=>({user:'user-1',authVersion:0,sessionTokenHash:'test-session'}));
  t.mock.method(StudentProfile, 'findOne', async () => ({_id:'student-1',studentType:type}));
  t.mock.method(AcademicTerm, 'findOne', () => ({sort:async()=>({_id:'term-1',teachingStart:'2026-11-02',teachingEnd})}));
  t.mock.method(Schedule, 'findOne', () => ({populate:async paths => {
    assert.ok(paths.find(item=>item.path==='courses.offering').populate.some(item=>item.path==='slots.instructor'));
    return {_id:'schedule-1',term:'term-1',scheduleType:type,status,version:2,courses:[{
      course:{_id:'course-1',courseCode:'CSEN704',title:'Software Engineering'},lectureSlotId:'lecture-1',
      offering:{course:'course-1',term:'term-1',isPublished:true,slots:[{slotId:'lecture-1',type:'Lecture',groupNumber:1,
        day,startTime:'10:00',endTime:'11:30',room:'C1',instructor:{fullName:'Dr Example'}}]}
    }]};
  }}));
  const server = createApp({secret:'calendar-test-secret-at-least-32-characters',rateLimit:false}).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  return {integration,writes,savedConnections,async callback() {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/calendar/google/callback?state=${'a'.repeat(64)}&code=test-code`,{redirect:'manual'});
    return {status:response.status,result:new URL(response.headers.get('location')).searchParams.get('google_calendar')};
  },async request(action, method='POST') {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/calendar/google/${action}`, {
      method,headers:{Cookie:'guc_session='+'a'.repeat(64),'X-Requested-With':'GUC-Portal'}
    });
    return {status:response.status,body:await response.json()};
  }};
}

test('status resolves the destination email for an existing connection without exposing tokens', async t => {
  const api = await endpoint(t);
  const {status,body} = await api.request('status','GET');
  assert.equal(status,200);
  assert.equal(body.accountEmail,'chosen@example.com');
  assert.equal(new URL(body.calendarUrl).searchParams.get('authuser'),'chosen@example.com');
  assert.equal(JSON.stringify(body).includes(api.integration.refreshToken),false);
  assert.equal(Object.hasOwn(body,'accessToken'),false);
  assert.equal(api.writes.length,0);
});

test('sync returns the actual account and teaching dates after creating recurring events with instructor details', async t => {
  const api = await endpoint(t);
  const {status,body} = await api.request('sync');
  assert.equal(status,200);
  assert.equal(body.synced,1);
  assert.equal(body.accountEmail,'chosen@example.com');
  assert.equal(body.teachingStart,'2026-11-02');
  assert.equal(body.teachingEnd,'2026-11-30');
  assert.equal(new URL(body.calendarUrl).searchParams.get('authuser'),'chosen@example.com');
  assert.match(body.message,/chosen@example.com/);
  assert.deepEqual(api.writes[0].recurrence,['RRULE:FREQ=WEEKLY;COUNT=5']);
  assert.match(api.writes[0].description,/Software Engineering\nGroup: 1\nInstructor: Dr Example/);
  assert.equal(api.writes[0].start.timeZone,'Africa/Cairo');
  assert.ok(api.integration.lastSyncAt);
});

test('advising schedules can sync only after processing', async t => {
  const api = await endpoint(t,{type:'Advising',status:'ReadyToProcess'});
  const result = await api.request('sync');
  assert.equal(result.status,403);
  assert.equal(api.writes.length,0);
});

test('processed advising schedules can sync', async t => {
  const api = await endpoint(t,{type:'Advising',status:'Processed'});
  assert.equal((await api.request('sync')).status,200);
});

test('an empty teaching range cannot report successful synchronization', async t => {
  const api = await endpoint(t,{teachingEnd:'2026-11-02',day:'Tuesday'});
  const result = await api.request('sync');
  assert.equal(result.status,409);
  assert.match(result.body.message,/No class meetings/);
  assert.equal(api.writes.length,0);
  assert.equal(api.integration.lastSyncAt,undefined);
});

test('mismatched Google credentials cannot write into another account', async t => {
  const api = await endpoint(t,{accountId:'account-b'});
  const result = await api.request('sync');
  assert.equal(result.status,409);
  assert.match(result.body.message,/account has changed/);
  assert.equal(api.writes.length,0);
});

test('sync tells an email-only connection to grant Calendar access without writing events', async t => {
  const api = await endpoint(t,{scopes:['openid','email']});
  const result = await api.request('sync');
  assert.equal(result.status,409);
  assert.match(result.body.message,/Calendar permission checkbox/);
  assert.equal(api.writes.length,0);
  assert.equal(api.integration.lastSyncAt,undefined);
});

test('partial OAuth consent cannot overwrite a connection or report connection success', async t => {
  const api = await endpoint(t,{callbackScopes:'openid email'});
  const result = await api.callback();
  assert.equal(result.status,303);
  assert.equal(result.result,'missing_permissions');
  assert.equal(api.savedConnections.length,0);
});

test('OAuth consent with Calendar access saves the selected connection', async t => {
  const api = await endpoint(t);
  const result = await api.callback();
  assert.equal(result.result,'connected');
  assert.equal(api.savedConnections.length,1);
  assert.equal(api.savedConnections[0].providerAccountEmail,'chosen@example.com');
});

test('an upstream Calendar scope error gives reconnect guidance instead of a raw API error', async t => {
  const error = Object.assign(new Error('Request had insufficient authentication scopes.'),{status:403});
  const api = await endpoint(t,{calendarFailure:error});
  const result = await api.request('sync');
  assert.equal(result.status,409);
  assert.match(result.body.message,/Change Google account/);
  assert.equal(api.integration.lastSyncAt,undefined);
});
