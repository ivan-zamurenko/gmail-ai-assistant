# Security setup

## One-computer queue binding

The extension still signs in to Firebase automatically; there is no user-facing
login. Firebase assigns this Chrome profile a stable anonymous UID, and the bot
addresses tasks only to that UID.

1. Build and reload the extension.
2. Open the extension's offscreen-document console.
3. Copy the value printed after `Firebase executor UID:`. It is an identifier,
   not an auth token, but do not publish it unnecessarily.
4. Add it as `firebase.executorUid` in the gitignored `bot/config/local.js`.
5. Deploy `firestore.rules` to the same Firebase project before restarting the
   bot. For example, with an authenticated Firebase CLI:

   ```sh
   firebase deploy --only firestore:rules
   ```

The bot intentionally refuses to start without `executorUid`. This is fail-closed:
an unbound bot must not create depot tasks that every anonymous client can read.

## Discord access

`/find` and `/reschedule` require the Discord Administrator permission and are
also checked against the configured guild at runtime. Re-run `npm run register`
inside `bot/` after changing command permissions.

`/find` intentionally returns the full operational parcel card, including
recipient contact details and address. Its reply must remain ephemeral and
administrator-only. Do not copy these cards into public channels, logs, issues,
screenshots, or source control.

## Local secret files

Restrict the local files after creating them:

```sh
chmod 600 src/config/local.js bot/config/local.js bot/config/serviceAccount.json
```

Never record their values in the security worklog, console output, screenshots,
issues, or commits.

## OAuth scope note

The legacy profile-account Gmail UI uses `gmail.readonly`. The separate work-mail
authentication added2026-11-05 uses `gmail.modify` for the previously approved label
action; its token is accepted only after an exact configured-account profile check.
The S09-28 case queue performs reads only and does not add scopes or mutate Gmail. The existing Drive workflow still needs the broad
`drive` scope because it discovers and moves pre-existing files. Migrate it to
`drive.file` only together with Google Picker; changing the scope alone would
break access to the current shared folder.

## Local reschedule recovery

The `storage` permission is used for a device-local recovery queue containing
only exact consignment numbers and internal ConsIds from live Drive-label runs.
It contains no recipient name, address, phone, email, depot session URL, OAuth
token, or service credential. Confirmed changes and intentional skips are
removed; failed or indeterminate entries remain available only on the processing
day that created the batch. A later-day read deletes the stale queue so yesterday's
errors cannot be moved to a newly calculated "tomorrow". Targets are not synced
or sent to Discord/Firestore; `/reschedule retry` sends only the retry instruction
through the existing assigned, expiring task contract. Because Chrome offscreen
documents expose no storage API, the scanner reaches this single local record
through a narrow internal runtime bridge handled by the background worker.

## Remote Drive-label scan

`/reschedule barcodes` sends only the command mode and dry-run flag through
Firestore. The offscreen extension document reads the gitignored local Drive
folder setting, receives the cached Google OAuth token through an internal
runtime-only background bridge, downloads and decodes the photos locally, and
asks the worker only for exact depot lookup/reschedule operations. Photos, OAuth
tokens, Drive identifiers, and filenames are never written to Firestore or
Discord. The bounded result may contain up to
25 consignment numbers and is delivered to the administrator's private DM; the
temporary task document is retained for at most 24 hours from completion for recovery,
and deleted after confirmed delivery. Expired data is denied immediately; physical
cleanup runs at startup/every minute while the bot is running.

While a barcode task is claimed, the executor may update only a strict progress
allowlist: stage, bounded current/total counters, bounded elapsed milliseconds,
and a server timestamp. Firestore rules reject every other claimed-to-claimed
mutation. The bot renders those fields into one throttled ephemeral progress
message; no filename, Drive ID, consignment, ConsId, token, or customer field is
part of this channel.

Barcode pixels are decoded locally with the self-hosted
`assets/zxing_reader.wasm`; the extension never fetches decoder code from a CDN.
The extension-page CSP permits WebAssembly compilation but keeps scripts limited
to `'self'`. Only Code128 and PDF417 are enabled. A result must still pass the
existing exact DPD parser; otherwise the proven JavaScript reader runs as a
fallback before the photo can be classified or filed.

Large barcode tasks may run for up to two hours. Deploy the matching
`firestore.rules` update before using the command so the claimed executor may
write its bounded `execMs` result after a long scan.

## Discord Web copy helper
S09-18 (owner update 2026-11-03, extension6.3.0.86): static content script automatically loads only on https://discord.com/channels/*, top frame, isolated world. This grants ongoing content-script access to matching Discord pages; activeTab removed, clipboardWrite retained, no clipboardRead. Recognized report/attachment copy still requires a button click; no Discord tokens, messages, session data or content are sent, persisted or logged. Browser site-access policy can block automatic loading. If login navigates into channels without document reload, refresh once. HTML export was removed at owner request.

Operator /find navigation holds at most16 result snapshots in bot memory for up to14min from original interaction creation. Owner/guild/channel and Administrator checks protect edits; clicks do not refresh expiry. Restarts discard snapshots. This UI cache is separate from24h undelivered result retention and does not replay depot actions.

### Owner exception — 2026-11-04 reschedule console
Explicit owner request allows the validated public consignment number (con_id) alongside local reschedule outcome/emoji. Internal ConsId, customer fields, Notes, auth/session data and raw responses remain prohibited. This exception does not authorize copying real numbers into repository evidence or external logs.

## Private report formats — 2026-11-29

/report and recovered ready reports show a private format picker. Up to16 memory-only
snapshots bind owner/guild/channel and Administrator access, expire14min after opening,
and disappear on restart. Format clicks never replay depot operations. Map/POD preparation
is shared within a snapshot; failed file sends do not invalidate the original picker.
PDF generation uses only existing report fields and existing map/POD inputs; no external
PDF service or customer files on disk. Recipient name/mobile are included only when present.
Phone links allow only normalized7–15 digit numbers; navigation URLs are constructed locally.
PDF attachments, like existing images, may be manually saved/forwarded and outlive bot cleanup.

### Report map connector (2026-11-30)
Owner restored a straight connector. Routes API requests and route geometry handling
were removed. Existing Google Geocoding and Maps Static requests remain unchanged;
no new provider or data transfer. Private report snapshot behavior remains unchanged.

### S09-20 driver assignments
Authenticated GET remains in MAIN world of a validated .interlink.local tab, same
origin, fixed read-only Drivers Routes endpoint, no redirects,10s/2MB limit. Session
and UID never leave depot tab; raw HTML and unrelated customer columns are not returned.
Only version/depot/date/route/driver codes cross the existing assigned-executor queue.
Private admin-only sync/list/conflict confirmation; retained result reimports locally,
never automatically repeats depot work. Guild-scoped SQLite in ignored bot/data;
0700 directory/0600 DB and one rolling pre-change backup. No external driver service.
No driver phone. Report lookup uses exact scan depot/date/route; no current-day fallback.

2026-12-01 owner follow-up: content-script bootstrap matches `https://discord.com/*` so SPA login/home navigation can reach channels without missing injection. Message scanning runs only under `/channels/`; isolated world, click-only clipboard writes, strict attachment host/path, credential-free fetch and bounded JPEG decode remain. No Discord API, token reading or persistence added. Cleanup is5min for newly sent bot messages, best-effort while process runs.

S09-23 task board: minimal parcel/event IDs, route/driver codes and task states may be posted to
one exact named text channel approved by the owner, including an everyone-visible channel. Source recipient/contact/address/image fields are not copied into persistent cards or DB.
Optional Eircode override stays local and is sent only through the existing private report workflow.
Runtime checks guild, owner, current Administrator and exact bound message; reactions fetch current
membership and cannot mark a depot delivery. GuildMessageReactions intent and Message/Channel/Reaction
partials support existing cards after restart; no MessageContent/member-list privileged intent added.
SQLite/task history is0600 in0700 bot data directory; terminal records retained locally for audit.
No external messages or permission changes arise from startup/restart; card creation requires operator click.

2026-12-01 owner explicitly approved everyone visibility of delivery-tasks-‼️. Removed only the visibility prerequisite; no Discord permission overwrites changed. Exact channel/guild, bot permissions, task owner/current Administrator/message checks remain. Full reports remain private; persistent cards still contain only the approved minimal fields.

S09-24: manual reason is an additional explicitly owner-approved persisted/channel field (1–240 characters).
The modal labels it as visible in the task channel. Whitespace is normalized, controls rejected, Markdown escaped
on cards and mentions disabled. Source customer fields/Notes are not projected. Modal submit rechecks current
Administrator plus owner/guild/channel, known parcel, issued form and fixed14min session expiry; submissions are
single-use. Exact private task lookup never falls back to another physical parcel or acknowledges a failed display.

## Task reports in deliveries
The board sends only a private jump link. The deliveries channel receives a neutral persistent button with no parcel/customer fields; only the task owner with current Administrator permission may open the exact report or physical-parcel lookup, always ephemeral. References survive bot restart and are removed best-effort on task close. Missing/ambiguous channels or insufficient bot permissions stop the handoff; permissions are never altered automatically. An uncertain publication requires manual inspection rather than automatic resend.

## Depot overview
Owner-approved depot-overview-🔖 contains counts and result timestamps only, no parcel/driver/customer details.
Controls require configured guild, Administrator and exact saved bot-authored message. Button replies remain
private; persistent overview bypasses temporary response cleanup. A 0600 atomic JSON file in 0700 bot/data
stores channel/message/publication intent and minimal freshness; corrupt state stops publication.
No automatic depot command or permission changes. Optional overviewChannelId selects the first channel;
after binding, use its stored ID. A pending publication without a matching recent bot marker requires manual
inspection, not deletion of state and blind retry. Gitignored runtime files are never committed.

2026-12-04 owner revision: task report now opens directly as an ephemeral PDF in the task channel, without a
public report or mandatory deliveries entry. Existing neutral links remain owner/admin-bound and usable.
Eircode correction uses an issued single-use modal nonce bound to the existing owner/guild/channel/expiry,
changes only a session clone, and clears cached media. No task/depot address mutation or broader data scope.


## S09-28 email cases
Versioned MAIL_CHECK carries10 bounded messages/page, explicit fixed time window and
opaque continuation, through the existing assigned queue. Page and checkpoint persist
transactionally before ACK. Auth token/session never leave extension. The authenticated
work mailbox address accompanies the page only to bind storage and construct the private
Gmail link; account changes stop ingestion. No data are used by AI in this workflow.
SQLite mail-<guild>.sqlite is local0600 under0700 bot/data; raw bodies are limited3500chars,
no attachments fetched. Legacy JSON remains untouched as migration source. Open cases
persist until operator resolution; currently closed cases also remain local (no automated
retention purge yet). Seen IDs prevent read/restart duplicates. A channel panel contains
counts only; all sender/subject/body/parcel details remain ephemeral admin-only, owner
and channel-bound with14min sessions and disabled mentions. Old mail buttons direct to
/mail. Local close does not add labels, mark read, send, archive or delete Gmail messages.
Publication intent prevents blind duplicate panel creation after uncertain Discord send.


S09-31 sender channel cards now contain aggregate counts only. Category lists are ephemeral
and reuse the approved minimal parcel/date/route/bay fields. Up to16 private5min sessions
store binding metadata only, require owner/current Administrator/guild/channel/message and
current source revision/expiry. No filter click enqueues a depot request. Detail selection
uses the original physical parcel identity through existing private Find. Refresh remains
explicit; existing12h source cleanup and24h aggregate expiry warning are preserved.


### Rescheduled channel reports — 2026-12-11
Owner-approved rescheduled-📅 channel receives only allowlisted aggregate counts,
dry-run/live mode and timing. Exact saved result rows remain ephemeral and require
matching initiating owner, guild, channel, message and Administrator permission.
Local report files use0700 directory/0600 atomic writes and expire12h after completion;
cleanup strips private facts even when channel deletion fails. Report recovery has no
queue/depot port. No recipient/contact/address fields are added to the report store.


## S09-35 private email review and confirmed sending
Owner-approved persistent cards expose full source text and recipient only in exact
emails/emails-ai-reply channels with explicit owner/bot-only overwrites. Other
administrator roles cause publication to stop because they bypass channel privacy.
Actions require current guild owner, guild/channel/message binding and draft revision;
Edit/Confirm use expiring single-use nonces. No ACL changes are made automatically.
New version1 mail_read/mail_send requests use the same assigned expiring queue and
immutable args; existing deny-by-default Firestore rules cover the additive commands.
mail_read returns up to65536characters, read-only body hydration for inline MIME only.
parse5 produces inert text; scripts/styles/templates/hidden elements are not executed.
No external HTML resources or file attachments are fetched. Raw unsupported/oversized
sources remain explicit manual-review cases, never silently truncated for sending.
mail_send uses existing gmail.modify, fresh account/source/recipient/thread checks and
only the exact human-approved body. A persistent account/source ledger before POST
prevents retries after uncertainty or worker restart. It binds the approved request,
so a different attempt cannot claim an earlier message as its own sent text.
Local reply records are0600 under0700; full bodies never enter logs, fixtures or Git.
Unsent reviewed cases persist when Inbox membership changes; ordinary cards disappear
after a healthy completed scan. Sent/uncertain records remain for operator audit.
No customer email is sent as part of automated tests or rollout verification.

### Workday overview · 2026-12-21

The existing overview displays aggregate task, unread/follow-up and Pending counts,
configured sender display names with status counts, check times and client readiness.
No message text, recipient, parcel number or driver details are included. Actions
require a guild administrator and the saved bot panel. Private summary exports and
task actions also check the operator, channel, private message and current parent
binding. Private controls expire in five minutes. Start day uses existing read
commands only. Dashboard permissions, Gmail scopes and live operations are unchanged.
