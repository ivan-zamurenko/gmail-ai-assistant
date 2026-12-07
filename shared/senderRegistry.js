import registry from './senders.json' with { type: 'json' };
const accountPattern = /^[A-Z0-9]{1,16}$/;
const invalid = () => { throw new Error('Sender data invalid or incomplete'); };
export function validateSenderRegistry(registry) {
  if (!Array.isArray(registry) || !registry.length || registry.length > 10) invalid();
  const accounts = new Set();
  return registry.map(sender => {
    if (!accountPattern.test(sender?.account ?? '') || accounts.has(sender.account)
      || !['food','pharma'].includes(sender.category) || typeof sender.enabled !== 'boolean'
      || (sender.excludeFromReschedule !== undefined && typeof sender.excludeFromReschedule !== 'boolean')
      || typeof sender.name !== 'string' || !/^[\p{L}\p{N} ()&.-]{1,64}$/u.test(sender.name)) invalid();
    accounts.add(sender.account);
    return {account:sender.account,name:sender.name,category:sender.category,enabled:sender.enabled,excludeFromReschedule:sender.excludeFromReschedule === true};
  });
}

/** Monitoring enabled and reschedule protection are deliberately independent. */
export function rescheduleSenderPolicy(source = registry) {
  return {version:1,senders:validateSenderRegistry(source)
    .filter(sender => sender.excludeFromReschedule)
    .map(({account,category}) => ({account,category}))};
}
