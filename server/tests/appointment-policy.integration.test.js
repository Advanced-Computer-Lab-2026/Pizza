// Opt-in database checks use a newly named isolated database and drop only that database.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const mongoose = require('mongoose');
const AppointmentPolicy = require('../models/AppointmentPolicy');
const { savePolicy } = require('../services/appointmentPolicy');

test('global singleton creation and stale concurrent updates on isolated MongoDB', {
  skip: process.env.RUN_ISOLATED_DB_TEST !== '1' || !process.env.MONGO_URI,
  timeout: 120000
}, async () => {
  const ownerToken = randomUUID();
  const databaseName = `pizza_req144_${ownerToken.replaceAll('-', '').slice(0, 16)}`;
  let owned = false;
  try {
    assert(process.env.MONGO_URI, 'Configure MONGO_URI for this opt-in isolated database test.');
    await mongoose.connect(process.env.MONGO_URI, {
      dbName: databaseName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10000
    });
    assert.equal(mongoose.connection.name, databaseName);
    const db = mongoose.connection.db;
    assert.equal((await db.listCollections().toArray()).length, 0, 'Test database must be new and empty.');
    await db.collection('_test_owner').insertOne({ token: ownerToken });
    owned = true;
    await AppointmentPolicy.createCollection();
    await AppointmentPolicy.createIndexes();
    const indexes = await db.collection(AppointmentPolicy.collection.collectionName).indexes();
    assert.ok(indexes.some(index => index.unique && index.key.scope === 1), 'global scope must have a unique index');

    const actor = new mongoose.Types.ObjectId();
    const initial = {
      expectedVersion: 0,
      bookingNotice: { minimumLeadTimeMinutes: 120 },
      cancellationNotice: { minimumLeadTimeMinutes: 60 },
      reminders: [{ leadTimeMinutes: 1440 }]
    };
    const createAttempts = await Promise.allSettled([
      savePolicy(actor, initial), savePolicy(actor, initial)
    ]);
    assert.equal(createAttempts.filter(result => result.status === 'fulfilled').length, 1);
    const createConflict = createAttempts.find(result => result.status === 'rejected');
    assert.equal(createConflict.reason.status, 409);
    assert.equal(await AppointmentPolicy.countDocuments({ scope: 'global' }), 1);

    const updateBody = version => ({ ...initial, expectedVersion: version,
      bookingNotice: { minimumLeadTimeMinutes: 180 } });
    const updateAttempts = await Promise.allSettled([
      savePolicy(actor, updateBody(1)), savePolicy(actor, updateBody(1))
    ]);
    assert.equal(updateAttempts.filter(result => result.status === 'fulfilled').length, 1);
    const updateConflict = updateAttempts.find(result => result.status === 'rejected');
    assert.equal(updateConflict.reason.status, 409);
    const persisted = await AppointmentPolicy.findOne({ scope: 'global' }).lean();
    assert.equal(persisted.version, 2);
    assert.equal(persisted.bookingNotice.minimumLeadTimeMinutes, 180);
  } finally {
    if (mongoose.connection.readyState) {
      if (owned && mongoose.connection.name === databaseName) {
        const marker = await mongoose.connection.db.collection('_test_owner').findOne({ token: ownerToken });
        if (marker) await mongoose.connection.dropDatabase();
      }
      await mongoose.disconnect();
    }
  }
});
