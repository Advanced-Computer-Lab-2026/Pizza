const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parseDecision } = require('../services/decideSlotChangeRequest');

test('REQ48 requires an exact replacement for approval and accepts an optional trimmed note', () => {
  assert.deepEqual(parseDecision({ status: 'Approved', replacementSlotId: 'L2', responseNote: '  Approved.  ' }),
    { status: 'Approved', replacementSlotId: 'L2', responseNote: 'Approved.' });
  assert.deepEqual(parseDecision({ status: 'Approved', replacementSlotId: 'L2' }),
    { status: 'Approved', replacementSlotId: 'L2', responseNote: '' });
  assert.deepEqual(parseDecision({ status: 'Rejected' }), { status: 'Rejected', replacementSlotId: null, responseNote: '' });
  assert.deepEqual(parseDecision({ status: 'Rejected', responseNote: '  Try another group.  ' }),
    { status: 'Rejected', replacementSlotId: null, responseNote: 'Try another group.' });
});

test('REQ48 rejects missing replacements, replacement data on rejection, unknown fields and over-long notes', () => {
  for (const body of [
    { status: 'Approved' }, { status: 'Approved', replacementSlotId: '  ' },
    { status: 'Rejected', replacementSlotId: 'L2' }, { status: 'Pending' },
    { status: 'Approved', replacementSlotId: 'L2', extra: true },
    { status: 'Rejected', responseNote: 'x'.repeat(2001) },
    { status: 'Rejected', responseNote: 12 }
  ]) assert.throws(() => parseDecision(body), { status: 400 }, JSON.stringify(body));
});
