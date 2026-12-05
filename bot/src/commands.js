/**
 * bot/src/commands.js
 * ===================
 * Slash-command definitions. Kept separate from the runtime so the register
 * script and the bot share one source of truth for names and options.
 */
import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

const dryRunOption = (option) =>
  option.setName('dry_run')
   .setDescription('true = лише перегляд; false = LIVE-перенос (за замовч. true)');

export const commands = [
  new SlashCommandBuilder()
    .setName('reschedule')
    .setDescription('Перенести посилки на майбутню дату')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(subcommand =>
      subcommand.setName('all')
       .setDescription('Перевірити список depot і перенести серії за сканами та Notes')
       .addBooleanOption(dryRunOption))
    .addSubcommand(subcommand =>
      subcommand.setName('parcel')
       .setDescription('Перенести одну посилку на задану дату')
       .addStringOption(option =>
         option.setName('con_id')
          .setDescription('Номер посилки (consignment)')
          .setRequired(true))
       .addStringOption(option =>
         option.setName('new_date')
          .setDescription('Дата YYYY-MM-DD — майбутній робочий день за календарем Ірландії')
          .setRequired(true))
       .addBooleanOption(dryRunOption))
    .addSubcommand(subcommand =>
      subcommand.setName('barcodes')
       .setDescription('Зчитати лейбли з Drive і перенести знайдені посилки')
       .addBooleanOption(dryRunOption))
    .addSubcommand(subcommand =>
      subcommand.setName('retry')
       .setDescription('Повторити сьогоднішні server errors без скану Drive')
       .addBooleanOption(dryRunOption)),

  new SlashCommandBuilder()
    .setName('find')
    .setDescription('Знайти посилку і показати її останній статус')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(option =>
      option.setName('con_id')
       .setDescription('Номер посилки (consignment)')
       .setRequired(true)),

  new SlashCommandBuilder()
    .setName('todo')
    .setDescription('Особистий список задач на день')
    .addSubcommand(subcommand =>
      subcommand.setName('add')
       .setDescription('Додати задачу')
       .addStringOption(option =>
         option.setName('text')
          .setDescription('Текст задачі')
          .setRequired(true)))
    .addSubcommand(subcommand =>
      subcommand.setName('list')
       .setDescription('Показати список задач'))
    .addSubcommand(subcommand =>
      subcommand.setName('done')
       .setDescription('Відмітити задачу виконаною')
       .addIntegerOption(option =>
         option.setName('number')
          .setDescription('Номер задачі зі списку')
          .setRequired(true)))
    .addSubcommand(subcommand =>
      subcommand.setName('clear')
       .setDescription('Прибрати всі виконані задачі')),
  new SlashCommandBuilder()
    .setName('report')
    .setDescription('Create a driver recovery and redelivery report')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(option => option.setName('con_id').setDescription('Consignment number').setRequired(true))
    .addStringOption(option => option.setName('eircode').setDescription('Correct destination Eircode; omit to use depot value').setMaxLength(12)),
  new SlashCommandBuilder()
    .setName('result')
    .setDescription('Показати збережений результат без повторної дії в depot')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(option => option.setName('con_id').setDescription('Номер посилки; без номера — список результатів')),
  new SlashCommandBuilder()
    .setName('reply')
    .setDescription('AI-чернетка відповіді клієнту за фактами депо (нічого не надсилає)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(option => option.setName('con_id').setDescription('Номер посилки (consignment)').setRequired(true))
    .addStringOption(option => option.setName('text').setDescription('Текст листа клієнта').setRequired(true).setMaxLength(4000)),
  new SlashCommandBuilder()
    .setName('mail')
    .setDescription('Перевірити пошту depot22 і показати необроблені листи')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder().setName('drivers').setDescription('Daily route and driver assignments')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(subcommand => subcommand.setName('sync').setDescription('Read driver assignments from depot and save the dated snapshot'))
    .addSubcommand(subcommand => subcommand.setName('list').setDescription('Show saved assignments')
      .addStringOption(option => option.setName('date').setDescription('YYYY-MM-DD; defaults to today in Ireland'))),
  new SlashCommandBuilder().setName('pending').setDescription('Read-only review of undelivered parcels')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(subcommand => subcommand.setName('review').setDescription('Check Pending scan history without changing delivery dates')),
  new SlashCommandBuilder().setName('delivery').setDescription('Обов’язкові доставки та повторні доставки')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(subcommand => subcommand.setName('list').setDescription('Збережені активні задачі та посилання на картки'))
    .addSubcommand(subcommand => subcommand.setName('close').setDescription('Закрити задачу вручну, навіть якщо картка недоступна')
      .addStringOption(option => option.setName('task_id').setDescription('ID задачі з /delivery list').setRequired(true).setMaxLength(36))),
  new SlashCommandBuilder().setName('senders').setDescription('Їжа та фарма: посилки з CAD нашого депо')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(subcommand=>subcommand.setName('scan').setDescription('Оновити списки з Total і Pending у каналах')
      .addStringOption(option=>option.setName('category').setDescription('Категорія; за замовчуванням обидві')
        .addChoices({name:'Усі',value:'all'},{name:'Їжа',value:'food'},{name:'Фарма',value:'pharma'}))),
];
