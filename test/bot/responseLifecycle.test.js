import test from 'node:test';
import assert from 'node:assert/strict';
import { createResponseLifecycle } from '../../bot/src/responseLifecycle.js';

function fixture() {
  let time = 1000;
  const timers = [], warnings = [];
  const wrap = createResponseLifecycle({ now: () => time,
    schedule: (timerCallback, delay) => { timers.push({ fn: timerCallback, delay }); return { unref() {} }; },
    warn: code => warnings.push(code) });
  return { wrap, timers, warnings, advance: ms => { time += ms; } };
}

test('private replies expire from successful send without extending edits or losing late results silently', async () => {
  const lifecycleHarness = fixture(); let deleted = 0, edited = 0;
  const raw = { createdTimestamp: 1000, user: {}, deferReply: async () => {},
    editReply: async () => { edited++; }, deleteReply: async () => { deleted++; } };
  const interaction = lifecycleHarness.wrap(raw);
  lifecycleHarness.advance(2000);
  await interaction.deferReply({ flags: 64 });
  assert.equal(lifecycleHarness.timers.length, 1);
  assert.equal(lifecycleHarness.timers[0].delay, 300000);
  await interaction.editReply('progress');
  assert.equal(lifecycleHarness.timers.length, 1);
  lifecycleHarness.advance(300000);
  await lifecycleHarness.timers[0].fn();
  assert.equal(deleted, 1);
  assert.equal(interaction.autoCleanupExpired, true);
  await assert.rejects(interaction.editReply('late result'), /Response window expired/);
  assert.equal(edited, 1);
  const denied = lifecycleHarness.wrap({ createdTimestamp: 841000, user: {}, reply: async () => { throw new Error('send failure'); } });
  await assert.rejects(denied.reply({ flags: 64 }));
  assert.equal(lifecycleHarness.timers.length, 1, 'failed replies do not schedule deletion');
});

test('normal messages and DMs use5min; private followups use5min; cleanup failure stays contained', async () => {
  const lifecycleHarness = fixture(); let removed = 0;
  const message = { flags: { bitfield: 0 }, delete: async () => { removed++; } };
  const interaction = lifecycleHarness.wrap({ createdTimestamp: 1000, user: { send: async () => message }, reply: async () => {},
    fetchReply: async () => message,
    followUp: async () => ({ flags: { bitfield: 64 }, id: 'synthetic' }),
    webhook: { deleteMessage: async () => { throw new Error('PRIVATE_TOKEN'); } } });
  await interaction.reply('normal');
  await interaction.user.send('DM');
  assert.deepEqual(lifecycleHarness.timers.map(timer => timer.delay), [300000, 300000]);
  await lifecycleHarness.timers[0].fn(); await lifecycleHarness.timers[1].fn();
  assert.equal(removed, 2);
  lifecycleHarness.advance(60000);
  await interaction.followUp({ content: 'private' });
  assert.equal(lifecycleHarness.timers[2].delay, 300000);
  await lifecycleHarness.timers[2].fn();
  assert.deepEqual(lifecycleHarness.warnings, ['[cleanup] DELETE_FAILED']);
});


test('channel sends and unsolicited cards expire without marking mail handled', async () => {
  const harness = fixture();
  let deleted = 0, cleared = 0;
  const message = { delete: async () => { deleted++; } };
  const interaction = harness.wrap({ channel: { send: async () => message } });
  await interaction.channel.send('result');
  harness.wrap.trackMessage(message, () => { cleared++; });
  assert.deepEqual(harness.timers.map(timer => timer.delay), [300000, 300000]);
  for (const timer of harness.timers) await timer.fn();
  assert.equal(deleted, 2);
  assert.equal(cleared, 1);
});
