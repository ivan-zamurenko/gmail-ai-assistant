import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validateConsignmentNumber,
  validateFutureWorkday,
} from '../../bot/src/validation.js';

test('manual reschedule input requires an explicit parcel number and real future date', () => {
  assert.match(validateConsignmentNumber('12345678'), /9 or 14/);
  assert.equal(validateConsignmentNumber('012345678'), null);
  assert.equal(validateConsignmentNumber('12345678901234'), null);

  assert.match(validateFutureWorkday('2026-02-30'), /calendar date/);
  assert.match(validateFutureWorkday('2000-01-03'), /after today/);
  const now = new Date('2026-04-01T12:00:00Z');
  assert.match(validateFutureWorkday('2026-04-03', now), /bank holidays/);
  assert.equal(validateFutureWorkday('2026-04-07', now), null);
  assert.match(validateFutureWorkday('2028-01-04', now), /calendar/);
});
