require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const { runAdvisingDeadlineReminders } = require('../services/advisingDeadlineReminder');

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== '--dry-run')) {
    throw new Error('Usage: node scripts/run-advising-deadline-reminders.js [--dry-run]');
  }
  const dryRun = args.includes('--dry-run');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000, autoIndex: !dryRun, autoCreate: !dryRun });
  if (!dryRun) await Notification.init();
  const result = await runAdvisingDeadlineReminders({ dryRun });
  console.log(JSON.stringify({ dryRun, ...result }, null, 2));
  if (result.failed) process.exitCode = 1;
}
main().catch(error => { console.error('Advising deadline reminders failed:', error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
