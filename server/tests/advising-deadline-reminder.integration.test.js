// Opt-in: use a uniquely named, empty database on the configured MongoDB server.
// No application records, academic dates, accounts or notifications are changed.
require('dotenv').config({path:require('node:path').join(__dirname,'../.env'),quiet:true});
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { once } = require('node:events');
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Schedule = require('../models/Schedule');
const Notification = require('../models/Notification');
const AuthSession = require('../models/AuthSession');
const createApp = require('../app');
const { runAdvisingDeadlineReminders } = require('../services/advisingDeadlineReminder');

test('REQ121 real database reminders, concurrent workers, staff visibility and mark-as-read', {
  skip:process.env.RUN_ISOLATED_DB_TEST !== '1', timeout:120000
},async t => {
  const ownerToken = randomUUID();
  const databaseName = `pizza_req121_test_${ownerToken.replaceAll('-','').slice(0,16)}`;
  let owned = false;
  let server;
  try {
    assert(process.env.MONGO_URI,'Configure MONGO_URI for the opt-in isolated test.');
    await mongoose.connect(process.env.MONGO_URI,{dbName:databaseName,autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:10000});
    assert.equal(mongoose.connection.name,databaseName);
    assert.match(databaseName,/^pizza_req121_test_[a-f0-9]{16}$/);
    const db = mongoose.connection.db;
    assert.equal((await db.listCollections().toArray()).length,0,'The test database must be new and empty.');
    await db.collection('_test_owner').insertOne({token:ownerToken});owned = true;
    await Notification.createCollection();await Notification.createIndexes();
    const roles = ['Advisor','Advisor','Coordinator','Coordinator','Student','Student','Student','Student','Student'];
    const users = await User.create(roles.map((role,index)=>({fullName:`REQ121 Test User ${index}`,
      email:`req121.${index}@${role === 'Student' ? 'student.' : ''}guc.edu.eg`,password:'ReminderTestPassword123!',role})),{ordered:true});
    const [advisor,otherAdvisor,coordinator,otherCoordinator] = users;
    const now = new Date();
    const deadline = offset=>new Date(now.getTime()+offset*3600000);
    const terms = await AcademicTerm.create([24,25,-1,0].map((offset,index)=>({year:2090+index,season:'Winter',termCode:`REQ121_${index}`,
      termStart:'2000-01-01',termEnd:'2099-12-31',teachingStart:'2000-01-01',teachingEnd:'2099-12-31',
      advisingDeadline:deadline(offset),swapDeadline:'2099-12-31'})),{ordered:true});
    const term = terms[0];
    const profiles = await StudentProfile.create(users.slice(4).map((user,index)=>({user:user._id,studentId:`90-1210${index}`,
      studentType:index === 4 ? 'Normal' : 'Advising',faculty:'MET',major:'CS',currentSemester:3,
      ...(index !== 2 ? {assignedAdvisor:advisor._id} : {})})),{ordered:true});
    const [openStudent,notStartedStudent,unassignedStudent,processedStudent,normalStudent] = profiles;
    const openSchedule = await Schedule.create({student:openStudent._id,term:term._id,scheduleType:'Advising',status:'Draft'});
    await Schedule.create({student:processedStudent._id,term:term._id,scheduleType:'Advising',status:'Processed'});
    await Schedule.create({student:normalStudent._id,term:term._id,scheduleType:'Normal',status:'ScheduleAssigned'});
    // The partial unique index must also allow ordinary notifications without keys.
    await Notification.create([1,2].map(index=>({recipient:users[4]._id,type:'OrdinaryUpdate',message:`Ordinary notification ${index}`})));
    const run = ()=>runAdvisingDeadlineReminders({now});

    await t.test('parallel workers insert exactly one reminder per appropriate recipient and student',async()=>{
      const results = await Promise.all([run(),run(),run(),run()]);
      assert.equal(results.reduce((sum,item)=>sum+item.created,0),8);
      assert.ok(results.every(item=>item.failed === 0 && item.dueTerms === 1));
      const reminders = await Notification.find({type:'AdvisingDeadlineReminder'}).lean();
      assert.equal(reminders.length,8);
      assert.equal(new Set(reminders.map(item=>item.dedupeKey)).size,8);
      assert.equal(reminders.filter(item=>String(item.recipient) === String(advisor._id)).length,2);
      assert.equal(reminders.filter(item=>String(item.recipient) === String(coordinator._id)).length,3);
      assert.equal(reminders.filter(item=>String(item.recipient) === String(otherCoordinator._id)).length,3);
      assert.equal(reminders.filter(item=>[otherAdvisor,...users.slice(4)].some(user=>String(user._id) === String(item.recipient))).length,0);
      assert.ok(reminders.every(item=>item.message.includes('REQ121_0') && item.message.includes('Africa/Cairo')));
      assert.equal(await Notification.countDocuments({type:'OrdinaryUpdate'}),2);
    });

    server = createApp({secret:'req121-integration-secret-at-least-32-characters',rateLimit:false}).listen(0,'127.0.0.1');
    await once(server,'listening');
    const administrator = await User.create({fullName:'REQ121 Test Administrator',email:'req121.admin@guc.edu.eg',password:'ReminderTestPassword123!',role:'Administrator'});
    const tokens = new Map();
    for (const user of [advisor,otherAdvisor,coordinator,users[4],administrator]) {
      const token = randomBytes(32).toString('hex');tokens.set(String(user._id),token);
      await AuthSession.create({user:user._id,tokenHash:createHash('sha256').update(token).digest('hex'),authVersion:0,expiresAt:new Date(Date.now()+3600000)});
    }
    const request = async(user,path='',method='GET')=>{
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications${path}`,{
        method,headers:{Cookie:`guc_session=${tokens.get(String(user._id))}`,'X-Requested-With':'GUC-Portal'}
      });
      return {status:response.status,cacheControl:response.headers.get('cache-control'),body:await response.json()};
    };

    await t.test('the real notifications API exposes reminders to the intended staff accounts only',async()=>{
      for (const [user,expected] of [[advisor,2],[coordinator,3],[otherAdvisor,0],[users[4],0]]) {
        const response = await request(user);
        assert.equal(response.status,200);
        assert.equal(response.cacheControl,'no-store');
        assert.equal(response.body.notifications.filter(item=>item.type === 'AdvisingDeadlineReminder').length,expected);
      }
    });

    await t.test('only the recipient can mark a reminder read and another worker pass preserves read state',async()=>{
      const reminder = await Notification.findOne({recipient:advisor._id,type:'AdvisingDeadlineReminder'});
      assert.equal((await request(otherAdvisor,`/${reminder._id}/read`,'PATCH')).status,404);
      const response = await request(advisor,`/${reminder._id}/read`,'PATCH');
      assert.equal(response.status,200);assert.equal(response.body.notification.isRead,true);
      const result = await run();assert.equal(result.created,0);assert.equal(result.alreadyReminded,8);
      assert.equal((await Notification.findById(reminder._id)).isRead,true);
      assert.equal((await request(advisor)).body.unreadCount,1);
    });

    await t.test('assignment changes deliver a reminder to the new Advisor without duplicating Coordinator reminders',async()=>{
      await StudentProfile.updateOne({_id:openStudent._id},{$set:{assignedAdvisor:otherAdvisor._id}});
      assert.equal((await run()).created,1);
      assert.equal(await Notification.countDocuments({recipient:otherAdvisor._id,type:'AdvisingDeadlineReminder'}),1);
      assert.equal(await Notification.countDocuments({recipient:coordinator._id,type:'AdvisingDeadlineReminder'}),3);
    });

    await t.test('processed schedules stop generating reminders; changed deadlines still remind open unassigned work',async()=>{
      await Schedule.updateOne({_id:openSchedule._id},{$set:{status:'Processed'}});
      await Schedule.create({student:notStartedStudent._id,term:term._id,scheduleType:'Advising',status:'Processed'});
      await AcademicTerm.updateOne({_id:term._id},{$set:{advisingDeadline:deadline(12)}});
      const result = await run();assert.equal(result.created,2);assert.equal(result.openSchedules,1);
      const newReminders = await Notification.find({dedupeKey:{$regex:deadline(12).toISOString()}}).lean();
      assert.equal(newReminders.length,2);
      assert.ok(newReminders.every(item=>String(item.relatedEntityId) === String(unassignedStudent._id)));
    });

    await t.test('saving a new approaching deadline through the Administrator API immediately creates visible Coordinator reminders',async()=>{
      const advisingDeadline=deadline(10).toISOString();
      const update=async()=>{
        const response=await fetch(`http://127.0.0.1:${server.address().port}/api/academic-terms/${term._id}`,{
          method:'PATCH',headers:{'Content-Type':'application/json','X-Requested-With':'GUC-Portal',Cookie:`guc_session=${tokens.get(String(administrator._id))}`},
          body:JSON.stringify({advisingDeadline})
        });
        return {status:response.status,body:await response.json()};
      };
      const saved=await update();assert.equal(saved.status,200);assert.equal(saved.body.reminderCheck.created,2);
      const visible=await request(coordinator);
      assert.ok(visible.body.notifications.some(item=>item.type === 'AdvisingDeadlineReminder' && item.message.includes(unassignedStudent.studentId)));
      const unchanged=await update();assert.equal(unchanged.status,200);assert.equal(unchanged.body.reminderCheck.created,0);
      assert.equal(unchanged.body.reminderCheck.alreadyReminded,2);
    });

    await t.test('dry runs and expired deadlines cannot add notifications',async()=>{
      const before = await Notification.countDocuments();
      const preview = await runAdvisingDeadlineReminders({now,dryRun:true});
      assert.equal(preview.created,0);assert.equal(preview.alreadyReminded,2);
      assert.equal(await Notification.countDocuments(),before);
      await AcademicTerm.updateOne({_id:term._id},{$set:{advisingDeadline:now}});
      assert.equal((await run()).dueTerms,0);
      assert.equal(await Notification.countDocuments(),before);
    });
  } finally {
    if (server) await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
    try {
      if (owned) {
        assert.equal(mongoose.connection.name,databaseName);
        assert.match(databaseName,/^pizza_req121_test_[a-f0-9]{16}$/);
        assert(await mongoose.connection.db.collection('_test_owner').findOne({token:ownerToken}),'Refuse cleanup without the test ownership marker.');
        await mongoose.connection.db.dropDatabase();
      }
    } finally {await mongoose.disconnect();}
  }
});
