# Testing strategy

Цей документ пояснює, які ризики перевіряють тести DPD Assistance, де вони
зберігаються та як додавати нові сценарії. Це жива карта покриття, а не копія
тестового коду.

Історична початкова базова лінія: **63 автоматизовані тести у 19 файлах**. Актуальні результати — у CURRENT та evidence задач. Усі вони працюють
локально без корпоративного ПК, живої depot-сесії, Discord або Firestore.

## Принципи

1. Тестуємо ризик і поведінку, а не кожен рядок коду.
2. Один тест має доводити один зрозумілий сценарій.
3. Тест імпортує production-функцію; копіювати її реалізацію в тест заборонено.
4. Тести детерміновані: однаковий вхід завжди дає однаковий результат.
5. Для parcel-даних використовуємо лише синтетичні або анонімізовані fixtures.
6. Не вгадуємо невідомий depot-формат. Спершу підтверджуємо його, потім фіксуємо
   анонімізованим regression-тестом.
7. Небезпечні або неоднозначні дані мають завершуватися fail-closed: краще
   `null`/`error`, ніж дія над неправильною посилкою.

## Як запускати

Повний набір:

```sh
npm test
```

`npm test` передає Node явний набір `test/*/*.test.js`, `test/*/*.test.mjs` і
`tools/tests/*.test.mjs` та preload `test/helpers/noNetwork.js`. Preload замінює
`fetch` на guard: будь-який не підмінений тестом запит відхиляється з кодом
`TEST_NETWORK_BLOCKED`. Явний перелік потрібен, бо Node 20 інакше запускає кожен
`.js` у `test/`, і helper-модулі рахувались би як «ok» без жодного тесту.
Новий тест кладіть на один рівень: `test/<група>/<назва>.test.js`.

Одна група (із тим самим guard):

```sh
node --test --import ./test/helpers/noNetwork.js test/depot/labelBarcode.test.js
```

Один сценарій за назвою:

```sh
node --test --import ./test/helpers/noNetwork.js --test-name-pattern="damaged consignment" test/depot/labelBarcode.test.js
```

Повний quality gate перед комітом:

```sh
npm run lint
npm test
npm run build
git diff --check
```

## Структура

```text
test/
├── bot/
│   ├── barcodeProgress.test.js Discord progress rendering and throttling
│   ├── commands.test.js     Discord command contract
│   ├── messageFormat.test.js Spaced, emoji-labelled summaries and result rows
│   ├── render.test.js       Discord parcel-card presentation
│   └── validation.test.js   Discord depot-command input validation
├── depot/
│   ├── barcodeReader.test.js ZXing reader-state adapter
│   ├── fastBarcodeReader.test.js WASM-first decoder and safe fallback
│   ├── depotScript.test.js   Direct label reschedule target boundary
│   ├── depotTarget.test.js   Depot tab/origin rule and in-page origin guard
│   ├── driveLabels.test.js   Drive adapter: every request in dry-run vs live
│   ├── labelBatch.test.js    Label batch orchestration and write boundaries
│   ├── labelBarcode.test.js  DPD barcode domain parsing
│   ├── labelName.test.js     Drive label filename rules
│   ├── labelVerifier.test.js Shared exact depot target collection
│   ├── lookup.test.js        Depot lookup input normalization
│   ├── monthFolders.test.js  Drive folder planning and dry-run safety
│   ├── podImage.test.js      POD photo fetch from the extension, safe errors
│   └── rescheduleRecovery.test.js Local retry queue and result reconciliation
├── fixtures/
│   └── gmail-labels.json    Synthetic Gmail labels/messages ("synthetic": true)
├── workflow/
│   └── replyPolicy.test.js  Owner Gmail reply policy (draft/review/blocked)
├── gmail/
│   └── labels.test.js       Gmail label transport: status, auth, exact payload
├── helpers/
│   ├── networkGuard.js      Shared blocked fetch (no side effects)
│   ├── noNetwork.js         npm test preload: global network ban
│   ├── harness.js           Per-test fake fetch routes, chrome storage/identity
│   ├── fixtures.js          Fixture loader that rejects real-looking data
│   └── harness.test.js      Harness guard, isolation and fixture validator
├── queue/
│   ├── barcodeExecutor.test.js Discord Drive-label orchestration
│   ├── executor.test.js     Queue validation and command boundary
│   ├── labelScanJob.test.js  Popup label scan job record and sender rules
│   ├── labelScanRoutes.test.js Background job routes: one job, accept, boot, orphans
│   ├── runtimeStorage.test.js Offscreen-to-background recovery storage bridge
│   └── taskProgress.test.js PII-free coalesced progress transport
├── tooling/
│   ├── build.test.mjs       esbuild one-off/watch plan and dist boundary
│   └── checks.test.mjs      tools/checks.mjs gate runner and CI workflow policy
└── utils/
    └── errors.test.js       Safe outbound error messages
```

Тест лежить поруч із групою відповідальності production-модуля. Новий великий
модуль отримує власний test-файл; не складаємо всі сценарії в один загальний файл.

## Поточне покриття

### `test/bot/barcodeProgress.test.js`

**Discord renders a bounded PII-free progress bar**

- Перевіряє режим, `current/total`, відсоток, етап і elapsed seconds в одному
  редагованому ephemeral-повідомленні.
- Доводить, що renderer не потребує consignment, ConsId, filename або token.
- Окремий сценарій обмежує частоту проміжних Discord edits, але завжди пропускає
  останнє фото та початок reschedule.

### `test/bot/commands.test.js`

**Discord command schema includes the three expected commands**

- Перевіряє, що бот публікує команди `reschedule`, `find` і `todo`.
- Фіксує options усіх чотирьох reschedule modes і доводить, що єдина live-згода
  — явне `dry_run:false`, без окремого `confirm_live`.
- Захищає від випадкового видалення або перейменування команди під час рефакторингу.
- Fixture не потрібен: тест читає справжній command schema з production-коду.
- Не перевіряє реєстрацію команд у Discord API або permissions у живому guild.

### `test/bot/messageFormat.test.js`

**Bot replies read well on desktop and phone without changing their data**

- Підсумок `A | B: 1 | …` стає заголовком і окремими рядками з емодзі
  (🟢 Дозволено, ⏭️ Пропущено, ⚠️ Перевірка, ❌ Помилки, 🗓️ Дата).
- Рядки посилок — текст з номером, дією, статусом і причиною на окремому рядку, без
  блоку коду; невідомий або ворожий текст екранується (без bold/посилань).
- Сторінки reschedule і звичайні відповіді не перевищують 2000 символів; задовгий
  текст повертається до компактного блоку.
- `render.test.js` перевіряє палітру кольорів статусів і відступи картки `/find`.

### `test/bot/validation.test.js`

**Manual reschedule input requires an explicit parcel number and real future date**

- Відхиляє bare 8-digit input, але приймає 9 цифр із legacy marker та звичайні
  14 цифр.
- Відхиляє неможливу календарну дату й дату в минулому до створення queue task.
- Імпортує production validation module без запуску Discord client.
- Не замінює повторну authoritative validation у extension/depot executor.

### `test/bot/render.test.js`

**The private parcel card renders full recipient details and CAD location**

- Перевіряє повну приватну parcel-картку: recipient, mobile, Eircode, address і
  scan history у форматі `Bay:32 Seq:5`.
- Захищає погоджений операторський формат від регресії та повернення старого
  запису `B32/#5`.
- Використовує повністю синтетичну людину, адресу й consignment.
- Не перевіряє реальну Discord-відповідь, ephemeral visibility або route-map API.

### `test/depot/barcodeReader.test.js`

**DPD barcode reader enables only formats confirmed by the label audit**

- Фіксує production allowlist як PDF417 + Code128.
- Не дозволяє непідтвердженому DataMatrix або загальному ZXing format-набору
  непомітно повернутися в decoder.
- Контракт ізольований від DOM і ZXing adapter, тому тест працює у звичайному Node.

**Barcode windows preserve the configured ZXing reader state**

- Перевіряє, що кожен crop/rotation проходить через `decodeWithState()` після
  одноразового `setHints()`, а `reset()` викликається після спроби.
- Захищає дозволений список PDF417/Code128 від скидання до всіх ZXing
  formats і прибирає сторонні ITF, Code39 та Micro QR candidates.
- Використовує мінімальний fake reader; DOM, canvas і приватні фото не потрібні.
- Не доводить реальну image accuracy — це перевіряє private label audit.

**Expected ZXing misses do not flood the operator console**

- Приглушує тільки точний внутрішній warning ZXing для звичайної невдалої
  crop/rotation-спроби та зберігає всі сторонні warning.
- Перевіряє fake reader без фотографій, barcode payload або персональних даних.

### `test/depot/fastBarcodeReader.test.js`

**Valid WASM result skips the expensive legacy reader**

- Доводить, що exact DPD candidate з швидкого reader повертається без 30
  JavaScript crop/rotation-спроб.
- Використовує синтетичний barcode і injected ports; WASM та приватне фото не
  завантажуються в unit-тесті.

**Invalid or failed WASM result retains the proven fallback**

- Перевіряє окремо нерозпізнаний результат і технічну помилку WASM.
- В обох випадках викликається попередній ZXing reader, тому новий fast path не
  перетворює складне фото на втрачений файл.

### `test/depot/labelBarcode.test.js`

**Code128 keeps the parcel digit separate from the consignment number**

- Перевіряє поділ 9-значного consignment і номера фізичної посилки.
- Захищає multi-parcel consignments: parcel `2` не стає частиною tracking number.
- Використовує синтетичний Code128 payload із підтвердженою структурою.
- Не перевіряє зчитування пікселів камерою або checksum самого barcode.

**Code128 requires the confirmed 28-character DPD layout**

- Перевіряє рядки на один символ коротші й довші за підтверджені 28 символів.
- Очікує `null`, щоб parser не приймав лише валідний префікс довшого payload.
- Межа підтверджена 64 DPD Code128 records у повторному приватному label-аудиті.
- Не перевіряє checksum: його перевіряє ZXing до виклику `parseBarcode()`.

**Legacy Code128 card adds the explicit eight-digit lookup marker**

- Парсить лише exact synthetic layout `8 digits/positive parcel`.
- Додає leading-zero marker до consignment, зберігаючи parcel окремо.
- Ті самі 8 цифр без `/parcel` відхиляються, щоб не розширювати parser випадковим
  коротким числом.
- Реальний номер і фото owner-provided картки не входять у test fixture.

**PDF417 reads a confirmed anonymized DPD record**

- Перевіряє routing, поле `[4]` і parcel number у semicolon-record.
- Fixture походить із локально декодованого реального DPD PDF417, але всі
  значення анонімізовані; з 31 поля збережено лише потрібний parser-префікс.
- Захищає підтверджений формат без збереження customer PII чи tracking data.
- Не доводить структуру всіх 31 полів і не тестує ZXing image decoding.

**PDF417 rejects a damaged consignment field**

- Перевіряє запис, де routing виглядає валідним, але canonical field `[4]` має
  лише 5 цифр замість 9.
- Очікує `null`, щоб пошкоджений barcode не запустив lookup або depot-дію над
  потенційно чужою посилкою.
- Використовує синтетичну пошкоджену версію анонімізованого fixture.
- Не визначає, чи можна відновити пошкоджений barcode іншим decoder-проходом.

**PDF417 rejects contradictory consignment numbers**

- Перевіряє PDF417, де routing і canonical field `[4]` окремо містять валідні,
  але різні 9-значні consignment numbers.
- Очікує `null`: parser не має права самостійно вибирати одну з двох посилок.
- Захищає lookup і майбутні depot-дії від неправильної цілі після часткового
  пошкодження або помилкового декодування.
- Не змінює fallback для запису, в якому routing взагалі не розпізнаний; це
  окремий сценарій, який потребує власного рішення й тесту.

**PDF417 restores the full parcel number when Code128 wraps parcel 10 to 0**

- Відтворює підтверджений приватним аудитом порядок: Code128 для parcel `10`
  спочатку дає однозначний суфікс `0`, а PDF417 потім дає повне число `10`.
- Перевіряє, що PDF417 оновлює не лише preferred format, а й physical parcel.
- Захищає Scanning History і depot lookup від показу `parcel 0` замість `10`.
- Обидва barcode payloads синтетичні; ім'я та дані реального файла не збережені.

**PDF417 without routing cannot overwrite an exact Code128 parcel**

- Відтворює PDF417 із валідним consignment, але без розпізнаного routing, поруч
  із Code128 для parcel `2` того самого consignment.
- Перевіряє обидва порядки candidates, щоб результат не залежав від першого
  успішно декодованого crop/rotation.
- PDF417 залишається preferred format, але його невідомий parcel не перекриває
  точний Code128 parcel `2`.

**PDF417 without any exact parcel source cannot select a depot lookup target**

- Перевіряє валідний PDF417 consignment без routing і без matching Code128.
- Parser зберігає номер для діагностики, але повертає `parcel: null`, а safety
  boundary не допускає candidate до depot `verify()`.
- У production такий файл іде на наявний шлях `unknown-*`, без вигаданої одиниці.
- Не змінює випадок, де matching Code128 дає точний parcel.

**Contested barcode numbers cannot select a depot lookup target**

- Створює два валідні синтетичні Code128 з різними consignments на одному фото.
- Перевіряє, що діагностичний winner має `contested: true`, але safety boundary
  не передає жоден із номерів у depot `verify()`.
- У production такий файл отримує `unknown-*`, а contested marker зберігається
  для оператора; сильніший за кількістю reads candidate не обирається мовчки.
- Не тестує Drive API move/rename; тест захищає чисте доменне рішення перед ним.

### `test/depot/labelName.test.js`

**Label filenames preserve the exact physical parcel number**

- Перевіряє узгоджений filename contract для parcel `1`, `2` і `10`.
- Parcel `1` не має зайвого суфікса, `2` стає `-p02`, а двозначний `10` не
  обрізається до `0` і стає `-p10`.
- Використовує синтетичний consignment та перевіряє нормалізацію `.JPG` → `.jpg`.
- Не звертається до Drive і не перейменовує реальний файл.

**Duplicate label photos receive the next free filename**

- Імітує вже наявні базову назву та копію `-2` для того самого parcel.
- Очікує наступну вільну назву `-3`, щоб Drive move/rename не створив колізію.
- Також перевіряє, що справді вільна назва залишається без зайвого суфікса.
- Використовує лише `Set` синтетичних назв і не звертається до Drive API.

**Number-first names (owner amendment 2026-11-04)**

- `labelName.test.js`: `123456789_p01_2026-08-31.jpg`, `_p10_`, без номера посилки —
  без `_pNN`, `unknown-007_…`, дублікати `-2/-3`. `labelBatch.test.js` розпізнає вже
  названі файли в обох форматах; `monthFolders.test.js` продовжує нумерацію unknown з
  обох форматів.

**Irish filing day and explicit date errors (G_DRIVE_POLICY)**

- `dateOf` дає ірландський день завантаження: літо (IST), зима (GMT), межа переходу на
  літній час; відсутня/неможлива дата → помилка, а не сьогодні чи обрізаний рядок.
- `labelBatch.test.js`: фото без дати не завантажується й не перевіряється; уже названий
  файл зберігає назву лише при збігу свіжого номера, інакше `name-mismatch` без руху;
  однаковий набір фото двічі дає однакові назви (known, -pNN, -N, unknown).

**Unreadable labels and file dates**

- Нечитабельний barcode дає `unknown-007` з нулями й extension у нижньому
  регістрі; файл без extension отримує `.jpg`.
- Дата файлу — день створення в Drive (`dateOf`), без переформатування.

### `test/depot/depotTarget.test.js`

**Depot code runs only on the depot origin and never posts elsewhere**

- Таблиця URL: лише `http://*.interlink.local` без `user:pass@`; відхиляються https,
  голий `interlink.local`, `interlink.local.evil`, підрядок у path/query, `chrome://`.
- Активна вкладка: відсутня, без URL, з чужим host — помилка до ін'єкції.
- `depotMain`/`depotLookup` відтворюються з тексту функції (як у Chrome) і на чужій
  сторінці повертають «unexpected origin» без жодного запиту.
- Quick search з `form.action` іншого origin не надсилає номер; свій origin — POST.
- Суміжно: `depotScript.test.js` — reschedule з чужим form action не робить POST
  (0 save, 1 error); `executor.test.js` — вкладка, що пішла з depot після
  `tabs.query`, не отримує ін'єкцію.
- Не перевіряє справжній Chrome, реальні depot URL/path і iframe.

### `test/depot/driveLabels.test.js`

**Drive adapter sends only GET requests to Drive in dry-run**

- Synthetic Drive і depot через fake `fetch`; записуються method і URL кожного запиту,
  невідомий запит — помилка.
- Відсутні `YYYY/MM`: dry-run не робить POST/PATCH, preview має шлях і назву без
  вигаданого folder id.
- Наявна папка й колізія назв: план `-p02-2` і `unknown-005`, жодної мутації Drive.
- Depot lookup POST у dry-run дозволений; Drive mutation — ні (розрізняються за host).
- Live: list → download → verify → створення року й місяця → один PATCH з
  `addParents`/`removeParents`.
- Мутації «прибрати `dryRun` з resolver/batch» ловляться (S01-01 evidence).
- S04-02: план має `fileId`/`source`/`policyVersion`; live з іншою версією, назвою,
  папкою або кошиком — без PATCH (`stale-drive-item`); однойменний файл у папці місяця —
  без PATCH (`name-collision`). `labelBatch.test.js`: фото з кількома номерами без
  depot-перевірки йде як `unknown` з `review`; `barcodeExecutor.test.js`: «Фото на
  перевірку: N» і жодної цілі reschedule.
- Не перевіряє справжні права Drive, ZXing і FileReader у браузері.

### `test/depot/monthFolders.test.js`

**Dry-run folder planning never creates missing Drive folders**

- Імітує відсутню річну папку та записує виклики fake Drive adapter functions.
- Очікує лише read-only `find`; `createFolder` і `listNames` не викликаються.
- Повертає віртуальний шлях `YYYY/MM`, щоб preview усе одно показував майбутню
  назву без будь-якого запису в Drive.
- Не перевіряє OAuth або HTTP; тест захищає доменну оркестрацію dry-run.

**Live folder planning creates the hierarchy and resumes unknown numbering**

- Перевіряє точний порядок `find → create` для року та місяця у live mode.
- Після створення місячної папки читає її назви й знаходить найбільший
  `unknown` index, щоб наступний файл не почав нумерацію з `001`.
- Зберігає всі наявні назви у `taken`, тому наступний filename collision можна
  безпечно вирішити через `makeUnique()`.
- Використовує fake adapter callbacks; реальний Drive не змінюється.

**Month folder state is reused for every photo in the same batch month**

- Запитує дві різні дати одного місяця й очікує той самий cached state object.
- Перевіряє, що зміни `unknown` і `taken` після першого фото бачить друге фото.
- Drive `find/list` callbacks виконуються лише один раз для всього місяця;
  `createFolder` для вже наявних папок заборонений fake-функцією.
- Не перевіряє cache між окремими запусками — він навмисно живе один batch.

### `test/depot/labelBatch.test.js`

**Dry-run label batch plans a verified file without moving it**

- Проганяє одну синтетичну фотографію через повний batch flow: load, barcode
  selection, depot verification, filename planning і result reporting.
- Очікує правильний planned path із parcel `2`, але `movePhoto` має 0 викликів.
- Planned name додається у shared `taken`, тому кілька фото в одному preview
  отримають ті самі collision-safe назви, що й у live mode.
- Provider ports є fake-функціями; DOM, OAuth, Drive і depot session не потрібні.

**Depot-rejected barcode is filed under the next unknown name**

- Дає batch валідний синтетичний Code128, але fake depot verifier повертає false.
- Перевіряє, що live move отримує `unknown-008`, а не decoded consignment filename.
- Result не експонує відхилений номер (`number: null`) і зберігає шлях для
  ручного пошуку фотографії оператором.
- Реальний depot і Drive не викликаються; move та verify є контрольованими ports.

**Verified live label is moved once with its exact parcel filename**

- Проганяє matching Code128/PDF417 для synthetic parcel `10` через live batch.
- Depot verifier підтверджує consignment, після чого `movePhoto` викликається
  рівно один раз із місячною папкою та filename `-p10`.
- Result і shared `taken` отримують ту саму точну назву, яку одержав move-port.
- Не викликає реальний Drive/depot; тест перевіряє orchestration contract.

**Legacy eight-digit card reaches verification with its zero marker**

- Проганяє synthetic short Code128 через production barcode selection, exact
  boundary, depot verifier port, filename planning і live move port.
- Verifier та result отримують `0 + 8 digits`, а filename зберігає marker і
  точний physical parcel suffix.
- Доводить, що коротка картка не стає `unknown` до depot lookup.
- Drive, depot та owner-provided фото не викликаються і не читаються.

**Consignment without a physical parcel number still reaches depot verification**

- Дає batch однозначний synthetic PDF417 із consignment number, але без routing,
  з якого не можна надійно визначити physical parcel number.
- Перевіряє, що consignment усе одно доходить до точного depot verification і
  планується під filename без `-pNN`; номер parcel є metadata, а не умовою reschedule.
- Тест працює в dry-run із fake ports і не звертається до Drive або depot.

**Batch contains photo failures but stops immediately on a fatal depot failure**

- Перше синтетичне фото падає під час load, отримує власний error-result, а
  наступне фото все одно проходить повний dry-run flow.
- Окремий fatal depot error передається назовні та зупиняє batch до
  завантаження другого фото.
- Захищає від двох крайнощів: один поганий файл не валить batch, але недоступний
  depot не перетворює всі наступні фото на помилкові `unknown-*`.
- Помилки, barcode та provider ports повністю синтетичні.

### `test/depot/labelVerifier.test.js`

**Label verifier caches exact depot targets and deduplicates one consignment**

- Проганяє synthetic depot probe та повторний lookup одного consignment через
  production collector, спільний для popup і Discord.
- Очікує один lookup для повтореного номера й один exact `{consNumber, ConsId}`
  target незалежно від кількості фізичних parcel-фото.

**Label verifier stops the batch when the depot did not give a real answer**

- Повертає response, який не є ні exact match, ні чесним `N matches`.
- Очікує fatal error, щоб недоступне депо не перетворило весь Drive batch на
  `unknown` і не продовжило автоматичні дії.

### `test/depot/rescheduleRecovery.test.js`

**Live targets are persisted and merged without losing a same-day failed batch**

- Додає два synthetic exact targets окремими live batches і дублює один із них.
- Перевіряє дедуплікацію за внутрішнім `ConsId`, відкидання malformed target та
  збереження попередньої невдалої черги під час наступного Scan Drive Labels у
  той самий processing day.

**A previous-day recovery batch expires instead of moving to a new tomorrow**

- Зберігає synthetic batch із датою попереднього дня та читає його наступного.
- Очікує порожній список і фізичне видалення storage key до depot execution.
- Захищає від автоматичного перенесення вчорашніх errors на нову дату.

**Total or indeterminate depot failure keeps every target for retry**

- Передає повний збій без parcel-results і контрольований `__error`.
- Доводить, що жоден exact target не зникає, якщо немає підтвердженого результату.

**Confirmed and skipped targets clear while errors remain recoverable**

- Імітує частковий batch: один `CHANGE_DATE`, один `ERROR`, а потім `SKIP`.
- Підтверджені та свідомо пропущені записи видаляються; помилки залишаються до
  повторної спроби. Після очищення останнього запису storage key видаляється.
- Усі storage/depot значення синтетичні; Chrome, Drive і жива depot-сесія не потрібні.

### `test/depot/depotScript.test.js`

**Label dry-run uses exact verified targets without reading Pending List**

- Передає direct target із synthetic consignment та внутрішнім `consId` у
  `depotMain(mode: labels)` і очікує dry-run package без DOM.
- Node test не має `document` або depot page: будь-яка спроба відкрити Pending
  List завершила б тест помилкою.
- Дублікат того самого `consId` обробляється один раз.
- Synthetic leading-zero target приймається як валідний exact marker і не
  втрачається на межі reschedule.
- Не виконує live reschedule POST; це окремий manual E2E крок.

**Invalid exact label targets are rejected before depot access**

- Передає невалідний consignment і нечисловий внутрішній `ConsId` у label mode.
- Очікує порожній результат із контрольованим warning до будь-якого DOM або
  depot-запиту.
- Захищає exact-target boundary від пошкоджених або підмінених аргументів.
- У тесті немає реального tracking number, `ConsId`, session або мережі.

**CAD and label targets share the same PENDING reschedule rules**

- Запускає справжній `depotMain()` окремо в CAD і labels mode проти повністю
  synthetic depot documents та мережевих відповідей.
- Для одного статусу `PENDING` обидва режими мають однаково виконати
  `CHANGE_DATE` і повернути той самий parcel result.
- Додатково доводить різницю лише у selection: CAD читає Pending List один раз,
  labels не читає його взагалі.
- POST залишається локальним fake-port; живий depot, session та customer data не
  використовуються.

**GOODS HELD without qualifying notes never reaches reschedule**

- Подає exact label target зі статусом `GOODS HELD`, але без підтверджувальної
  depot note, потрібної чинному правилу.
- Очікує `SKIP`, нуль змінених посилок і нуль звернень до reschedule form.
- Захищає fail-safe поведінку: неоднозначну GOODS HELD посилку лишає оператору,
  а не змінює її дату автоматично.
- Усі сторінки та значення синтетичні; live depot POST не виконується.

**GOODS HELD with today qualifying note reaches reschedule once**

- Формує synthetic depot note `Del. date changed ... TO <сьогодні>` у тому самому
  локальному форматі `DD/MM/YY`, який читає production rule.
- Очікує `CHANGE_DATE`, одну змінену посилку й рівно одне відкриття reschedule
  form — позитивну половину спеціального GOODS HELD правила.
- Дата обчислюється під час тесту, тому fixture не застаріває наступного дня.
- Живий depot, customer data та справжні ідентифікатори не використовуються.

**Friday reschedule submits the following Monday**

- Фіксує synthetic clock на п’ятниці 28/08/2026 і запускає справжній live-path
  `depotMain()` проти локальних fake responses.
- Читає сформоване тіло Save-запиту й очікує `arranged-date=31/08/2026`, тобто
  субота та неділя пропущені.
- Захищає фактичний outbound payload, а не лише проміжне обчислення дати.
- Запит перехоплюється тестом; жодного мережевого або depot-запису немає.

**Reschedule skips an Irish bank holiday**

- Фіксує synthetic clock на 16/03/2026, безпосередньо перед St Patrick's Day із
  production holiday set.
- Перевіряє outbound `arranged-date=18/03/2026`, а не святкове 17/03.
- Окремо захищає holiday branch, яку weekend-сценарій не виконує.
- Save-запит перехоплюється локально; реальний depot не змінюється.

**Manual reschedule submits the exact operator-selected date**

- Фіксує synthetic clock, передає Discord-style `YYYY-MM-DD` у manual mode і
  запускає справжній fake-backed live Save path.
- Перевіряє, що outbound `arranged-date` дорівнює точній вибраній даті у depot
  format `DD/MM/YYYY`, а не автоматично обчисленому завтра.
- Manual mode використовує ті самі status classification і Save confirmation,
  що CAD та labels.
- Живий depot не викликається.

**Failed reschedule POST is reported as an error, never changed**

- Дає synthetic Save endpoint відповідь HTTP 500 після однієї спроби запису.
- Очікує `changed: 0`, `errors: 1` і parcel action `ERROR`, тому невдалий POST не
  може виглядати як успішний перенос.
- Перевіряє фактичну межу зовнішнього запису та per-parcel error handling.
- Endpoint локальний і фальшивий; справжній depot не викликається.

**Unconfirmed HTTP 200 reschedule is reported as an error**

- Повертає успішний HTTP status, але без success marker і без збереженого
  `arranged-date` у synthetic response.
- Очікує `changed: 0`, `errors: 1` і parcel action `ERROR`.
- Захищає від хибного успіху, коли transport спрацював, але depot не підтвердив
  зміну стану.
- Response повністю локальний; живий depot не викликається.

**One failed parcel does not stop the next parcel in the batch**

- Передає два synthetic exact targets: перший Save повертає HTTP 500, другий —
  підтверджений success.
- Очікує два Save-виклики, `errors: 1`, `changed: 1` та результати в початковому
  порядку: `ERROR`, потім `CHANGE_DATE`.
- Захищає per-parcel isolation: локальна проблема однієї посилки не втрачає
  решту batch.
- Усі відповіді та ідентифікатори синтетичні; живий depot не викликається.


**Cancelled OFD scan after CAD today (2026-11-04)**

- Pending, CAD сьогодні, далі два «Cancelled OFD scan» → перенесення (повтор живого
  випадку без ідентифікаторів). Після скасування — Out for delivery або Returned to
  depot → без перенесення; схожа назва «Cancelled OFD scanner» → не приймається.

**Preview separates eligible, skipped, needs-review and failed parcels (S03-04)**

- Чотири синтетичні dry-run: CAD → `CHANGE_DATE`, Goods Held → `SKIP`, невідома
  подія → `REVIEW`, збій читання → `ERROR`; лічильники не змішуються.
- Жодного читання форми, Save чи logCall; план має дату, версії календаря й policy,
  ідентичність серії та `checkedAt`; session і текст помилки не потрапляють у результат.
- REVIEW лишається в retry (`remainingRecoveryTargets`). `executor.test.js` перевіряє
  «Перевірка: N» окремо від «Помилки: N» у preview і live підсумках Discord.

**Apply reconciles, labels lost responses and allows one writer per tab (S03-05)**

- POST, що обірвався мережею: 1 запис, `ERROR` «outcome uncertain», не «Перенесено»,
  лишається в retry.
- Зайнята вкладка: live відмовляє до будь-якого читання, dry-run працює; блокування
  знімається після успіху й після помилки. `test/utils/errors.test.js` — обидва
  повідомлення доходять до оператора без заміни на загальне.
- Звірка: форма з сьогоднішньою датою (як у реальній формі) — POST з цільовою датою;
  форма вже з цільовою датою — 0 POST, `SKIP` «Already arranged…», retry завершено.
- Не перевіряє реальну поведінку depot при повторному POST і блокування між вкладками.
### `test/depot/lookup.test.js`

**Lookup requires the zero marker before searching a legacy eight-digit number**

- Передає bare synthetic 8-digit input і доводить, що він відхиляється без
  жодного Quick Search request.
- Потім передає той самий synthetic номер із leading-zero marker; production
  lookup прибирає лише маркер і відправляє в form рівно 8 цифр.
- Перевіряє реальний POST body `con-quick-search`, а не копію normalization rule.
- Owner-provided reference-card photo та надрукований на ньому номер не входять
  у fixture, документацію або Git.

**Identity-only label lookup skips unused Scanning History safely**

- Перевіряє обидва підтверджені Quick Search variants: direct detail і exact
  single-hit list; кожен повертає тільки `consNumber + ConsId` за один request.
- Один substring hit відхиляється як `0 matches`, тому швидший шлях не розширює
  автоматизацію приблизним збігом.
- Окремий regression доводить, що звичайний повний lookup і далі завантажує
  Scanning History для `/find`.

### `test/depot/podImage.test.js`

**POD photo is fetched by the extension with exact requests and safe errors**

- Точні POST на authorize і image API, `credentials: 'omit'`, Bearer з відповіді.
- Відсутній eventId/невалідний формат/немає podAuth — відмова без запиту.
- HTTP 401, відсутній токен, відсутнє фото, мережна помилка — короткі помилки
  без логіна, пароля чи токена.
- `test/depot/lookup.test.js` окремо перевіряє, що серіалізована `depotLookup`
  не містить podAuth, Authorization і викликів DPD API; `test/queue/executor.test.js`
  — що `/find` передає в ін'єкцію лише номер, а eventId не виходить у результат.
- Справжній DPD API і host permissions у Chrome не перевіряються.

### `test/queue/barcodeExecutor.test.js`

**Discord barcode live scan saves depot errors for same-day retry**

- Проганяє production offscreen orchestration через fake Drive scan, exact lookup,
  reschedule та local storage ports.
- Перевіряє, що розпізнаний consignment доходить до `depotMain(mode: labels)`, а
  parcel-level `ERROR` залишається в same-day recovery batch.
- Фото, OAuth, Drive, depot, Firestore і Discord повністю synthetic/fake.

**Discord barcode dry run previews the same exact target without local writes**

- Виконує той самий шлях із `dryRun:true` і exact target.
- Storage ports навмисно кидають помилку при будь-якому зверненні; успішний тест
  доводить, що preview не створює, не змінює і не очищає recovery state.

**Discord barcode scan reports PII-free execution stages**

- Перевіряє індикатор виконання від перевірки depot і авторизації Drive до
  читання лейблів та запуску reschedule.
- Доводить, що діагностичні події не містять OAuth token, consignment, ConsId,
  імен файлів або інших даних посилки.

### `test/queue/runtimeStorage.test.js`

**Offscreen recovery storage uses only the narrow runtime bridge**

- Перевіряє production adapter для `get`, `set` і `remove`, який передає запити
  з offscreen-документа у background service worker.
- Захищає від прямого звернення до недоступного в offscreen `chrome.storage.local`.
- Fake runtime port не використовує Chrome, Firestore, Drive, depot або реальні
  consignment identifiers.

### `test/queue/taskProgress.test.js`

**Queue progress is bounded, PII-free and coalesced**

- Пропускає до Firestore тільки дозволені етапи та чотири числові/службові поля.
- Об’єднує швидкі події, щоб progress-діагностика не стала bottleneck великого
  batch; значення обмежені розміром batch і двогодинним execution window.
- Використовує injected writer без Firebase, Discord, фотографій та parcel data.

### `test/queue/labelScanJob.test.js` і `test/queue/labelScanRoutes.test.js`

**Popup label scan runs as one background job (S04-03)**

- Запис задачі: створення, прогрес і завершення лише для тієї ж активної задачі,
  обмеження довжини й етапу, «interrupted» лише для прийнятої або осиротілої задачі.
- Кожен тип повідомлення приймається лише з власного контексту (popup, offscreen,
  background); вкладка депо чи інше розширення — ніколи.
- Маршрути: одна активна задача, конкурентні старти дають одну, недоступний runner
  завершує задачу помилкою без роботи, boot не чіпає задачу в процесі передачі.
- `listener.test.mjs`: offscreen виконує `label-scan-run` лише від background і чекає
  за задачею Discord у спільній черзі (доведено мутацією).

### `test/queue/executor.test.js`

**Invalid or unversioned tasks cannot reach a depot command**

- Перевіряє `null`, неправильну schema version, невідому command і невалідний
  consignment для `find`.
- Захищає межу Firestore queue: неперевірене завдання завершується `error` до
  виконання depot-команди.
- Використовує синтетичні queue tasks без Firebase і без живої вкладки.
- Не перевіряє transaction claim, expiry, Firestore rules або мережевий timeout.

**Manual parcel task resolves one exact target before depot dry-run**

- Проганяє production `executeTask()` із synthetic `mode: parcel` task.
- Очікує рівно два MAIN-world етапи: `depotLookup`, потім `depotMain` у manual
  mode з одним resolved `ConsId` і вибраною ISO date.
- Доводить, що command не використовує Pending List і не діє за приблизним
  збігом.
- Chrome tabs та injections повністю fake; depot і Firestore не викликаються.

**Label target lookup injects identity-only mode**

- Перевіряє, що тільки вузький label-verification bridge передає
  `{ identityOnly: true }` у production `depotLookup`.
- Manual parcel і `/find` залишаються на повному lookup; queue schema та depot
  reschedule contract не змінюються.

**Retry task uses only today's saved exact targets without Drive or barcode lookup**

- Передає production `executeTask()` synthetic `mode: retry` task і актуальний
  локальний recovery batch.
- Очікує рівно один `depotMain(mode: labels)` із saved exact target; `depotLookup`,
  Drive download та barcode reader не викликаються.
- Dry-run не видаляє recovery batch. Chrome storage, tabs та injection є fake;
  Firebase, Drive і живий depot не використовуються.

**Retry task deletes a previous-day batch without reaching the depot**

- Запускає production `executeTask(mode: retry)` зі synthetic batch попереднього дня.
- Очікує відповідь «немає errors», видалення local storage key і нуль звернень до
  depot tabs — навіть якщо task помилково надіслано з `dryRun:false`.
- Це наскрізний захист Discord retry від переносу вчорашніх посилок на нове «завтра».

### `test/utils/errors.test.js`

**Outbound errors redact URLs and sensitive query values**

- Передає однакову небезпечну помилку extension- і bot-санітайзерам.
- Перевіряє, що назва depot host, session/query values і ключ не виходять у
  Firestore, Discord або користувацьке повідомлення.
- Всі значення синтетичні; справжні URL, токени й ключі в тестах заборонені.
- Не перевіряє кожну можливу форму секрету або сторонні library stack traces.

### `test/helpers/harness.test.js`

**Tests cannot reach the network or inherit state from each other**

- Не підмінений `fetch` відхиляється guard'ом до виходу з процесу.
- `useFetch` відповідає лише на перелічені method+URL, кожен маршрут один раз,
  а решту записує як unexpected.
- Пара послідовних тестів доводить, що chrome storage, fake clock, fetch і
  pending fake timer не переходять у наступний тест.
- Валідатор fixtures вимагає `"synthetic": true` і відхиляє токени, приватні
  ключі, вбудовані зображення, raw HTML, depot host/session і не-example email.
- Обов'язкові групи `test/` не можуть бути порожніми.
- Regex-валідатор не гарантує відсутність будь-яких PII; рев'ю fixtures лишається.

### `test/gmail/labels.test.js`

**Gmail label transport sends the exact request and surfaces failures**

- `findLabelId` шукає точну назву і передає `Bearer` токен з `chrome.identity`.
- `listByLabel` повертає id і порожній список, коли Gmail не надсилає `messages`.
- `moveLabels` надсилає точний POST payload `addLabelIds/removeLabelIds`.
- HTTP 401/403 стають помилкою зі статусом; помилка identity зупиняє до запиту.
- Fake transport не перевіряє реальні OAuth scopes і pagination Gmail.

### `test/tooling/checks.test.mjs`

**Quality gate fails closed**

- Стадія з exit 7 зупиняє pipeline з кодом 7; наступні не запускаються, `PASS` не друкується.
- `# tests 0`, наявні падіння або відсутній summary — помилка навіть при exit 0.
- Відсутні dist-артефакти manifest перелічуються поіменно; source marker відхиляється.
- Зміна lockfile під час install виявляється за SHA-256.
- Workflow: лише `contents: read`, без secrets і live-команд, actions закріплені SHA.
- Не доводить, що GitHub-хмара реально виконала workflow.

### `test/tooling/build.test.mjs`

**Build plan is identical for one-off and watch, and never touches foreign files**

- Збирає тимчасову копію `src/`, `assets/`, `manifest.json` із synthetic
  `local.js` з example; приватний `src/config/local.js` не копіюється, мережі немає.
- One-off: усі entry points manifest, popup, offscreen, WASM і console helpers;
  source marker прибрано, `key` і версія manifest не змінені.
- Watch: зміна `lookup.js` оновлює той самий `dist/console/lookupConsole.js`
  без ESM `export` (до S00-02 watch його не збирав).
- Запуск з чужого cwd не видаляє його `dist/`; синтаксична помилка дає ненульовий exit.
- Не перевіряє завантаження в Chrome або serialization injected functions.

## Private label audits — 2026-08-29 / 2026-08-31

Read-only batch перевірив **69 локальних фото** тим самим browser ZXing-шляхом,
який використовує extension. 68 доданих приватних фото ігноруються Git; один
старий `label_example.png` уже відстежувався до аудиту й залишається окремим
відомим privacy-debt. За рішенням власника повторна локальна діагностика зберегла
оригінальні назви файлів, щоб проблемний label можна було знайти; цей локальний
звіт, barcode payloads, tracking numbers і customer PII не додавалися до Git.

| Метрика | До виправлення `decode()` | Після `decodeWithState()` |
|---|---:|---:|
| Оброблено фото | 69 | 69 |
| Parseable consignment | 66 | 69 |
| Unreadable | 3 | 0 |
| Унікальні consignments | 58 | 61 |
| Processing errors | 0 | 0 |
| Contested images | 0 | 0 |
| Сторонні decoded formats | Micro QR, ITF, Code39 | немає |
| DataMatrix | 0 | 0 |

## Private WASM performance audit — 2026-09-02

Read-only запуск `zxing-wasm/reader` локально перевірив усі 69 приватних фото,
не виводячи назви, payload або tracking numbers. WASM знайшов barcode у 67 фото;
усі **65/65** уже названих фото точно збіглися з очікуваним consignment. Повний
набір зайняв **9.57 с**, у середньому **139 мс** на фото, максимум **213 мс**.
Два нестандартні приклади, які fast path не прочитав, залишаються покритими
попереднім JavaScript fallback.

Підтверджена база після виправлення:

- decoder повернув лише PDF417 і Code128;
- 64 повні DPD Code128 records мали рівно 28 символів і успішно парсилися;
- один сторонній 12-символьний Code128 candidate відхилено exact-length parser;
- серед PDF417 candidates: 61 parsed і 16 rejected;
- 11 routing contradictions fail-closed повернули `null`;
- 2 parseable PDF417 candidates без routing походили з одного фото; matching
  Code128 на ньому підтвердив parcel `1`. Ще 5 раніше порахованих candidates
  були відхилені parser і не є fallback-випадками;
- PDF417 без routing більше не вигадує `parcel: 1`: matching Code128 заповнює
  parcel, а без точного джерела safety boundary направляє файл у `unknown-*`;
- повторний production-path audit після цієї зміни: 69 parsed, 69 допущені
  exact-parcel boundary, 0 відхилених;
- локальна діагностика встановила, що `parcel: 0` був parcel `10`: одноцифровий
  Code128 candidate з'явився раніше, а preferred PDF417 не оновлював parcel;
- regression test тепер вимагає, щоб повний PDF417 parcel `10` замінював
  однозначний Code128 суфікс `0` для того самого consignment;
- DataMatrix не підтвердився жодним із 69 фото.
- Тому DataMatrix видалено з production allowlist; повернути його можна лише з
  новим реальним label-прикладом і regression evidence.

Аудит підтверджує структури для regression-тестів, але не замінює E2E перевірку
Drive/depot workflow на корпоративному ПК.

## Рівні тестування

### Unit — працює зараз

Чисті функції, validation, parsing і rendering із контрольованими даними. Швидкі,
не потребують мережі та запускаються після кожної зміни.

### Integration — наступний рівень

Перевірятиме кілька модулів разом: queue contract, claim/state transitions,
Discord handler → queue payload, barcode selection і parcel rendering. Для
Firestore потрібен emulator або ізольований test-project, не production.

### E2E / manual — коли доступний корпоративний ПК

Потрібні для сценаріїв, які неможливо чесно відтворити локально:

- справжня MV3 service-worker/offscreen lifecycle;
- authenticated depot tab і `executeScript` у MAIN world;
- реальний lookup і Scanning History;
- Firestore → extension → depot → Discord повний цикл;
- dry-run/live confirmation та відновлення після timeout;
- ZXing на репрезентативній добірці приватних label-фото.

Реальні customer-дані не додаються до Git. Фото залишаються у gitignored
`labels_example/` або іншому приватному локальному сховищі; до тестів потрапляє
лише мінімальний анонімізований fixture.

## Як додавати новий тест

1. Назвати конкретну регресію або ризик, який тест має зупинити.
2. Обрати відповідну групу в `test/`; створити новий файл лише для нового модуля.
3. Імпортувати production-функцію.
4. Побудувати мінімальний Arrange → Act → Assert сценарій.
5. Додати коментар лише там, де без нього неочевидний формат або причина.
6. Не використовувати випадковий real-world payload без підтвердження й
   анонімізації.
7. Оновити цей документ, якщо з'явився новий ризик, рівень або межа покриття.
8. Підняти версію відповідного артефакту.
9. Запустити повний quality gate і зробити один логічний commit у `codex`.

## CI status

З S00-04 один runner `node tools/checks.mjs` виконує lint → test (вимагає
`# tests > 0` і `# fail 0`) → build → перевірку dist-артефактів manifest →
roadmap/doc validators → `git diff --check` і зупиняється на першій помилці з її
exit code. `--install` спершу робить `npm ci` для root і bot, перевіряє, що
lockfiles не змінились, і створює `src/config/local.js` з example, лише якщо його
немає. `.github/workflows/checks.yml` запускає саме `--install` з правами
`contents: read`, без secrets, deploy, bot start/register. Browser-тестів ще
немає: runner явно друкує `browser: NOT RUN`. Локальний PASS і хмарний run —
окремі докази.

## Workflow tooling — 2026-10-23

Комплект додає `tools/tests/` до `npm test` (з S00-03 — явним шаблоном).
Окремий запуск: `node --test tools/tests/*.test.mjs`. Тести перевіряють graph/state,
обов'язкове evidence для done, відмову для path traversal/symlink, нерозкриття
HTML/script із Markdown, локальні посилання та актуальні capabilities. Fixtures
створюються в тимчасових каталогах; зовнішні сервіси не викликаються.

Додаткові команди: `node tools/roadmap.mjs validate`, `node tools/check-docs.mjs`,
`node tools/build-start-here.mjs`. Точна кількість та результати поточного прогону
записуються в `.workflow/evidence/S00-01.json`; початкові 63/19 вище — попередня
продуктова базова лінія, а не новий підрахунок. Історичний Discord probe має назву
`.probe.mjs` і не входить у default test discovery. Його старі очікування
не замінюють актуальні product regressions.

## S09-01 — queue contract, 2026-10-26

- `test/queue/contract.test.mjs`: equality п'яти mirror exports; контрольовані
  розходження виявляються; production pending builder зберігає trusted envelope
  і розділяє requestedBy/executorUid незалежно від вкладених args.
- `test/queue/executor.test.js`: розширено чинний invalid-task тест лічильником
  доступів Chrome, invalid mode і nonboolean dryRun; додано ALL dispatch із
  безпечним default. Чинні позитивні parcel/retry тести збережені.
- `test/queue/barcodeExecutor.test.js`: invalid version/command/mode/dryRun
  відхиляються до читання ports/config; explicit null — regression RED → GREEN.
  Чинний dry-run сценарій перевіряє і true, і undefined; live/progress збережені.
- Fixtures synthetic, без Firebase/startup imports у contract suite, noNetwork
  preload для виконавців. Emulator, Chrome і живі сервіси не перевірялись.

Мінімальний запуск: `node --test --import ./test/helpers/noNetwork.js test/queue/contract.test.mjs test/queue/executor.test.js test/queue/barcodeExecutor.test.js`.

## S09-02 — Discord admission, 2026-10-26

`test/discord/admission.test.mjs` містить п'ять згрупованих synthetic сценаріїв:

- Чужий guild та depot actor без Admin: жодного queue/todo виклику.
- Реальна command schema маршрутизує всі depot modes рівно в один enqueue;
  omitted/true/false dry_run, ephemeral і barcode DM збережені.
- Усі todo subcommands працюють без Admin лише для interaction.user.id.
- Невідомі command/subcommand відхиляються до defer, не лишають завислу відповідь.
- Getter exceptions, неправильні типи actor/options, find/parcel number/date,
  todo text/number: без побічних ефектів та відображення synthetic secret marker.

Тест імпортує справжній createInteractionHandler з interactions.js; enqueue,
render і todo adapters підставлені. Index/client.login/Firebase/config не
імпортуються. RED відтворив unknown-command enqueue і uncaught getter error
після механічного extraction без зміни поведінки; GREEN після admission guards.
Чинні command-schema і validation тести збережені. Live та delivery recovery
не покриті цією задачею.

## POD fallback — 2026-10-26

Без нових test cases: змінено два чинні тести під нову вимогу власника.
Renderer тепер перевіряє локальний PNG attachment, існування/PNG signature,
module-relative path і збережені адресу/history. Чинний real-POD тест збережено.
Executor очікує done/core parcel без фото й event ID при POD error замість
старої навмисної відмови; warning має лише константу POD_UNAVAILABLE.
RED11/13 → GREEN13/13, а перевірка warning RED12/13 → GREEN13/13.
Synthetic only; реальне надсилання attachment, POD timeout і Maps не перевірено.

## S01-03 — безпечна діагностика, 2026-10-28

П’ять згрупованих regression cases у чинних файлах захищають невідомий
HTML/JSON/body, дозволені HTTP/code, serialized lookup, depot console,
реальні popup/Discord handlers із synthetic adapters. Оновлено чинний
labelBatch expectation. Спочатку RED, потім production fix; нових test files немає.
Збережено no-replay timeout, operational results та auth/retry routing.
Popup harness — підставлені DOM/Chrome об’єкти, не реальний браузер.
Реальні Chrome, Discord, provider responses і розгортання не перевірено.
Manual console tools залишають дозволені операторські результати; це не
автоматичні технічні логи. Повний secret scanning не входить у цю перевірку.

## S01-04 — API retries та uncertain writes, 2026-10-28

Вісім згрупованих risk-based перевірок: три в новому request.test.js, решта
у чинних Drive/batch/executor/barcode tests. Реальний request wrapper: 401/403,
429/503, bounded attempts, body timeout, abort during backoff, write timeout/
network/abort/parse і pre-aborted zero-call. Реальний Drive adapter: uncertain
folder POST не повторюється наступним фото; signal доходить до запиту.
Перевірено збереження partial results/targets, File errors без targets і
відсутність live replay у другій вкладці. Existing Gmail payload/dry-run checks
збережено. Focused 39/39. Popup auth branch перевірено review, не browser harness.
RED використовує watchdog лише щоб baseline без timeout не зависав; ранній
запуск із cancelled tests не оголошено успішним RED. Дані тільки synthetic.

## S02-04 — consignment candidates, 2026-10-28

Три згруповані synthetic тести в test/parser/consignment.test.js: cardinality/
order/dedup/leading zeros; phone/timestamp/quoted/random candidates never verified
та excluded longer runs; type/no-coercion і exact combined size boundary.
RED0/3 → GREEN3/3. Вони імпортують справжню pure function; мережі/листів немає.
Runtime caller наразі відсутній, тому UI/lookup integration не заявляється.

## S03-01 — lookup responses, 2026-10-28

Три grouped cases додано до test/depot/lookup.test.js. Fixtures — synthetic
DOM objects inline; VM виконує serialized production function без closure.
Матриця: direct/list/exact/multiple/login/missing table/changed rows/detail ID
mismatch, fallback IDs, title-only scan type, successful scan/address/drop/timing.
Старі пусті fixture documents уточнено як known empty MAINTABLE, а не arbitrary
HTML. Credential assertion не забороняє слово password у login selector; POD
credentials, Authorization і third-party calls далі заборонені.
Focused lookup+origin+verifier+executor+render 29/29. Реальні HTML parsing,
браузерні selectors та provider responses не перевірено.

## S09-04 — delivery acknowledgement/recovery, 2026-10-28

П’ять grouped scenarios у test/queue/delivery.test.mjs імпортують справжній
queueService + interaction handlers із synthetic Firestore/Discord/clock ports.
Захищають delete-before-reply, ACK-after-send, restart,24h expiry/clock skew,
ACK/delete failure, pending vsclaimed timeout, ownership/forged buttons,
multiple selection/pagination, render failure і barcode DM delivery.
Чинні schema/admission тести оновлено для result (bot-only, Admin, optional con_id).
RED0/1;2/3;4/5;4/5 → GREEN5/5. Focused12/12. Restart/expiry нових API має
characterization evidence, не вигаданий baseline RED.
Це fakes actual control flow, не Firebase Emulator/реальний Discord. Startup
cleanup wiring перевірено review; live registration/startup не виконувались.

## S09-06 — 2026-11-01

Три додані grouped regressions у `test/bot/render.test.js` та
`test/queue/executor.test.js`: явна хронологія/фізичні посилки; malformed,
Unicode та Discord limits/formatting; фактична whitelist-проєкція без
внутрішніх даних. Розширення тих самих груп захищає unknown parcel identity
та маршрут з обрізаної адреси. Спочатку відтворені дефекти, потім код.
Combined Unicode+POD byte-cap fixture — characterization існуючого guard.
Лише synthetic offline дані; реальний depot, Discord і Maps не перевірені.

## POD diagnostics follow-up — 2026-11-02

Existing podImage/executor tests extended, no new test cases: fixed reason codes,
anchored HTTP status mapping, unknown/provider-text rejection and actual warning
shape. Replaces prior constant-only warning contract with constant prefix plus
allowlisted reason code; no raw provider errors or parcel IDs. Functional RED12/14
(after helper stub), GREEN14/14. No live POD provider calls; root cause pending.

## POD separate authorization — 2026-11-02

POD auth: existing success regression now uses different synthetic Basic client credentials and request-body credentials. RED3/4, focused GREEN14/14; no additional test case. Protects independent header/body contract. No live auth verification.

## POD image request alignment — 2026-11-02

Existing POD success fixture now returns lowercase TokenType while expecting exact Bearer as captured depot code. Existing failure test includes HTTP200 body authorization Error1 with lowercase status/image. RED2/4 then focused14/14. No new test cases, no live acceptance claimed.

## S09-13 — minimal driver-report regressions

Three new groups in test/bot/driverReport.test.js: pure exact event selection
plus actual executor Carded projection; bounded copyable text/Maps/missing data;
actual handler ownership/retained-choice ACK/recovery. Existing admission,
command schemas and lookup fixture extended. RED0/3 initial stubs, later1/3
for address/defer defects, then36/36 focused. GPS parser checks are characterization
after its small fix, not claimed RED. Delivered event-to-POD adapter correlation
is source-reviewed; no real provider/Discord/mobile requests in this task.

## Find high-level presentation — 2026-11-02

Find presentation: existing7 render regressions updated FIRST for explicitly requested layout while preserving chronology, unknown identity/time, privacy, Unicode bounds and POD. One new hierarchy/empty/noANSI/drop-type group. RED1/8, GREEN8/8. New test originally overconstrained footer to absent; corrected to no redundant searched-as while requiring uncertainty (test specification correction, not runtime defect). Long map target and maximal grouped-address checks added after guard as characterization.

## S09-07 — optional Maps failure isolation

Two new groups in existing test/bot/geo.test.js and render.test.js: provider
reject/non2xx/invalid JSON/status/coords/image/size, hanging fetch/body, bounded
attempts/redaction; actual card survival with POD/links and disabled-network gates.
Initial RED14/16; review ZERO_RESULTS-with-results RED15/16; GREEN16/16.
Success PNG attachment, failed static map and m/km rendering added afterward as
characterization. Existing reverse fixtures use real synthetic Response objects
with explicit status/MIME to exercise streaming reads. PNG validity is structural,
not full decoding; no real API/key/parcel data used.

## S01-05 — configuration boundary

Two grouped tests in test/unit/config-boundaries.test.mjs compile actual loaders
with synthetic local modules: safe bot negatives/import failure, optional browser
config/contact/POD compatibility, and invalid Drive input with zero fetch.
Existing build test now places synthetic bot/service-account markers outside
the browser graph and checks exclusion, preserved local config and identity/scopes.
These build assertions characterize existing isolation, not a previously broken
bundler. No actual private files are imported by the config fixture loader.
Actual Firebase setup module runs with synthetic fs/Admin adapters to verify
bot-root path resolution and redaction of JSON/SDK errors (characterization after
implementation). No live credentials, SDK authentication, Discord or browser startup tested.

## S02-01/S02-02 — barcode boundaries

Extended existing parser boundary test for nonstrings and exact strip tail.
Two new grouped parser/batch regressions cover competing numbers/parcel
identities, read-order/repetition, modulo10 compatibility and zero lookup/folder/
move effects for ambiguity in dry/live. Synthetic payloads only; no camera or
private-label corpus claims. Decoder provenance allowlist excludes raw markers.

## S05-01 — Gmail enumeration

Existing list test now covers three pages/dedup; two new grouped tests cover
loop/page/message budgets/schema/errors and actual gmailFlow with synthetic DOM.
Missing label, empty, partial and API403 differ; all enumerating requests GET.
RED5/8 to GREEN8/8; no mailbox/Chrome execution.

## S04-01 — Drive enumeration

Two grouped cases added to existing driveLabels tests: multipage/dedup/filter
and metadata403/404, late page failure, schema/loop/budget/incompleteSearch.
Real adapter with fake fetch asserts no media or mutation before complete
validated listing. Existing fixtures now provide requested metadata. RED5/7,
GREEN7/7; focused26/26. No live Drive/browser/image decoding verified.

## S09-03 — explicit Firestore Emulator suite

`npm run test:rules -- --download` downloads checksum-pinned Emulator1.22.0 once
to the OS temporary cache; later `npm run test:rules` is offline. Requires Java21
and loopback socket permission. `FIRESTORE_EMULATOR_JAR` may point to the same
verified JAR. Runner uses direct Java, random loopback port and unique demo project;
no Firebase CLI, login, service account or real project. Tests reject nonlocal
hosts/projects. Runner terminates child processes and removes its temporary data.

Two groups in test/emulator/firestore-rules.emulator.mjs are intentionally outside
ordinary npm test; absence of an Emulator is an explicit failure, never skip.
RED1/2 -> GREEN2/2. A permissive-rule control in a separate demo project proves
denial assertion sensitivity. Time boundary uses server-generated reached expiry,
not exact equality between separate requests. No browser/live evidence claimed.
References: [Firebase local testing](https://firebase.google.com/docs/rules/unit-tests),
[demo projects](https://firebase.google.com/docs/emulator-suite/connect_firestore).

## S05-02 — bounded MIME

Two grouped synthetic tests in test/gmail/mime.test.js: nested Unicode/headers/
attachments and malformed/size/depth/HTML/charset/identity/read-only failures.
Functional stub RED0/2, review RED0/2 for unnamed attachment/charset, GREEN10/10
with labels suite. HTML is data only; no rendering/network image loads tested.
Adapter prepared but not automatically invoked by the popup.

## S05-03 — case context

Two synthetic groups in test/workflow/caseContext.test.js use actual MIME/parser
and depotLookup-shaped read port: source projection, stale/changed facts, forged
source, ambiguity/unlinked zero lookup, failures and data minimization. Functional
stub RED0/2 then source guard RED1/2, focused7/7. No live authorization or UI
pipeline tested; human-link confirmation must come from a future trusted caller.

## S07-02 — truthful capabilities

One new grouped capability test checks config/permission/unsupported/external
states, secret-free text and actual Gmail boundary zero requests. Existing modify
regression now expects refusal because current workflow is read-only; current
403/401 cases use the read endpoint. Synthetic Chrome manifest added to harness.
RED0/1 -> focused11/11, no settings write/provider probe. Actual popup visual/
Chrome permission-grant behavior not tested; declared scope is not live consent.

## S09-08 — todo safety

Two new grouped tests in test/discord/todo.test.mjs use pure Firestore adapter
fakes and actual handler: user scope, stable IDs, concurrent clear/stale/expiry,
failed Discord send does not update snapshot, bounded output/mentions and partial
clear. Mechanical extraction baseline RED0/2; own-property error-map review RED1/2;
GREEN9/9 with admission/commands. No Firebase/Discord live calls; transactional
contention is modeled, not an Admin SDK concurrency benchmark.

## S09-05 — actual entrypoints with synthetic runtime

Three grouped VM/esbuild tests in test/queue/listener.test.mjs execute actual
background/offscreen source; config/Firebase/Chrome/executor adapters replaced
before graph loading. RED1/3 for sender/foreign identity, GREEN3/3. Existing
duplicate/serial/expiry/restart behavior characterized; serialized transaction
fake distinguishes claim winner from local scheduling, not SDK contention.
Additional alarm/in-flight identity/heartbeat assertions characterized after fix.
Actual enforcement separately S09-03; real Chrome/MV3 timing remains untested.

## S06-02 — proposal schema and prompt separation

Two groups in test/ai/outputSchema.test.js cover strict fields/bounds/action/ref/
numeric claim rejection, hostile text as data, whitelist context projection,
stale/changed source and mandatory human review. Functional stub RED0/2 ->2/2;
integration with actual case builder4/4. Zero network/effect ports; no model
evaluation, semantic prose-proof or prompt-injection immunity claim.

## S09-14 report follow-up
Existing report/command groups extended before code: optional normalized Eircode, invalid destination, selected-event override/recovery, no-origin navigation links, optional two-call map/POD and safe failure. Synthetic fetch only; real Discord/Maps/mobile not tested. Focused24/24 including todo regression after handler integration.

## S09-15: WhatsApp image and caption
Existing report group changed first (RED2/3) to require one image and no operator/map service text in caption. One new grouped image regression uses synthetic raster pixels: both panels and map bottom strip survive without cropping, EXIF orientation applied/metadata removed, malformed/missing/oversized inputs become placeholders. Report selection/recovery/admission regressions retained. Preview inspected with synthetic map and existing404 asset; no customer data. Real WhatsApp caption limits/display require owner trial.

## S09-16: response lifetime
Two small groups with injected clock/scheduler: fixed14min private deadline incl defer/edits, late-edit rejection, failed-send no cleanup,30min ordinary/DM, private followup deadline and fixed-code failure handling. Existing barcode delivery group extended first to prove error-DM survives expired progress; success ACK boundary retained. No real waiting/token/Discord in tests. Runtime restart and network failure are documented best-effort boundaries, not durable deletion guarantees.

## S09-17: local share export
Existing renderer expectations first require actual HTML attachment. One grouped regression checks escaped hostile caption, fixed image data URI/CSP, size rejection and executes static browser script in a synthetic VM: separate PNG/text writes, exact full caption and safe permission error. No live clipboard/network in automated tests. Owner confirmed earlier synthetic local-file two-button workflow on work-PC WhatsApp Web; actual report-export smoke still pending.

## S09-18 Discord Web controls
Two grouped synthetic tests cover same-message identity, ambiguous/placeholder rejection, strict attachment URLs and credential-free no-redirect image fetch, JPEG dimension rejection before decode, unique buttons and stale-row rejection. No new DOM dependency; fake DOM models the selector contract only. Built IIFE parsed as classic JS separately. Real Discord markup/CORS/browser clipboard and installation require owner smoke.

- 2026-11-03 caption follow-up: extended existing Discord copy/HTML groups first (formatting RED1/3, emoji RED1/2) then GREEN3/3. Checks WhatsApp headings, blank lines, copied full caption, retained IMG-alt emoji/BR and existing URL safety. No new groups. Real WhatsApp styled-caption display remains owner smoke.

- 2026-11-03 HTML export retired by owner: existing report attachment expectation changed first RED2/3, then verified without HTML. Removed obsolete whatsappExport module and its sole test group; extension formatter/copy regressions preserved.

S09-18 duplicate-control regression also covers marked legacy toolbars outside recognized message rows, late legacy insertion and preservation of current controls. Synthetic DOM only; work-PC smoke remains necessary.

S09-18 existing regression protects automatic content-script path scope, clipboardWrite without clipboardRead/activeTab, icon accessible names and titles after copy. Live automatic injection remains a work-PC smoke boundary.

## Operator find follow-up
Existing render expectations now require status/details → history → recipient → evidence. One new grouped render regression protects selected parcel isolation, old Bay not current, unassigned identity uncertainty and paging. Two grouped findViews regressions protect fixed expiry, actor/channel authorization, attachment clearing, no re-enqueue/ACK on navigation, and /result integration. Synthetic fixtures only; real Discord component editing/attachment replacement remains a live smoke boundary.

Find visual follow-up updates existing render/projection/view groups (no added test groups): no mixed overview history, distinct selected scan paragraphs, badges/colors, no POD request/attachment, eligible per-row coordinate whitelist, single-pin map failure/key isolation, cross-parcel suppression, conflicting point/status ties, sole-parcel pagination with unassigned scans. Local synthetic HTML visual preview is approximate; live Discord/map display still needs owner smoke.

### S03-02 — Irish calendar and midnight boundaries

`test/depot/calendar.test.js` uses the production shared calendar with fixed
clocks: public/bank closures, Friday/weekend, Easter/Christmas runs, year boundary,
unknown coverage refusal, manual dates, and Dublin DST/midnight under three host
TZ values. VM serialization exercises a successful depot preview with date/version
and rejects absent/stale/mismatched plans before IO. A bundled popup callback with
synthetic DOM/storage proves a live retry confirmation held across midnight cannot
rewrite old targets or inject a new-day action; Drive/config ports are stubbed.

Existing bot/executor/depot/recovery groups cover consistent holiday admission,
fixed-clock submitted dates, no save after form loading spans midnight, retry
storage reads crossing midnight, Irish-day expiry and refusal of legacy v2 records.
No live Chrome/depot/Discord or private data is needed. This does not validate
actual depot opening hours, the separate console diagnostic, or future holiday
announcements beyond the bounded calendar snapshot.

### S03-03 — parcel-history eligibility for whole-series rescheduling

Existing `test/depot/depotScript.test.js` now supplies synthetic Scanning History
cells using the established lookup indexes (type3/date4/parcel7;12 cells).
Three new grouped risks cover owner policy: today's/latest CAD, multi-parcel
Delivered/OFD with remaining CAD parcel, cancelled OFD with Return-to-depot veto
anywhere on that same parcel (other parcels isolated), and GH exact valid Notes
TO TODAY without CAD. Normalized text, stale CAD, later movement, unknown/tied/
invalid scans, missing identity and fresh detail identity mismatches refuse writes.
Fresh evidence is reread after form load; a newly delivered parcel prevents Save.

The existing dry-run test executes serialized MAIN in a VM, checks actual
eligibility/date/reason and zero LogCall/Save. Live existing HTTP/form/regression
expectations remain. Existing queue/barcode preview groups protect reason display
and eligible count rather than raw candidate count. Calendar serialization now
mocks actual read-only detail/history and asserts zero policy errors, preventing
metadata alone from masquerading as a successful preview.

All cases are synthetic. Actual CAD scan label spelling and Notes-cell formatting,
full history completeness and current-list coverage still need a work-PC smoke.
Unknown event spellings return review rather than guessing from route='cad'.
No real depot mutations, Log Call, bot activation or command registration tested.

The existing all-preview case also supplies30 long reasons and asserts the2000-
character Firestore/Discord bound plus an omitted-row indicator. Both executor
paths use the same small resultDetails formatter; no duplicate suite was added.

### S03-03 follow-up — no separate Log Call

Existing depot policy and GH-note matrix tests enable a synthetic LogCall button
but now require zero LogCall requests for every outcome, while maintaining exact
allowed/denied date-save counts. RED15/17 before removal; no new test group.
Form-field/confirmation, fresh eligibility and serialized dry-run tests remain.
Live server requirements are unverified; historical snippets are outside runtime.

### Reschedule console progress — 2026-11-04

The existing depot diagnostic test now runs serialized MAIN and asserts ordered
CHECK→FORM→RECHECK→SAVE→SAVED plus final counts. Dry-run has WOULD_CHANGE and no
write phases; policy skip/review show reasons, failed POST never emits SAVED.
Raw unknown status, provider text, consignment/internal IDs and session fields
remain absent. Initial RED16/17; no new test group or live calls.

### Reschedule result pages — 2026-11-04
Existing executor preview regression first failed10/11 until all30 rows survived the optional versioned result envelope. New grouped UI tests protect every row across bounded Discord pages, actor/channel/admin gates, expiry, recovery discrimination and no re-enqueue/ACK during navigation. Console regression checks safe per-index outcomes and fatal errors without identifiers/raw text. Synthetic only; installed extension/Discord components and the original live depot failure are unverified.

Existing barcode DM delivery regression also checks full text attachment including last row and unACKed task during send. Escape-heavy producer fixture must pass consumer serialized-size validation.

Console con_id follow-up: existing two diagnostic groups changed first16/18→18/18. They now require owner-approved numeric public number and emoji outcome while preserving internal-ID/raw-text redaction, malformed-number fallback, serialized MAIN execution, dry-run distinction and no false success after save failure. No new test group.

Pending CAD incident: existing policy matrix now includes synthetic Order received/Par#0 → Received into depot/Par#1 → CAD today/Par#1. RED16/17→GREEN17/17; serialized preview eligible without writes. Creation-only history cannot permit a write. Zero Delivered/Return/unknown events, blank identity and invalid creation timestamps still refuse writes. Original screenshot and real identifiers are not fixtures.

Pending parser follow-up: existing matrix changed first RED16/17 then focused21/21. New owner policy supersedes zero-row guards: any exact Par#0 is ignored before name/time validation, but alone cannot allow a write. Physical blank identity, invalid dates/hours and trailing tokens still refuse. Synthetic adjacent date/time and newline fixtures cover br textContent semantics; serialized preview includes ignored invalid metadata plus adjacent physical CAD. Existing multi-parcel/latest/return protections remain. No live DOM/real identifiers used.

NearRoute follow-up extends existing matrix/console groups test-first16/18→18/18: today/stale/case normalization, later OFD/delivery rejection, OFD+NearRoute on another parcel, explicit Pending/OFD+CAD two-parcel outcomes, serialized preview and fresh recheck preventing write after later delivery. NearRoute reason survives safe console redaction. No new test group/live service.

NearRoute column correction: synthetic screenshot-shaped CAD followed by Route=NearRoute/Scan Type Desc=Nearest Route assigned reproduced RED16/17. Existing matrix now covers route/type pair, stale and superseded events, route label not overriding OFD/Delivered/unknown types, wrong route refusal, tied conflicting event, mixed two-parcel series and serialized preview. GREEN18/18 with diagnostics; no real screenshot/identifiers retained. Prior type-only tests were insufficient to model the actual column.

Review added unknown suffix regressions (Nearest Route cancelled/out for delivery); RED16/17 exposed prefix overacceptance. Owner confirmed exact Nearest Route Assigned tooltip, exact pair restored GREEN18/18 and full236/236 PASS7.

## S06-03 — synthetic proposal evaluation

`test/evaluation/evaluator.test.mjs` protects: corpus covers the required categories;
a near-identical proposal with a false date, send/action claim, extra action field or
unsafe route is a critical fail; one critical fails the suite even at pass rate ≥ 0.9.
Fixtures are synthetic; no provider call. See `docs/ai-evaluation.md`.

## /reply AI proposal — 2026-11-05

`test/bot/aiReply.test.js` protects: contacts masked before the prompt (consignment kept, address/signature/route never sent), and false date, foreign number, promise or action claim are rejected; model outage → safe `model_unavailable`. Model is a fake fetch; a live synthetic run against local Ollama is manual evidence only.

## Mail channel — 2026-11-05

`test/gmail/inbox.test.js`: the Inbox query excludes `AI-Read`, reading uses only GET, handling only adds the label (no send/draft/trash, no UNREAD change). `test/bot/mailWatch.test.js`: each message is posted once across polls; an error is announced once and recovery once; AI reply button only with exactly one consignment.

`test/gmail/mailAuth.test.js` (2026-11-05): a token for any account other than the configured work mailbox is refused and not cached; queue refresh is non-interactive with `login_hint`; missing config fails closed. `test/bot/mailWatch.test.js` also covers the collapsed card (name, subject, first sentences; address only when expanded).

## S09-19 dual-format report — 2026-11-29

Existing driverReport regression requires recipient/phone and removes only the owner-rejected
Delivered disclaimer. reportViews tests protect private fixed-lifetime owner/guild/channel/admin
snapshots, shared media, post-render expiry, format clicks without depot replay/ACK, and /result
picker recovery. reportPdf tests generate actual PDFs: embedded Unicode fonts, two exact Maps
URI annotations, safe optional tel link, manual Eircode, missing/corrupt media and multipage
long address. Synthetic only; desktop PDF text/render inspection complements the unit tests.
Actual Discord card spacing and mobile PDF/WhatsApp link handling require owner smoke.

S09-19 PDF style follow-up extends the existing PDF test (no extra group): opacity0.2,
no filled media/link rectangles, exact new labels and neutral Carded link, existing URI/
Unicode/pagination retained. Synthetic rendered PDF reviewed; owner's supplied PDF was
inspected for page size/link counts only, never copied into fixtures or screenshots.

S09-19 variant4 updates the same PDF regression: watermark absent, small header logo,
POD aligned with event facts and map with recipient, exact link destinations and neutral
Carded wording. Actual PDFKit fragments for long addresses stay inside left-column/page
bounds and include final sentinel; existing Unicode/phone/missing-media checks retained.

S09-19 road route follow-up: geo regression proves minimal bounded Routes POST,
provider encoded geometry in Static Maps path, invalid/no-route/oversize/timeout
fallback, no straight-line substitute and no secrets in logs. Driver/PDF tests protect
route-unavailable wording and actual report integration. Existing view tests protect
one media preparation across formats. Synthetic only; API enablement, billing and
live road geometry remain external smoke boundaries.

S09-19 update2026-11-30: owner restored the straight connector. Replaced obsolete
road-routing test with exact Static Maps path/one-request assertion; existing driver
regression enforces exactly two enrichment calls (Geocoding/Static Maps). No Routes
request. Removed obsolete unavailable-route PDF assertion; all prior layout tests retained.

Report filenames: fixed winter/summer-midnight tests protect Irish generation time,
safe identifier fallback and identical JPG/TXT stems. Real format handler tests cover
PDF/JPG names. Discord copy regression accepts old/new JPG patterns and rejects malformed
names while retaining existing host/content/size restrictions.

Copy controller upgrade regression: a pre-filename version4 controller must be stopped
and replaced (not rescanned); repeated current-version startup remains singleton.
Existing toolbar lifecycle and private attachment checks remain covered. This synthetic
upgrade reproduction does not prove the cause of a particular live Discord failure.

S09-20 tests use only synthetic driver codes. Real temporary SQLite proves persistence,
exact03/103 separation, date/depot isolation, idempotency, confirmation/CAS rejection,
backup old value and invalid snapshot rejection. Mocked DOM/fetch proves fixed same-origin
GET, header/date/footer-count requirements and no customer/session projection; source
fixture shape is synthetic, not captured live depot HTML. Handler tests protect admin
access, conflict author checks, save/deliver/ACK order, local-only recovery and private
historical event lookup. Executor tests protect snapshot version and origin ambiguity.
Live source DOM/count labels, deployment and work-PC update remain explicit boundaries.

### Naming-only maintenance — S08-05
Existing304 functional/tooling regressions characterize behavior before/after binding renames.
A temporary espree/eslint-scope audit compared normalized ASTs and resolved binding identity,
preserving external property keys; embedded reader JavaScript was checked separately.
This is offline equivalence evidence, not a live browser/depot smoke test.

### S09-21 Pending classifier

`test/depot/pendingReview.test.js` protects parcel-specific aging by distinct Irish
calendar dates, old single CAD, current vs stale OFD, confirmed returns, delivery
isolation, verified holds/scheduled dates, malformed/conflicting evidence, transfer
between depots, input immutability and minimal evidence without customer fields.
Synthetic scan objects match lookup's parcel/date/time/type/route/depot fields.
A pure classifier has no HTML/queue/Discord integration coverage; source adapters
must supply confirmed constraint evidence, never infer consent from arrangedDate.

### S09-22 command integration
Synthetic serialized depotMain review proves GET-only/no calendar/no rearrangement
with dryRun:false, exact detail identity, strict Pending row parsing and unknown
constraint handling. Projector/executor tests protect minimal per-parcel output,
main-tab targeting and honest partial counts. Discord tests protect admin/private
entry, delivery-before-ACK, reason rendering and recovery without replay.
Full321 tests PASS. Live source completeness, depot-column and command smoke remain
unverified; Notes constraints intentionally unknown, not inferred from blank HTML.

S09-22 recheck adds first-CAD after older intake, Irish-midnight batch/source
consistency, and malformed retained-count/date/identity rejection before ACK.
325/325 offline tests pass; live source smoke remains outside this evidence.

### S09-16/S09-18 follow-up — 2026-12-01
Injected-clock regressions now assert5min from successful reply/defer, no renewal on edits, channel/DM/followup cleanup and unsolicited mail tracking without marking handled. Clipboard fixtures cover login bootstrap with channel-only scanning, controller5 replacement by6, image-only/thumbnail-to-original JPEG, signing query retention, ambiguity and foreign-host rejection. RED4/5 then follow-up RED7/9; full327/327 PASS. Live browser clipboard/CORS and real timed Discord deletion remain unverified.

## S09-23 delivery task board
Synthetic real SQLite tests protect persistence, active physical-parcel dedupe, owner binding, terminal
idempotence, exact event/override retention and minimal data projection/file permissions. Fake Discord
adapters cover one-shot uncertain publication, private-channel resolution, message identity, current admin
reaction after controller/store restart, roster paging/revalidation and explicit list/close recovery.
Report snapshot and handler tests protect exact selected parcel/descriptor, destination override and
select-menu admission. No real depot data, messages, reactions or permission mutations in regressions.
Read-only live channel check found one matching channel with everyone visibility; publication is blocked
by resolver until configured private. Real PC/Discord interactions remain owner smoke boundaries.

S09-23 final:337/337 full,38tooling,lint/build PASS. Review regression first failed2/3: duplicate status must be idempotent and terminal done remains possible after200 history entries. Fixed and independent3/3 ACCEPT. Existing command/admission assertions now explicitly include admin-only delivery list/close.

S09-20 follow-up2026-12-01: existing source/queue tests first fail16/18 for one blank Driver and
Dashboard selection. Protect blank-only omission, duplicate routes including blank-first, nonempty
invalid driver and all-blank failure; existing archive regression asserts omitted assignment survives.
Queue regression has both active Routes and Dashboard and refuses navigation. Full337/337 PASS;
independent19/19 ACCEPT. Real authenticated Dashboard link/GET result remains owner smoke.

S09-23 visible-board follow-up: owner-authorized everyone-visible exact channel must resolve, while missing bot permissions and ambiguous channels still reject. Existing regression RED0/1 then full337/337/lint/build PASS. Owner/admin/message and reaction tests retained. No real task posting performed.

## S09-24 problem parcel tasks
Existing SQLite group covers attention persistence without delivery, shared active dedupe and actual legacy JSON
rows without kind/reason. Find regression covers explicit parcel selection, immutable snapshot, owner/admin/
guild/channel denial, one-use modal and expiry; handler test covers modal dispatch and exact fresh lookup,
including missing-target no-ACK. Pure projection rejects unknown physical IDs and excessive/empty/control reasons.
Board regression confirms reason Markdown escaping/no mentions, no source customer/Notes projection and no
invented previous driver. RED5/7 initial and4/5 board, then342/342 full PASS; real Discord modal/post smoke remains.

S09-24 presentation follow-up: synthetic presentation tests protect Discord payload budgets with maximum reasons/driver values, complete pagination, empty/shrinking lists, uncertainty recovery IDs and preserved action IDs. Board tests protect owner-bound navigation, fresh listing and no reposts. Initial missing-module RED; full345/345, lint/build PASS; independent8/8 ACCEPT. Actual Discord visual appearance remains owner smoke.

S09-22 My Depot repair: synthetic Dashboard fixture includes five hidden-text depot references, one visible depot, Other Depot and Collections distractors, P/PA same-row sources and overlap. Serialized injected execution verifies both exact GET targets, one scan for duplicates, no writes, and rejection of missing row/ambiguous visible depot. An empty second source stops rather than hiding incomplete work. Executor/view tests restrict diagnostics to allowlisted phase codes. Initial27/31 RED; empty-source27/28 RED;348full/lint/build and independent48focused PASS. Real work-PC innerText and source tables remain live smoke; legitimate empty list handling is deliberately unverified/failclosed.

S09-23 picker follow-up: existing board regression checks update ACK (no new reply) on forward/back pagination and successful selection, foreign operator denial, stale assignment rejection. RED5/6 before change;348full/lint/build and independent9focused PASS. Real Discord rendering remains owner smoke.

S09-23 state-card follow-up: presentation tests cover empty content replacing old text, embed colors, state-aware start controls, reason escaping and retained identities. Board assertions verify existing facts inside embed descriptions. Resolver regression rejects missing EmbedLinks before publication. RED5/9 and permission0/1;349full/lint/build PASS. Discord API accepted three existing card edits; actual client visual smoke remains.

S09-23 deliveries handoff: real SQLite tests cover concurrent/restarted reuse, pending-before-send uncertain recovery without duplication, confirmed-missing replacement, owner/admin/guild/channel/message gates, closed-task rejection and close-during-publication cleanup. Board cleanup also runs if card deletion fails. Handler regressions assert no depot lookup on board click and exact event/Eircode or physical parcel at destination. Channel resolver rejects ambiguous/missing/wrong target and requires attachment/embed rights. Missing-module/PDF RED then race2/3 RED;354full/lint/build PASS; independent10focused ACCEPT. Real channel resolved read-only with sufficient bot rights; live operator click still pending.

S09-19 PDF follow-up: actual PDF regression verifies red section accents, centered footer and exact GitHub annotations on every page, finite navigation bounds, Unicode, missing media and full long-address pagination. Synthetic one-page and eight-page renders inspected; no real customer data/provider request. Independent PDF review ACCEPT.

S09-22 counter regression: synthetic rendered Dashboard includes My/Other Depot tab/newline counts for both delivery and collection rows. Serialized injected execution accepts variable true depot headers and rejects counters-only or genuinely ambiguous identity. RED28/29 then355full/lint/build and independent29focused PASS. Work-PC review remains unverified; this targets the observed identity-stage failure only.

S09-25: synthetic overview regression exercises durable single-message restart/concurrency, uncertain send
no-replay, failed DB no-zero publication, guild/owner-message/admin gates, immediate ephemeral acknowledgement,
Dublin day rollover, old-result freshness rejection and aggregate-only persistence. Real SQLite summary test
excludes done/other-guild tasks and counts multiple owners. Pending DOM harness now exposes the owner-confirmed
menu selector separately from page text, including missing/duplicate menu identity and conflicting body text.
No operational HTML or source credentials committed. Live private review/sync remains owner work-PC smoke.

Direct task report follow-up: reportViews tests protect immediate PDF/alternatives, legacy routing compatibility,
missing-destination correction, modal owner/nonce replay/expiry and fresh media after Eircode correction.
Board regression holds one in-flight task lookup across concurrent clicks and releases after completion.
Existing exact parcel/event and administrator gates remain covered. No live depot fetch in automated checks.

Missing-destination follow-up: synthetic /report and /result regression checks correction UI instead of
a generic failure and only one original enqueue. Existing nonce/owner/expiry test also changes an already
rendered destination to verify fresh media and unchanged source data. Retained real results were rendered
locally in memory before/after; only booleans/counts emitted, no raw fixtures or customer files saved.

S09-26 sender lists: synthetic structural fixtures reflect private saved HTML observations
(no real HTML/session/customer rows committed). Serialized MAIN adapter regression covers
plain-text zero counters, different Total/Pending RowNo values, deduplication, exact account
scope and detail identity before history. Pure projection checks local CAD per physical
parcel, foreign CAD exclusion, invalid/future dates, latest ties and minimal outbound fields.
Bot regressions exercise update-in-place, real owner/revision/page/expiry controls,
restart cleanup, per-entry cleanup isolation and unknown-send no-replay. Command/recovery
checks protect preflight ordering and no depot replay/find fallback; executor checks
versioned input, Dashboard targeting and projected fields. No live depot response claimed
by these tests: filtered GET fragment and fresh Scanning History still need work-PC smoke.

S09-27 keeps new regressions limited to concrete risks: legacy client vs unconfirmed
contact/cache expiry; attention ordering with exact parcel identity; driver filtering with
original roster indexes; actual listener parallel health plus wrong-sender/task progress
rejection. Existing sender TTL test now advances time during Discord lookup to verify late
refresh cannot renew publication. No new broad fixture suite. Saved-source/native-DOM
verification and live rollout evidence remain separate from these local checks. A repeated
real PCO probe still returned unsupported command from the currently installed executor.


## S09-28 email queue risks
`test/bot/mailCases.test.js` uses the real local sqlite3 executable with synthetic temporary
DBs: restart/dedupe/newer-vs-older inbound and stale close, persisted page before ACK,
legacy-client rejection and invalid-cursor recovery, owner-bound private pagination/exact
lookup, and uncertain aggregate-panel send recovery without duplicate publication or PII.
`test/gmail/inbox.test.js` adds the versioned read-Inbox page/continuation/no-write case.
These are local DB/provider-stub checks, not evidence that OAuth, live Gmail pagination,
Discord account links, or the work-PC executor work end-to-end. Existing legacy tests remain.


## S09-29 English presentation
Existing command schema regression now rejects Cyrillic command descriptions/choices.
Existing output/selector assertions use English; customer notes, MIME Unicode data and
legacy result fixtures remain unchanged. Existing sender TTL regression additionally checks
that translated expiry guidance survives safe-error filtering. No extra test cases added.
Source AST audit excludes comments/regex and retains only one intentional old-client error
comparison. This verifies app-controlled text, not customer data or Discord client locale.


## S09-30 sender protection
One grouped serialized reschedule regression covers both protected accounts in cad/labels/
manual, dry/live, no history/form/POST for initial skips, missing/duplicate/malformed account,
empty account with uppercase company, exact-token separation and protection/unknown arising
at fresh recheck. Existing calendar harness rejects missing policy before IO; existing health
test blocks an old client even when it advertises reschedule. Summary counts tested directly.
Saved private detail HTML: three Account No. field structures matched without copying values
or source into fixtures. This is structural evidence, not a live Chrome/depot mutation test.


## S09-31 sender status/category boundaries
Existing serialized source fixture now reflects observed title="CAD scan" and passes its
actual adapter result through production projector. Before fix this excludes the parcel.
One new domain group covers current statuses, unknown latest, return-after-OFD inference,
cycle boundaries and conflicting prior timestamps. One new private-view group covers filtered
physical identity, same-message paging, owner/admin/message/stale/expiry rejection. Existing
summary/legacy controls/client readiness tests extended; no broad duplicate test suite.
Private payload maximum-size review stays below Discord limits. Saved HTML source and retained
aggregate evidence identify CAD mismatch; no raw live history or customer fixtures committed.
No automatic live end-to-end success inferred from these local checks.

## S09-32 bot-owned reschedule preparation
Small grouped regressions cover exact Set subtraction, missing/conflicting/stale inputs,
restart-safe registry leases and late completion, fresh preparation per run, uncertain apply,
new command/expired policy rejection before Chrome access, and source count mismatch.
Serialized sender adapter proves list-only mode issues no detail/history requests. Existing
barcode assertion now verifies policy reaches the reschedule bridge; existing domain guard
covers a newly configured account, not only seed accounts. Existing domain fixtures explicitly
supply version2 policy; old expectations on status/calendar/POST safety remain unchanged.
Popup test now protects the owner-approved Discord-only mutation entry point.
Saved Dashboard fragments show My Depot delivery rows have10cells, Collections9; only this
structure was inspected, no private data copied. Offline tests do not establish live depot
performance, source freshness on the work PC, or successful actual date changes.

## S09-33 unread Inbox membership
Existing Gmail query regression changed before implementation (RED2/3): only Inbox+Unread,
no age/AI-Read filter; valid read/archive races skipped and missing/malformed labels rejected.
One real-SQLite regression covers newer read cache vs older unread source, status retention,
empty full snapshot, stale transition rejection and reappearance. Existing migration,
partial cursor/restart, private paging and ACK tests now use explicit v2 snapshot identities.
Independent read-only review: ACCEPT,8/8 focused cases with network blocked. Live mailbox
contents and updated work-PC137 sync are not established by these local tests.

S09-33 headers: one integration regression reproduces root Subject/From loss when a child
body uses an unsupported charset (RED3/4). Both legacy and v2 Inbox readers now preserve
those display fields, keep text empty, and never borrow nested forwarded headers. Existing
strict MIME regression remains unchanged. Existing private-view test checks unsupported
subject numbers are visible without becoming exact lookup candidates. No claim that a
particular live email's MIME failure was independently inspected.


S09-31 read-error visibility: existing projection regression now checks preserved exact
failed IDs and rejection of unsafe identifiers. One private-presentation regression covers
public ID omission, paginated errors, legacy missing IDs and no invented parcel selector.
RED8/10 before implementation; live failing consignment and work-PC update remain unverified.


S09-32 large Pending: serialized adapter regression reproduces old2MB rejection using
synthetic padded response, accepts bounded2.1MB identity lists, rejects >12MB and count
mismatch with static codes. Coordinator regression rejects unapproved diagnostic text
and never starts apply on read failure. Padding tests byte limits, not live depot HTML.


S09-32 legacy list: serialized source regression RED6/7 reproduces eight-digit list
rejection; canonical identity then feeds the real bot planner to verify food exclusion.
Seven/ten-digit and nonnumeric values still reject. Saved private HTML inspected only
for aggregate number lengths; no actual identifiers copied into fixtures or evidence.


S09-32 blue Pending: synthetic serialized adapter regression RED7/8 then GREEN8/8
with distinct My Depot P/PA tokens and Alerts/Other Depot distractors. Blue zero with
nonzero alerts returns no candidates. Existing account-list test now checks all four
protected sources still union/dedupe. No live Dashboard or work-PC verification.


### S09-32 blue-only entry points — 2026-12-11
Existing sender source tests cover blue-only bulk selection and zero with red alerts.
The depotScript regression now covers a misleading global Alerts header, exact blue
My Depot URL, zero without detail reads, missing/duplicate blue links and serialized
injection. legacySnippet.test.js checks the same source boundary in the standalone
console script. clientHealth tests reject136–142 for reschedule/read/apply and accept143.
These synthetic checks do not verify the installed work-PC extension or live Dashboard.


### S09-34 retained reschedule reports
rescheduleReports tests cover aggregate-only publication, private categories, explicit
preview semantics, persisted timing, restart/idempotency and12h expiry; uncertain send
never blindly duplicates. rescheduleDelivery covers ordinary/empty and long-barcode
publication before ACK, preflight before queue, delivery failure retention and recovery
without depot replay. Coordinator test measures read+apply wall phases including wait.
Channel tests enforce exact rescheduled-📅 selection, permissions and saved-ID recovery.
All data are synthetic; live channel permissions/client rollout need operator smoke.


### S09-35 email review/send
Synthetic mailReplyWorkflow/mailReplyBoard tests protect owner/revision-bound review,
Edit/Refuse transfers, full preview, nonce expiry, click races, durable restart and
publication recovery without duplicate send. mailReplyCards tests protect full text
pagination (including UTF-16 emoji) and private channel overwrites. Gmail replySend
and queue tests protect exact source/account/thread/recipient, MIME threading, durable
send intent and uncertain/no-repeat behavior. replyText fixtures cover inert HTML,
entity decoding, inline body hydration, unsupported and oversized text; no real mail.
AI input tests prohibit silent tail clipping. These offline tests do not prove live
Discord permissions, work-PC installation, local-model quality or actual Gmail delivery.

### S09-33 unread-only/no-chat follow-up (2026-12-15)
`test/gmail/inbox.test.js` checks both Discord readers against old/recent unread,
read, archived and CHAT messages returned by a synthetic list, including shared thread
identity. CHAT is rejected at detail level and query level; no date query predicates.
Existing SQLite membership regression covers newer cached read vs older unread mail.
RED3/5 before fix, focused10/10 after; no live mailbox or installed-client proof.

### S09-28 /mail result routing (2026-12-15)
Existing mailCases pagination test now enters through the email panel and rejects
another channel. New real-store/fake-Discord regression checks private link-only
command output, configured panel destination, repeated invocation without duplicate
posts, provider failure wording, mismatched panel binding and publication failure.
RED1/6 then GREEN6/6. Live Discord routing and running bot activation remain untested.

### S09-35 context/evidence/freshness follow-up (2026-12-15)
Transport synthetic regressions protect bounded previous-thread text, CHAT/DRAFT and
malformed labels, unavailable-context zero-send, revision changes from prior content,
and a new reply arriving during context hydration. Workflow tests cover explicit
selection, evidence fingerprints, checking reservation, changed source/scans and
unavailable/legacy evidence zero-send. AI tests retain all tied latest parcel facts
or refuse excess, mask context and bound the prompt. Board/card regressions cover
manual parcel modal, retained review after Gmail read, evidence/time display, latest
scan ties and retry when previous selectedConsignment is null.
Local Qwen evaluation is separate from deterministic tests:6 synthetic cases,3 drafts
usable/3 needing editorial edits, although6/6 passed guards. It is not proof of factual
accuracy or authorization for automatic sending. Live Gmail/depot/Discord remains
untested; cross-system changes after last check cannot be atomically prevented.

Long-email regression protects the existing manual-edit path: capture depot evidence
before AI size refusal, no truncated model prompt, manual reply still requires fresh
Gmail/depot checks. RED11/12 then GREEN12/12. checking restart separately verified.

### S09-28 deleted panel regression (2026-12-16)
`mailCases.test.js` now exercises fetch/edit10008 recovery with real SQLite, one replacement
across repeated refresh, zero new posts on permission/network/wrong-author errors, and
lost replacement-send acknowledgement recovered by the new marker. RED2/8, intermediate
marker-mismatch caught1/8, final GREEN8/8. No customer data used in fixtures.

### S09-31 browser diagnostics — 2026-12-18
Serialized senderSource regression captures console warnings for account/identity/count/size,
HTTP, timeout, network and shared scan deadline failures. It asserts static reasons and
no source identifiers, credentials or raw exception text; successful scans stay silent.
Synthetic VM coverage, not live Chrome/depot verification.

### Pending72h and downloadable DPD channel reports — 2026-12-18
Pending domain regressions cover exact72h/Dublin DST/current-stay reset, repeated CAD,
latest today's parcel CAD sequence even after OFD, missing sequence none, last status
excluding Nearest route and ambiguous ties. Snapshot v2 validates arrival/elapsed age;
v1 stays readable only for legacy private recovery. Source fixture verifies structured
bay/sequence extraction without notes; clientHealth refuses pending clients below148.
Pending board tests real durable files and fake Discord: one neutral panel, private
list/parcel/PDF, lost-send ACK reconciliation, expiry, wrong channel, long8-row embed
within Discord limits; orchestration proves preflight/publish-before-ACK and no ACK
on publication failure. Sender/reschedule reports protect owner/admin/channel/message
bindings, active snapshot selection, partial disclosures, DRY RUN/LIVE and real PDF.
Renderer tests bound data/pages/bytes and repeated headings/footers with final row kept.
Synthetic preview visually inspected; live pending read and work-PC148 not verified.

### Pending LINK repair — 2026-12-18
Serialized depotScript regression accepts distinct Pending/PendingAlert RowNo tokens
and single/double quotes; duplicate, missing and malformed links still stop before reads.
Static browser console diagnostics contain no tokens/session/source values. RED32/33
then GREEN33/33. Screenshot-specific source not inspected; live retry still needed.

### Pending LIST compatibility — 2026-12-18
Serialized read-only regression covers8digit list numbers with exact detail lookup,
paired chooseItem quote styles, explicit zero alert/blue counts without fetching empty
lists, nonzero blank response refusal, malformed identities/rows and safe console reasons.
RED33/34 then GREEN34/34. Real failing HTML not inspected; reason remains to verify.

### Pending >48h confirmed-depot report — 2026-12-18
Domain tests protect strict48h boundary and explicit depot presence separately from
unverified delivery arrangements; v3 validator and client151 gate refuse legacy input
for new output. Board regression sends mixed-age/location rows through real publication,
private list and PDF projection: only eligible confirmed-depot rows appear consistently.
Emoji card and bounded long list remain covered. Synthetic only, live source unverified.

Legacy72h panel retirement regression restarts after a failed Discord edit: private
rows are removed immediately, persisted retirement intent retries the neutral panel
update before old expiry. RED1/2 toGREEN2/2.

Explicit return-without-OFD regression prevents borrowing an earlier stay CAD; a new
CAD after return starts age, missing new CAD leaves arrival unknown and excludes export.

### Confirmed empty protected sender (2026-12-18)
Synthetic serialized adapter tests require an exact unique account filter, Customer
mode, empty known My Depot table and explicit zero Total/Pending including alerts.
Missing/conflicting evidence stays unavailable. Adapter-to-plan regression proves
ordinary Pending remains eligible with a confirmed-empty protected list. Live empty
Dashboard markup has not yet been captured/verified; no inferred empty fallback.

### Mail case full-text / AI bridge (2026-12-19)
Private case UI reads the full mail_read source on demand, validates mailbox/message/
thread before rendering, and paginates without truncating or refetching. Synthetic
regressions reject stale/foreign selections and changed provider identities without
exposing body/error data. AI queue bridge checks private-channel owner and current
case, deduplicates clicks, preserves reviewed edits and uncertain sends. No live mail
is required by these tests; sending retains the separate confirmation workflow.

### Exact-message read action (2026-12-19)
Synthetic Gmail transport tests verify exact mailbox/message/thread, one UNREAD-only
POST, no thread/send/archive request, read no-op and no retry after uncertain results.
Queue mirrors agree and reject malformed input before authentication. Board tests
cover owner-bound close, confirmed-only dismissal, refused/uncertain retention,
marking_read restart, stale snapshot reopening guard and renderer-version migration.
Real SQLite receipts protect newer same-thread work and prevent in-flight scans from
restoring read mail; a fresh complete scan can release the receipt. No live email
mutation in automation. Existing case-status Close remains a separate local action.

### Compact mail workspace (2026-12-19)
Private main panel now intentionally contains up to five bounded subjects/display
names/parcel references, never full bodies; tests replace the older neutral-panel
expectation per owner approval. Production channel resolution verifies privacy first.
Exact dropdown choices, automatic full-source identity checks and private pagination
remain covered. SQLite migration retains only explicit work/history after Gmail read;
getUnread/listUnread remain actual membership. Waiting modal and storage reject stale
or already completed sources; null deadlines never show overdue. New unread resets
wait state, and stale completion cannot finish a newer source.
Board tests cover zero automatic hydration/Inbox publication, exact legacy-binding
retirement, compact cards/private original pages, confirmed-send history/retirement,
read independent of review, retained-read AI reopening, and completed-draft cleanup
without hiding uncertain sends. Revised old card fixtures preserve owner/nonce/revision,
identity, publication uncertainty and send no-replay protections.

Active AI-card deletion recovery additionally checks definitive Discord10008 on
fetch/edit, one replacement, and no replacement after network/permission/author
failures. Draft contents and send state are reused, never regenerated by recovery.

### Confirmed zero counter links (2026-12-21)
Serialized sender adapter covers exact account-child and proven empty-parent 0/0
cells with placeholder/nonzero RowNo links in both read modes, with no list fetch.
Positive malformed links still fail; existing wrong-account, missing-zero-proof,
alerts and count-mismatch regressions remain. Adapter-to-plan test verifies ordinary
Pending targets survive confirmed-empty protected accounts. Fixtures are synthetic;
real failing dashboard markup and live reschedule remain untested.

### Empty sender report suppression (2026-12-21)
Sender publication regression verifies all-zero/no-row snapshots cause no send/edit,
source failures remain unavailable, nonzero failed/unchecked/excluded-only snapshots
remain visible and an older dated report retains its original state/expiry.

### S09-25 workday follow-up · 2026-12-21

Synthetic tests cover editing the existing overview, duplicate Start clicks, ordered
read commands, independent failure handling, stale results after partial recovery,
private links, authorization and exact PDF preview ownership. SQLite fixtures cover
unread messages vs threads, follow-up deadlines, Dublin day boundaries and closure
totals. Sender and Pending tests cover physical rows, partial checks, errors, empty
results and expiry. PDFKit generates real PDF bytes locally from synthetic counts.

### DPD Ireland image frame — 2026-12-23

`test/bot/reportImage.test.js` checks the standalone static frame has no simulated
navigation control or sample evidence label. Existing pixel checks now restrict
counts to the media band and photo panel so logo/flag/legend colours cannot hide
lost media. Map bottom strip, photo orientation, metadata removal, input/output
limits and missing/corrupt media remain covered. Synthetic portrait + landscape
and missing-media previews verify spacing manually. Existing driverReport and
reportPdf tests protect unchanged report text and real PDF links; no live data
is required for these checks.

### DPD Ireland PDF style — 2026-12-23

The existing reportPdf regression now requires Ireland branding while preserving
one-page typical output, exact functional URI annotations, full Unicode text and
bounded long-address fragments. The new fixed footer is excluded from body-text
bounds, not from PDF output. Actual synthetic PDFs are inspected for header/footer
spacing, portrait media, missing media and multipage address continuation.

### Pending v4 owner correction — 2026-12-24

Supersedes earlier current-stay reset and P/PA expectations. Existing source tests
now verify P-only, absent/malformed PA ignored, P=0/PA>0 empty, malformed P still
rejected, and unchanged reschedule protections. Domain tests retain earliest exact
local CAD across departure/return; Return/Optimized without later CAD flags unknown
or young age, another parcel cannot clear, and later OFD/delivery/other depot can.
Projection/validation test v4 flag type/time/category/location; alerts are prioritized
before row truncation. Board tests private list/PDF and workday counts including
alerts, no duplicate rows, and legacy v3 retirement. Existing workday PDF test covers
the separate red-flag count. Fixtures are synthetic; no live depot scan or mutation.

The existing Discord admission happy-path fixture now uses calendarPlan().targetDate
instead of a weekday-only loop; the 2026-12-24 full gate exposed its holiday-dependent
failure. Calendar rules/validation and queue assertions are unchanged.
