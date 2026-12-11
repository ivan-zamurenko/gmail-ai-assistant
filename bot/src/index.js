import { createSenderRegistryStore } from './senderRegistryStore.js';
import { createRescheduleCoordinator } from './rescheduleCoordinator.js';
import { createClientHealth } from './clientHealth.js';
import { readFileSync } from 'node:fs';
import { createRescheduleReports } from './rescheduleReports.js';
import { createSenderLists } from './senderLists.js';
import { createDepotOverview } from './depotOverview.js';
import { createDeliveryTasks } from './deliveryTasks.js';
import { createDeliveryBoard } from './deliveryBoard.js';
import { createDeliveryReports } from './deliveryReports.js';
import { resolveDeliveryChannel, resolveReportsChannel, resolveOverviewChannel, resolveSenderChannel, resolveRescheduledChannel } from './deliveryChannel.js';
import { fileURLToPath } from 'node:url';
import { createDriverAssignments } from './driverAssignments.js';
import { createResponseLifecycle } from './responseLifecycle.js';
import { safeErrorMessage } from './errors.js';
/** Running bot: configuration and adapters are wired here, outside the testable handler. */
import { Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import { loadConfig } from '../config/config.js';
import { enqueueAndWait, acknowledgeResult, sweepResults, listResults, getResult } from './queue.js';
import { buildParcelEmbed } from './render.js';
import { addTodo, listTodos, markDone, clearDone, renderList, rememberTodoList } from './todo.js';
import { createInteractionHandler } from './interactions.js';
import { createMailCases } from './mailCases.js';
import { createMailQueue } from './mailQueue.js';

const withCleanup = createResponseLifecycle();
const config = loadConfig();
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessageReactions], partials: [Partials.Message, Partials.Channel, Partials.Reaction] });

client.once(Events.ClientReady, (readyClient) => {
  console.log(`✅ Bot online as ${readyClient.user.tag}`);
});

// A stray API error must never take the whole bot down.
client.on(Events.Error, (error) => console.error('Client error:', safeErrorMessage(error, 'Discord client failed')));
// Optional mail channel: only when local config names a private channel.
const mailChannelId = /^\d{17,20}$/.test(config.mailChannelId ?? '') ? config.mailChannelId : null;
const mailStore = mailChannelId ? createMailCases({ path: fileURLToPath(new globalThis.URL(`../data/mail-${config.guildId}.sqlite`, import.meta.url)), legacyPath:fileURLToPath(new globalThis.URL('../data/mail.json', import.meta.url)) }) : null;
const mailWatch = mailChannelId ? createMailQueue({
  enqueueAndWait, acknowledgeResult, store: mailStore, guildId: config.guildId,
  getChannel: () => client.channels.fetch(mailChannelId),
}) : null;
client.once(Events.ClientReady, () => {
  if (!mailWatch) return;
  console.log('📨 Mail channel watch: every 2 min');
  void mailWatch.poll().catch(() => console.error('Mail queue unavailable'));
  globalThis.setInterval(() => void mailWatch.poll().catch(() => console.error('Mail queue unavailable')), 120_000).unref();
});

const driverStore = createDriverAssignments({ path:fileURLToPath(new globalThis.URL(`../data/drivers-${config.guildId}.sqlite`, import.meta.url)) });
const clientHealth=createClientHealth({enqueueAndWait,acknowledgeResult,guildId:config.guildId});
client.once(Events.ClientReady,()=>{void clientHealth.poll();globalThis.setInterval(()=>void clientHealth.poll(),60000).unref();});
const deliveryStore = createDeliveryTasks({ path:fileURLToPath(new globalThis.URL(`../data/delivery-${config.guildId}.sqlite`, import.meta.url)) });
const overview = createDepotOverview({
  path:fileURLToPath(new globalThis.URL(`../data/overview-${config.guildId}.json`,import.meta.url)),
  guildId:config.guildId,botId:()=>client.user.id,taskStore:deliveryStore,clientStatus:clientHealth.get,senderSummary:()=>senderLists.summary(),
  resolveChannel:channelId=>resolveOverviewChannel(client,config.guildId,channelId ?? config.overviewChannelId),
  resolveBoardChannel:()=>resolveDeliveryChannel(client,config.guildId),
});
let overviewRefreshing=false;
async function refreshOverview() {
  if(overviewRefreshing)return;
  overviewRefreshing=true;
  try {await overview.refresh();}
  catch {console.warn('[overview] REFRESH_FAILED');}
  finally {overviewRefreshing=false;}
}
client.once(Events.ClientReady,()=>{
  void refreshOverview();
  globalThis.setInterval(()=>void refreshOverview(),60_000).unref();
});
const deliveryReports = createDeliveryReports({store:deliveryStore,guildId:config.guildId,resolveChannel:()=>resolveReportsChannel(client,config.guildId)});
const deliveryBoard = createDeliveryBoard({ store:deliveryStore, driverStore, guildId:config.guildId,
  resolveChannel:() => resolveDeliveryChannel(client,config.guildId),onClosed:task=>deliveryReports.remove(task) });
client.on(Events.MessageReactionAdd, (reaction,user) => {
  void deliveryBoard.reaction(reaction,user).catch(() => console.warn('[delivery] REACTION_FAILED'));
});
const senderRegistryStore=createSenderRegistryStore({path:fileURLToPath(new globalThis.URL(`../data/sender-registry-${config.guildId}.json`,import.meta.url)),seed:JSON.parse(readFileSync(new globalThis.URL('../../shared/senders.json',import.meta.url),'utf8'))});
const senderRegistry=senderRegistryStore.list;
const rescheduleReports=createRescheduleReports({
  path:fileURLToPath(new globalThis.URL(`../data/rescheduled-${config.guildId}.json`,import.meta.url)),
  guildId:config.guildId,botId:()=>client.user.id,
  resolveChannel:channelId=>resolveRescheduledChannel(client,config.guildId,channelId),
});
client.once(Events.ClientReady,()=>{
  const cleanup=()=>rescheduleReports.cleanup().catch(()=>console.warn('[rescheduled] CLEANUP_FAILED'));
  void cleanup();globalThis.setInterval(()=>void cleanup(),60_000).unref();
});
const reschedule=createRescheduleCoordinator({registry:senderRegistryStore,enqueueAndWait,acknowledgeResult,guildId:config.guildId});
const senderLists = createSenderLists({
  path:fileURLToPath(new globalThis.URL(`../data/senders-${config.guildId}.json`,import.meta.url)),
  guildId:config.guildId,registry:senderRegistry,botId:()=>client.user.id,
  resolveChannel:(category,channelId)=>resolveSenderChannel(client,config.guildId,category,channelId),
});
client.once(Events.ClientReady,()=>{
  const cleanup=()=>senderLists.cleanup().catch(()=>console.warn('[senders] CLEANUP_FAILED'));
  void cleanup();globalThis.setInterval(()=>void cleanup(),60_000).unref();
});
const enqueueReadyTask=async(task,options)=>{
  if(task.command==='reschedule') {
    await clientHealth.requireReady('reschedule_apply');
    return reschedule(task,options);
  }
  if(['sender_scan','find','report','pending_review','drivers_sync','reschedule'].includes(task.command))await clientHealth.requireReady(task.command);
  return enqueueAndWait(task,options);
};
const handleInteraction = createInteractionHandler({
  driverStore, deliveryBoard, deliveryReports, overview, senderLists, rescheduleReports, senderRegistry, senderRegistryStore, clientHealth,
  cfg: config, enqueueAndWait:enqueueReadyTask, acknowledgeResult, buildParcelEmbed, listResults, getResult,
  addTodo, listTodos, markDone, clearDone, renderList, rememberTodoList,
  mail: mailWatch ? { store: mailStore, poll: mailWatch.poll, refresh:mailWatch.refresh, matches:mailWatch.matches, channelId: mailChannelId } : null,
});
client.on(Events.InteractionCreate, interaction => {
  handleInteraction(withCleanup(interaction)).catch(error => console.error('Interaction failed:', safeErrorMessage(error, 'Discord operation failed')));
});

// Best-effort physical cleanup; recovery independently denies expired data.
let sweeping = false;
async function cleanupResults() {
  if (sweeping) return;
  sweeping = true;
  try { await sweepResults(); }
  catch (error) { console.error('Result cleanup failed:', safeErrorMessage(error, 'Queue cleanup failed')); }
  finally { sweeping = false; }
}
void cleanupResults();
globalThis.setInterval(cleanupResults, 60_000).unref();
client.login(config.discordToken);
