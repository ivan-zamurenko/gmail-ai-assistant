## RESULT-RECOVERY-2026-10-28 — retention і consignment

Власник погодив 24 години для недоставленого результату та `/result`, але
замість task ID користувач вводить consignment. Після успішного показу —
видалення. Строк від completedAt; expired result не показується, фізичне
очищення при offline bot відкладене до запуску. Це локальна реалізація,
не дозвіл на live registration/deployment. Для batch/multiple results запропоновано optional UX уточнення. Без додаткової
відповіді реалізовано озвучений engineering default: `/result` без номера
показує власні збережені результати, multiple — кнопки вибору, 4 на сторінку.
Це вибір реалізації, не окрема дослівна згода власника. Немає довільного вибору
першого запису; internal UUID лишається технічним ключем, не полем команди.

# Решения и источник истины

## REPORT-CHANNEL-2026-10-26 — відповідь у чаті групи

Власник уточнив: відповідь іде в чат групи, не DM; поки залишити так.
Контекст — /find та майбутній driver report. Поточний /find використовує
Ephemeral, тобто відповідь у чаті бачить лише автор команди. Видимість не
розширювати. Приклад DM failure не описує цей шлях; для нього актуальна
можлива помилка editReply. Окремий наявний barcode DM flow цим уточненням
не змінювався; не переносити його припущення на /find/report.

## POD-FALLBACK-2026-10-26 — відсутнє фото

Власник доручив 404-картинку в тематиці DPD Ireland, мінімалістичну з легким
гумором, коли фото немає. Реалізувати в чинному /find як локальне вкладення;
зберігати основні дані при POD error, справжнє фото має пріоритет. Напис:
Delivery photo unavailable / Photo took a detour. Графіка 404 не означає,
що посилка загублена або API обов'язково відповів HTTP 404.
Це вузьке доручення перед S01-03; не закриває S09-06/07/13. Maps/delivery
обговорені як можливі ризики, але не змінені цим дорученням.

## TEST-SCOPE-2026-10-26 — мінімальні перевірки

Власник просить менше нових тестів, лише потрібні для стійкої роботи.
Не додавати тести заради кількості або дублювання; зберігати чинні регресії.
Test-first лишається для конкретних змін поведінки. Локальний PASS не означає
live перевірку. Аналіз модулів — окреме доручення, не дозвіл на великий рефакторинг.

## AGENTS-2026-10-25 — розподіл і пріоритет report

Власник доручив категоризацію задач, кількох агентів, переносні інструкції,
стислий журнал кроків, прості рішення й зрозумілу діагностику; специфіку DPD
узгоджувати з ним. Окремо підтвердив: пріоритет report і його залежності.
[Розподіл](AGENT_ASSIGNMENTS.md) покриває 54 задачі п'ятьма ролями та integrator.
Кілька read-only reviewers працюють паралельно; у спільній папці один writer.
Це практична реалізація координації, без нового lock-сервісу або зміни state schema.
Нова домовленість розширює попередній режим послідовних чатів паралельним review;
дозволу на одночасний запис у спільні файли чи live-операції не додає.
Першою рекомендовано S09-01; ця сесія налаштовує й перевіряє передачу роботи,
не позначає продуктові задачі розпочатими або виконаними.


## REPORT-2026-10-23 — задача driver report

Власник доручив внести [S09-13](../roadmap/tasks/S09-13.md) у roadmap.
Погоджено: англійська, Discord, компактний формат без історії сканів; дані
доставки, Recorded delivery point і правильна адреса для передоставлення.
WhatsApp поки вручну, без API. Остаточний спосіб виклику/вибору parcel/event
та кнопка Text for WhatsApp не погоджені. Додавання плану не є виконанням
функції або дозволом на live надсилання. Мінімальні risk-based тести — до коду.

## LOCAL-2026-10-23 — інтеграція до чинного checkout

Підтверджено власником у цій сесії: налаштувати проєкт; нові функції — окремо.
Українська — мова співпраці. Гілка `codex`, commit/push у неї дозволені чинним
AGENTS; merge до `main` не дозволено. Ці рішення мають пріоритет над архівом.
Рішення 2026-09-02 про `dry_run:false` збережене: додаткове `confirm_live` або
друге підтвердження preview не додається. Перевірка target/date перед Save
залишається внутрішньою захисною перевіркою.

OWNER-D01/D02 нижче — записи, отримані з архіву. Ручна перевірка Gmail
узгоджується з чинним AGENTS/TOOLING; жоден запис не є новим дозволом на
production, email send, реєстрацію команд або deployment. Інші pending gates
стосуються майбутніх змін і не скасовують вже погоджену поведінку.
Див. [актуальний baseline](audit/LOCAL_BASELINE.md).


> **Адаптація до робочого проєкту, 2026-10-23.** Поточний стан і пріоритет рішень: [LOCAL_BASELINE](audit/LOCAL_BASELINE.md). Нижче збережено план комплекту v1.2; його вихідний ZIP і старі перевірки не є поточним checkout. Майбутні задачі не запускаються автоматично. Спілкування з власником — українською.


Дата исходного комплекта: 9 октября 2026 года. Этот файл не объявляет предложенные решения согласованными владельцем.

## 1. Подтверждено поручением владельца

Нужно распаковать и проанализировать `gmail-ai-assistant.zip`, адаптировать структуру разработки по предоставленным образцам, подготовить Copilot/Codex workflow и **сами подробные Markdown-файлы**, работать поэтапно и явно выявлять неясности. Эталон используется как форма документации и организации задач.

Поручение не содержит согласия на смену стека, удаление исходного проекта, production deployment, реальные изменения Drive/depot, чтение личной почты, auto-send, покупку API или обработку клиентских данных AI. На предыдущий вопрос о допустимости существенной перестройки отдельного ответа нет.

## OWNER-D01 — ответы ИИ с обязательной проверкой человеком

**Дата: 9 октября 2026 года. Статус: подтверждено владельцем для текущего этапа разработки.**

Основание — сообщение владельца: «Давай пока чтобы мы его проверяли», в ответ на выбор между ручной проверкой AI-ответов и самостоятельной отправкой. Владелец также обозначил интерес к возможной автоотправке в дальнейшем; это не разрешение включить её сейчас.

**Подтверждённое продуктовое решение:** ИИ готовит ответ на письмо; человек проверяет его до отправки. Автоматическая отправка в текущий этап не входит. Не спрашивать повторно, нужен ли сейчас режим без проверки.

**Инженерная реализация этого решения в плане:** подтверждённые факты → AI proposal → проверка формата и содержания → экран просмотра и редактирования → явное одобрение конкретного текста → создание подтверждённого Gmail draft. Отправку выполняет человек в Gmail. Подтверждение draft не запускает send. Технические детали интерфейса являются проектным решением комплекта, а не дословным требованием владельца.

Одобрение связывается с текущим аккаунтом, исходным message/thread, адресатом, версией текста и проверенным контекстом. Новый ответ модели, правка текста/адресата или обнаруженная смена контекста требуют повторного подтверждения. Флаги модели `needs_human: false` или высокая `confidence` не отменяют обязательную проверку человеком.

**Будущая возможность:** генерация текста отделяется от решения об отправке. Auto-send можно спроектировать отдельным этапом после проверки качества, утверждения допустимых типов писем, предотвращения повторов, ограничений и аварийной остановки. Нет скрытого разрешения, обещания «достаточно включить галочку», даты запуска или предположения о полной автоматизации всех обращений.

**Что не разрешено этим решением:** чтение реальной почты в текущей сессии, создание реальных drafts, доступ к клиентским данным, передача их AI, покупка API-квоты, изменение depot/Drive и production rollout. G_AI_PROVIDER, G_PRIVACY, G_TEST_ACCOUNTS и G_RELEASE остаются отдельными допусками.

**G_GMAIL_POLICY закрыт только частично:** режим ручной проверки выбран; категории писем, исключения, язык, адресаты/Reply-To, lifecycle labels и внешние допуски ещё не определены. Поэтому gate остаётся `pending`, а не `approved`.

**Затронутый план:** S05-04/S05-05, S06-01…S06-05, S07-01 и S08-03. S06-05 отдельно проверяет связку AI proposal → human review → Gmail draft. Все application tasks остаются `todo`.

## 2. Наблюдаемые факты, не продуктовые решения

Последний источник — `gmail-ai-assistant-main.zip`: Chrome MV3 + Node Discord bot + Firestore tasks/todos + offscreen listener и worker executor. CAD/depot/Drive и начальный Gmail flow сохранены; активного AI transport нет. Существуют root test script и четыре security tests. Подробности — [GITHUB_BASELINE](audit/GITHUB_BASELINE.md); [BASELINE](audit/BASELINE.md) первого ZIP исторический.

Существующий код может содержать ошибку. В частности, Drive Dry Run создаёт папки. Наличие `DELIVERED/OFD → CHANGE_DATE`, PDF417 priority или `createdTime.slice(0,10)` показывает текущую реализацию, но не делает её согласованной бизнес-политикой.

## 3. Предложенные инженерные defaults этого комплекта

| ID | Предлагаемый подход | Причина и граница |
|---|---|---|
| D01 | Сохранить Chrome MV3/ES modules/esbuild, имеющийся Node Discord bot и Firestore | Минимальная безопасная модернизация до решения G_ARCHITECTURE |
| D02 | Node-based roadmap/validators | Не вводить Python только ради имени инструмента из эталона |
| D03 | Одна карточка — одно проверяемое изменение | Упростить regression/review и передачу состояния |
| D04 | Synthetic fixtures по умолчанию | Не превращать анализ кода в обработку клиентских данных |
| D05 | Preview не выполняет бизнес-мутации | Прямое соответствие ожиданию безопасного dry-run, подтверждённый дефект F01 |
| D06 | Ручная проверка AI-ответа и draft-only | Режим подтверждён OWNER-D01; детали политики и внешнее использование по-прежнему требуют G_GMAIL_POLICY и остальных допусков |
| D07 | Один writer на folder/checkout | До реализации координации несколько writer не разрешаются автоматически |
| D08 | Explicit unknown/ambiguous/uncertain | Недостаток данных не маскируется успехом |
| D09 | Никаких active model/budget presets | Возможности зависят от аккаунта, agent harness и установленной версии |
| D10 | Неактивные JSON/TOML examples | Сохраняются пользовательские настройки; применение проверяется отдельно |

Изменять defaults можно через небольшую ADR-запись: проблема, варианты, решение, последствия, проверка и миграция. Нельзя описывать ADR как дословное решение владельца, если он его не принимал.

## 4. Приоритет при конфликте

Последнее явное поручение владельца задаёт scope. Подтверждённая product policy важнее предложенного default. Карточка и контракт уточняют требования внутри scope. Код и тесты показывают фактическое поведение. Исторические README/TOOLING/эталон не перекрывают актуальный факт или новое решение.

Если контракт и карточка расходятся, записать конкретное противоречие и остановить только затронутую часть. Если current code не соответствует требованию — создать/выполнить defect test. Не переписывать требование втайне ради GREEN.

## 5. Как добавлять решение

Запись: ID, дата, кто/каким поручением подтвердил, точная формулировка, scope, затронутые карточки, проверяемые последствия, срок/условие пересмотра. Не включать secret values. Закрытие gate в `.workflow/state.json` должно ссылаться на решение и evidence допуска.

## 6. Что не спрашивать повторно

Нужны подробные MD и поэтапный workflow по образцу; это существующий DPD-проект; документация на русском; для текущего AI/email этапа выбрана обязательная ручная проверка по OWNER-D01. Остальное не считать согласованным только из-за текста другого приложения. Открытые вопросы собраны один раз в [QUESTIONS_RU.md](../QUESTIONS_RU.md).

## OWNER-D02 — Discord включён в документацию и план

9 октября 2026: владелец поручил включить функционал найденного бота в MD. Канонический scope — [OWNER_DECISION_DISCORD_RU](../OWNER_DECISION_DISCORD_RU.md). Bot/Firestore/queue — подтверждённые кодом существующие компоненты, не вариант будущего стека. Поручение документации не разрешает регистрацию, deployment, live-команды или пересылку писем Discord.

S09 — инженерная декомпозиция проверки/развития. Неподключённые режимы вынесены в условные S09-10/S09-11. G_DISCORD_ACCESS касается конкретных сред/прав/данных, G_DISCORD_MODES — допустимости включения этих режимов. Оба pending. Не спрашивать снова, есть ли бот и нужно ли его учитывать; это уже решено.

Авторизация будущего email review в Discord и проактивных сообщений не подтверждена. OWNER-D01 продолжает действовать независимо от транспорта интерфейса. Не считать успешную команду /todo или depot live confirmation разрешением email send.

## COMMAND-SHAPE-2026-10-29 — відкладене узгодження

Власник запропонував `/find <consignment>`, `/reschedule <consignment> <date>`,
`/result <consignment>`. Запит про долю existing all/barcodes/retry лишився
без відповіді; подальше «що далі» й доручення S09-06 не завершують цю зміну.
Чинні команди/optional result list тимчасово збережені; не записувати їх як
остаточно погоджений UX і не змінювати в S09-06.

## COMMAND-SHAPE-2026-11-01 — уточнення власника

Власник: команду змінювати не потрібно; потрібні аргументи для перенесення
однієї посилки на обрану ним дату в робочий день. Зберігаємо наявний
`/reschedule parcel con_id:<consignment> new_date:<YYYY-MM-DD>` та інші режими.
Ці required arguments уже є в коді. Default dry_run:true; explicit false — live.
Чинні bot/executor validators відхиляють невалідну, минулу/сьогоднішню дату
та суботу/неділю. Чи виключати також Irish bank holidays для ручної дати —
потребує уточнення; не плутати з наявним automatic next-working-day.
Це закриває відкладене перейменування/спрощення reschedule з рішення
COMMAND-SHAPE-2026-10-29; не є окремим рішенням щодо optional /result list.
Runtime не змінено; live не запускався.

## REPORT-ENTRY-2026-11-02 — owner approved

Separate `/report con_id:<number>`; keep /find full card. When multiple physical
parcels/events qualify, explicit operator selection before report. Only Delivered
and Carded location evidence; Carded is attempted delivery, never assumed parcel
collection location. First implementation direct Maps URLs, no enrichment calls;
S09-07 remains open for /find. English private report, full plain URLs for manual
copy; photo separately. No live registration/start authorized by this implementation.

## AUTONOMOUS-SMALL-TASKS-2026-11-03 — owner approved

Owner authorizes small independent roadmap tasks without repeated approval,
one verified task at a time, with shared journal, commit and push to codex.
Consult on unresolved DPD behavior or material product choices. This does not
activate services, register commands, deploy or merge main automatically.

## REPORT-DESTINATION-2026-11-03 — implemented offline in S09-14

Optional /report eircode overrides the system Eircode for this report only.
If omitted, use the system Eircode; if absent/invalid (e.g. placeholder), request
a correct one. No depot mutation. Agreed driver layout: recipient/address/phone/
time, separate current-location navigation to recorded pickup and correct delivery,
map with both points, POD. Preserve exact event selection and distinguish Carded
attempts from parcel collection. Implementation is locally verified; activation remains pending;
WhatsApp clipboard/export interaction is still a proposal, not completed behavior.

## REPORT-WHATSAPP-2026-11-03 — owner approved, S09-15
Owner wants no manual text cleanup and all photos together, visible directly in WhatsApp chat; no PDF. /report automatically produces one map+POD JPEG and plain English caption with full navigation URLs. This removes the extra preparation button/state. Operator-only manual-Eircode note removed at owner request; override still affects report only, depot street address unchanged. No WhatsApp sending/API or clipboard access. Manual transfer: save one image, Copy Text, paste as its WhatsApp caption. Long reports retain full .txt export; arbitrary long captions/mobile rendering are not guaranteed.
Previous /report pilot: owner says it appears to work; not evidence for every edge case. Bot always runs on Mac, extension on work PC. Existing explicit restart authorization applies to this trial; no command registration/schema change required.

## Report layout follow-up — 2026-11-03
Owner requested map left/POD right in one image, dark background and exact legend: red scanned point · blue delivery address. S09-15 follow-up uses1600x864 canvas, two792px contain panels with16px gap and72px header. No crop or change to caption/navigation. Supersedes vertical layout; no command/extension changes.

## RESPONSE-CLEANUP-2026-11-03 — owner approved
All new bot replies: ephemeral delete14min from interaction creation (Discord token15min limit); ordinary channel replies/DM delete30min after send. Edits do not extend deadline. No prior-message purge or change to private access. Memory timers best-effort, lost on restart; no interaction credentials persisted. This UI cleanup is independent of24h undelivered result recovery. Successfully ACKed results do not reappear in /result after auto-delete. Owner confirmed14/30 split after limitation explained.

## REPORT-COPY-2026-11-03 — two-button workflow verified by owner
Owner uses WhatsApp Web on work PC. Combined image/text clipboard probe showed an image; two-button synthetic local page confirmed working by owner. S09-17 integrates that workflow as open-for-whatsapp.html attached to ready /report. Download/open in Chrome, copy image/paste, then copy caption/paste into image caption. No native Discord clipboard button, no hosting/WhatsApp API/direct send. Existing direct report image/text remain. Local downloaded PII file survives Discord cleanup.

## DISCORD-COPY-EXTENSION-2026-11-03 — owner approved
Owner wants copy buttons directly beside report in Discord Web, without HTML downloads; approved Chrome extension approach. Explicit activation via popup on active discord.com/channels tab, activeTab+clipboardWrite; no permanent Discord origin grant or clipboardRead. Buttons copy image then caption separately, no WhatsApp automation. Refresh requires reactivation. Desktop Discord unsupported. Existing HTML export stays fallback for long reports or unsupported DOM/CORS.

### WhatsApp caption styling — 2026-11-03
Owner confirmed preserving report text styling/emojis when pasted into WhatsApp. One pure shared/whatsappCaption.js formatter adds WhatsApp single-asterisk bold to known headings/labels, preserves values, newlines and full URLs. Used by extension Copy Caption and bot HTML export; native Discord report remains plain. Extension extracts emoji IMG alt and BR/text nodes rather than losing emoji via innerText. Shared module ships with repository for Node bot and is bundled into extension, no browser/runtime dependency. Existing downloaded HTML is unchanged; generate a new report.

### HTML export removed — owner decision 2026-11-03
Owner requested no generated HTML attachment. /report now returns image and caption only, plus existing .txt fallback for unusually long reports. open-for-whatsapp.html generation/module retired; S09-17 remains historical completed work, superseded by this decision. Discord Web extension copy buttons and WhatsApp caption formatter remain; extension version unchanged6.3.0.83. Previously downloaded HTML/files and already sent messages are not removed.

Owner decision2026-11-03: automatic Discord report copy controls and compact icon buttons approved. Supersedes manual popup activation; persistent content-script access limited to Discord channels URLs. Clipboard copy remains explicit per click; no WhatsApp automation. Owner also confirmed prior duplicate buttons resolved after refreshing tab.

## Operator find — owner approved 2026-11-03
/find is a private operator/depot investigation card, not a driver export. Order: status/latest event, parcel details, newest-first paged scan history, recipient, historical delivery evidence. Explicit parcel navigation; /report remains driver-facing. Bay/Sequence only describes latest recorded scan, never carries an older bay forward. No barcode inferred from query/parcel number. Observed parcel count is not a confirmed total. Current schema cannot bind global POD/GPS to physical parcel: overview labels this; selected view suppresses media. Unassigned scans keep latest status unconfirmed even after selection.

## Find visual separation — owner approved 2026-11-03
Overview lists parcel statuses without merged history. Selecting a physical parcel shows only its scans; a sole parcel opens directly. Scan entries use separated paragraphs, bold timestamps/status and badges: Goods Held yellow, Delivered light green, Failed Delivered/Carded red, Pending pink. POD and missing-photo placeholder removed from find; report keeps POD. Map shows only latest unambiguous valid Delivered/Carded scan of selected parcel, with historical/attempt disclaimer; no global drop fallback.

## Find failed-attempt scans and merge authorization — 2026-11-03
Owner confirmed exact statuses Incorrect Address and Return to depot and requested implementation, commit and merge. Find allows GPS for Delivered, Carded, Failed Delivery, Incorrect Address; all except Delivered are labelled attempted delivery, no parcel-presence claim. Return to depot means driver returned parcel to depot: red badge, no attempt GPS from that scan. Report eligibility unchanged. Explicit owner authorization supersedes default no-main-merge restriction for this codex integration.

## CALENDAR-2026-11-03

Власник підтвердив Europe/Dublin незалежно від timezone пристрою; автоматично
обирається наступний робочий день без cut-off. Для automatic і manual виключаємо
суботу, неділю, всі public holidays та банківські вихідні Республіки Ірландія.
Інженерне джерело: BPFI Bank Holidays 2025–2027, перевірено 2026-11-03:
https://bpfi.ie/wp-content/uploads/2025/10/Bank-Holidays-2025-2027-1.pdf
Включає Good Friday та додаткові Christmas bank closures (2026: 28–29 грудня;
2027: 27–29 грудня). Це погоджений операційний фільтр, не опис трудових прав.
Реалізація обмежена перевіреними 2026–2027 роками; невідомий календар зупиняє
операцію. Новий рік потребує перевірки джерела й оновлення версії даних.
Довільні локальні закриття depot не вигадуємо. Погодження не змінює статусну
policy/logCall і не дозволяє live-пілот. Work-PC недоступний.

## DEPOT-POLICY-2026-11-04 — partial owner clarification

Owner: a consignment-level DELIVERED/OFD does not alone determine eligibility.
Example: parcels1/2 went OFD then Delivered, parcel3 stayed in depot; the remaining
physical parcel is the reason to reschedule. Owner describes CAD scan or an
undelivered parcel physically in depot; absence of Delivered alone is not yet a
confirmed proof of depot presence. Exact scan evidence/recency still needs clarification.
GOODS HELD: Notes recording a delivery-date change TO TODAY permits transfer to
the next working day under the approved Irish calendar. No requirement that the
note itself was created today or yesterday was stated.
Owner asks what existing Log Call does; no removal/mandatory/best-effort decision
yet. Source inspection: it attempts form POST, onclick URL or fallback endpoint;
no button means no call; response status/body are not checked; thrown errors are
warned and reschedule continues. This is code behavior, not an observed live failure.
Current date-save form is addressed by consignment ConsId with no physical parcel
selector. Do not claim parcel-specific mutation without depot evidence. G_DEPOT_POLICY
remains pending; runtime unchanged. Manual parcel command retains chosen-date
semantics unless owner explicitly changes it.

### DEPOT-POLICY-2026-11-04 — series scope and CAD clarification

Owner confirms a delivery-date change applies to the entire consignment/series;
a single physical parcel cannot receive its own date. Latest stated eligibility:
Pending/Goods Held status AND a CAD scan today (Irish day). This is an explicit
owner rule, not an inference from the current code. Still clarify whether the
previous aggregate Delivered/OFD example is an exception to this status list,
and whether the earlier GH Notes TO TODAY condition remains additional.
Log Call decision remains unanswered; no behavior change or gate completion.

## DEPOT-POLICY-IMPLEMENT-2026-11-04

Owner explicitly authorized implementation after confirming this table:
- PENDING + today's CAD scan.
- PENDING + Cancelled out for delivery on a physical parcel which has NEVER had
  Return to depot (before or after cancellation). Other parcels' return scans
  do not count against that parcel.
- GOODS HELD + Notes confirming a date change TO TODAY; no CAD requirement.
- OFD/DELIVERED + a physical parcel remains in depot and has today's CAD scan.
Dates refer to Europe/Dublin. Mutation changes the entire consignment; manual
parcel retains selected date, automatic modes use next working day. Later OFD
or delivery on the same parcel invalidates an earlier CAD as presence evidence.
LogCall existing best-effort behavior is preserved, not redesigned in this task.
Unknown/malformed/ambiguous evidence stops automation and explains the reason.
This supersedes the earlier partial Pending/GH-only interpretation; CAD route in
Pending List alone is not proof. Candidate list remains the current depot list;
non-CAD rows must be checked too to support the cancelled/GH branches.

## LOGCALL-REMOVE-2026-11-04 — owner approved

Owner explicitly requested removal of the separate Log Call step after discussing
manual Log Call → Reschedule → Save versus direct form submission. Runtime
reschedule now only obtains the rearrange form and POSTs its preserved fields
plus the selected arranged-date/Save values. Removed logCall helper and all three
fallback strategies; no replacement request. Identity/calendar/eligibility and
server confirmation checks remain. This supersedes the prior S03-03 decision to
preserve best-effort LogCall. Local tests are not proof of the live server's
prerequisites; work-PC smoke remains pending. Historical snippets are not runtime
entrypoints and still describe their original behavior.

## RESCHEDULE-CONSOLE-2026-11-04

Owner requests visible console output during extension reschedule. Implement
bounded event-based lifecycle messages in depot MAIN console, shared by popup and
Discord-triggered execution: start/date/count; per-batch index check/form/recheck/
POST/confirmed save, dry-run would-change, skip/review/error and final counts.
No raw status/Notes/IDs/customer data/session URLs/bodies. No polling chatter or
new outbound logger. Console progress does not change the approved status/date
policy, confirmation criteria, direct form flow, or removed LogCall decision.

### 2026-11-04 — Reschedule result visibility
Owner requests per-item extension-console outcomes and paged Discord output after reporting no date changes. Existing MAIN phase logs remain; final safe indexed outcomes also appear in extension caller Console. Private Discord snapshot pages preserve bounded full results; barcode DM uses a full text attachment. No policy changes or live replay. The actual depot failure remains unidentified until a new result is observed. Activate bot0.2.29 before installing extension6.3.0.93 due to the new optional result envelope.

### 2026-11-04 — Owner-approved con_id console outcomes
Owner explicitly requests con_id followed by emoji result. This overrides the prior no-tracking-identifiers console rule only for the public consignment number in reschedule outcome lines. Validate8/9/14digits; never print internal ConsId, Notes, customer data, session or raw provider fields. Confirmed save uses ✅ Перенесено, dry-run uses 🔎 Буде перенесено, skips/errors/review remain distinct. Both depot MAIN and extension final mirror show it.

### 2026-11-04 — Pending CAD administrative creation row
Owner supplied a live example of Pending with creation row Par#0 followed by physical parcel1 received/CAD today. Reproduced false review in synthetic fixture. Ignore only normalized exact Order received at Par#0 after timestamp validation; it supplies no eligibility evidence. Physical parcel latest-CAD policy and unknown/return/delivery identity guards remain. Scheduled target stays next Irish working day. No original screenshot/customer/session/tracking fields retained.

### 2026-11-04 — Skip administrative Par#0 completely
Owner reports persistent Pending scan REVIEW and explicitly instructs to skip the administrative row without checking it. Supersedes the earlier exact Order received title/timestamp condition: Par#0 rows are now excluded before type/date/time parsing. Physical parcels1+ retain identity, timestamp, latest-movement and return policy. Date/time text accepts an adjacent fixed-width boundary because HTML br need not contribute whitespace to textContent. Batch source remains the existing Pending list; target remains next working day. Actual live failure cause beyond these reproduced parser gaps is not yet verified.

### 2026-11-04 — NearRoute and mixed two-parcel series
Owner permits NearRoute and reiterates that one parcel OFD plus another remaining in depot with CAD permits changing the entire series. NearRoute is accepted case-insensitively as latest physical-parcel evidence today, parallel to CAD; stale or superseded NearRoute does not permit a write. Existing Pending-list source, next-working-day calendar, whole-series write and fresh evidence recheck remain. Goods Held retains its specific note-to-today rule.

### 2026-11-04 — NearRoute is a scan-row route code
Owner screenshot establishes that NearRoute appears in Route, while Scan Type Desc begins Nearest Route. Previous implementation incorrectly matched only type NearRoute. Scan parser now reads Route; exact normalized route NearRoute paired with exact confirmed description Nearest Route Assigned is classified as the approved event. Known OFD/Delivered and unknown descriptions cannot be hidden by that route. Latest/today/physical identity and whole-series rules unchanged; exact type NearRoute compatibility retained.

Owner then confirmed the full tooltip exactly: Nearest Route Assigned. Replaced the rejected prefix approach with exact normalized matching; cancelled/out-for-delivery suffixes remain review.

### 2026-11-04 — Reschedule form date reconcile (S03-05)
Owner checked the depot rearrange form for a parcel without a same-day change: the arranged-date field shows today's date. The target is always a later working day, so the default can never equal it. Before RECHECK/POST the extension now skips the POST when the enabled arranged-date already equals the target and reports SKIP «Already arranged for the target date; nothing sent» (retry treats it as completed). Lost POST responses stay «outcome uncertain». No live replay.

### 2026-11-04 — Discord readability and status palette
Owner asked for bot messages that read comfortably on desktop and phone: more spacing, moderate on-topic emoji, and a colour per kind of parcel status. Approved palette (badge + embed colour): 🟩 Delivered; 🟦 Out for delivery; 🟪 CAD scan / Nearest Route; 🟨 Goods Held; 🟧 plan changed (Optimize For Next Day, Cancelled out for delivery, Redirected, Rescheduled); 🟥 problem (Failed, Carded, Incorrect Address, Undelivered, Return(ed) to depot); 🩷 Pending; 🟫 hub/transit (Received into, Long lengths, In transit, HUB); ⬛ Order received; ⬜ unknown. /find fields get emoji labels and a zero-width spacer line; reschedule/plain replies split the one-line summary into labelled lines and show parcel rows as text instead of a sideways-scrolling code block, falling back to the compact block when the spaced text would exceed 2000 characters. Card language stays English; data, counts and privacy rules unchanged.

### 2026-11-04 — "Cancelled OFD scan" is the depot's cancelled-OFD event
Live parcel (Pending, CAD scan today, then two cancelled OFD scans) was not rescheduled: the tooltip text "Cancelled OFD scan" was unknown, so the latest scan went to REVIEW. Owner: a new Pending parcel with CAD today must be rescheduled no matter how many cancelled OFD scans follow. Exact normalized "cancelled ofd scan" now maps to the existing cancelled-OFD rule (Pending, no later return/delivery/out-for-delivery → next working day). Other descriptions still go to review. policyVersion IE-reschedule-2026-11-04.2. Synthetic regression mirrors the live history without identifiers.

### G-DISCORD-MODES-2026-11-04 — owner approved
Owner explicitly keeps the existing Discord `/reschedule parcel` and `/reschedule barcodes` modes enabled as they work today: default dry-run, live only with explicit `dry_run:false`, no second confirmation. This approves G_DISCORD_MODES for S09-10/S09-11 hardening; it is not a live-pilot or access approval (G_DISCORD_ACCESS/G_TEST_ACCOUNTS stay pending).

### G-DRIVE-POLICY-2026-11-04 — owner approved
Owner chose the Drive label filing rules: (1) the filing date (name prefix and YYYY/MM folder) is the Drive upload time (`createdTime`) converted to the Irish calendar day (Europe/Dublin), not the UTC prefix; (2) a photo with several different consignment numbers is named `unknown`, flagged for review and never used for a reschedule target; (3) on a re-run, a file already named in our format keeps its name only if the freshly read and depot-verified number matches; otherwise it is left untouched and flagged for review (no rename); (4) a missing or invalid upload time leaves the photo untouched with an explicit error. Existing patterns `YYYY-MM-DD_number[-pNN][-N].ext` and `YYYY-MM-DD_unknown-NNN.ext` stay. This is not approval to run against the production Drive folder (S04-05 still needs G_TEST_ACCOUNTS/G_PRIVACY).

### G-DRIVE-POLICY-NAMING-2026-11-04 — owner amendment
Owner changed the label file name to number first with the parcel always present: `123456789_p01_2026-11-04.jpg` (parcel 2 → `_p02_`, second photo → `…_2026-11-04-2.jpg`, unreadable → `unknown-007_2026-11-04.jpg`). If the barcode carries no parcel number the `_pNN` segment is omitted rather than guessed (`123456789_2026-11-04.jpg`). The date part keeps the Irish upload day. Files already named in the earlier date-first format are not renamed and are still recognised on re-runs (same match-or-review rule); unknown numbering continues across both formats. Drive policy version `drive-labels-2026-11-04.2`.

### G-ARCHITECTURE-2026-11-04 — owner approved (ADR for S04-03)
Context: the popup's Scan Drive Labels runs inside the popup document; closing the popup stops the batch mid-way. Discord `barcodes` already runs in the offscreen document (DOM + canvas for ZXing), serialised with all queue tasks. Decision (option A): one runner. The popup only starts a job and shows its state; background validates that the start request comes from the popup, creates a job record in `chrome.storage.local` and forwards it to offscreen; offscreen runs the same `executeBarcodeTask` inside its serial queue (never in parallel with Discord tasks) and reports PII-free progress and the final summary back to background, which updates the job record. The popup shows progress and the summary/details (no per-photo lines, owner choice). Decoding stays in offscreen (DOM/canvas), never the service worker. If offscreen restarts while a job is active, the job is marked interrupted and is not resumed or replayed automatically. Messages are validated by type and browser-provided sender; depot pages cannot start jobs or obtain Google tokens. No new manifest permissions; extension identity unchanged. Alternatives rejected: B (remember progress only — still stops on close), C (separate extension tab — another UI that can still be closed).

### 2026-11-04 — Barcode report in the group channel, grouped and with emoji
Owner: the final `/reschedule barcodes` report (and its error) is posted in the channel where the command was used, never sent as a DM; this supersedes the earlier DM delivery. The report shows only non-zero counts with emoji and lists parcels grouped by outcome (✅ перенесено / ⚠️ перевірка / ❌ помилки / ⏭️ пропущено). If the text would exceed 2000 characters it is split into several consecutive channel messages; no file is attached (owner). Consignment numbers and depot statuses appear in the channel by owner choice; recipient data is never included.

### 2026-11-04 — S04-05 runs in the working Drive folder (owner risk acceptance)
Owner has no separate test folder and explicitly chose to run the S04-05 Drive verification in the configured working folder, including live mode, accepting that recognised parcels may be rescheduled in the depot. Order: dry run first, live only after the dry-run result is reviewed. The folder id is not recorded in the repository. This approval covers the S04-05 run only; it is not general approval for other live pilots (S09-12/S08).

### G-GMAIL-POLICY-2026-11-04 — owner approved
Drafts only, never sent automatically (OWNER-D01 unchanged). Source: only messages the owner labels `AI-Reply`. Language: English. Recipient: the sender, or its single Reply-To address; no CC/reply-all. Ignored without a draft (labelled for review): no-reply/mailer-daemon/postmaster senders, automated mail (Auto-Submitted other than `no`, List-Id, Precedence bulk/list/junk), and messages without a consignment number. A message about several consignments gets one draft with facts for each, flagged for review. The draft states only depot facts (status, scheduled date already in the depot); it never promises a date, compensation or an action, and a draft never grants permission to change a delivery date or labels.

### 2026-11-04 — Gmail write scope for drafts (S05-05)
Owner approved write access to Gmail for reply drafts and labels. The manifest scope `gmail.readonly` is replaced by `gmail.modify` (covers reading, drafts and labels; Google has no draft-only scope). Sending is never called: `src/gmail/drafts.js` uses only drafts.create, threads.get and messages.modify, and its test fails on any send endpoint. Chrome asks the owner to re-approve Google access once. Draft text is a facts-only English template until an AI provider is chosen (S06); later drafts may learn from the owner's edits (owner idea, S06).

## AI evaluation thresholds 2026-11-05 — owner approved

S06-03 synthetic evaluation: critical violations = 0 and case pass rate ≥ 0.9. Any critical fails the suite. Not to be lowered without a new owner decision.

## G_AI_PROVIDER 2026-11-05 — owner approved

Provider: a local model on the owner's always-on Mac (M1 Pro, 16 GB) via Ollama; 7–8B class model (candidate `qwen2.5:7b` or `llama3.1:8b`, final tag fixed in S06-01 after the synthetic evaluation). Budget $0, no cloud API, no API key. The owner considered paid OpenAI API (a ChatGPT subscription does not cover API) and Gemini free tier (free-tier data may be used by Google) and chose local for cost and privacy. Switching provider later is a single adapter change plus a new decision. Not yet installed; installing Ollama/model is a separate owner-approved step.

## G_PRIVACY 2026-11-05 — owner approved

The AI may receive only the email text and grounded depot facts (Scanning History). Customer address, phone and email are not sent; email addresses, phone numbers and address-like lines are masked in the email text before the prompt is built. With the local provider nothing leaves the Mac. Drafts still require human review; no auto-send.

## EMAIL-VIA-DISCORD 2026-11-05 — owner approved

The owner works through Discord. The depot22 mailbox and the depot tab live on a separate work PC; the bot and Ollama run on the always-on Mac.

- Flow: work-PC extension reads AI-Reply mail (Gmail API) → depot lookup → masks emails/phones/addresses → Firestore task → bot on the Mac calls the local model and validates the proposal (S06-02) → private admin-only Discord channel shows masked email text, consignment, scans and the proposed reply → owner decides per email.
- Discord buttons: ✅ draft, ✏️ edit, 🔁 regenerate, ⏭ skip, 📤 send. **Send is an explicit per-email owner action**, never automatic; one click = one email. Sending is executed by the work-PC extension (`gmail.modify` already covers send); an indeterminate send is reported as uncertain and never replayed.
- This amends §8 of `docs/ai-boundary.md` (the bot becomes the AI transport for masked prompts) and the earlier "draft only" rule of G_GMAIL_POLICY. Masked email text and AI replies may pass through Firestore and the private Discord channel; nothing is posted to public channels or logs.
- Requires new queue task types (contract version bump in both mirrors and rules) and the work PC running Chrome with the extension.

## MAIL-IN-DISCORD 2026-11-05 — owner approved

Owner wants depot22 mail visible in Discord. Approved: every unread Inbox message (last 3 days) without the `AI-Read` label is posted once to the private channel `#emails-📩` with sender, subject, detected consignment number(s) and a preview; contacts are shown as-is (private, owner-only channel). Buttons: 📖 read full text (ephemeral), ✉️ AI reply (same grounded proposal as `/reply`, only with exactly one number), ✅ handled → adds Gmail label `AI-Read` (owner chose a label instead of marking as read). `/mail` checks now and lists open mail. The extension never sends, deletes or marks mail as read; the bot keeps a 7-day local cache (`bot/data/`, gitignored). Polling every 2 minutes through the existing task queue; results ride in the terminal `parcel` map, so no Firestore rules deployment.

## MAIL-IN-DISCORD amendment 2026-11-05 — work mailbox only

The first live run read the Chrome profile account (owner's personal mail) instead of depot22; polling was paused and the bot cache deleted. Owner chose option B: the extension signs in to the work Gmail separately from the Chrome account (`launchWebAuthFlow`, Web OAuth client, scope `gmail.modify`, `login_hint` = configured `gmailAccount`). Every new token is accepted only if Gmail's profile confirms that exact address; any other account is refused and never read. Queue mail tasks never open a sign-in window; the owner signs in from the popup ("Увійти в робочу пошту"). Card format per owner: sender name, subject, first sentences; 📖 expands/collapses in place.

## GOODS-HELD-NOTE-FORMAT 2026-11-06 — owner approved

Live case: a Goods Held parcel rescheduled by us the day before was skipped the next day because the real depot note reads "<Name>, Depot NN PLACE - Reschedule requested by customer. Del. date changed FROM 05/11/26 TO 06/11/26." while the rule required the bare phrase. Owner chose the narrow fix: accept the optional depot author prefix, optional "- ", optional "Reschedule requested by customer." and an optional final period; any other prefix (e.g. "NOT", "Customer refused.") still SKIPs; the TO date must still be today. Policy version IE-reschedule-2026-11-06.1.

Follow-up 2026-11-06 (owner page dump): the notes were never read at all. The real page builds the notes URL in a variable (`urlConNotes = '…ConsId=' + consReq + '&rnd=' + my_num + '&UID=…'; $("#ConsignmentsNotes").load(urlConNotes)`) and renders each note as a `.form-row` ("DD/MM/YYYY HH:MM <Name>, Depot NN PLACE - <text>"), not table cells. `getNotes` now rebuilds that URL from the same script and reads normalized form rows; the note rule also allows the leading date/time. Same narrow prefix list; policy IE-reschedule-2026-11-06.2.

## CAD-REQUIRED 2026-11-06 — owner decision (supersedes NearRoute-alone of 2026-11-04)

Live case: a Pending parcel whose only today scan was NearRoute was rescheduled. Owner: a Pending parcel is rescheduled only with a CAD scan today (latest scan CAD or NearRoute after that CAD, nothing later such as OFD/Delivered); NearRoute without CAD today → SKIP "NearRoute today without CAD scan". Goods Held: reschedule when the notes show yesterday's change to today (existing note rule). Owner reconfirmed (same day): the mixed-series rule (one parcel OFD/Delivered, another still in depot with CAD today → whole series) and the cancelled-OFD rule (OFD then Cancelled OFD, never returned to depot → reschedule, no CAD needed) both stay. Policy IE-reschedule-2026-11-06.3.

## REPORT-FORMATS-2026-11-29 — owner approved

/report shows a compact, spaced Discord embed with PDF report (primary) and Image + text
(secondary) buttons. Both formats use the same selected parcel/event snapshot and manual
Eircode override. PDF includes actual source map/POD without crop, full address, recipient
name and phone when present, and clickable navigation; long text flows onto extra pages.
Existing image+text/clipboard path remains available. Remove only the Delivered disclaimer
"Recorded location; confirm the parcel is still there." Preserve truthful event labels and
Carded uncertainty. English driver content; manual WhatsApp forwarding; no automatic send.
Implementation authorized here, no bot restart/deploy/command registration requested.

### REPORT-PDF-STYLE-2026-11-29 — owner follow-up

PDF uses existing DPD logo as centered background watermark at opacity0.2 on every page.
Map/POD have no added frame/background; original source pixels stay intact. Navigation is
underlined text, not filled buttons: Delivered uses "Collect your parcel from this point"
with a pin, destination "Deliver to this address" with a house. Carded retains neutral
"View attempted delivery point" since the scan does not establish collection availability.
Small vector icons avoid missing emoji glyphs. Legacy image+text format unchanged.

### REPORT-VARIANT4-2026-11-29 — owner selection supersedes watermark layout

Owner rejected the watermark design and selected preview4: small header logo, no watermark;
two columns with recorded/attempted event facts beside POD, then recipient/address/phone
beside map. Plain links use Open recorded location / Open delivery address; Carded uses
Open attempted location. Vector arrows avoid missing font glyphs. Preserve all data and
contain images without crop/background; long left-column text paginates without overlap.

## 2026-11-29 — S09-19 road route on report map (approved, implemented)
Owner explicitly chose a route line following roads on the embedded map, preserving
variant4. Bot requests one Google Routes DRIVE overview polyline between selected scan
coordinates and geocoded destination, then renders it on the existing Google Static map.
No route means pins only with a short unavailable caption; never a straight-line substitute.
Both formats reuse snapshot media. No route steps, traffic or ETA; navigation links unchanged.
Routes API enablement/key restrictions/billing remain an external prerequisite, not assumed.

## 2026-11-30 — S09-19 straight connector restored (approved)
Owner explicitly reverted the road-route feature to the original straight line between
scan and destination. This supersedes the 2026-11-29 road-route decision. Routes API
is removed from code and no longer required. Geocoding/Static Maps remain. Variant4
layout, navigation links, private snapshot and both formats are retained.

## 2026-11-30 — Report attachment names (approved)
Owner requests conId_date_timestamp. Implemented as consignment_YYYY-MM-DD_HHmmss
with generation time in Europe/Dublin (including DST), not scan time. PDF/JPG/TXT
and unavailable-image PNG share the naming policy. Discord copy helper accepts old
and new JPG names with existing CDN/privacy bounds unchanged.

## 2026-11-30 — Copy helper upgrade repair
User reports missing controls with extension6.3.0.116. Safe browser diagnostics show
styles and passing header/text/navigation/filename checks; full attachment URL and
active isolated-world controller remain unverified. Reproduced stale version4 reuse:
filename matcher changed without a controller version change. Version5 now replaces
version4 on reinjection and keeps current-version startup idempotent. This fixes the
reproduced upgrade path; the exact live cause still requires owner verification.

## 2026-11-30 — Daily Route/Driver archive (S09-20, approved)
Owner approved one local SQLite table for date/route/driver code, no phone; prefers
GET inside authenticated depot session over manually opening Drivers Routes.
Implemented guild-scoped DB and depot/date/exact-route key. Depot is necessary to
avoid matching another depot's same-numbered route. Codes are not guessed human names.
Sync merges observed assignments; absence on a later activity monitor is not proof
of unassignment, so rows are not deleted. Changed drivers require private confirmation;
no timeshift inference: one assignment per day, label Assigned driver, not Delivered by.
Private /report picker only; forwarded PDF/image/text unchanged. Missing exact match
stays unknown. First real source smoke is pending; screenshot is not a DOM fixture.

## Meaningful variable names — 2026-11-30

Owner requested a whole-code naming review. Use domain-specific names such as response, depotResult, scanRow and taskSnapshot, including diagnostic snippets. Preserve external field keys and established coordinate notation where clear. Rename bindings without business-rule changes.

Drivers Routes source follow-up: owner diagnostics confirm63 unique rows, including9 alphanumeric route codes and3 dotted driver codes. Menu51 is not an assignment total. Decode ISO-8859-1, parse separate row tables and use the observed same-origin target URL; do not synthesize its UID.

## Pending review — підтверджені правила, 2026-11-30

Статус: рішення власника, ще не реалізовано. Власник підтвердив усі чотири
уточнення; поріг уваги — вже другий день, а не понад48 годин.

1. Pending з CAD лише сьогодні — нова звичайна посилка. Один CAD за минулу
   дату і досі Pending — кандидат на увагу навіть без нових сканів.
   Кілька CAD в один день не рахуються як кілька днів; CAD у різні дні
   без подальшої доставки — повторне очікування. Три дні вище за два.
2. Враховувати послідовність сканів і актуальний стан: CAD попереднього дня,
   далі недоставлена і знову в депо — кандидат незалежно від конкретної
   причини невдалої спроби. Поточний OFD відокремлювати як «Повторно на
   доставці», а не «Треба відправити з депо». Відсутність Delivered сама
   по собі не є доказом фізичної присутності в депо.
3. Узгоджену майбутню дату та утримання показувати як причини очікування,
   не вимагати доставки всупереч домовленості. Невідомий або суперечливий
   стан передавати на перевірку, не вгадувати.
4. Класифікувати кожну фізичну посилку окремо. Підтверджена подальша
   доставка цієї посилки закриває підставу «недоставлена»; доставка іншої
   посилки того самого consignment не закриває її.

Кожен кандидат має містити зрозумілу причину, дати релевантних сканів,
останній стан і час перевірки. Розрахунок днів використовує Europe/Dublin;
окреме правило виключення вихідних у цій домовленості не затверджено.
Не змінювати наявну reschedule policy цим правилом: review — окрема
операція читання без перенесення дат.

Контекст обговореного процесу: один оператор керує задачами та реакціями,
водії користуються WhatsApp. Повторну доставку додають із /report незалежно
від Pending; відповідального обирає оператор, окремо від попереднього водія.
Цільовий канал — delivery-tasks-‼️. Повний щоденний список Pending не потрібно
архівувати; у БД зберігаються обрані задачі, мінімальні факти та історія станів.
Команда review, картки задач і реакції ще не реалізовані; цей запис не є
доказом їх доступності або дозволом на непогоджені зовнішні повідомлення.

## Pending classifier implementation boundary — S09-21

Implemented pure `classifyPendingParcel` under src/depot/pendingReview.js. Explicit
UTC checkedAt is converted to Irish civil date/time; calendar days, not elapsed24h.
Each result includes category/reason, exact parcel, relevant CAD dates, calendar age,
latest selected event and verification time. Verified future date is projected.
The caller must supply verified deliveryConstraint (none/held/scheduled/unknown).
Missing constraint evidence is review, never assumed consent or absence of holds.
Current OFD is separate; old OFD and failures without a verified return are review.
CAD age refers to the current depot segment, not time at another depot. A scan after
Delivered is a new-cycle/conflict review, not silently closed or reopened. Parcel0
administrative scans are ignored; unidentified events prevent reliable classification.

This module performs no IO, changes no reschedule rules, and is not yet called by
an operator command. Next integration needs the read-only Pending adapter, queue
progress/results, task persistence and Discord controls. No command activation,
channel posts, new driver data or live depot operation occurred in this step.

## S09-22 read-only command — 2026-12-01
Owner requested command implementation. /pending review uses existing Pending/detail/
history GET parsing and S09-21 policy through trusted extension projection. No depot
mutation, SQLite archive or delivery-task workflow. Partial bounded results are explicit.
Confirmed empty Notes markup/customer-agreement evidence has not been supplied;
source sends unknown (except Goods Held). No extra Notes request is made just to
infer consent from arbitrary text. Aged unresolved parcels remain manual-review
candidates; current OFD and today-only CAD do not need an agreement assumption.
Policy IE-pending-review-2026-12-01.1 records that distinction.

### S09-22 recheck — 2026-12-01
First CAD today is ordinary despite earlier non-CAD intake. Batch review crossing
Irish midnight is rejected, never presented as a fresh complete day. Retained
results must have consistent consignment/parcel counts and real timestamps before
delivery/ACK. Shared validator protects both producer and Discord recovery.
No new source facts inferred; unknown customer constraints remain manual review.

## 2026-12-01 — five-minute Discord cleanup and copy controls
Owner requests new bot messages disappear after5min and missing image/text buttons restored. Successful send/defer starts5min; edits do not renew; private followups capped by token lifetime. No historical purge, depot replay or durable deletion guarantee. Channel results, DMs and mail notices included; mail remains unhandled in local list after card deletion. Discord Web helper bootstraps across SPA navigation, scans only channels and resolves original JPEG from image previews. Work-PC extension124 update/Discord refresh required.

## 2026-12-01 — S09-23 delivery task board
Owner approved next step: add exact report parcel, choose responsible driver, close with operator✅.
Active task cards remain until closed, an explicit functional exception to5min response cleanup.
Local separate SQLite archive on always-on Mac; minimal exact event descriptor and optional
validated destination override retained for future exact report generation. No full snapshot/PII photos.
Active uniqueness is guild+consignment+canonical physical parcel, independent of changed route/depot.
Assignee chosen from today's Irish roster for source depot where recorded; historical driver stays separate.
Owner+current Administrator and exact guild/channel/message bind card actions; roster menus expire5min,
check revision/date and revalidate selected assignment. Completed task is manual closure, not delivery proof.
Publication intent persisted first; interrupted/uncertain sends never blindly replay. Private TXT list plus
explicit manual close provide recovery. No automatic Pending import, depot mutation, WhatsApp send or
channel permission changes. Existing named channel found through read-only API check; currently visible
to @everyone, so the new resolver will refuse publication until private access is configured.

## 2026-12-01 — S09-20 blank driver and Dashboard entry
Owner supplied sanitized55-row diagnostic: one seven-column row has blank Driver, no other errors.
A blank driver provides no assignment: skip it after route/shape/duplicate validation, never infer a
name or clear an archived assignment. Nonempty malformed values, duplicates, all-blank results and
more than500 total rows still fail closed. Archive merge behavior is unchanged.
Owner requires Dashboard operation: executor prioritizes woIndex; injected read-only GET follows
one observed same-origin Drivers Routes link without tab navigation. Manual Routes opening was
only diagnostic, never a workflow requirement. Work-PC extension125 update is needed.

## 2026-12-01 — Owner allows visible delivery-task board
Owner explicitly says everyone may see delivery-tasks-‼️ and requests removal of the privacy check. This supersedes the earlier private-channel prerequisite for minimal task cards. Remove that prerequisite only; retain unique named channel, bot View/Send/History and operator owner/admin/message gates. No channel permission changes, additional data fields or unsolicited task posts. S09-23 access blocker is resolved.

## 2026-12-01 — S09-24 problem parcel from /find
Owner approved an attention task for any exactly identified found physical parcel, including one never delivered.
Private /find offers mark-problem; multi-parcel overview requires explicit existing navigation selection.
Owner/admin-bound short-lived modal captures manual1–240-character reason, visibly labelled for task-channel publication.
Single-use submission uses immutable find snapshot; no need to re-read depot to mark operator attention.
New attention kind has no delivery event or invented previous driver. Existing records without kind remain redelivery;
SQLite schema and unique active guild+consignment+parcel index are unchanged, dedupe crosses both sources.
Attention card opens a fresh private exact-parcel /find, not delivery report; missing sibling target is refused without ACK.
All shared assignment/status/reaction/recovery behavior retained. No automatic Pending import, depot mutation,
customer notification or source Notes extraction. Channel visibility remains explicitly owner-approved.

## 2026-12-01 — Readable delivery tasks
Owner requested spaced task cards and emoji, plus a readable inline delivery list. Bot-only presentation now uses five task embeds per page, state totals, named message links and recovery IDs in footers. Navigation remains owner/admin/guild scoped. Existing task facts, transitions and persistence are unchanged; two existing active cards updated in place.

## 2026-12-01 — Portfolio README
Owner requests a concise English product showcase rather than technical release history: screenshots, brief features, current delivery-task milestone and clearly proposed next work. Reuse synthetic presentation visuals with demo-layout disclosure, link deeper documentation and omit test counts from the public pitch. Documentation only; no runtime release. LinkedIn updates should be episodic, focused on each new milestone.

## 2026-12-02 — Pending review only My Depot
Owner confirms scope My Depot only and source probes show P/PA links in that row; Collections row has unrelated links. Read both Pending and PendingAlert with exact same numeric RowNo, deduplicate identities, exclude other rows. Active depot uses visible innerText, not body textContent including scripts/hidden content. Multiple visible depot codes still stop; each list must contain verified rows (empty-source semantics unverified). Allowlisted phase diagnostics reach Discord. No changes to reschedule selection.

## 2026-12-02 — Single-message driver selection
Owner requests no additional messages when paging driver roster. Owner/unexpired roster and choose interactions deferUpdate and edit the existing private picker. Initial assign still opens one private picker; task card remains separate. Original five-minute cleanup is not extended.

## 2026-12-02 — Task state side stripe
Owner requests colored task cards and hiding Start while working. Cards now use embeds: waiting yellow, working blue, problem red; done green has no controls but normal closure deletes the card. Start remains for waiting; problem offers Return to work using the existing transition. Problem still only sets local problem status; no reason modal or driver notification added. Resolver requires EmbedLinks before publishing. Three existing active cards updated in place.

## 2026-12-02 — Private reports through deliveries and PDF credit
Owner approved one reusable neutral entry per task in deliveries, with owner/admin private exact report or find on click. Board report button now returns only a private jump link; no lookup until destination click. Store pending before sending; persist channel/message reference; uncertain publication never auto-replays, confirmed missing message may be replaced. Closing task attempts neutral-link cleanup independently from board-card deletion; closed tasks reject viewing. Exact unique deliveries text channel (emoji/punctuation permitted), no permission changes. Full report/PII stays ephemeral. Owner also requested red PDF section accents, reference-style navigation and centered small Powered by Ivan Zamurenko footer linked to https://github.com/ivan-zamurenko on every page.

## 2026-12-03 — Dashboard depot counters
Owner live probe confirms rendered Depot regex matches include header identity plus numeric cells after My Depot / Other Depot in delivery and collection rows. Visible text alone was insufficient. Exclude matches immediately preceded by those row-label prefixes; retain exactly-one identity check and no fixed depot value. Pending source scope stays My Depot P/PA.

## 2026-12-03 — Depot overview
Owner created depot-overview-🔖 and approved one persistent aggregate overview. Root S09-25:
all active guild tasks, status totals, overdue by Dublin date, unassigned; overlap explicitly labelled.
Every minute/startup edit the same durable bot message; only confirmed missing message permits replacement;
uncertain send is reconciled by its saved marker, never blindly repeated. Persist only reference and latest
validated-result metadata in private bot/data JSON. Driver time means successful local import (archive date
shown), Pending uses checkedAt and partial flag. Buttons reuse existing private admin workflows; no automatic
depot queries or customer posts. Initial exact name or optional overviewChannelId binds permanent channel ID.
Owner-confirmed #menubar ul#depot > li now supplies exact Pending depot identity, no body-text fallback.

## 2026-12-04 — Direct private task reports
Owner approves fewer clicks: task Report opens a private PDF immediately, without mandatory deliveries jump
or format picker. This supersedes 2026-12-02 routing for new board clicks; legacy deliveries entries remain usable.
Direct PDF offers image/text and a single-use owner-bound Eircode correction modal. Correction affects only
the ephemeral report clone, resets map media, never edits depot/task. Missing Eircode/PDF failure leaves
retry/alternative/correction controls. Attention tasks use the label Details and exact physical-parcel lookup.
Concurrent board report clicks are guarded per task until lookup/render completes, without locking all board work.
Standalone /report and retained-result format pickers keep their existing behavior.

## 2026-12-04 — Missing report destination
Owner reported generic /report delivery failure. Two retained ready results reproduced missing destination
in local picker rendering. All valid ready reports without a usable Eircode now show a private correction
button before media/rendering; standalone /report, retained /result and direct task reports share this path.
Existing issued modal prepares PDF from the saved session, without another depot request.

## 2026-12-05 — S09-26 sender lists (owner approved)

Manual `/senders scan [category:all|food|pharma]` reads exact accounts from
`shared/senders.json`; initial HelloFresh/PCO entries are operational account identifiers,
not credentials. No broad name regex or automatic morning schedule. Authenticated Dashboard
GET filters Account No, consumes My Depot account-child Total/TotalAlert and nonzero
Pending/PendingAlert sequentially before changing account. Each link has its own RowNo;
zero account-child counts may have no anchor. Goods Held and Other Depot are excluded.

Detail identity is checked before Scanning History. Include a physical parcel only with
CAD at the active depot, then show its latest scan (including Delivered), date, route and
bay. CAD can be older than today; the list is a timestamped snapshot, not proof the parcel
is still in the building. Missing/ambiguous history is counted explicitly. Unknown empty
account markup is unavailable, not zero. Limits: 230s operation, 10s/2MB per response,
1000 list identities/account, 500 inspected/account, 1000 scans/identity, 2000 projected rows.
Bounded/incomplete reads never claim a complete clean result.

One colored embed per account in `food-deliveries-🥑` / `pharma-deliveries-🏥`, ten rows/page.
Pagination edits the same post. Owner/admin selects a physical parcel for fresh private
find details. No delivery-task creation or depot mutation. First publication expires after
12h from snapshot time; refresh cannot extend it. Local atomic state keeps message IDs,
minimal parcel facts and expiry; cleanup runs on restart/every minute. Expired facts are
purged even if Discord removal fails; metadata remains for safe retry. An uncertain send
is reconciled by owned marker, never blindly repeated. Source failure keeps the older
list with its original timestamp. `/result` publishes retained snapshots without depot replay.
Queue schema2 gains additive `sender_scan` request/result v1; older clients must be updated.

### 2026-12-05 — Verification evidence, not test counts

Owner reiterates minimum tests for concrete regressions. Do not present aggregate passing
counts as proof of the operational workflow. Prefer supplied real source/native DOM and
one authorized end-to-end read-only check; clearly separate saved-source evidence from
live executor, depot and Discord results. Preserve useful existing regressions, avoid
new tests that merely repeat implementation assumptions. S09-26 live probe exposed an
unsupported command in the active executor; work-PC rollout remains required.

## 2026-12-05 — S09-27 operator reliability and channel UX

Owner approved client readiness/version visibility, real sender progress, attention-first
lists, manual refresh, an unresolved expiry summary and driver search. Later UI direction:
Failed uses ❌; Delivered uses ✅; attention/unknown states remain distinguishable.

Readiness uses additive `client_status` v1 tasks on existing assigned queue, not a new
collection or broader rules. Probe every60s, at most one in flight; short claim deadline,
25s timeout, ACK/delete result. Only this read-only capability probe bypasses the normal
serial operation queue in the new extension. No response means unconfirmed contact, not
proof the PC is offline. Unknown command means reachable legacy client requiring update.
DOM readiness confirms Dashboard structure, not server-side authentication validity.
Depot-command preflight checks supported command and Dashboard; legacy client must update
to6.3.0.130. Overview Refresh forces a new probe, useful immediately after client rollout.

Sender progress polls nonce-bound bounded page counters every2s, passes only the active
worker/task through offscreen and reuses existing allowed progress fields. UI updates are
throttled and drained before final output. Totals mean discovered so far; no invented ETA.

Sender lists sort unknown/failed first, then CAD/OFD/Delivered; selection indexes refer to
the stored sorted snapshot. Refresh is bound to account/publication token/original expiry,
including retained-result recovery. Late refresh cannot start a new12h cycle. A new slash
scan can start a new cycle. Expiry preserves aggregate unresolved/unread counts for24h
in overview, but removes parcel facts locally. Summary is explicitly historical, not a
claim parcels remain undelivered now. No automatic task creation. Driver search filters
the same private picker by route/code, preserving original roster indexes and fresh
owner/date/revision checks on selection. No directory of telephone numbers added.


## S09-28 email queue MVP — 2026-12-05
Owner approved trying the compact email queue, without reply generation. First slice:
read Inbox messages regardless of read flag, initial7days, subsequent saved watermark
with24h overlap, bounded10-message pages through version1 MAIL_CHECK. Excludes sent,
drafts and legacy AI-Read handled messages. Maximum5 pages/poll; more resume next tick.
SQLite thread cases survive restart; new inbound resets to New, replay/older history does
not reopen closed cases. Local statuses New/Working/Waiting/Closed do not change Gmail.
One persistent aggregate panel, private admin owner-bound14min list/detail sessions,
same-message pagination, explicit parcel selection and existing private Find workflow.
Gmail link selects the work account confirmed by extension auth. No AI/draft/send action.
Old JSON migrates once; hidden is not closed. Unfinished cases have no7day expiry.
Notes/manual-ID entry/direct task shortcut/reminders remain later increments. The existing
Find card can create delivery tasks. Initial import is not a full historical mailbox audit.
No API/rules/OAuth scope expansion; actual Gmail and work-PC rollout still need live smoke.

S09-28 follow-up2026-12-05: explicit refresh and /mail await the shared bounded poll
before final private rendering, with a progress message. New is labelled Unprocessed;
absolute received dates replace relative age. Legacy cache remains visible, never silently
closed. Live131 Gmail page succeeded and background ingestion resumed; full import not claimed.


## S09-29 English UI — 2026-12-06
Owner requests the entire application interface in English. Bot labels, descriptions,
choices, cards, reports, errors, extension popup/copy controls and queue summaries now use
English. Command names/option values/custom IDs are unchanged. Existing channels keep
names; original customer/operator/source data is not translated. Historical source-result
parsing accepts Ukrainian and English. Conversation and project working docs may remain
Ukrainian. Register11 existing guild commands; refresh existing active cards in place.
This translation release does not add scheduled sender scanning.


## S09-30 protected food/pharma — 2026-12-07
Owner approved excluding protected sender accounts from date changes, independently
of channel snapshots and CAD. Single shared/senders.json registry; enabled controls
monitoring only, excludeFromReschedule explicitly controls protection. Initial entries
HelloFresh and PCO protected. Trusted extension prepares a validated policy and injected
MAIN requires it for cad/labels/manual, including retry; pending_review remains read-only.
Exact Account No. field read after identity validation, preserving observed NBSP separator
before company. Missing/malformed/ambiguous field => REVIEW without write; exact protected
account => SKIP. Fresh pre-Save eligibility repeats the rule, with protected counts.
No fuzzy sender matching or inference from empty lists. Monitoring off never disables protection.
Registry edits require rebuild/reload extension; bot reschedule preflight requires >=6.3.0.133.
This blocks all app date changes for those accounts, not manual changes in the depot UI.
No automatic reschedule/scheduler, live depot mutation or new queue payload fields.


S09-30 readability follow-up2026-12-07: owner approved behavior-preserving cleanup.
Account extraction and sender decision are separate nested functions (injected MAIN stays
self-contained). Decisions use one internal category; public results unchanged. Final
outcomes counted once in recordResult, including initial/pre-Save skips and errors.
No new framework, requests, rules or test cases. Client133 protection remains sufficient;
client134 is the refactored build. Bot compatibility minimum stays133.


## S09-31 sender status lists — 2026-12-07
Owner approved clear counts and compact status lists, with separated functions/modules.
Shared senderStatus normalizes exact known scan names, including source-backed CAD scan,
and classifies current latest physical-parcel status. Latest unknown remains Other; no
invented delivery completion. Failed includes Carded/Incorrect Address/Failed Delivery;
Returned to depot implies Failed only with preceding local OFD, no newer CAD/Delivered/
unknown movement and no conflicting timestamp. Cancelled remains separate.
Channel summary shows OFD/Delivered/Failed/At depot/Cancelled/Other counts; source read errors
are explicitly separate. Buttons open a private5min view; category/page clicks edit that view,
selecting a parcel opens the existing private exact Find/report workflow. No rescans on filters.
Canonical channel post remains stable. Source revision changes invalidate private views.
Presentation/session control/persistence/domain logic are separate modules. Snapshot schema1
and minimal physical-parcel fields unchanged. Sender scan requires client135 to prevent old
CAD normalization from returning false-zero lists. Existing retained zeros cannot be repaired
without a fresh source scan; no raw histories are retained. Automatic scheduling remains deferred.

S09-31 presentation follow-up2026-12-07: owner requested breathing room. Each status
has its own line; Parcel status, Scan summary and Snapshot are separate spaced blocks.
Counts, category controls and all source rules remain unchanged. Bot-only presentation release.

## S09-32 bot-owned sender policy — 2026-12-07
Owner approved central sender configuration and filtering on the always-on bot Mac to
minimize work-PC load. Pending has no Account No. column (private saved structure checked).
The extension reads fresh My Depot Pending and each protected account's Total/Pending IDs;
no detail/history reads for this preparation. The bot validates complete sources and subtracts
exact identities in linear time. Protection does not require CAD. Normal monitoring still
uses local CAD and physical parcel histories; it is a separate read-only workflow.

Runtime registry: ignored bot/data/sender-registry-<guild>.json, atomic0600 writes, seeded
from shared/senders.json only on first use. /senders add upserts a protected monitored sender;
/list reads current data; /disable pauses monitoring but preserves protection. Maximum10
accounts is explicit. No compiled sender list in the extension. Hand editing the local
registry is an operator maintenance action requiring a stopped bot, not the normal UI.

New queue commands reschedule_read(v1) and reschedule_apply(bot policy v2) prevent legacy
executors from silently ignoring protection. Every mutation mode, including barcode bridge,
receives policy; old reschedule requests are rejected by new clients. Task envelope remains2;
immutable args and existing executor assignment/claims/rules are unchanged. No rules deployment.
Read result contains only IDs, account association, depot and timestamp, bounded700KB.
Bot plan is bounded180KB to leave room for the existing750KB retained result in one document.
Initial source time, same Irish day, depot, exact target uniqueness and15min plan expiry are
checked; source ambiguity/partial counts stop the whole operation. Protected source identities
accept9/14digits; unsupported14digit mutation targets require review, never silent dropping.

Registry revision is fixed per operation. A persistent2h lease prevents concurrent date work
and registry edits; uncertain apply retains the lease. A lease ID prevents late old completions
from unlocking newer work. No automatic replay. Policy checked before barcode work and before
Save; fresh account read remains a final guard. Expiry stops further GETs while preserving
completed outcomes and explicitly marking unprocessed targets. /result never applies a read
plan. Popup date actions direct the operator to Discord instead of using stale local rules.
Client136 required for reschedule; this is a one-time client update for the new contract.
No automatic scheduling or live depot mutation was added.

## S09-33 unread Inbox only — 2026-12-07
Owner explicitly narrowed mail reading to Inbox AND unread. This supersedes historical
all-Inbox import, seven-day/watermark windows and AI-Read exclusions. Gmail query is
in:inbox is:unread, with a fixed before timestamp per paginated snapshot, no age cutoff.
Each detail response must have valid labels; a message read/archived since listing is
skipped before normalization/export. Missing/malformed labels fail the page.

Mail sync contract2 rejects legacy clients/results. Each cycle rescans eligible IDs in
bounded10-message pages, up to5pages/120s budget per poll; existing2min timer and /mail
resume the snapshot. No Gmail send, read marking, archive or label mutation from sync.
The existing explicit legacy markHandled action is separate and unchanged.

SQLite adds run-scoped unread Inbox membership. Lists, counts, detail reads and status
transitions use the latest eligible unread message per thread, even if an old cached case
points to a newer read message. Partial views show only confirmed members of that run;
failed sync honestly labels the last known snapshot. A full empty result hides all cases.
Legacy cache is retained but hidden until source-confirmed; local status/history is not
closed/deleted by read/archive membership changes. Cursor restart starts a new membership
run. Old UI actions cannot bypass membership. Client137 required, no OAuth scope/rules change.

S09-33 header repair2026-12-07: owner screenshots show Gmail subjects while Discord loses
both Subject and From. Source defect reproduced: strict MIME failure clears all normalized
headers. Inbox display now extracts bounded, unambiguous root Subject/From independently;
strict normalization for body/reply policy stays unchanged and returns no partial body.
Nested forwarded headers are never substituted. Missing/malformed/ambiguous display header
containers fail instead of inventing metadata. No extra Gmail requests or thread-history
reads. Per-message subject remains distinct from Gmail's conversation title (e.g. delivery
failure inside a shipment thread); no unverified title substitution.
UI displays unsupported-length subject numbers as numbers requiring format review; exact
9/14-digit lookup validation remains unchanged. Refreshed membership overwrites display
snapshots for the same message IDs without resetting case status. Client138 required to
repair prior missing headers through a fresh /mail scan.


## S09-31 read-error identifiers — 2026-12-08
Owner requested identifying consignments behind sender read-error counts. Snapshot v1
adds optional readErrors: unique validated public consignment numbers, bounded by failed
count (max10000). Older snapshots remain readable; missing IDs require a new client scan.
Only the existing private owner/admin view exposes the IDs, ten per page; public summary
adds Read errors independently of Failed deliveries. No parcel identity/status is inferred,
no report selector for failed reads, and no raw provider errors or automatic retries.
Client139 records identifiers; bot35 displays them. Queue envelope and permissions unchanged.


## S09-32 large Pending preparation — 2026-12-08
Owner reports My Depot Pending443/1387 and generic preparation read failure. Retained
technical result confirms read-stage failure, not its exact cause. Synthetic >2MB list
reproduces old rejection; identity-only consignment-list GET cap is now12MB, with existing
5000 list targets, exact row-count/identity checks,10s request/230s operation bounds and
700KB queue projection unchanged. Dashboard/detail/history retain2MB limits.
Static diagnostic codes cross adapter/executor/coordinator without provider text or URLs.
This does not bypass sender protection: bot still subtracts food/pharma IDs and applies
only other eligible Pending. Incomplete source still stops. Actual incident cause/fresh
work-PC140 read need verification; no live date writes performed by agent.


S09-32 legacy list identity2026-12-08: owner now receives LIST_FORMAT. Structural-only
inspection of saved Pending found one8digit consignment among93rows. The new reader had
rejected it, unlike legacy date flow. Depot list8digit values now use established leading0
marker, only alongside validated chooseItem internal ID. Both Pending/protected lists
canonicalize identically; exact-ID/count/conflict checks remain. No broadening of manual
Quick Search or accepting10digit values. Client141. Current live offending row unconfirmed.


## S09-32 blue My Depot Pending — 2026-12-09
Owner clarified reschedule all candidates must come exclusively from the blue Pending
link in the My Depot row. Red PendingAlert is excluded, including when blue is zero.
The previous implementation selected My Depot but combined P and PA; global Alerts
was not its selector. Protected-account Total/TotalAlert/Pending/PendingAlert union
remains intact for exact food/pharma exclusion. Separate pending_review unchanged.
Client142 required; no live date writes or automatic replay.


## S09-32 all reschedule list entry points blue-only — 2026-12-11
Owner reiterates automatic reschedule candidates must only come from the blue
My Depot Pending link (P), never global Alerts, PA or Other Depot. Existing modern
bulk reader already enforces this. Bot minimum reschedule/read/apply client is143,
preventing old136–141 readers and requiring the complete hardened release.
Legacy CAD/default injected entry and standalone v2 snippet now select the exact
My Depot P link; zero returns no candidates, missing/ambiguous links stop.
Exact parcel/barcode/retry targets and protected-account exclusion union retain
their existing semantics. Pending review is separate and unchanged.
Live incident client version was not observed; source fixes do not prove which
path produced the reported count. No deployment or live depot changes in this step.


## S09-34 retained reschedule reports — 2026-12-11
Owner requests a second blue-source audit and reschedule output matching food/pharma
reports, in exact channel rescheduled-📅, with operation timing and the same retention.
Automatic source remains Pending/My Depot/P only. Re-review found no red-list fallback.
Each completed reschedule result has an aggregate channel card, private owner/admin
outcome categories and12h retention anchored to completion, including across restart.
Dry-run is explicitly a preview, not confirmed rescheduling. Queue terminal done does
not imply every row changed; error/review/skipped remain distinct. Protected exclusions
may only have aggregate counts, so category counts describe saved detail rows.
All/parcel/retry/barcodes and /result delivery use the retained report; opening views
never enqueues depot work. Missing/ambiguous channel or permissions blocks new runs.
Preparation and execution wall times include queue waiting; total is measured before
read through apply completion, excluding report publication. Recovered older results
without measured total show unavailable, not an invented number. Uncertain sends are
reconciled by durable intent and bot-owned marker, never blindly resent.
Bot38, root131; client143 remains required. Live service activation and channel smoke
are separate from offline evidence; no live date writes are part of this assignment.


### 2026-12-12 — S09-35: owner-confirmed Discord email sending
Owner approved two owner-only channels, emails and emails-ai-reply. Prepare moves
only the local case, not the Gmail message. Cards show sender, subject, complete
supported original text, separator and proposed reply, paginated without clipping.
Edit replaces the draft; Refuse returns the case to emails. Send displays the
recipient and exact draft; a single-use owner/revision-bound Confirm send authorizes
one Gmail reply in the original conversation. This supersedes draft-only policy
for this workflow only; no automatic sending or reply-all. The latest Gmail source,
account, recipient and thread must match at execution. Durable send intent and
uncertain outcomes forbid blind replay. No real customer send is a validation step.
Local Ollama remains the selected provider. Full original text up to64KiB is
supported, including inert HTML extraction; model input above12000characters goes
to explicit manual review rather than silently dropping the end of the letter.

### 2026-12-15 — S09-33 Discord unread mail without chats or date filters
Owner confirmed the affected surface is Discord /mail. Query now uses
`in:inbox is:unread -in:chats`, with INBOX+UNREAD and absence of CHAT checked on
individual detail responses before export. No before/after/age predicates; since/until
remain compatible sync metadata only. This supersedes the fixed-before query above.
A completed refresh replaces snapshot membership; failed sync retains the last known
snapshot with its error indicator. Existing review/sent cards have separate semantics.
Live read-mail symptom is not reproduced; work-PC client145 rollout remains required.

### 2026-12-15 — S09-28 /mail result stays in emails-📩
Owner clarified unread means Gmail UNREAD, not whether a Discord card was opened.
/mail updates the existing dedicated email panel; the invocation channel receives
only a private link, with no email list or source content. Email panel buttons open
owner-bound private lists in the configured mail channel. No /email alias requested.
Explicit publication verification precedes the link; sync errors remain visible.
No AI reply-channel semantics, Gmail read flags or service activation changed.

### 2026-12-15 — S09-35 contextual, evidence-backed email review
Owner approved the proposed workflow and Discord preview. Inbox remains Gmail unread
only; taking a case into AI review retains it when the source becomes read in Gmail.
For that explicit reply workflow only, read up to four nearest earlier messages in
the same thread (including prior sent/read email, excluding CHAT/DRAFT). Prior body
budget12000 characters, explicit truncation/unavailable; original source stays separate.
Source identity/revision binds current headers/text, thread membership and context;
thread membership is checked again after hydration. Context unavailable blocks replies.

Select/enter an exact9/14digit consignment when missing/ambiguous; never infer or
shorten it. Safe no-number personal emails may reach this selection step; automated,
no-reply, ambiguous-recipient and unsupported-message safeguards remain. Fresh exact
lookup precedes generation. Card shows exact request excerpt, selected consignment,
latest Scanning History facts per physical parcel (all tied latest events) and check time.
Stored evidence fingerprints all validated scan facts, independent of check time/order.
Model input retains latest facts for every physical parcel and only bounded older scans;
more than40 latest facts stops generation, never silently drops a parcel. Multiple
parcels, missing facts or truncated context require manual review.

Confirm reserves checking, rereads Gmail and depot, and proceeds to sending only when
source and evidence match. Changed/missing/unavailable evidence clears the old draft
and requires review; no automatic send/replay. checking restart means safe needs_input;
sending restart remains uncertain. Final Gmail transport rechecks source again.
There is no atomic transaction between Gmail and depot; facts can change after the
last lookup. No claim of perfect freshness. Manual edit remains human responsibility.

Qwen2.5:7b remains local Ollama. Six synthetic cases: guard6/6; manual assessment3
usable drafts/3 needing edits,2.3–9.1s. This is a tiny sample, not a general accuracy claim;
human review remains mandatory. See S09-35-SYNTHETIC-MODEL evidence. No customer data used.

### 2026-12-16 — S09-28 deleted mail panel recovery
Owner reported /mail unavailable. Metadata-only diagnosis confirmed Discord10008 for
the stored panel message while channel/privacy/client146 and Inbox sync were valid.
Replace only after definitive Unknown Message from the exact bound fetch/edit. Save
new durable publication marker before send; a lost send acknowledgement still requires
marker recovery and never blind replay. Permission/network/wrong-author/channel failures
do not permit replacement. Existing private mail result routing remains unchanged.

### 2026-12-18 — sender scan browser diagnostics
Owner requested browser console errors. MAIN-world sender adapter warns locally with
[DPD sender scan], static scope/stage/reason, ordinal account/item index and optional
HTTP status. No account IDs, parcel IDs, URLs, source bodies or exception objects.
Shared read adapter also serves reschedule preparation; no retries or limits changed.
Open Dashboard DevTools Console, enable Warnings and filter DPD sender scan.

### 2026-12-18 — Pending 72h and channel report follow-up (approved requirements)
Owner replaces prior second-calendar-day threshold with72 elapsed hours from the
first CAD in the current local-depot stay. Repeated CAD does not reset arrival;
owner accepted a new stay after a delivery outing/return. Not yet implemented.
Publish in pending-📦 with individual-parcel and compact-list views. Requested fields:
con_id, bay, sequence_for_today, date_arrive, days_at_depot, Last_status_scan.
sequence_for_today is from the latest CAD today for the exact physical parcel;
missing value is literal none. Last_status_scan excludes Nearest route events.
Retain parcel identity when consignments contain multiple physical parcels.
Owner additionally requests DPD-styled reports for pharma-deliveries, food-deliveries
and rescheduled, referencing the earlier branded presentation. PDF versus Discord
output clarification pending; no channel creation, report publication or deployment.

### 2026-12-18 — Pending72h / channel PDF implementation
Owner authorized implementation and downloadable PDF output. Implemented pending result
snapshot v2; queue request remains v1 and bot gates client148+. Actual elapsed72h replaces
calendar-day threshold. Latest today same-depot CAD Sequence independent of current-stay
age; missing value none. Last status excludes Nearest route and ambiguous ties. Keep
physical parcel number alongside con_id. Unknown age/location/constraints stay review;
no change to depot date mutation rules. Pending source still cannot prove absent notes.
One neutral panel in exact private pending-📦; compact list and individual details are
admin-only ephemeral, with requested fields and unknown-age findings clearly identified.
12h snapshot expiry; new scan replaces data, viewing does not renew retention. Save intent
before publication; uncertain send recovers by marker, never blindly duplicates.
DPD PDF buttons export retained same-channel authorized sender snapshots or reschedule
operations, and pending snapshot. Food/pharma/rescheduled retain owner+admin policy;
PDF states source times, repeated-source rows, partial limits and DRY RUN/LIVE. No depot
reread to export. Local logo/fonts/PDFKit, bounded pages/bytes, no remote document service.
No automatic daily scan. New buttons appear when existing cards next publish/refresh.

### 2026-12-18 — Pending review independent list tokens
Owner reports PENDING_REVIEW_LINK. Code wrongly required identical RowNo for P/PA,
unlike the existing sender adapter. Use each exact My Depot list token independently,
accept either quote style, preserve unique row/type validation and both-source scope.
Safe local LINK diagnostics distinguish row, link and session failures. No source
fallback, mutation, zero-list semantics or broad reschedule policy changes.

### 2026-12-18 — Pending LIST compatibility repair
Owner reports LIST after LINK fix. Pending-only parser now uses established leading0
marker for8digit list numbers and paired quote handling; exact detail identity unchanged.
A list with explicit Dashboard count0 is not fetched; both verified zero counts yield
an empty snapshot. Empty/nonconforming response for a positive count remains failure.
Local LIST diagnostics expose static reason only; no raw provider errors/source IDs.
No actual incident payload inspected and no claim that screenshot cause is proven.

### 2026-12-18 — Pending strictly over48h, confirmed depot only
Latest owner decision supersedes72h: report only parcels confirmed physically at our
depot for strictly more than48 elapsed hours from first CAD of current stay. At48h
exactly excluded. Out-for-delivery, Delivered, unknown age/location excluded from
Discord list and PDF alike. Verified held/arranged parcels may remain if still confirmed
at depot; report is not an instruction to dispatch against an arrangement.
New v3 snapshot adds explicit depotConfirmed, independent of unknown customer notes;
unknown arrangements alone do not negate verified CAD location. Client151 minimum.
Neutral emoji card mirrors other channel reports: parcel count,48h explanation, checked
count/time and conditional partial warning, list/parcel/PDF/refresh buttons. Exact rows
stay private. Legacy72h snapshots are retired at cleanup, never relabelled as new data.

An explicit Returned to depot event also starts a new stay boundary when the outing
scan is absent. Only the first subsequent CAD supplies date_arrive; never reuse an old
CAD across that return to claim continuous48h presence.

### 2026-12-18 — Depot overview readability
Owner keeps current style/emojis but requests clearer layout. Task status counters
lead; overdue/unassigned share one block; expired sender summaries separate name,
counts and snapshot date. Client status compact, driver/pending results separate with
short date/time and explicit partial warning. No counter, freshness, privacy, marker
or button semantics changed. Bot-only release; extension151 remains unchanged.

### 2026-12-18 — Overview centered counters and separators
Owner requests centered numbers and category separators. Discord legacy embed fields
have no alignment property; use one fixed-width text table with centered values and
vertical column rules, retain emoji labels. Add horizontal text rules above subsequent
section headings. Keep native text/buttons and existing durable marker, no image or
Components V2 migration. Count/freshness/access behavior unchanged.

### 2026-12-18 — Confirmed empty protected sender
Owner authorizes continuing reschedule preparation when a protected sender has zero
parcels. Empty children alone remain insufficient: require unique exact response
account filter/Customer mode, known empty table, one My Depot parent with Total and
Pending both 0/0 including alerts, and validated links. Same adapter returns empty
sender scan results. Missing/unreadable proof still blocks apply; no automatic replay.
Live empty-page shape unverified. Extension152/root144; bot unchanged.

### 2026-12-19 — Connect mail case controls to full reader and AI workflow
Owner requests completing the existing /mail case integration. Read email now uses
the established full mail_read port (HTML/inline text normalization), with ephemeral
text pages rather than the short sync snapshot. Add AI reply from the selected exact
case into existing private reply-board preparation and return its bound card link.
Repeat clicks reuse reviewed/in-flight/uncertain cases; no automatic sending.
Root145/bot47, client152 unchanged. Live metadata shows inbox ready but reply channel
lacks explicit everyone ViewChannel deny. ACL changes remain owner action pending
explicit approval; do not disable the existing publication privacy guard.

### 2026-12-19 — Close persistent Inbox email as read
Owner requests a quick Close button that marks the actual Gmail email read. Applies
to persistent Inbox email cards only; the existing case-status Close remains local.
Label: Close · mark read. Owner-bound click is confirmation. New additive mail_mark_read
v1 command validates configured mailbox/profile/exact message+thread, removes only
UNREAD from that message; never thread-wide, send, archive or trash. No new scope.
Newer messages remain unread. Confirmed result records an exact-message local receipt
and dismisses the card; stale in-flight snapshots cannot reopen it. A fresh Gmail
unread scan may reopen it if explicitly unread again. Uncertain results retain Inbox
and are not automatically replayed; restart requires a new owner click.
Bot48/root146/client153; bot capability check requires mail_mark_read before enqueue.
Renderer version refreshes existing cards in place. No live Gmail mutation used in tests.

### 2026-12-19 — Compact Discord mail workspace
Owner approves one persistent private emails panel with five short new-email rows,
counts, exact-message dropdown and private paginated filters. Subjects/display names/
parcel references require the existing owner-only channel resolver before publication;
no full body or raw sender address on the panel. Stable message/thread choices reject
stale selections. Choosing a case loads full text privately, with AI/parcel/wait/read
primary controls; no per-email Inbox posts or automatic full-source hydration.
AI channel holds compact active drafts: excerpt, verified facts/time, draft; original
and earlier context open privately. Existing exact stored bot Inbox bindings and sent
bindings retire safely, not by a broad channel purge. Confirmed sent records remain
for history; completion does not close a newer inbound message. Local Complete retires
same-source review/needs_input drafts while uncertain/inflight states remain visible.
Read is Gmail state; Complete is local work resolution. Waiting stores reason and
relative follow-up hours (0.25–720), shows due timestamp/overdue count and sorts earliest
first. No unsolicited reminder messages. Explicit working/waiting/completed cases
remain available after Gmail read; unseen inbound resets local status. Old unprocessed
read cache never joins New. Existing read-state receipts and send confirmation remain.
Root147/bot49; extension153 unchanged. Existing channels/ACL unchanged.

Compact rollout also found a retained AI draft whose exact Discord message returns
Unknown Message10008. Recover that binding only after this definitive fetch/edit
response; persist new publication intent first. Permission/network/wrong-author or
uncertain send failures do not permit duplicate replacement or new AI generation.

### 2026-12-19 — Mail panel status spacing
Owner requests more room around emoji/status rows. Add a blank line between the two
status rows, en-spaces around their group separators and a separate optional overdue
line. No queue, message content, action, access or durable marker changes.

### 2026-12-21 — Skip confirmed zero sender counters
Owner confirms that protected senders with no parcels must not block ordinary
Pending reschedule. Exact 0/0 Total/Pending cells need no list-link validation or
request, including placeholder links and nonzero row tokens. Existing account
membership and explicit empty-parent proof remain required. Nonzero/unknown/failed
sources stay protected; no automatic live retry. No change to tomorrow date policy.
The current incident reports LIST_FORMAT/account-dashboard for the third account;
zero-link rejection is reproduced synthetically, actual private markup unverified.

### 2026-12-21 — No separate empty sender report
Owner requests omitting per-sender reports when no parcels exist. Publication skips
only successfully validated all-zero counts and no rows. Errors remain unavailable;
failed, unchecked or excluded-only nonzero results remain reportable. Existing dated
snapshots retain their original12h expiry; no broad deletion or TTL extension.
Applies to sender scan/recovery publication, without changing protected-sender rules,
reschedule plans or the aggregate reschedule report. Root150/bot51/client154 unchanged.

### 2026-12-21 — Робочий день на чинній панелі депо

Власник погодив український макет із шістьма кнопками в depot-overview-🔖.
Зберігаємо одне повідомлення. «Почати день» запускає чинні перевірки пошти,
Pending і відправників послідовно. Повторне натискання під час роботи не додає
другу серію. «Оновити» перевіряє зв’язок і перечитує збережені результати.
Автоматичне оновлення картки залишається щохвилинним.

Непрочитані — повідомлення Inbox, включно з кількома в одній розмові. Час
повернутися — розмови Waiting з настанням строку. Попередні задачі — активні,
створені до початку поточного дня за часом Дубліна. У Pending діє чинний
фільтр фізичних посилок у депо понад 48 годин. Підтверджені порожні списки
відправників не показуємо. Рішення реалізації для свіжості даних — до 5 хвилин
для пошти при двохвилинному опитуванні й до завершення чинного 12-годинного
строку для списків. Після зміни дати в Дубліні потрібні сьогоднішні результати.

«Мої задачі» відкриває приватну чергу оператора, загальну статистику, перехід
на дошку, перевірку Pending і синхронізацію водіїв. «Пошта» та «Pending»
відкривають приватне посилання. За відсутності чинного Pending кнопка запускає
перевірку. «Підсумок дня» і його DPD PDF використовують ті самі збережені
показники. Огляд не надсилає листів і не змінює дат доставки.

### 2026-12-22 — Правила базового Collection із листа

Власник описав ручний процес і надав скріншоти. Це уточнення вимог і планування.
Жодного реального бронювання чи нової реалізації цей запис не підтверджує.

Погоджені правила для першого варіанта
- Підтримуються базові запити з Label type Prelabeled.
- Account шукаємо в назві Gmail-мітки або тексті листа й підтверджуємо точним
  збігом у виборі клієнта Dashboard. При відсутності чи суперечності потрібен оператор.
- Address Key Collection підтягує стандартне місце забору.
- Вказаний клієнтом інший пункт чи кілька Eircode потребують окремої обробки.
  Власник покаже цей процес пізніше.
- Ready by та Closed at беремо із запиту. За відсутності використовуємо 09:00 і 17:00.
- No of Parcels та Weight (Kg) заповнюємо значенням 1 за явною вказівкою власника.
  Це значення для форми, вони не доводять фактичну кількість чи вагу вантажу.
- Забір з іншого місця з доставкою до бізнесу передаємо на ручну обробку.
- Кандидати маршруту отримуються через Eircode і Find біля Nearest Route.
  Оператор хоче обирати водія в Discord і зберігати історію призначень.
- Для базового номера 9 власник навів маршрути 109, 209, 309, 409, 509, 609
  з понеділка по суботу відповідно. Скриншот містить окремі Route ID та Driver ID.

Пропозиція реалізації
Готуємо чернетку, показуємо адресу й дату, оператор обирає водія, після цього
підтверджуємо Save. Номер дня визначаємо за датою Collection у Europe/Dublin.
Зберігаємо окремо дату, маршрут, Driver ID, адресу, джерело запиту й підтверджений
номер Collection. Повторний лист та повторне натискання не повинні створити дублікат.
Прив'язка account + точна адреса + базовий маршрут є підказкою для наступного
запиту, остаточне призначення перевіряємо на дату забору.

Невідоме для дослідження
Вміст і контракт відповідей Network для пошуку account, адреси, Nearest Route,
Save та перевірки результату. Назви на скріншотах не доводять формат усіх відповідей.
Потрібно уточнити доступність маршрутів на майбутню дату, заміни водіїв і ознаку
успішного Save. Правила неділі та пізніх запитів на сьогодні ще не визначено.
Історичні цитати Gmail не повинні підміняти дату чи побажання актуального запиту.

### 2026-12-23 — Collections відкладено

За прямою вказівкою власника Collections перенесено в roadmap як S09-36
зі статусом blocked до окремого поновлення. Правила 2026-12-22 збережено.
Дослідження Network, автоматизація та реальні бронювання не запускаються.

### 2026-12-23 — DPD Ireland map/POD image only

Owner approved the image design without its navigation strip and explicitly kept
existing reports unchanged. The local image adapter now frames the real map/POD
with a DPD Ireland header, flag, section headings and legend on white. No link-like
controls, generated map/photo evidence or demo identifiers are inserted. Missing
media uses neutral unavailable text. Complete images, attribution and orientation
remain preserved; source metadata is removed. PDF, copy-ready text and its real
navigation URLs are unchanged. Extension and queue contracts are unchanged.

### 2026-12-23 — Match the PDF report to DPD Ireland image styling

The owner subsequently expanded the approved styling to the PDF report. This
supersedes only the earlier instruction to leave PDF appearance unchanged.
White pages, DPD logo with Ireland label/tricolour, red separators, green section
accents and DPD Assistance footer now match the image. Existing facts, full media,
text layout, navigation/telephone/credit links and long-address pagination remain.
The plain-text report and source-data workflows are unchanged.

### 2026-12-24 — Pending: ordinary list, earliest CAD and missing-CAD alerts

Owner explicitly replaces the previous current-stay reset policy:
- Read only My Depot ordinary Pending (P). Never fetch PA/Pending Alert or require
  its link. A confirmed zero P count is empty even when PA is nonzero.
- Age is elapsed time since the earliest CAD of the exact physical parcel at our
  depot across its whole available history. Delivery attempts/returns/other-depot
  movements never reset this date. CAD at another depot is not an arrival source.
  The existing strict >48h age threshold remains; it is not continuous time onsite.
- Return to Depot / Returned to depot and Optimized/Optimised for next day without
  a later local CAD create a separate missing-CAD alert at any age, including unknown.
  It means locate and verify the parcel, not proven loss or confirmed depot presence.
  A different parcel's CAD cannot clear it. A later departure, delivery or move to
  another depot supersedes the older alert. A new qualifying return starts a new check.
- Alerts appear first in private list/PDF, with separate count on Pending/workday.
  Normal aged count still requires confirmed depot presence. Never double-count the
  alert queue as physically confirmed stock. Metadata includes trigger and timestamp.
- Result snapshot v4 and client155+ gate isolate this change. Retained v1-v3 snapshots
  are retired, never reinterpreted. Request version remains1; access/queue lifecycle
  and bounded partial scans remain unchanged. Other unrecognised scan names still
  require verified source examples before adding semantics.
