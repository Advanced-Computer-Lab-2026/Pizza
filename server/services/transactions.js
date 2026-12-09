const mongoose = require('mongoose');

// A replica set (including a single-node replica set) or sharded MongoDB is required.
// Never fall back to non-transactional writes for money or seat allocation.
module.exports = async function transaction(work, options) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session), options);
  } finally {
    await session.endSession();
  }
};
