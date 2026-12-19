import { senderRegistryCommand } from './senderRegistryCommands.js';
import { createSenderViews } from './senderViews.js';
import { createPendingViews } from './pendingViews.js';
import { createDriverViews } from './driverViews.js';
import { createRescheduleViews, rescheduleLines } from './rescheduleViews.js';
import { createFindViews } from './findViews.js';
import { todoDisplayText, todoErrorMessage } from './todoService.js';
import { normEircode } from './geo.js';
import { createReportViews } from './reportViews.js';
import { renderDriverReport } from './driverReport.js';
/** Discord interaction boundary; importing this module never starts a client or Firebase. */
import { createResultRecovery } from './resultRecovery.js';
import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { COMMANDS, RESCHEDULE_MODE, STATUS } from './contract.js';
import { safeErrorMessage } from './errors.js';
import { formatReport, formatRows, formatSummary, splitMessage } from './messageFormat.js';
import { validateConsignmentNumber, validateFutureWorkday } from './validation.js';
import { renderBarcodeProgress, shouldPublishBarcodeProgress } from './barcodeProgress.js';
import { proposeReply } from './aiReply.js';
import { createMailCaseViews } from './mailCaseViews.js';

export function createInteractionHandler({
  cfg: config, enqueueAndWait, buildParcelEmbed, acknowledgeResult = async () => {},
  addTodo, listTodos, markDone, clearDone, renderList, rememberTodoList = () => {}, listResults, getResult,
  propose = proposeReply, mail = null, driverStore = null, deliveryBoard = null, deliveryReports = null, overview = null, senderLists = null, pendingBoard = null, rescheduleReports = null, senderRegistry = [], senderRegistryStore = null, clientHealth = null,
}) {
  const actor = interaction => ({ requestedBy: interaction.user.id, guildId: interaction.guildId });
  async function acknowledge(interaction, result) {
    if (!result.id) return;
    try { await acknowledgeResult(result.id, actor(interaction)); }
    catch (error) { console.error('Result acknowledgement failed:', safeErrorMessage(error, 'Queue acknowledgement failed')); }
  }
  async function deliveryError(interaction, error, retained = false) {
    try { await interaction.editReply(`⚠️ ${safeErrorMessage(error, 'Discord operation failed')}${retained ? '\nFind the saved result using /result; do not repeat the depot command.' : ''}`); }
    catch (failure) { console.error('Result delivery failed:', safeErrorMessage(failure, 'Discord operation failed')); }
  }

  const mailViews = mail ? createMailCaseViews({ ...mail, guildId: config.guildId, openFind:(interaction,number)=>handleFind(interaction,number,{deferred:true}) }) : null;
  const rescheduleViews = createRescheduleViews();
  const senderViews = senderLists ? createSenderViews({registry:senderRegistry,lists:senderLists,enqueueAndWait,acknowledge,requireReady:clientHealth?.requireReady}) : null;
  const pendingViews = createPendingViews({enqueueAndWait,acknowledge,board:pendingBoard,onReviewed:value=>overview?.record('pending',value) ?? Promise.resolve()});
  const driverViews = createDriverViews({ store:driverStore, enqueueAndWait, acknowledge, onSynced:value=>overview?.record('drivers',value) ?? Promise.resolve() });
  const reportViews = createReportViews({ apiKey: config.googleMapsApiKey, lookupDriver: driverStore ? event => driverStore.lookup(event) : undefined, addTask: deliveryBoard?.addFromReport });
  const findViews = createFindViews({ buildParcelEmbed, apiKey: config.googleMapsApiKey, addProblemTask: deliveryBoard?.addFromFind });
  const recoverResult = createResultRecovery({ recoverReschedule:rescheduleReports ? deliverReschedule : undefined, recoverSenders:senderViews?.deliver, recoverPending: (result, interaction) => pendingViews.deliver(result, interaction), recoverDrivers: (result, interaction) => driverViews.deliver(result, interaction), listResults, getResult, acknowledgeResult, buildParcelEmbed, renderReport: (result, interaction) => reportViews.open(result.parcel, interaction, { resultId: result.id, eircode: result.args?.eircode }), renderFind: (parcel, interaction) => findViews.open(parcel, interaction), resultMessage, renderReschedule: (result, interaction) => rescheduleViews.open(result, interaction), cfg: config });

  async function handleInteraction(interaction) {
    const pendingControl=(interaction.isButton?.() || interaction.isStringSelectMenu?.()) && /^(pendingboard|pendingview):/.test(interaction.customId ?? '');
    const rescheduledControl = interaction.isButton?.() && interaction.customId?.startsWith('rescheduled:');
    const senderControl = (interaction.isButton?.() || interaction.isStringSelectMenu?.()) && interaction.customId?.startsWith('senders:');
    const overviewButton = interaction.isButton?.() && interaction.customId?.startsWith('overview:');
    const deliveryControl = (interaction.isButton?.() || interaction.isStringSelectMenu?.() || interaction.isModalSubmit?.()) && interaction.customId?.startsWith('delivery:');
    const rescheduleButton = interaction.isButton?.() && interaction.customId?.startsWith('reschedule:');
    const findButton = (interaction.isButton?.() || interaction.isModalSubmit?.()) && interaction.customId?.startsWith('find:');
    const reportButton = (interaction.isButton?.() || interaction.isModalSubmit?.()) && interaction.customId?.startsWith('report:');
    const recoveryButton = interaction.isButton?.() && interaction.customId?.startsWith('result:');
    const driversButton = interaction.isButton?.() && interaction.customId?.startsWith('drivers:');
    const mailButton = (interaction.isButton?.() || interaction.isStringSelectMenu?.() || interaction.isModalSubmit?.()) && (interaction.customId?.startsWith('mailq:') || interaction.customId?.startsWith('mail:'));
    if (!interaction.isChatInputCommand() && !recoveryButton && !reportButton && !findButton && !rescheduleButton && !mailButton && !driversButton && !deliveryControl && !overviewButton && !senderControl && !rescheduledControl && !pendingControl) return;

    // Commands are guild-scoped at registration, but keep a runtime gate too: it
    // protects us if registration changes or an interaction is ever misrouted.
    if (interaction.guildId !== config.guildId) {
      await interaction.reply({ content: '⛔ This bot is not enabled here.', flags: MessageFlags.Ephemeral });
      return;
    }

    const touchesDepot = recoveryButton || interaction.commandName !== 'todo';
    if (touchesDepot && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      await interaction.reply({ content: '⛔ Depot commands require Administrator permission.', flags: MessageFlags.Ephemeral });
      return;
    }

    if(pendingControl){
      if(!pendingBoard)await interaction.reply({content:'Pending board unavailable.',flags:MessageFlags.Ephemeral});
      else await pendingBoard.handle(interaction,response=>pendingViews.command(response,'review'));
      return;
    }
    if(rescheduledControl) {
      if(!rescheduleReports)await interaction.reply({content:'Reschedule reports unavailable.',flags:MessageFlags.Ephemeral});
      else await rescheduleReports.handle(interaction);
      return;
    }
    if (senderControl || interaction.commandName === 'senders') {
      if(!senderControl && senderRegistryStore && await senderRegistryCommand(interaction,senderRegistryStore))return;
      if (!senderViews) {await interaction.reply({content:'Sender lists are unavailable.',flags:MessageFlags.Ephemeral});return;}
      if (senderControl) await senderLists.handle(interaction,(row,response)=>handleFind(response,row.consNumber,{deferred:true,parcelNumber:row.parcel}),(account,response)=>senderViews.command(response,account));
      else await senderViews.command(interaction);
      return;
    }
    if (overviewButton) {
      await interaction.deferReply({flags:MessageFlags.Ephemeral});
      try {
        if (!overview || !await overview.matches(interaction)) {
          await interaction.editReply('Overview unavailable. Open the current message.');return;
        }
        if(interaction.customId==='overview:pending')await pendingViews.command(interaction,'review');
        else if(interaction.customId==='overview:drivers')await driverViews.command(interaction,'sync');
        else if(interaction.customId==='overview:refresh') {
          await clientHealth?.poll(true);
          await overview.refresh();await interaction.editReply('✅ Overview refreshed.');
        } else await interaction.editReply('Unknown action.');
      } catch {
        if(interaction.deferred)await interaction.editReply('⚠️ Overview could not be refreshed. Try again later.');
        else await interaction.reply({content:'⚠️ Overview unavailable.',flags:MessageFlags.Ephemeral});
      }
      return;
    }
    if (deliveryControl && interaction.customId.startsWith('delivery:open:')) {
      if (!deliveryReports) {await interaction.reply({content:'View unavailable.',flags:MessageFlags.Ephemeral});return;}
      await deliveryReports.handle(interaction,openTaskReport);return;
    }
    if (deliveryControl || interaction.commandName === 'delivery') {
      if (!deliveryBoard) { await interaction.reply({ content: 'Delivery board unavailable.', flags: MessageFlags.Ephemeral }); return; }
      if (deliveryControl) await deliveryBoard.handle(interaction, openTaskReport);
      else await deliveryBoard.command(interaction);
      return;
    }
    if (interaction.commandName === 'pending') { await pendingViews.command(interaction); return; }
    if (driversButton || interaction.commandName === 'drivers') {
      await (driversButton ? driverViews.handle(interaction) : driverViews.command(interaction)); return;
    }
    if (mailButton || interaction.commandName === 'mail') {
      if (!mailViews) {
        await interaction.reply({ content: '⚠️ The mail channel is not configured (mailChannelId).', flags: MessageFlags.Ephemeral });
        return;
      }
      if (interaction.customId?.startsWith('mail:')) { await interaction.reply({content:'Open /mail to use the new email queue.',flags:MessageFlags.Ephemeral});return; }
      await (mailButton ? mailViews.handle(interaction) : mailViews.command(interaction));
      return;
    }
    if (rescheduleButton) {
      await rescheduleViews.handle(interaction);
      return;
    }
    if (findButton) {
      await findViews.handle(interaction);
      return;
    }
    if (reportButton) {
      if (interaction.customId.startsWith('report:format:') || interaction.customId.startsWith('report:address:')) await reportViews.handle(interaction);
      else await handleReportButton(interaction);
      return;
    }
    if (recoveryButton || interaction.commandName === 'result') {
      if (typeof interaction.user?.id !== 'string' || !interaction.user.id) return;
      await recoverResult(interaction);
      return;
    }

    // Parse once before defer or any queue/todo effect. SDK getter errors must
    // not escape the listener or echo user input in an error response.
    let request;
    try {
      request = readRequest(interaction);
    } catch {
      request = { error: 'Invalid command or parameters.' };
    }
    if (request.error) {
      await interaction.reply({ content: `⚠️ ${request.error}`, flags: MessageFlags.Ephemeral });
      return;
    }

    if (interaction.commandName === 'todo') {
      await handleTodo(interaction, request);
    } else if (interaction.commandName === COMMANDS.REPORT) {
      await handleReport(interaction, { conId: request.conId, ...(request.eircode && { eircode: request.eircode }) });
    } else if (interaction.commandName === COMMANDS.FIND) {
      await handleFind(interaction, request.conId);
    } else if (interaction.commandName === 'reply') {
      await handleReply(interaction, request);
    } else {
      await handleDepotCommand(interaction, request);
    }
  }

  function readRequest(interaction) {
    const invalid = { error: 'Invalid command or parameters.' };
    if (typeof interaction.user?.id !== 'string' || !interaction.user.id.trim()) return invalid;
    const command = interaction.commandName;
    if (command === 'todo') {
      const sub = interaction.options.getSubcommand();
      if (!['add', 'list', 'done', 'clear'].includes(sub)) return invalid;
      if (sub === 'add') {
        const text = interaction.options.getString('text');
        return typeof text === 'string' && text.trim() && text.length <= 500 ? { sub, text } : invalid;
      }
      if (sub === 'done') {
        const number = interaction.options.getInteger('number');
        return Number.isSafeInteger(number) && number > 0 ? { sub, number } : invalid;
      }
      return { sub };
    }
    if (command === 'reply') {
      const conId = interaction.options.getString('con_id');
      const text = interaction.options.getString('text');
      if (typeof conId !== 'string' || typeof text !== 'string' || !text.trim() || text.length > 4000) return invalid;
      const error = validateConsignmentNumber(conId);
      return error ? { error } : { conId, text };
    }
    if (command === COMMANDS.FIND || command === COMMANDS.REPORT) {
      const conId = interaction.options.getString('con_id');
      if (typeof conId !== 'string') return invalid;
      const error = validateConsignmentNumber(conId);
      if (error) return { error };
      if (command === COMMANDS.REPORT) {
        const manual = interaction.options.getString('eircode');
        if (manual !== null && manual !== undefined) {
          const eircode = normEircode(manual);
          if (!eircode) return { error: 'Enter a valid destination Eircode.' };
          return { conId, eircode };
        }
      }
      return { conId };
    }
    if (command !== COMMANDS.RESCHEDULE) return invalid;
    const mode = interaction.options.getSubcommand();
    if (!Object.values(RESCHEDULE_MODE).includes(mode)) return invalid;
    // Discord returns null for an absent optional boolean, unlike the wire task.
    const dryRun = interaction.options.getBoolean('dry_run') ?? true;
    if (typeof dryRun !== 'boolean') return invalid;
    if (mode !== RESCHEDULE_MODE.PARCEL) return { mode, dryRun };
    const conId = interaction.options.getString('con_id');
    const newDate = interaction.options.getString('new_date');
    if (typeof conId !== 'string' || typeof newDate !== 'string') return invalid;
    const error = validateConsignmentNumber(conId) || validateFutureWorkday(newDate);
    return error ? { error } : { mode, conId, newDate, dryRun };
  }

  /** Personal to-do list — replies are ephemeral so only the author sees them. */
  async function handleTodo(interaction, { sub, text, number }) {
    const userId = interaction.user.id;

    // Defer first: a cold Firestore call can exceed Discord's 3-second reply window.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const send = content => interaction.editReply({ content, allowedMentions: { parse: [] } });
    try {
      if (sub === 'add') {
        await addTodo(userId, text);
        await send(`✅ Added: ${todoDisplayText(text.trim())}`);
      } else if (sub === 'list') {
        const todos = await listTodos(userId);
        await send(renderList(todos));
        rememberTodoList(userId, todos);
      } else if (sub === 'done') {
        const todo = await markDone(userId, number);
        await send(todo ? `✅ Done: ${todoDisplayText(todo.text)}` : `⚠️ No task #${number}`);
      } else if (sub === 'clear') {
        const { removed, failed, hasMore } = await clearDone(userId);
        await send(`🧹 Confirmed removals: ${removed}`
          + (failed ? `\n⚠️ Unconfirmed: ${failed}. Refresh using /todo list.` : '')
          + (hasMore ? '\n⚠️ Only the first 100 entries were checked; cleanup is partial.' : ''));
      }
    } catch (error) {
      await send(`⚠️ ${todoErrorMessage(error) ?? safeErrorMessage(error, 'Discord operation failed')}`);
    }
  }

  /** Depot commands (/reschedule) — routed through the queue to the extension. */
  async function handleDepotCommand(interaction, args) {
    const command = interaction.commandName;
    const { mode, dryRun } = args;

    // The depot round-trip is slower than Discord's 3-second reply window.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    let retained = false;
    try {
      try {await rescheduleReports?.preflight();}
      catch {
        await interaction.editReply('⚠️ Reports unavailable. Check rescheduled-📅, bot permissions and report storage. The operation has not started.');
        return;
      }
      if (mode === RESCHEDULE_MODE.BARCODES) {
        await interaction.editReply(
          `⏳ Starting Scan Drive Labels (${dryRun ? 'DRY RUN' : 'LIVE'})…`,
        );

        let published = null;
        let edits = Promise.resolve();
        const onProgress = (progress) => {
          if (interaction.autoCleanupExpired) return;
          const now = Date.now();
          if (!shouldPublishBarcodeProgress(published, progress, now)) return;
          published = { ...progress, publishedAt: now };
          edits = edits
            .then(() => interaction.autoCleanupExpired ? undefined : interaction.editReply(renderBarcodeProgress(progress, dryRun)))
            .catch((error) => console.error('Barcode progress update failed:', safeErrorMessage(error, 'Discord operation failed')));
        };

        const queued = enqueueAndWait({
          command,
          args,
          requestedBy: interaction.user.id,
        }, { timeoutMs: 2 * 60 * 60_000, onProgress });

        let delivered = false;
        let terminalReceived = false;
        queued.then(
          async (result) => {
            terminalReceived = true;
            await edits;
            if(rescheduleReports) {
              await deliverReschedule(result,interaction);
              delivered=true;
              return;
            }
            const lines = rescheduleLines(result);
            // Owner: the final report goes to the group channel, never to DMs.
            // The channel outlives the 15-minute interaction token of long scans.
            // A long report becomes several consecutive messages; never a file.
            const summary = String(result.summary ?? 'Reschedule').slice(0, 500);
            const report = lines ? formatReport(summary, lines) : resultMessage(result);
            for (const content of splitMessage(report)) {
              await interaction.channel.send({ content, allowedMentions: { parse: [] } });
            }
            delivered = true;
            await acknowledge(interaction, result);
            if (!interaction.autoCleanupExpired) await interaction.editReply('✅ Scan Drive Labels completed — report posted in the channel.');
          },
          async (error) => {
            await edits;
            const message = `⚠️ Scan Drive Labels: ${safeErrorMessage(error, 'Discord operation failed')}`;
            if(!rescheduleReports)await interaction.channel.send({ content: message, allowedMentions: { parse: [] } });
            if (!interaction.autoCleanupExpired) await interaction.editReply(message);
          },
        ).catch(async error => {
          console.error('Barcode result delivery failed:', safeErrorMessage(error, 'Discord operation failed'));
          if (!delivered) await deliveryError(interaction, error, terminalReceived);
        });
        return;
      }

      const queued = enqueueAndWait({
        command,
        args,
        requestedBy: interaction.user.id,
      });

      const result = await queued;
      retained = true;
      if(rescheduleReports)await deliverReschedule(result,interaction);
      else {await replyWithResult(interaction, result);await acknowledge(interaction, result);}
    } catch (error) {
      await deliveryError(interaction, error, retained);
    }
  }

  async function deliverReschedule(result,interaction) {
    const report=await rescheduleReports.publish(result,actor(interaction));
    if(!interaction.autoCleanupExpired)await interaction.editReply({content:`📅 Reschedule report saved in <#${report.channelId}> — kept for 12 hours from completion.`,components:[],embeds:[],allowedMentions:{parse:[]}});
    await acknowledge(interaction,result);
  }

  async function showReport(interaction, result, defaultFormat) {
    const report = result.parcel?.report;
    await interaction.editReply(report
      ? await reportViews.open(result.parcel, interaction, { resultId: result.id, eircode: result.args?.eircode, defaultFormat }) : resultMessage(result));
    if (report?.state !== 'choose') await acknowledge(interaction, result);
    return report?.state === 'ready';
  }

  async function openTaskReport(task,response) {
    await response.editReply(task.kind === 'attention' ? '⏳ Loading parcel details…' : '⏳ Preparing the driver report…');
    return task.kind === 'attention'
      ? handleFind(response,task.consignment,{deferred:true,parcelNumber:task.parcel})
      : handleReport(response,{conId:task.consignment,selection:task.event,...(task.eircode ? {eircode:task.eircode} : {})},undefined,true,'pdf');
  }

  async function handleReport(interaction, args, sourceId, deferred = false, defaultFormat) {
    if (!deferred) await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    let retained = false;
    try {
      const result = await enqueueAndWait({ command: COMMANDS.REPORT, args: { ...args, ...(sourceId && { choiceTaskId: sourceId }) }, requestedBy: interaction.user.id });
      retained = true;
      const delivered = await showReport(interaction, result, defaultFormat);
      if (delivered && sourceId) await acknowledge(interaction, { id: sourceId });
    } catch (error) { await deliveryError(interaction, error, retained); }
  }

  async function handleReportButton(interaction) {
    const match = /^report:(select|page):([A-Za-z0-9-]{1,80}):(\d{1,2})$/.exec(interaction.customId);
    if (!match || typeof interaction.user?.id !== 'string' || !interaction.user.id) {
      await interaction.reply({ content: 'Report selection unavailable.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    // getResult rechecks original requester, guild, executor and 24-hour expiry.
    let source;
    try { source = await getResult(match[2], actor(interaction)); }
    catch { /* No record or failed authorization never triggers a lookup. */ }
    const report = source?.parcel?.report;
    const index = Number(match[3]);
    if (report?.state !== 'choose' || !report.candidates?.[index]) {
      await interaction.editReply('Report selection expired or unavailable. Use /report again.');
      return;
    }
    if (match[1] === 'page') {
      try { await interaction.editReply(await renderDriverReport(source.parcel, { resultId: source.id, offset: index, eircode: source.args?.eircode })); }
      catch (error) { await deliveryError(interaction, error, true); }
      return;
    }
    await handleReport(interaction, { conId: report.consNumber, selection: report.candidates[index], ...(source.args?.eircode !== undefined && { eircode: source.args.eircode }) }, source.id, true);
  }

  /** Looks up one consignment and shows its latest status — read-only, no date. */
  async function handleReply(interaction, { conId, text }) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    let retained = false;
    try {
      const result = await enqueueAndWait({ command: COMMANDS.FIND, args: { conId }, requestedBy: interaction.user.id });
      retained = true;
      if (!result.parcel) {
        await replyWithResult(interaction, result);
        await acknowledge(interaction, result);
        return;
      }
      await interaction.editReply({ content: renderReply(await propose({ parcel: result.parcel, query: conId, text }), result.parcel) });
      await acknowledge(interaction, result);
    } catch (error) {
      await deliveryError(interaction, error, retained);
    }
  }

  async function handleFind(interaction, conId, { deferred = false, parcelNumber } = {}) {
    if (!deferred) await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const findStartedAt = Date.now();
    let retained = false;
    try {
      const result = await enqueueAndWait({
        command:     COMMANDS.FIND,
        args:        { conId },
        requestedBy: interaction.user.id,
      });
      retained = true;
      const resultReceivedAt = Date.now();
      // Split the round trip: queue pickup (listener asleep?) vs depot work itself.
      const totalMs  = resultReceivedAt - findStartedAt;
      const duration = (value) => Number.isFinite(value) && value >= 0 ? value : 0;
      const execMs   = duration(result.execMs);
      const pickupMs = totalMs - execMs;
      console.log(`[find] extension: ${(totalMs / 1000).toFixed(1)}s`
        + ` (pickup ${(pickupMs / 1000).toFixed(1)}s + depot ${(execMs / 1000).toFixed(1)}s)`);

      if (result.parcel) {
        const timing = result.parcel.timing;
        if (timing) console.log(`[find] depot phases: search ${duration(timing.search)}ms + detail ${duration(timing.detail)}ms + scans ${duration(timing.scans)}ms`);
        if (parcelNumber && result.parcel.consNumber !== conId) throw new Error('Task parcel lookup mismatch');
        const payload = await findViews.open(result.parcel, interaction, { parcelNumber });
        console.log(`[find] geo+map+render: ${((Date.now() - resultReceivedAt) / 1000).toFixed(1)}s`);
        await interaction.editReply(payload);
      } else {
        await replyWithResult(interaction, result);
      }
      await acknowledge(interaction, result);
    } catch (error) {
      await deliveryError(interaction, error, retained);
    }
  }

  /** One place that turns an extension result into the Discord reply. */
  function resultMessage(result) {
    const icon    = result.status === STATUS.CANCELLED ? '⚠️' : result.status === STATUS.ERROR ? '❌' : '✅';
    const summary = result.summary ?? (result.status === STATUS.ERROR ? 'Execution failed' : 'Done');
    const body = formatSummary(summary);
    const lead = result.status === STATUS.DONE && !body.startsWith('**') ? '' : `${icon} `;
    const spaced = `${lead}${body}${result.details ? `\n\u200b\n${formatRows(result.details)}` : ''}`;
    if (spaced.length <= 2000) return spaced;
    // Too long once spaced out: fall back to the compact block that always fits.
    const details = result.details ? `\n\`\`\`\n${result.details}\n\`\`\`` : '';
    return `${icon} ${summary}${details}`;
  }

  async function replyWithResult(interaction, result) {
    await interaction.editReply(rescheduleViews.open(result, interaction) ?? resultMessage(result));
  }

  return handleInteraction;
}

const REPLY_REASONS = {
  model_unavailable: 'local model unavailable (is Ollama running?)',
  invalid_output: 'the model returned an invalid response',
  unsupported_date: 'the reply includes a date not found in the scans',
  unsupported_number: 'the reply includes a number not found in the request',
  unsupported_commitment: 'the reply promises delivery or a guarantee',
  action_claim: 'the reply claims an action was completed',
  auto_send: 'the reply mentions automatic sending',
};

/** Ephemeral owner view of a reply proposal; never a send. */
export function renderReply(result, parcel) {
  const head = `✉️ **AI reply draft** · 📦 ${parcel?.consNumber ?? '—'}`;
  if (result.status === 'error') return `${head}\n⛔ ${REPLY_REASONS[result.reason] ?? result.reason}`;
  const meta = `🧠 ${result.model} · 📋 scan facts: ${result.factCount ?? 0}`;
  const body = `\`\`\`\n${String(result.replyText ?? '').replace(/```/g, "'''").slice(0, 1500)}\n\`\`\``;
  const verdict = result.status === 'rejected'
    ? `🟥 **Rejected by validation:** ${REPLY_REASONS[result.reason] ?? result.reason}. Do not use this text.`
    : result.needsHuman ? '🟨 **Your review is required:** there are not enough facts for a complete reply.' : '🟩 Fact check passed.';
  return [head, meta, '', body, verdict, '📭 Nothing was sent — this is a suggestion only.'].join('\n');
}
