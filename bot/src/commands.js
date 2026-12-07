/**
 * bot/src/commands.js
 * ===================
 * Slash-command definitions. Kept separate from the runtime so the register
 * script and the bot share one source of truth for names and options.
 */
import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

const dryRunOption = (option) =>
  option.setName('dry_run')
   .setDescription('true = preview only; false = LIVE rescheduling (default: true)');

export const commands = [
  new SlashCommandBuilder()
    .setName('reschedule')
    .setDescription('Reschedule parcels to a future date')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(subcommand =>
      subcommand.setName('all')
       .setDescription('Review the depot list and reschedule batches using scans and Notes')
       .addBooleanOption(dryRunOption))
    .addSubcommand(subcommand =>
      subcommand.setName('parcel')
       .setDescription('Reschedule one parcel to a selected date')
       .addStringOption(option =>
         option.setName('con_id')
          .setDescription('Consignment number')
          .setRequired(true))
       .addStringOption(option =>
         option.setName('new_date')
          .setDescription('Date YYYY-MM-DD — a future working day in the Irish calendar')
          .setRequired(true))
       .addBooleanOption(dryRunOption))
    .addSubcommand(subcommand =>
      subcommand.setName('barcodes')
       .setDescription('Read labels from Drive and reschedule matched parcels')
       .addBooleanOption(dryRunOption))
    .addSubcommand(subcommand =>
      subcommand.setName('retry')
       .setDescription('Retry today’s server errors without scanning Drive again')
       .addBooleanOption(dryRunOption)),

  new SlashCommandBuilder()
    .setName('find')
    .setDescription('Find a parcel and show its latest status')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(option =>
      option.setName('con_id')
       .setDescription('Consignment number')
       .setRequired(true)),

  new SlashCommandBuilder()
    .setName('todo')
    .setDescription('Your daily task list')
    .addSubcommand(subcommand =>
      subcommand.setName('add')
       .setDescription('Add a task')
       .addStringOption(option =>
         option.setName('text')
          .setDescription('Task description')
          .setRequired(true)))
    .addSubcommand(subcommand =>
      subcommand.setName('list')
       .setDescription('Show your task list'))
    .addSubcommand(subcommand =>
      subcommand.setName('done')
       .setDescription('Mark a task as done')
       .addIntegerOption(option =>
         option.setName('number')
          .setDescription('Task number from the list')
          .setRequired(true)))
    .addSubcommand(subcommand =>
      subcommand.setName('clear')
       .setDescription('Clear completed tasks')),
  new SlashCommandBuilder()
    .setName('report')
    .setDescription('Create a driver recovery and redelivery report')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(option => option.setName('con_id').setDescription('Consignment number').setRequired(true))
    .addStringOption(option => option.setName('eircode').setDescription('Correct destination Eircode; omit to use depot value').setMaxLength(12)),
  new SlashCommandBuilder()
    .setName('result')
    .setDescription('Show a saved result without repeating the depot operation')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(option => option.setName('con_id').setDescription('Consignment number; omit to list saved results')),
  new SlashCommandBuilder()
    .setName('reply')
    .setDescription('Draft an AI customer reply using depot facts (does not send)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(option => option.setName('con_id').setDescription('Consignment number').setRequired(true))
    .addStringOption(option => option.setName('text').setDescription('Customer email text').setRequired(true).setMaxLength(4000)),
  new SlashCommandBuilder()
    .setName('mail')
    .setDescription('Check the work mailbox and show unprocessed emails')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder().setName('drivers').setDescription('Daily route and driver assignments')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(subcommand => subcommand.setName('sync').setDescription('Read driver assignments from depot and save the dated snapshot'))
    .addSubcommand(subcommand => subcommand.setName('list').setDescription('Show saved assignments')
      .addStringOption(option => option.setName('date').setDescription('YYYY-MM-DD; defaults to today in Ireland'))),
  new SlashCommandBuilder().setName('pending').setDescription('Read-only review of undelivered parcels')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(subcommand => subcommand.setName('review').setDescription('Check Pending scan history without changing delivery dates')),
  new SlashCommandBuilder().setName('delivery').setDescription('Priority deliveries and redeliveries')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(subcommand => subcommand.setName('list').setDescription('Saved active tasks and links to their cards'))
    .addSubcommand(subcommand => subcommand.setName('close').setDescription('Close a task manually, even if its card is unavailable')
      .addStringOption(option => option.setName('task_id').setDescription('Task ID from /delivery list').setRequired(true).setMaxLength(36))),
  new SlashCommandBuilder().setName('senders').setDescription('Food and pharma parcels with a CAD scan at our depot')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(subcommand=>subcommand.setName('list').setDescription('Show sender monitoring and protection'))
    .addSubcommand(subcommand=>subcommand.setName('disable').setDescription('Disable monitoring; keep reschedule protection')
      .addStringOption(option=>option.setName('account').setDescription('Exact account number').setRequired(true).setMaxLength(16)))
    .addSubcommand(subcommand=>subcommand.setName('add').setDescription('Add or update a monitored, protected sender')
      .addStringOption(option=>option.setName('account').setDescription('Exact account number').setRequired(true).setMaxLength(16))
      .addStringOption(option=>option.setName('name').setDescription('Company name').setRequired(true).setMaxLength(64))
      .addStringOption(option=>option.setName('category').setDescription('Delivery category').setRequired(true)
        .addChoices({name:'Food',value:'food'},{name:'Pharma',value:'pharma'})))
    .addSubcommand(subcommand=>subcommand.setName('scan').setDescription('Refresh channel lists using Total and Pending')
      .addStringOption(option=>option.setName('category').setDescription('Category; defaults to both')
        .addChoices({name:'All',value:'all'},{name:'Food',value:'food'},{name:'Pharma',value:'pharma'}))),
];
