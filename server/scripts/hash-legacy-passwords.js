// Dry-run by default. Does not create accounts or print passwords.
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const { isHash, hashPassword } = require('../utils/passwords');
async function main() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false });
  let candidates = 0, changed = 0;
  for await (const user of User.collection.find({}, { projection: { password: 1 } })) {
    if (typeof user.password !== 'string' || isHash(user.password)) continue;
    // Unknown hash formats require an explicit migration, not double hashing.
    if (user.password.startsWith('$') || user.password.startsWith('scrypt$')) throw new Error('Unsupported password hash encountered; stopped without altering this account.');
    candidates++;
    if (process.argv.includes('--apply')) {
      const result = await User.updateOne({ _id: user._id, password: user.password }, {
        $set: { password: await hashPassword(user.password) }, $inc: { authVersion: 1 }
      });
      changed += result.modifiedCount;
    }
  }
  console.log('Plaintext password candidates:', candidates, 'Updated:', changed);
  if (!process.argv.includes('--apply')) console.log('Dry run only. Review, then use npm run passwords:migrate -- --apply.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
