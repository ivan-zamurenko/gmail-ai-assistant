import test from 'node:test';
import assert from 'node:assert/strict';

import { commands } from '../../bot/src/commands.js';

test('Discord command schema includes depot, todo and retained-result recovery commands', () => {
  assert.doesNotMatch(JSON.stringify(commands.map(command=>command.toJSON())), /[\u0400-\u04ff]/, 'all operator command labels are English');
  assert.deepEqual(commands.map((command) => command.toJSON().name), [
    'reschedule', 'find', 'todo', 'report', 'result', 'reply', 'mail', 'drivers', 'pending', 'delivery', 'senders',
  ]);

  const delivery = commands.find(command => command.name === 'delivery').toJSON();
  assert.equal(delivery.default_member_permissions, '8');
  assert.deepEqual(delivery.options.map(option => option.name), ['list','close']);
  assert.equal(delivery.options[1].options[0].required, true);
  const pending = commands.find(command => command.name === 'pending').toJSON();
  assert.equal(pending.default_member_permissions, '8');
  assert.deepEqual(pending.options.map(option => option.name), ['review']);
  const drivers = commands.find(command => command.name === 'drivers').toJSON();
  assert.equal(drivers.default_member_permissions, '8');
  assert.deepEqual(drivers.options.map(option => option.name), ['sync','list']);
  const report = commands.find(command => command.name === 'report').toJSON();
  assert.deepEqual(report.options.map(option => option.name), ['con_id', 'eircode']);
  assert.equal(Boolean(report.options[1].required), false);
  const recovery = commands.find(command => command.name === 'result').toJSON();
  assert.equal(recovery.default_member_permissions, '8');
  assert.equal(recovery.options[0].name, 'con_id');
  assert.equal(Boolean(recovery.options[0].required), false);
  const reschedule = commands[0].toJSON();
  const optionNames = (subcommand) => reschedule.options
    .find((option) => option.name === subcommand)
    .options.map((option) => option.name);

  assert.deepEqual(optionNames('all'), ['dry_run']);
  assert.deepEqual(optionNames('parcel'), ['con_id', 'new_date', 'dry_run']);
  assert.deepEqual(optionNames('barcodes'), ['dry_run']);
  assert.deepEqual(optionNames('retry'), ['dry_run']);
});
