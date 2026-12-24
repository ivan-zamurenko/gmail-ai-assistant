# Security worklog

This file records security-related work on DPD Assistance. Never write secrets,
session identifiers, customer names, addresses, tracking data, or label contents
into this log.

## 2026-10-26 — S09-02

- Extracted the actual Discord handler behind explicit adapters for offline
  admission tests; startup/login/config remain in index.js.
- Unknown commands/subcommands and malformed option getter/type failures now
  receive a fixed safe ephemeral error before queue/todo side effects.
- Preserved configured guild, depot Administrator checks, interaction user
  identity for todo, and explicit dry_run:false as the sole live confirmation.
- Synthetic tests only; no permission/schema registration, live bot startup,
  Firebase calls, customer data or secret values used.

## 2026-10-26 — S09-01

- Protected both queue vocabularies with equality/drift tests; preserved schema 2.
- Extracted the existing pending-record builder to test requester/executor and
  trusted envelope isolation without Firebase startup or credential reads.
- Added zero-Chrome/ports-access assertions for invalid tasks; regression found
  explicit null dryRun accepted by barcode executor. It now rejects null before
  config/Drive/depot access; omitted dryRun still defaults to preview.
- Synthetic local checks only; no live calls, rule deployment or customer data.

## 2026-10-23

- S01-02: depot code is injected only into tabs that match the depot rule
  (`src/depot/depotTarget.js`), re-checked by the queue executor and, inside
  the page, by `depotMain`/`depotLookup`. Every depot fetch and form action is
  restricted to the page origin, so session and hidden fields cannot be posted to
  another origin. Synthetic tests only; real Chrome/depot not exercised.
- Moved POD authorization and image retrieval out of the depot page MAIN world
  into the extension (`src/depot/podImage.js`). The DPD API user/password and
  access token were previously passed as injected args, where page scripts could
  read or intercept them. The injected lookup now returns only the numeric event
  id of the latest delivered scan; the event id stays in the extension and is
  not included in the queue result. Regression: `test/depot/lookup.test.js`,
  `test/depot/podImage.test.js`, `test/queue/executor.test.js` (owner-approved).
- Residual: podAuth is still bundled into the built extension from the
  gitignored local config, like the other local settings; dist must stay private.

## 2026-09-03

- Added bounded POD image retrieval inside the authenticated depot tab. Only the
  approved image body is transferred through the assigned queue for the private
  Discord reply; depot tokens, cookies, event identifiers, and image URLs stay
  inside the depot tab and are never logged.

## 2026-08-28

- 14:46 IST — Started the remediation pass requested after the repository audit.
- 14:46 IST — Reviewed the existing uncommitted changes before editing overlapping
  files. Confirmed they contain in-progress `/find` timing, map rendering,
  multi-parcel display, offscreen keepalive, and depot-tab warm-up work; these
  changes must be preserved.
- 14:46 IST — Agreed remediation scope: sanitize depot errors, make `/find`
  private, minimize parcel data crossing Firestore/Discord, add strict command
  validation, make queue execution expiring/claim-based/serial, add Discord
  guild and administrator gates, and validate the active depot tab.
- 14:46 IST — No credential values or customer data were printed or copied into
  this journal.
- 14:46 IST — Added centralized outbound error sanitization. URLs and depot
  `session`/`UID` query values are redacted before errors can reach Firestore or
  Discord, and injected depot helpers no longer include request URLs or response
  text in errors/logs.
- 14:46 IST — Added a strict active-tab check before popup depot injections. The
  tab must use HTTP and a hostname ending in `.interlink.local`; removed the
  unnecessary `activeTab` permission because the explicit depot host permission
  already covers the intended pages.
- 14:46 IST — Restricted `/find` and `/reschedule` to Discord administrators in
  both command metadata and runtime handling, and added a configured-guild gate.
- 14:46 IST — Made depot command and `/find` replies ephemeral, sanitized bot
  errors, stopped logging full consignment numbers, validated `/find` as a 9- or
  14-digit number, and rejected normalized-but-impossible calendar dates.
- 14:46 IST — Versioned the queue contract and added explicit `claimed` and
  `cancelled` states. Added a required executor UID to the bot configuration so
  tasks can be bound to this one Chrome profile without a separate user login.
- 14:46 IST — Changed bot queue records to include `schemaVersion`, executor UID,
  and a short claim deadline. Pending tasks are transactionally cancelled when
  they time out; claimed tasks are reported as indeterminate instead of inviting
  an unsafe retry. Terminal task documents are deleted after the bot reads them.
- 14:46 IST — Replaced the mutable Discord tag/channel metadata in queue tasks
  with the stable requesting Discord user ID and extended the execution timeout
  while keeping a short pre-execution expiry.
- 14:46 IST — Reworked the extension listener to query only tasks assigned to its
  stable Firebase UID, atomically claim an unexpired pending task, execute one
  task at a time, and write a result only while the document is still claimed.
  A failed result write now leaves a fail-safe claimed task instead of silently
  replaying a non-idempotent depot operation.
- 14:46 IST — Added a one-line offscreen console message exposing only the
  non-secret executor UID needed for initial device binding; no auth token is
  logged.
- 14:46 IST — Added strict queue validation for schema version, command, mode,
  `dryRun` type, and consignment format. Unknown commands can no longer reach the
  CAD executor merely by supplying `mode: all`.
- 14:46 IST — Minimized `/find` data before it crosses Firestore: removed customer
  name/company, street lines, signature, arbitrary notes, scan depot, and unused
  detail fields. Discord now receives only the consignment, operational scan
  fields, area/Eircode, coordinates, timing, and extracted bay/onward-barcode
  markers. The visible search reference is shortened to its last four digits.
- 14:46 IST — Added deny-by-default Firestore rules. Browser reads are scoped to
  its assigned executor UID; browser creation/deletion is denied; task updates
  are limited to the expected pending/claimed/terminal state transitions and
  immutable task fields. Bot-only todos are denied to browser clients.
- 14:46 IST — Added Firebase rules configuration and a security setup guide for
  one-computer device binding, rules deployment, Discord command re-registration,
  and local secret-file permissions. Rules were added to the repository but were
  not deployed to the external Firebase project during this local change.
- 14:46 IST — Removed currently unused Chrome `storage` permission and Gemini API
  host access. Reduced Gmail OAuth from `gmail.modify` to `gmail.readonly`, which
  matches the currently wired label/message listing behavior. Kept the broad
  Drive scope temporarily because narrowing it without Google Picker would break
  the existing-folder workflow; documented that trade-off.
- 14:46 IST — Added explicit live-operation confirmation. Discord requires both
  `dry_run:false` and `confirm_live:true`; the popup shows a blocking confirmation
  before CAD changes or the combined Drive move/reschedule flow.
- 14:46 IST — Restricted the three existing local secret/config files from mode
  `0644` to `0600`; no file contents were read or logged during that action.
- 14:46 IST — Added repeatable Node security tests for outbound error redaction,
  strict rejection of invalid queue tasks, Discord command schema generation, and
  rendering of the minimized parcel payload. Added `npm test` as the test entry
  point.
- 14:46 IST — Changed bot listener-error handling to wait for the timeout
  transaction instead of rejecting early while a task may already be executing.
  Added Firestore result type/size bounds for summary, details, execution time,
  and parcel shape.
- 14:46 IST — Verified the already-pushed example label's public raw endpoint by
  HTTP status only; it returned `200`. The image body was discarded and no label
  data was displayed or copied. No remote repository state was changed.
- 14:46 IST — Expanded the lint target to cover bot source/config, security tests,
  and the build script instead of checking only extension source files.
- 14:46 IST — The expanded lint found two intentional ANSI escape-code regexes in
  the existing Discord renderer. Documented a bot-scoped `no-control-regex`
  exception; no renderer behavior was changed. The same run's security tests and
  production build remained successful.
- 14:46 IST — Final verification completed: expanded ESLint passed, all four Node
  security tests passed, every extension/bot/config/test JavaScript file passed
  `node --check`, the production extension build succeeded, and `git diff
  --check` found no whitespace errors.
- 14:46 IST — Confirmed that pre-existing user work in geo rendering, `/find`
  timing, multi-parcel display, depot-tab warm-up, and offscreen keepalive remains
  present. Unrelated untracked EVE guide files were not modified.
- 14:46 IST — Remaining manual/external steps were intentionally not performed:
  make the GitHub repository private, purge real label images from Git history,
  deploy Firestore rules, copy the runtime executor UID into private bot config,
  and re-register Discord commands.
- Prepared the reviewed remediation as a dedicated Git snapshot on the local
  `codex` branch. The unrelated untracked EVE guide files remain excluded, and
  ignored local credentials/configuration remain outside version control.
- Added structured CAD location fields for the Discord scan history: only the
  operational Bay and Sequence values cross Firestore. The raw depot tooltip,
  Service value, and other arbitrary notes remain local to the extension.
- Configured the private, gitignored bot settings with the extension executor
  UID and confirmed the bot reached its online state. The UID value was not
  written to this journal, staged, committed, or pushed.
- During a structural inspection of the private bot config, an existing Google
  Maps API key was inadvertently included in local tool output. It was not
  committed or pushed, but it must be treated as exposed in this session and
  rotated in Google Cloud; the replacement must remain only in private config.
- Diagnosed the reported bot/extension timeout with a PII-free queue health
  probe. The extension claimed the task and returned the expected controlled
  unknown-command result, confirming that executor UID, Firestore, offscreen,
  and service-worker messaging were connected.
- Found three simultaneous local Discord bot processes using the same bot
  identity. Two confirmed older duplicate processes were stopped with SIGTERM;
  the newest configured process was preserved and rechecked as the sole running
  bot instance. This removed the interaction acknowledgment race.
- Restored the full administrator-only `/find` parcel card at the owner's
  explicit request: recipient, company, mobile/telephone, email when available,
  full delivery address, Eircode, delivery depot, arranged date, and signature.
  Responses remain ephemeral; arbitrary scan notes and session data remain
  excluded. Documented that these cards must not be copied to public locations.
- Replaced the compact CAD marker with an aligned scan-history column formatted
  as `Bay: <number>, Seq: <sequence>` immediately to the right of scan time.
- Reorganized tests by module and replaced the barcode regression fixture with
  an explicitly synthetic consignment/parcel example; no real tracking data was
  added to the test suite.
- Locally decoded one owner-provided label photo from the gitignored
  `labels_example/` directory using the same browser ZXing path as the extension.
  No raw barcode payload or customer field was printed, logged, committed, or
  sent to an external decoder. The safe structural report confirmed PDF417, a
  31-field record, matching nine-digit consignment positions, and parcel 1.
- Replaced the unverified PDF417 test data and historical source-code examples
  with anonymized values that preserve the confirmed field lengths and routing
  layout. The private source photo remains ignored and outside version control.
- Ran a read-only local barcode audit across 69 owner-provided label images in
  `labels_example/`. The 68 newly supplied private photos are gitignored; the
  pre-existing tracked `label_example.png` was not modified and remains known
  privacy debt. The audit used numeric in-memory file IDs and reported aggregate
  format/parser statistics only; filenames, barcode payloads, tracking numbers,
  and customer PII were not logged or newly committed. Temporary audit code,
  browser profile, and localhost server were removed after completion.
- Replaced the ZXing adapter's state-clearing `decode()` call with
  `decodeWithState()` so the configured PDF417/Code128/DataMatrix allowlist is
  preserved across image windows. Added a PII-free regression test using a fake
  reader; no private label data was added to the automated test suite.
- Repeated the same read-only 69-image audit after the reader-state fix. All 69
  images produced a parseable consignment with no processing error or contested
  result; only PDF417 and Code128 were returned, while DataMatrix remained
  unobserved. One aggregate parcel-zero result was flagged for separate review.
  No filenames, payloads, tracking numbers, or customer fields were logged, and
  the temporary localhost audit environment was removed again.
- Repeated the local audit with original filenames visible only in the owner's
  private local report, as explicitly requested, to locate the parcel-zero
  result. The diagnosis confirmed a two-digit parcel whose Code128 suffix was
  zero and whose PDF417 routing carried the complete parcel number. Fixed the
  PII-free selection rule and regression test without committing the filename,
  barcode payload, consignment, or customer data.
- Removed DataMatrix from the production ZXing allowlist after two local audits
  of the 69-image private set returned only PDF417 and Code128. Added a PII-free
  supported-format contract test and corrected documentation that had inferred
  DataMatrix from a label's appearance without decoded evidence.
- Audited PDF417 candidates without recognized routing using original filenames
  only in the owner's temporary local report. Two parseable candidates came
  from one image and its matching Code128 independently confirmed parcel one;
  five earlier aggregate candidates were parser-rejected rather than fallbacks.
  Updated selection so an assumed PDF417 parcel one cannot overwrite an exact
  Code128 parcel, without committing any filename, barcode, or customer data.
- Added a fail-closed boundary between diagnostic barcode ranking and Drive
  filing. A photo containing more than one parsed consignment is now reported
  as contested but cannot send either candidate to depot verification or rename
  the file under a guessed parcel number; it follows the existing unknown path.
  Added a regression test using two fully synthetic Code128 payloads.
- Removed the implicit parcel-one assumption from PDF417 records without
  recognized routing. The parser now preserves the consignment diagnostically
  with an unknown parcel, while the filing boundary requires an exact positive
  parcel from PDF417 routing or matching Code128 before depot verification.
  Added a synthetic regression test; no label content or identifier was stored.
- Re-ran all 69 private label images through the production barcode ranking and
  new exact-parcel boundary. All 69 were parsed and safely accepted, with zero
  rejected results. Original filenames remained available only in the temporary
  local report; the audit environment was removed and no label data was committed.
- Found that Drive label dry-run skipped photo moves but could still create
  missing YYYY/MM folders. Extracted folder planning behind explicit adapter
  callbacks and made missing folders virtual during dry-run, so no create/write
  callback can run. Added a synthetic regression test with no token or Drive data.
- Extracted the label batch orchestration from the Drive/ZXing adapter and added
  a full dry-run regression through barcode selection, verification, naming and
  reporting. The injected move port remained uncalled while the planned result
  stayed complete; all fixtures and provider ports were synthetic.
- Added a live-path regression for a structurally valid barcode rejected by the
  depot verifier. The batch now has evidence that it files such a photo under
  the next unknown name and does not expose or use the rejected consignment in
  its result. All identifiers and provider ports in the test are synthetic.
- Added the complementary verified live-path regression. Matching synthetic
  Code128/PDF417 candidates for a two-digit parcel now prove that the batch calls
  its move port exactly once with the verified consignment and exact parcel
  filename, while using no real Drive, depot session, or customer data.
- Added the final label-batch failure-boundary regression. A normal per-photo
  failure is contained and the next photo continues, while a synthetic fatal
  depot failure is rethrown before the second photo loads. This prevents a depot
  outage from silently filing the remaining batch as unknown.
- Added the owner-provided Drive folder link only to the gitignored local
  configuration and rebuilt the extension locally. The folder identifier was
  not copied into tracked source, documentation, tests, logs, or the Git index;
  the stale popup error now points to local configuration instead of Settings.
- Replaced the label reschedule dependency on Pending List with exact targets
  already resolved by the authenticated depot lookup. The lookup now retains
  internal ConsId locally, label mode validates and deduplicates targets, and
  its dry-run no longer reads Pending List. Added a fully synthetic no-DOM test;
  no real consignment, ConsId, session value, or customer data was committed.
- Added a synthetic integration regression proving CAD and label targets share
  the same PENDING classification and reschedule path while only CAD reads
  Pending List. All depot documents, request values, and identifiers are fake;
  no live depot action, session, tracking number, or customer data was used.
- Added a fail-safe synthetic regression for GOODS HELD without qualifying
  notes. It proves the target is skipped before the reschedule form is opened;
  no live request, real identifier, session value, or customer data was used.
- Added the complementary synthetic GOODS HELD regression: a qualifying note
  dated to the test's local current day reaches the shared reschedule path
  exactly once. No live depot request, real note, identifier, or PII was used.
- Added a synthetic-clock regression proving a Friday reschedule submits the
  following Monday in the outbound arranged-date field. The request is fully
  intercepted locally; no live depot, session value, identifier, or PII is used.
- Added a synthetic-clock regression proving the outbound arranged date skips
  an Irish bank holiday. The Save request is intercepted locally and contains
  no live depot value, real identifier, session data, or customer information.
- Added a synthetic HTTP-failure regression proving a rejected reschedule Save
  is counted as an error and never as changed. The write is intercepted locally;
  no live depot endpoint, identifier, session value, or customer data is used.

## 2026-09-01

- Added a fail-closed regression for an HTTP 200 reschedule response that does
  not confirm the saved date. It is reported as an error rather than changed;
  all responses and identifiers are synthetic and no live depot or PII is used.
- Added exact-target validation coverage proving malformed label targets are
  rejected before depot access. Added batch-isolation coverage proving one
  failed parcel does not prevent the next exact target from completing. All
  requests and identifiers are synthetic; no live depot, session, or PII is used.
- Added legacy eight-digit lookup normalization inside the depot search method.
  Bare eight-digit input is rejected; an explicit nine-digit leading-zero marker
  is removed only before Quick Search, while ambiguity remains fail-closed. The
  owner-provided reference-card photo and printed number were not copied into
  source, tests, documentation, logs, or Git; the regression is fully synthetic.
- Extended the Drive label parser with the owner-confirmed legacy Code128 card
  structure: eight digits plus an explicit physical parcel. The parser adds the
  zero lookup marker, and synthetic regressions cover parsing, batch verification,
  filename planning, and acceptance by the exact reschedule boundary. The photo
  and its printed value remain outside source control and test fixtures.
- Connected the existing administrator-only `/reschedule parcel` queue mode to
  exact depot lookup and the shared reschedule executor. Added bot and extension
  validation for consignment, future date, dry-run, exact `ConsId`, working-day
  constraints, and confirmed Save results. Synthetic tests cover command schema,
  validation, queue orchestration, and outbound date conversion; no live depot,
  session value, customer data, or real identifier was used.
- Removed the physical parcel number as a prerequisite for Drive-label
  rescheduling. An unambiguous consignment now reaches exact authenticated depot
  verification even when `/1`, `/2`, or routing parcel metadata is unavailable;
  any parcel number that is decoded remains in the photo filename only. Contested
  consignment numbers still fail closed. Synthetic parser and batch regressions
  were used without Drive, depot, customer data, or real identifiers.
- Added a device-local recovery queue for live Drive-label reschedules and the
  narrowly scoped Chrome `storage` permission it requires. Exact targets are
  persisted before the depot mutation, merged across batches, and removed only
  after a confirmed change or intentional skip; failed and indeterminate targets
  remain available through an operator-confirmed retry that does not access
  Drive or decode photos again. The queue stores only consignment numbers and
  internal ConsIds, never recipient PII, depot sessions, OAuth tokens, or secrets,
  and it is not synchronized to Discord or Firestore. Tests use an in-memory fake
  storage adapter and synthetic identifiers only.
- Corrected recovery lifetime after the owner clarified the operational rule:
  retry is limited to the processing day that created the batch. The stored
  record now carries a local `runDay`; a later-day read deletes it before any
  depot action, preventing yesterday's errors from being moved to a newly
  calculated date. Added administrator-only `/reschedule retry` over queue schema
  v2; it sends no target list through Firestore and the extension reads only its
  same-day local exact targets. Synthetic tests prove expiry and that retry calls
  `depotMain` without Drive or barcode access; no real identifiers or PII were used.
- Connected the existing administrator-only `/reschedule barcodes` command to
  the production Drive-label workflow in the extension's offscreen DOM context.
  Popup and Discord now share the same barcode parser, exact-target collector,
  Drive filing adapter, recovery queue, and depot reschedule function; the
  background exposes only narrow lookup, reschedule, and non-interactive OAuth
  bridges required because offscreen documents expose only `chrome.runtime`.
  Drive photos, OAuth tokens, folder IDs, and filenames remain local. Firestore carries
  only the command plus a bounded result, which the bot delivers by private DM
  and then deletes. Extended the claimed-task execution allowance to two hours
  for large batches; write fields and sizes remain deny-by-default and bounded.
  All automated coverage uses fake ports and synthetic identifiers without live
  Drive, depot, Firebase, Discord, credentials, or customer data.
- Installed Firebase CLI in the owner's user-local tool directory, authenticated
  it interactively, and deployed only `firestore.rules` to the explicitly
  verified `dpd-assistant` project. Added a tracked `.firebaserc` default-project
  binding to prevent accidental deployment to another Firebase project and
  ignored local Firebase debug logs. Authentication tokens, account details,
  debug output, and other credentials were not added to the repository.

## 2026-09-02

- Removed the redundant Discord `confirm_live` option by explicit owner
  decision. Reschedule commands remain fail-safe by default because an omitted
  `dry_run` is interpreted as `true`; choosing `dry_run:false` is now the single
  explicit confirmation for a live depot mutation. Updated the production
  command schema, handler, regression contract, and operator documentation.
- Diagnosed the first real remote Drive-label run from PII-free Firestore status
  and owner-observed extension errors. The scan completed barcode processing but
  failed when the offscreen context directly accessed unavailable
  `chrome.storage.local`. Added a narrow internal runtime bridge limited to the
  existing recovery key; exact targets remain device-local and are not sent to
  the bot, Discord, or Firestore. Added a synthetic adapter regression without
  real Drive, depot, credentials, filenames, or consignment identifiers.
- Optimized label identity verification after a production-path review showed
  that it fetched and discarded full recipient fields and Scanning History for
  every unique decoded label. The opt-in lookup now accepts only an exact
  consignment plus numeric ConsId and returns no customer fields; substring,
  missing, and ambiguous results remain fail-closed. Full `/find` lookup is
  unchanged, while `depotMain` still re-reads authoritative status and GOODS
  HELD notes immediately before every live mutation. Synthetic tests cover both
  Quick Search response variants, substring rejection, label-only wiring, and
  preservation of the full Scanning History path without real parcel data.
- Added PII-free progress diagnostics for remote Drive-label execution after the
  first lookup optimization did not materially reduce the owner's observed run
  time. The offscreen console now reports only stage, current/total counters,
  and elapsed milliseconds across depot probe, Drive authorization, label scan,
  and reschedule hand-off. It never logs filenames, file IDs, consignments,
  ConsIds, OAuth tokens, or customer data. A synthetic regression protects the
  stage sequence and the data-minimization boundary.
- Confirmed from the owner's PII-free timing trace that label decoding, not Drive
  listing, dominated the batch and that ZXing emitted a full warning stack for
  ordinary failed angle/window attempts. Suppressed only ZXing's exact expected
  `MultiFormatReader` warning during its synchronous decode call; unrelated
  warnings, barcode selection, retry windows, and fail-closed handling remain
  unchanged. Added a focused regression for that boundary.
- Replaced the primary 30-pass JavaScript label decode with a local
  `zxing-cpp` WebAssembly reader restricted to Code128 and PDF417, while keeping
  the proven JavaScript reader as a fail-safe fallback. The WASM binary is copied
  into the extension and loaded from its own origin; no photo, payload, or
  identifier is sent to a CDN. A read-only aggregate audit of all 69 private
  examples completed in 9.57 seconds, matched all 65/65 pre-named consignments,
  and emitted no identifiers. Added synthetic fast-path and fallback regressions.
- Added a throttled Discord progress bar for remote Drive-label runs. The
  extension coalesces Firestore writes and exposes only an allowlisted stage,
  bounded current/total counters, bounded elapsed milliseconds, and server
  timestamp; rules reject all other claimed-task progress mutations. The bot
  edits one ephemeral message and retains the private DM final report. Added
  synthetic tests for coalescing, bounds, rendering, throttling, and PII absence.
- Verified the progress release with ESLint, 63 automated tests, a production
  extension build, and `git diff --check`; deployed only the compiled Firestore
  rules to the bound `dpd-assistant` project and restarted bot version 0.1.10.
  The root dependency audit is clean. The bot audit still reports the known
  moderate transitive `uuid` advisory through Firebase Admin; npm offers only a
  breaking Firebase Admin major upgrade, so it was documented rather than
  force-applied without a separate migration and regression pass.

## 2026-10-23 — execution kit integration

- Installed owner-requested workflow documentation and offline validators after
  checking archive checksums. Preserved existing runtime edits, private configs,
  credentials, and label photos. No live services, registration, deployment, or
  customer-data transfer was performed.
- Reconciled archive instructions with current access boundaries and the owner's
  dry_run:false decision. Historical probes/logs are explicitly separated from
  current regression evidence; no credentials or customer identifiers were added.
- Existing uncommitted worklog entries were preserved and excluded from the
  workflow installation commit. Local evidence is in .workflow/evidence/S00-01.json.

## 2026-10-26 — module boundary audit

- Read-only source review identified result/delivery coupling, optional POD/Maps
  failure propagation, and potential replay after an indeterminate injection
  error. No live reproduction, secret reads, customer data, or runtime changes.
- Diagnostic output paths recorded for S01-03; no actual secret leak claimed.

## 2026-10-26 — POD fallback

- Preserved successful parcel facts when optional POD retrieval returns an error;
  provider error/event ID are not added to the queue payload. Diagnostic warning
  is the constant POD_UNAVAILABLE only, without identifiers or provider text.
- Added generated local placeholder with no customer/reference data; real photos
  remain private attachments. No live sending, deployment or credentials read.

## 2026-10-28 — S01-03 safe diagnostics

- Replaced arbitrary diagnostic text with static operation labels, exact known
  reasons and allowlisted HTTP/status codes across extension and bot sinks.
- Removed parcel identifiers, raw tab diagnostics and depot response fragments
  from automatic logs. Preserved authorized operational cards and manual tools.
- Synthetic test-first evidence only; no credentials, real customer records,
  live services or external log provider used. See .workflow/evidence/S01-03.json.

## 2026-10-28 — S01-04 bounded API operations

- Removed whole-batch auth replay and live cross-tab replay after lost results.
  Forbidden does not invalidate OAuth cache; unauthenticated does.
- Safe typed diagnostics preserve uncertain outcomes; no raw response bodies,
  credentials or identifiers added to errors. Confirmed local recovery targets
  remain local under the existing same-day contract.
- Synthetic tests/review only; no live provider calls, new scopes or deployment.

## 2026-10-28 — S02-04 parser input boundary

- Bounded pure text extraction; numeric matches explicitly unverified and require
  separate lookup. No email contents, logging, storage or external calls added.
- Synthetic fixtures only; no runtime caller or Gmail access enabled.

## 2026-10-28 — S03-01 exact lookup responses

- Reject foreign identity, ambiguous fallback IDs, login and unknown DOM shapes
  before returning verified fields. Safe reasons omit provider body/session.
- Kept operational query correlation and existing minimized bot projection.
  Synthetic DOM fixtures only; no real sessions, customer data or live scraping.

## 2026-10-28 — S09-04 retained result recovery

- Owner approved24h undelivered retention and consignment-based recovery. No
  new datastore; existing minimized task result retained until send ACK/expiry.
- Recovery remains requester-only, configured guild/Admin/executor scoped and
  ephemeral. No raw parcel details or secrets added to logs. Browser rules
  unchanged; delivery metadata is Admin-only under changedOnly constraints.
- Startup/periodic cleanup cannot delete while bot is offline; expired results
  are denied on read. No TTL deployment, registration, startup or live sends.
- Five grouped synthetic regressions and independent review; real Firestore
  rules/network behavior remains untested in this session.

## 2026-11-01 — S09-06

- Bounded explicit find-result whitelist; internal diagnostics, arbitrary notes
  and provider identity fields excluded. Approved private recipient/contact,
  address and signature remain PII, not anonymous data.
- Disabled Discord mentions; neutralized customer-controlled formatting/control
  characters. No real customer data, credentials or network services used.
- Synthetic projection/render regressions; Admin/ephemeral gates unchanged.

## 2026-11-02 — POD diagnostic follow-up

Owner observed missing POD and generic warning during live find. Local diagnostic
now logs constant prefix plus allowlisted code only, superseding constant-only
warning contract. No credentials, token, provider Status text, parcel/event IDs
or raw exception logged. No new live requests or secret inspection performed.

## POD separate authorization — 2026-11-02

Owner-supplied private source confirmed separate provider Basic authorization. Added optional local podAuth.basicAuthorization; private config updated, no secret committed. No provider call performed. AccessToken still acquired per POD fetch; no persisted bearer token. Temporary extracted private text removed after use.

## POD image request alignment — 2026-11-02

Owner image-function PDF inspected privately. Image request now uses literal Bearer scheme matching depot; returned TokenType is not interpolated. Observed provider authorization rejection maps to fixed IMAGE_AUTH_REJECTED, no raw Details logged. No live requests or credentials changes; private extracted text removed.

## 2026-11-02 — S09-13 report

- Reused Administrator/ephemeral/requester/guild/executor/24h retained boundary.
- Selection buttons carry internal task ID/index only; depot IDs/notes stay local.
- Report projects approved recipient/address/phone, event GPS/time/signature;
  remains PII, not anonymous. No email, provider headers or raw errors in output.
- No new Maps provider transmission, persistence policy or Firestore rule change.
- Synthetic fixtures only; no live registration/start/parcel command by agents.

## Find high-level presentation — 2026-11-02

Find presentation retains Administrator/ephemeral and mention neutralization. Explicit Delivered/Carded filter prevents using other/unknown drop types for Maps output. No new fields/provider flows or retention changes. Source uncertainty preserved. Synthetic fixtures only; no live calls or private data used.

## 2026-11-03 — S09-07 Maps boundary

Bounded optional requests including response body, streamed byte caps, redirect
rejection and validated coordinates/schema. Diagnostics use fixed codes only;
synthetic key-leak regression covers output/logs. No new provider/cache/retention,
secrets reads or live requests. Invalid/missing inputs skip enrichment entirely.

## 2026-11-03 — S01-05 configuration

Validated known config types/required bot fields and Drive folder targets before
external use. Bot import/service-account errors no longer expose raw parser/SDK
messages. Synthetic bundle markers confirm separate Node-only credentials stay
out of extension entry points; this does not protect secrets incorrectly pasted
into browser local.js. Private configs not read/edited; no credentials rotated,
permissions/scopes changed, or external services invoked.

## 2026-11-03 — S09-03 Emulator enforcement

Actual loopback/demo-project rules checks found malformed/oversized expired
cancellation summary allowed; fixed with type and500-character limit. Full
local matrix passes, permissive control demonstrates denial sensitivity.
Pinned public emulator/dependency downloaded; no production credentials/config,
deploy, client data or live project used. Nested parcel map-only gap documented.

## 2026-11-03 — prepared Gmail MIME/case boundaries

S05-02/S05-03 use synthetic data only. No automatic mailbox reads, attachment
fetches, HTML execution or downstream effects. Case lookup requires explicit
trusted author linkage; only exact minimal scan facts/source IDs projected.
Untrusted text cannot supply authorization. No credentials/PII logged or exported.

## 2026-11-03 — S07-02 availability guards

Gmail read checks declared scope/identity before auth; unused modify helper now
refuses before IO until workflow approval. Summary never exposes config values
or probes providers. Secrets/scopes/user files unchanged; synthetic tests only.

## 2026-11-03 — S09-08 personal todo

Ownership rechecked transactionally, stable IDs bind visible list selection,
mentions disabled and output bounded. Temporary10min cache contains IDs/hashes,
not raw task text; max1000 user entries. No stored retention change, mail/depot
interaction or live credentials; synthetic service/handler evidence only.

## 2026-11-03 — S09-05 internal bridge

Worker validates browser sender metadata before depot/OAuth/storage bridges.
Listener binds expected/current Firebase UID across queue boundaries, stops on
identity change and never replays claimed work. Fixed diagnostics/one in-flight
health checks. Synthetic config adapters only; no live auth/provider/depot calls.

## 2026-11-03 — S06-02 AI preparation

Strict output schema and separate untrusted-message data; context whitelist
excludes unknown fields. No provider/tool/network capabilities, no auto-send or
policy override; human review always required. Synthetic adversarial evidence
only, free prose remains unverified; no external AI data transmission.

- 2026-11-03 | root | S09-14: report-only validated Eircode retained in existing task args and 24h recovery; Admin/requester/guild protections preserved. Optional map uses existing server adapter, no keys/provider URLs exposed. No private configs read, live requests or deployment. Synthetic tests only.

- 2026-11-03 | root | owner explicitly authorized command registration and bot restart in existing configured guild. Previous schema saved outside Git with restrictive file permissions; no credentials/customer data printed. Discord ready confirmed. No rules deploy or depot command executed.

- 2026-11-03 | root | S09-15: map/POD composition local in bot memory with bounded decoding; no disk persistence/customer preview fixtures or new outbound service. Metadata removed, original evidence not regenerated/cropped. Caption stays under existing Admin/ephemeral/recovery protections. Operator note removed per owner request; no WhatsApp send, clipboard, rules or depot mutation.

- 2026-11-03 | root | S09-15 runtime: reused owner-authorized Mac bot restart after passing gates; verified process cwd and Discord ready without printing identity/config. No command registration, rules deploy or outbound customer report initiated by agent.

- 2026-11-03 | root | authorized report-layout restart on Mac after gates; exact project process verified. No customer fixture or image regeneration, no new outbound service, no depot action.

- 2026-11-03 | root | S09-16 owner approved UI deletion of all new replies at14/30min. In-memory timers only, no persisted tokens/content/IDs, no logs with raw errors. Existing Admin/ephemeral and24h undelivered recovery unchanged. No retrospective purge or depot retries. Cleanup failure safely logged by fixed code; restart loses timers.

- 2026-11-03 | root | S09-16 activated via authorized Mac bot restart after full gates, exact cwd verified. No message history purge, rules deployment or depot action; token/content not logged or persisted.

- 2026-11-03 | root | S09-17: owner-tested local two-button export integrated. Caption HTML-escaped in text node, no interpolation in script; fixed MIME/base64 image, restrictive CSP, bounded combined attachments. No new outbound service, clipboard read, persistent server copy or automatic WhatsApp send. Downloaded HTML contains report PII/photo and survives Discord cleanup; page/docs explain this. Only synthetic fixtures used.

- 2026-11-03 | root | S09-17 activated through authorized Mac bot restart after full checks; exact process cwd verified. No WhatsApp/depot message sent by agent. Restart resets existing UI-cleanup timers as documented.

- 2026-11-03 | root | S09-18 owner approved extension copy helper. Adds activeTab/clipboardWrite only, no permanent Discord host or clipboardRead. Explicit user activation, same-message read/copy on click, bounded allowlisted credential-free attachment fetch, no tokens/API/WhatsApp sending/history persistence. Privileged offscreen runtime guard unchanged. Test fixtures synthetic; no private config inspection.

- 2026-11-03 | root | caption presentation follow-up: pure shared formatting, Unicode emoji extraction, full URL preserved. No new permissions or outbound data. Authorized Mac bot restart after gates; Discord ready; existing cleanup timers reset as documented. Synthetic data only.

- 2026-11-03 | root | owner-requested HTML report attachment removed; no retrospective deletion of Discord messages/downloads. Authorized Mac bot restart after gates; no new data access or outbound workflow. Existing cleanup timers reset on restart as documented.

2026-11-03 | root | owner-requested automatic Discord controls: static isolated top-frame script scoped to channels/*, ongoing page access replacing activeTab. Removed popup injection; clipboardWrite only on copy click. No token/session/API access, persistence or automatic sending. Synthetic fixtures; no bot restart. Browser may request site access on update.

- 2026-11-03 | root | owner-authorized operator /find redesign: read-only navigation snapshots retained only in Mac memory,16-session bound, fixed14min expiry from interaction, actor/guild/channel bound and Admin runtime gate. No disk persistence/raw logging/exports or permission changes. Selected views suppress unbound POD/GPS; unknown parcel identity remains disclosed. Recovery ACK semantics unchanged. Synthetic fixtures only.

- 2026-11-03 | root | operator-find activation: exact bot PID/cwd verified, authorized Mac restart after passing gates; Discord online confirmed without printing identity/config. In-memory cleanup timers reset as documented; no depot requests or customer messages initiated by agent.

- 2026-11-03 | root | owner-approved find scan map: only bounded Delivered/Carded GPS with physical parcel identity passes result projection; event/session metadata stays local. Single-point Maps request uses existing server-side bounded adapter and keeps key out of Discord. Removed find POD service request/rendering. No new permissions, no live depot calls by agent; legacy unbound drop never used for selected map.

- 2026-11-03 | root | authorized find-separation activation: verified exact Node process and bot cwd before restart; bot0.2.25 online, no startup errors; no identity/config printed or live depot calls initiated. Existing in-memory timers reset on restart. Extension artifact stored outside Git for intended work PC.

- 2026-11-03 | root | owner-approved GPS eligibility extended to Failed Delivery/Incorrect Address under existing bounded per-scan projection; no additional identifiers/permissions or providers. Return to depot excluded from GPS; red badge only. No live depot calls initiated. Owner explicitly authorized codex commit and merge into main.

- 2026-11-03 | root | authorized Mac bot0.2.26 restart after gates; process/cwd checked, Discord online confirmed without identity/config output; cleanup timers reset as documented.

## 2026-11-03 — S03-02

- Calendar plans contain only dates/version/timezone; no credentials or parcel
  data added. Trusted extension callers calculate plans; MAIN checks freshness
  before writes without eval, imports, external code, or automatic replay.
- Recovery v3 expires legacy local-day records and preserves retry day across
  async reads/confirmation. No permission/OAuth/queue/rules changes.
- Synthetic local tests only; no live services, customer data, or manual private-config inspection
  for this work. Build uses existing private configuration without displaying it.

## 2026-11-04 — S03-03

- Added exact consignment-number/internal-ID checks before joining current detail
  and physical-parcel history; repeated before date save. Unknown/ambiguous
  evidence produces bounded static reasons and no date write.
- Notes/history remain in depot MAIN; outbound summaries contain approved existing
  identifiers plus static policy reasons, no raw Notes/session/response bodies.
- Dry-run only reads detail/history/Notes. Existing best-effort LogCall unchanged;
  no live actions, credentials inspection, permission/rules/deployment changes.

## 2026-11-04 — owner-requested Log Call removal

- Removed the entire runtime LogCall helper and invocation, including guessed
  fallback request. No substitute side effect added; direct date form GET/POST
  remains with existing identity, origin, calendar and policy checks.
- Existing policy tests now assert zero LogCall requests even when the button is
  present, while allowed date saves still occur. Synthetic only; no live calls,
  credentials inspection, bot restart or deployment.

## 2026-11-04 — reschedule console visibility

- Added event-based progress using batch position and fixed phase/reason strings.
  Raw status/notes/identities/customer details/form bodies/session URLs remain
  excluded; no logging service, network request or clipboard access added.
- Extended existing synthetic privacy regression for unknown status and failed
  POST; successful write message is emitted only after confirmation.

- 2026-11-04 root — implemented owner-requested reschedule visibility: private bounded versioned result envelope, actor/guild/channel snapshot navigation, suppressed mentions and barcode DM text report. Extension console uses indexes and allowlisted reasons, no tracking/customer/session fields. Offline tests only; no new provider, live request or rule deployment.

- 2026-11-04 root — explicit owner instruction permits public con_id in local reschedule Console outcome lines. Validated numeric number only; internal IDs and customer/session/provider data remain excluded. No new outbound data or live requests. Existing diagnostics regressions updated to preserve remaining redaction boundaries.

- 2026-11-04 root — investigated owner-supplied depot screenshot in conversation; used only de-identified synthetic row structure for regression. No image/session/customer/tracking data copied into repository or logs, no live depot access. Narrow administrative-row parser fix retains unknown movement identity guards.

- 2026-11-23 root — owner-requested Discord restart after token rotation: inspected config metadata only (no secret values); fresh startup rejected with TokenInvalid. Stopped LaunchAgent to prevent failed restart loop. Updated local dpd-bot launcher to reload configuration on start/restart and propagate launchctl failures; sh syntax check passed. Awaiting owner update of gitignored bot/config/local.js; no credentials recorded.
- 2026-11-23 root — owner saved replacement token locally and authorized restart. LaunchAgent restarted; fresh Discord ready marker confirmed, no fresh invalid-token/error markers. Secret values not inspected or printed; no command registration or permission changes.

- 2026-11-29 root — owner-authorized report formats: local PDF with existing recipient/phone/map/POD, private bounded snapshot and actor/guild/channel/admin checks; no new recipient/provider, automatic WhatsApp send, customer disk cache or depot mutation. Synthetic tests/visual artifacts only; live Discord/mobile handling untested.

- 2026-11-29 root — owner authorized new-report activation: inspected service metadata and fresh log markers only, no secret/raw log contents exposed. Restarted exact bot LaunchAgent; Discord ready confirmed. No permission/rules change, command registration or manual customer/depot action.

- 2026-11-29 root — PDF style follow-up uses existing local DPD SVG; no new outbound provider or data. Supplied customer PDF inspected only for page dimensions/link count; no content printed, copied into tests or screenshotted. Regression/preview use synthetic data.

- 2026-11-29 root — applied PDF style update using existing owner runtime authorization: exact service metadata verified, restarted bot0.3.1, fresh ready marker/no startup errors confirmed without raw log output. No command registration or manual depot/WhatsApp action.

- 2026-11-29 root — selected PDF variant4 uses same source fields/local assets; synthetic visual/tests only, no new provider/access/storage. Existing-authorized exact LaunchAgent restarted after checks, fresh ready and no startup error markers verified without raw log output.

- 2026-11-29 root — S09-19 approved Routes enrichment sends only two coordinate pairs to Google Routes, key in header; bounded one attempt/no raw logs/no persistent data. Tests use synthetic mocked requests, no real customer data or billed API request.

- 2026-11-29 root — S09-19 route activation: exact project LaunchAgent verified and restarted under existing owner authorization; fresh log inspected only for readiness/error booleans, no raw log or PII output. No live route or depot operation triggered.

- 2026-11-30 root — S09-19 owner requests original straight connector: removed Routes outbound calls and geometry processing; existing Geocoding/Static Maps unchanged, synthetic regression only. No key/config or cloud billing changes.

- 2026-11-30 root — S09-19 straight connector activation: exact authorized LaunchAgent restart verified fresh ready/running; only readiness/error booleans inspected, no PII/raw logs or live API/depot request.

- 2026-11-30 root — Report names now include existing report consignment identifier and generation time. Unsafe IDs fall back to unknown; no path separators accepted. Private attachment handling unchanged. Copy helper only widens filename pattern on existing allowed Discord hosts; no new outbound provider.

- 2026-11-30 root — S09-19 filename activation: exact authorized LaunchAgent restarted; readiness/error booleans only, no raw logs/customer data or live depot request. Client filename allowlist retains host and bounded image checks.

- 2026-11-30 root — S09-20: implemented bounded same-origin read-only GET, projecting only depot/date/Route/Driver to assigned queue and private guild-scoped SQLite. No phone/customer columns/session exported. SQL stdin hex literals, no shell/raw error logs,0600DB/0700dir and rolling backup. Synthetic tests only; supplied screenshots not copied into fixtures or docs.

- 2026-11-30 root — S09-20 activation: registered current8 guild commands including private admin-only /drivers, exact project LaunchAgent restarted; fresh readiness/errors inspected as booleans. No live Drivers Routes GET, DB import, depot mutation or raw log output.

- 2026-12-01 root — S09-22 read-only main-tab GET path with exact identities, same-origin redirects denied, request/time/result bounds. Raw notes/history/session stay local; minimal parcel findings in assigned transient queue and ephemeral admin response. No new OAuth/rules, no SQLite snapshots or channel posts. Synthetic tests only.

- 2026-12-01 root — S09-22 activation: existing guild command set registered (9), exact bot target verified/restarted. Only readiness booleans inspected, no logs/secrets/PII emitted; no live depot read or task-channel post.

- 2026-12-01 root — S09-22 recheck adds shared retained-result consistency validation before Discord delivery/ACK; malformed counts/dates do not acknowledge results. Read-only bounds retained; synthetic tests only, no raw source/log data inspected.

- 2026-12-01 root — S09-16/S09-18 follow-up: Discord-origin bootstrap expanded for SPA; scanning remains channels-only, strict original JPEG allowlist and credential-free bounded fetch retained. Five-minute best-effort cleanup includes direct channel/mail sends. No live depot data read or persisted; browser verification pending.

- 2026-12-01 root — S09-23: task projection excludes recipient/photo/contact; local SQLite0600, owner/admin/message-bound controls and reactions, no depot mutation. Read-only Discord channel/role inspection printed booleans only; unique named board is everyone-visible, new resolver refuses publication. No task messages or permission changes.

- 2026-12-01 root — S09-23 activation:10guild command definitions registered and exact local bot restarted after gates. No customer/task posts, channel permission changes, WhatsApp sends or depot actions. Private-board configuration awaits explicit owner decision because it changes existing participant access.

- 2026-12-01 root — S09-20 blank-driver fix uses sanitized counts only; strict same-origin GET/route/duplicate bounds preserved, no archive deletion or live depot read. Exact bot restart verified after gates; channel permissions remain unchanged.

- 2026-12-01 root — S09-23 visible-board approval: explicit owner instruction supersedes private-channel prerequisite for minimal task cards. Removed only everyone visibility check; bot access and owner/admin/message checks retained, full reports remain private. No permission mutation or task posting; authorized bot restart verified after tests.

- 2026-12-01 root — S09-24: owner-approved short manual reason added to minimal task projection; no automatic customer/Notes transfer. Owner/admin/issued-form/expiry checks, Markdown escaping and no mentions protected by synthetic regressions. No live task posts or depot mutations.

- 2026-12-01 root — S09-24 activation verified after342tests and independent review: existing bot restarted, fresh ready/running. No real task/customer posting, depot request or permission changes; exact selection and full-report privacy retained.

- 2026-12-01 root — S09-24 presentation: owner requested readable task outputs. Owner/admin/guild gates and no-mention payloads retained. Exact bot-owned messages verified by author and task control before PATCH; two active cards updated, no new posts, depot mutations or permission changes. Only counters logged.

- 2026-12-01 root — Portfolio README: only previously generated synthetic demo images added for public presentation; no operational screenshots, customer records or config included. Independent-project and demo-layout labels retained.

- 2026-12-02 root — S09-22 My Depot repair uses owner-provided structural counts/types only. Both same-origin GET lists scoped to My Depot, no depot mutation, hidden-text identity discarded, ambiguity fails closed. Source diagnostics are allowlisted; no raw session URLs/parcel data logged.

- 2026-12-02 root — S09-23 embed cards: require EmbedLinks, retain owner gates/no mentions; no permission mutation. Owner-requested presentation applied to three existing messages verified by bot author and task control; counters only, no new posts or task-state changes.

- 2026-12-02 root — deliveries handoff + PDF: owner explicitly approved neutral channel entry with private reports; no report PII in channel posts or stored link metadata. Owner/admin/exact-message checks and pending-before-send prevent replay. Read-only live channel/permissions check returned one suitable channel; no live messages or permission changes. Synthetic PDF preview only; fixed public GitHub annotation adds no network call.

- 2026-12-03 root — S09-22 depot-counter fix uses structural owner diagnostics only; no customer records/session URLs, live reads or mutations. Reject missing/ambiguous identity; excludes only explicit My/Other Depot row-counter matches.

- 2026-12-03 root — Owner-requested repository credential audit: scanned 3132 blobs reachable from local Git refs for common API/private-key/token/depot-session patterns; no matches. Current literal credential assignments are empty/examples or synthetic tests. Private runtime configs, service account, bot/data and dist ignored and absent from queried path history. No private config contents read, no external systems accessed; GitHub release assets, deployed rules and un-fetched remote refs not assessed. No guarantee against unknown secret formats.

- 2026-12-03 root — S09-25: owner explicitly requested aggregate post in created overview channel; only counts/timestamps, no parcel/customer fields. Durable pending-before-send, exact bot message/admin/guild controls and atomic private metadata. Owner HTML used only to identify menu structure; fixtures synthetic. No depot operations or channel permissions changed.

- 2026-12-03 root — S09-25 activation: exact owner-created channel and bot permissions verified read-only, exact existing LaunchAgent restarted. One authorized aggregate post verified by author/reference/count; no customer details, queue operations or permission edits. Runtime state stays ignored; work-PC private sync/review smoke pending.

- 2026-12-04 root — Direct task report: explicit owner request supersedes mandatory deliveries hop; full report remains ephemeral under board owner/admin/exact-message gate. Eircode correction bound to issued single-use session modal, no depot/task write; media cache reset. Synthetic regressions only, no live depot read.

- 2026-12-04 root — Direct report activation: two existing bot-authored active cards verified and updated while bot stopped, then exact service started. No new task messages, no depot action, no identifiers/raw records printed. Runtime readiness assessed as booleans only.

- 2026-12-04 root — Missing Eircode diagnosis: bounded read-only Firestore query scoped to configured guild retained tasks; only last3 report results examined in memory. Output technical booleans/counts only; no raw records, tokens, identifiers or customer files persisted. No ACK, depot query or Discord post. Existing owner-bound correction modal reused; metadata/source unchanged.

- 2026-12-04 root — Food/pharma HTML read-only analysis: supplied local Dashboard/list inspected as untrusted data; scripts not executed. Session/UID values redacted from technical function output, no customer rows copied into fixtures/repo. Only structural counts/field names retained; no live depot request, archive extraction or external upload.

- 2026-12-05 root — S09-26 implementation review: private saved Dashboard/list HTML read only as source structure; no source files, session URLs, recipients or credentials copied into fixtures/Git. New approved category posts contain minimal parcel identifiers/status/date/route/bay only; private detail controls retain administrator/owner/message/revision/expiry gates. Atomic local state is mode600 within mode700 data directory, purges expired parcel facts, isolates deletion failures and prevents blind retry of uncertain publication. Additive queue result projected explicitly; no Firestore rules widening or depot mutation. Live account scan remains owner work-PC validation.

- 2026-12-05 root — S09-26 live verification: owner-requested read-only queue probe addressed existing executor with diagnostic actor, returned unsupported command and was acknowledged/removed; no depot mutation or Discord post. API reads emitted only command/channel-permission booleans. Native browser source check disabled network, kept HTML local and removed temporary profile/files afterward; only counts emitted.

- 2026-12-05 root — S09-27 review: client-status probe uses assigned existing queue and only local tab/DOM facts; no new rules or collection. Only health bypasses serial execution. Sender progress binds browser-provided worker sender and active task ID, bounded nonce counters only. Refresh rechecks owner/publication/expiry across async waits; driver search preserves original identity and date/revision checks. Expired parcel facts removed, only aggregate counts retained in overview. Real read-only PCO probe returned unsupported command and was acknowledged; no mutation or parcel publication. Preview images contain demo data only.

- 2026-12-05 root — S09-28: read-only versioned Gmail pages with fixed window, persistence before ACK,0600 SQLite migration and minimal snapshot fields. Work mailbox binds DB/private Gmail link; account changes rejected. Channel panel aggregate only, details admin/owner/channel-bound ephemeral14min; no AI or Gmail mutation. Exact bot restarted; metadata counts and Discord panel booleans only verified, no message content logged. Live sync currently errors; old cache preserved.

- 2026-12-05 root — S09-28 diagnosis: one existing assigned read-only client-status/mail-page probe, allowlisted status/version only emitted, result acknowledged; no Gmail mutations or raw mail logged. Production metadata counts showed resumed healthy partial sync. UI-only repair and exact bot restart; no scope/account changes.

- 2026-12-06 root — S09-29 language-only release: same access/queue/OAuth boundaries and original source/customer/notes data. Error allowlists aligned to translated controlled messages; legacy matching kept. Existing11commands re-registered and3stored active cards refreshed in approved channels after exact author/guild/message checks, bot stopped during edit. Only counts/booleans emitted; no new message, Gmail send or depot mutation.

- 2026-12-07 root — S09-30: authenticated detail account used locally for reschedule exclusion; no new persisted/customer fields or outbound account data. Exact field and identity checks, pre-Save recheck and legacy-client gate prevent bypass. Three private saved source structures inspected without values or raw HTML copied/logged. No live depot writes.

- 2026-12-07 root — S09-31: saved scan-type structure and retained aggregate counters inspected without identifiers/customer data. Channel presentation reduced to aggregate counts; private5min category views retain binding metadata only, owner/admin/message/revision/expiry checked. No new permissions or data fields, no automatic scans or depot mutation.

- 2026-12-07 root — S09-31 activation: two existing bot-authored, guild/channel-bound sender summaries edited with mentions disabled; aggregate output only, no new posts. Verified category control counts without logging content/identifiers; exact bot restart confirmed. No new depot or Gmail action.

- 2026-12-07 root — Sender spacing activation: edited only two bound existing bot summaries, with mentions disabled and unchanged counts/controls. No new posts, permissions, source reads or customer data added.


### 2026-12-07 — root — S09-32 sender-policy boundary
Runtime sender registry stays in ignored bot/data with atomic0600 writes. Assigned immutable
queue carries only exact identities/account membership and bounded policy/plan, no sessions,
notes or customer address data. New command names reject legacy-policy execution; fresh
account/expiry checks protect Save. Lease survives restart and uncertain execution; old
completion cannot release a newer operation. Read results700KB/plan180KB; no Firestore rules
or permissions changed. Administrator/guild checks reused. Read-only active-operation count
was zero before authorized command registration and exact bot restart. No live depot writes.
Evidence:396 local tests, source review; work-PC/live source boundary remains unverified.


### 2026-12-07 — root — S09-33 unread Inbox boundary
Only source-confirmed INBOX+UNREAD message details leave the client. Invalid labels fail
the page; read/archive races skip before normalization. Version2 rejects legacy all-Inbox
results; hidden legacy cache retains local history. SQLite membership restricts list/get/
summary/transitions and old Find controls. No OAuth scope, Firebase rules, Gmail read flags
or sending permissions changed. Local regressions/review passed. Authorized bot restart
followed read-only active-reschedule count0; fresh ready verified without raw logs.
Live mailbox contents and work-PC137 synchronization remain unverified.


### 2026-12-07 — root — S09-33 display header isolation
Inbox exports only bounded unambiguous root Subject/From for display independently of
body decoding. Strict MIME review/error behavior unchanged; no partial body, nested header
substitution, extra Gmail request, scope change or mutation. UI numeric fallback contains
digits only and leaves exact lookup validation unchanged. Tests/review passed. Exact bot
restart after active-reschedule count0 verified fresh ready; no raw mailbox/log output.


### 2026-12-08 — root — S09-31 read-error identifiers
Optional bounded exact consignment IDs retained with existing12h sender snapshot and
exposed only in owner/admin private views; no raw errors, recipient data or session URLs.
No physical parcel/status inference, new scopes, rules or depot mutation. Authorized exact
bot restart followed active reschedules0; running/fresh ready confirmed without raw logs.


### 2026-12-08 — root — bounded preparation diagnostics
Read-only retained task metadata inspected without identifiers/PII. Identity-list GET bound
increased to12MB; other pages2MB, row/identity/queue/time limits and food/pharma protection
unchanged. Only whitelisted static diagnostics leave source. No raw provider/session output.
Restart authorized after active reschedules0; no live date writes or source verification.


### 2026-12-08 — root — depot list legacy identity
Private saved HTML inspected for aggregate numeric lengths only, no identifiers copied.
Eight-digit source numbers canonicalized with established0 marker and validated internal
ID. Exact barcode/ConsId pre-write checks and protection unchanged; manual lookup unchanged.
No new scope, live writes, raw logs or bot restart. Live incident match remains unverified.


### 2026-12-08 — private analysis artifact isolation
Owner-approved personal analysis stored in a dedicated Git-ignored local directory.
Directory restricted to owner; workbook/source data remain local, no external upload.
Verified ignore coverage and absence of workbook macros/external workbook links.
Only sanitized process notes enter Git; pre-existing unrelated journal edits preserved.

- 2026-12-09 root — Owner explicitly requested queue cleanup and restart. Verified exact LaunchAgent project path; stopped bot, transactionally deleted 12 terminal queue records scoped to configured executor/guild, preserved claimed operations (none). Verified zero remaining before restart. Exact service running with fresh Discord ready and no startup error markers. No credentials, customer data or raw logs emitted; task board/mail stores untouched.

- 2026-12-09 root — Owner-requested cleanup follow-up: empty assigned queue verified twice; residual local policy lease cleared via production finish method with bot stopped. Previous queue inspection contained no claimed work. Sender registry and revision preserved, no depot action or identifier/raw data output. Exact service restart requested.

- 2026-12-09 root — Lease cleanup restart verified: exact service running, fresh Discord ready, no startup error markers. Next owner retries dry-run.

- 2026-12-09 root — S09-32 blue Pending restricts reschedule candidates to the existing My Depot P link. Protected account source union and fresh pre-Save checks unchanged. Synthetic regression only; no live depot operations, new permissions or private source data.

- 2026-12-11 root — S09-34 owner-approved named channel report implemented offline: public allowlisted aggregates only, private owner/admin details,12h durable expiry and uncertain-send reconciliation. No new scopes, real identifiers or customer data in fixtures/evidence; no live depot operations. Existing unrelated journal edits preserved.

- 2026-12-12 root — S09-35 owner-approved Discord confirmation supersedes draft-only for this path. Added private channel/owner/revision checks, full-text read and durable account/source-bound send ledger; synthetic tests only, no customer send. Added inert pinned HTML parser; no source content or credentials logged. Live permission/client/model verification remains pending.

- 2026-12-12 root — S09-35 read-only deployment checks: production private-channel resolver verified Inbox and refused AI channel without everyone deny; requested owner approval for exact restrictive ACL change. Local Ollama synthetic-only generation passed; assigned client capability probe acknowledged without source data. No channel posts, permission changes, service restarts or email sends performed.

- 2026-12-12 root — Scoped product commit created locally. Automatic approval review rejected outbound Git push for unconfirmed destination trust; no workaround used, explicit owner confirmation requested. Source and documentation remain local; no customer email or permission mutation performed.

- 2026-12-15 root — S09-33: narrowed Discord mail export to unread Inbox non-CHAT details and excluded chats in search; removed date query filter per owner. Synthetic checks only; no mailbox data accessed, no credentials logged, no OAuth or email mutation changes.

- 2026-12-15 root — S09-28 /mail routing: removed email list from invoking-channel response; return only ephemeral verified panel link. Detail controls require configured mail channel plus existing admin/owner/session checks. Synthetic validation only; no live channel posts, ACL changes, customer reads or service activation.

- 2026-12-15 root — S09-35 owner-approved explicit reply context reads up to4 earlier same-thread messages, including read/sent mail but excluding CHAT/DRAFT. Current source and all member labels validated, bounded prior text, unavailable context fails closed, metadata checked after hydration. Confirm rereads source and depot facts before send; source-only final transport recheck retained. Synthetic regressions and local Ollama cases only; no customer mailbox data, live send, ACL mutation or bot activation. Preview contains only synthetic data.

- 2026-12-15 root — S09-35 readiness: read-only Discord metadata resolver and one assigned client_status probe; only boolean/version/count output. Inbox privacy passes; AI reply everyone deny missing. Client144 needs146. Probe acknowledged through queue service. No mailbox/customer data, outbound messages, ACL mutation or service restart.

- 2026-12-16 root — /mail incident: metadata-only local state, exact channel/message and one client_status probe. Confirmed deleted aggregate panel10008; Inbox private/client146 ready, AI everyone deny still missing. No customer content logged or permissions changed. Recovery code only replaces a definitively deleted bot panel; uncertain writes retain marker-based recovery.

- 2026-12-16 root — Applied /mail repair by restarting exact verified project service after active queue0. Existing approved aggregate panel recreated by bot; metadata confirms configured private channel/bot author/healthy sync. No customer emails sent, direct content publication by diagnostic tools or ACL changes. AI privacy guard remains active.

- 2026-12-18 root — Report map diagnosis inspected only allowlisted Maps failure markers from local service logs; output counts only. No raw log lines, coordinates, Eircodes, images, API keys or customer content copied; no Google/depot/Discord requests or configuration changes.

- 2026-12-18 root — Owner-authorized sender console diagnostics implemented with static codes, ordinal counters and HTTP status only. Synthetic privacy assertions reject source identifiers and raw errors. No live depot/Discord requests, new permission or external logging.

- 2026-12-18 root — Owner-authorized pending72h/channel PDF implementation: structured operational fields only, neutral channel panel, admin-bound private details/files,12h retention; PDF bounded local rendering, no remote fonts/services. Metadata readiness found pending channel absent, three existing channels permissions ready, work-PC146. Private pending channel creation requested with everyone denied; Discord rejected50013 (missing permissions), no workaround or ACL changes. Owner asked to create private channel. No live parcel reads/emails/depots mutated.

- 2026-12-18 root — PDF release activated only after active queue0 and exact LaunchAgent project path verified; fresh log inspection emitted boolean markers only. Service running bot43. Pending channel remained uncreated due Discord50013; no permission escalation, parcel read or customer email send.

- 2026-12-18 root — Pending LINK repair uses each validated My Depot P/PA token separately. New console output contains only static stage/reason; synthetic assertions reject session/token data. No live depot access or expanded source scope.

- 2026-12-18 root — Dashboard incident metadata-only status probe and channel permission reads output booleans/version only. Pending channel confirmed private and bot-ready; work-PC148/dashboard ready. No customer content, report execution, ACL change or email send.

- 2026-12-18 root — Pending LIST repair: synthetic legacy identity/zero-count fixtures, exact detail guard retained. Only static reason/stage logs, timeout abort cleanup and login-page refusal. No live depot read, customer content or session values accessed.

- 2026-12-18 root — Owner narrows pending report to confirmed in-depot over48h. Versioned projected boolean avoids guessing location from missing Delivered; private access/export controls preserved. Legacy snapshots cannot be relabelled or reused for new report. No new customer fields or permissions.

- 2026-12-18 root — Activated >48h Pending output only after idle0 and exact existing LaunchAgent verification. Fresh logs inspected as booleans only. Bot44 running; no depot read/mutation or email send, no channel/ACL changes.

- 2026-12-18 root — Owner-requested overview readability activated after idle0 and exact service verification. Existing bound message checked in memory; output only author/layout/button booleans. No raw content/identifiers emitted, no channel permissions or source scope changed.

- 2026-12-18 root — Overview centering activation waited for active task completion and idle0; exact existing service verified. Bound Discord message checked in memory with metadata booleans only. No raw content/identifiers emitted, source or ACL changes.

- 2026-12-18 root — Owner reschedule incident: read latest executor-scoped retained preparation result in memory; emitted only status/age/counts, no account or parcel identifiers. No queue task created, reschedule replay, depot mutation or permission changes.

- 2026-12-18 root — Owner-authorized confirmed-zero protected sender support: fail-closed account-bound proof, zero alert counts and existing link validation; synthetic tests only, no live depot request, reschedule replay or expanded diagnostics.

- 2026-12-19 root — Owner-authorized full-text/AI case bridge reuses existing mail_read and draft workflow. Read identity/mailbox checked before private rendering; bridge requires resolved channel owner and exact current case, never invokes send. Live channel readiness output only booleans/static reason; reply everyone_access blocks publication. No ACL mutations/customer data output or live email send.

- 2026-12-19 root — Mail bridge activated only after idle0 and exact existing service verification; inspected fresh logs as booleans. Read-only permissions probe confirms bot cannot edit reply-channel overwrites. Owner must configure access; existing privacy guard retained, no ACL mutation or explicit prepare/send performed.

- 2026-12-19 root — Owner explicitly authorizes Close to mark selected Inbox email read. Added exact-message remove-UNREAD command with existing work gmail.modify scope, configured mailbox/profile/message/thread checks and owner-bound button. No send/archive/thread-wide writes; no automatic replay of uncertainty. Synthetic tests only; no customer message mutation or identifiers logged.

- 2026-12-19 root — Activated mark-read UI after idle0 and exact existing service verification. Live card fetch emitted only bot-author/button booleans; did not click or explicitly mutate Gmail. Both existing mail channels pass privacy validation; no ACL changes. Work-PC capability check blocks mark-read until extension153.

- 2026-12-19 root — Owner-authorized compact mail: bounded subjects/display names and parcel references on one private panel, with production owner-only channel resolver. Full text/context remain private interactive views; no automatic full Gmail hydration. Exact stored bot bindings only for migration cleanup; reviewed drafts/history preserved, no broad purge. Waiting/read/completion are distinct; no added Gmail scopes, send flow or ACL changes. Synthetic tests only so far.

- 2026-12-19 root — Compact rollout after idle0 and exact existing service verification; private local SQLite/reply-store backup before migration (0700 directory/0600 files). Metadata-only live verification confirms exact stored Inbox bindings retired, active draft preserved/recovered after definitive10008, private original control present. No broad message purge, raw content/IDs output, ACL changes or explicit Gmail mutation/send/generation.

- 2026-12-19 root — Mail spacing activation after idle0 and exact service target verification. Existing bound Discord panel inspected in memory; emitted only author/layout booleans. No email action, ACL or scope changes.

- 2026-12-21 root — Read-only executor-scoped projected Firestore query, filtered to configured guild reschedule_read results. Only counts, status, age and failed account position emitted. No identifiers, customer content, credentials, queue mutations or depot action.

- 2026-12-21 root — Confirmed-zero link handling skips only unused links after exact0/0 counters and existing membership checks. Unknown/nonzero failures still block; synthetic tests only, no depot mutation or change to live confirmation.

- 2026-12-21 root — Read-only client_status probe with normal result acknowledgement; output only readiness/version. Executor/guild-scoped retained reschedule metadata rechecked; no parcel data emitted and no depot request or mutation initiated.

- 2026-12-21 root — Empty sender reports suppressed only for validated zero counts/no rows; source errors remain visible. Idle metadata checked and exact existing bot restarted; fresh logs inspected via booleans only. No live depot scan/mutation or channel purge performed.

- 2026-12-21 root — Канал для макета перевірено за збереженою прив’язкою й авторством робочої панелі. Опубліковано один приклад з умовними числами, без згадок і активних дій. Читання опублікованого повідомлення підтвердило вимкнені кнопки. Доступи не змінювалися, запити до депо та Gmail не виконувалися.

- 2026-12-21 root — Схвалена панель показує лише агреговані показники та назви контрольованих відправників. Перевірено доступ до приватних дій і прив’язку PDF до перегляду. Немає нових дозволів або команд запису в Gmail чи депо. Тести із синтетичними даними.

- 2026-12-21 root — Перед активацією звірено службу й відсутність активних задач. У Discord перевірено авторство, канал і кнопки чинної панелі. Вилучено лише власний демомакет за відомою прив’язкою, заголовком і вимкненими кнопками. Клієнтські дані в журнали не виводилися.

- 2026-12-23 root — Image styling uses static public artwork and existing source map/POD only; no new outbound fields/providers, no source metadata retained. Tested with synthetic media. Before existing bot restart checked only executor-scoped active status count; fresh readiness inspected without emitting log contents or identifiers. No live report/depot mutation or email sent for testing.

- 2026-12-23 root — PDF appearance updated with existing local media/fonts; outbound fields and exact navigation/phone URLs unchanged. Only synthetic PDF fixtures rendered. Existing bot restarted after executor-scoped idle status check; fresh readiness inspected without log contents/identifiers. No live depot mutation, customer report request or email send.

- 2026-12-24 root — Pending reads ordinary My Depot P only. New snapshot v4 adds bounded scan type/time evidence for missing-CAD alerts; no added credentials, notes, permissions or mutation. All regression/visual fixtures synthetic. Existing bot restarted after executor-scoped idle count and exact service target verification; readiness emitted as booleans, no private log content. No live depot scan or email action.
