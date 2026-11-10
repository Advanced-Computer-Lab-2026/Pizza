require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const { WholeSwapRequest } = require('../models/Request');

// Removes the sample whole-schedule swap requests that the former add-req38-swap-history.js
// script inserted (tagged `remarks: REQ38_SAMPLE`). Real requests are now created through REQ 35.
// Without --yes it only reports what would be deleted. Nothing else is touched.
const filter = { requestType: 'WholeSwap', remarks: 'REQ38_SAMPLE' };

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const found = await WholeSwapRequest.countDocuments(filter);
  if (!process.argv.includes('--yes')) {
    console.log(`${found} REQ38_SAMPLE swap request(s) found. Run again with --yes to delete them.`);
    return;
  }
  const { deletedCount } = await WholeSwapRequest.deleteMany(filter);
  console.log(`${deletedCount} REQ38_SAMPLE swap request(s) deleted.`);
})().catch(error => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
