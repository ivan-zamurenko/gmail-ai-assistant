# Зовнішні інструменти та бібліотеки

> **Статус на 2026-10-23:** ранні оцінки нижче історичні. esbuild вже є;
> production barcode path — локальний ZXing WASM із JavaScript fallback;
> Discord labels працюють в offscreen. Розділ «немає збірки», старі ліміти
> провайдерів і рекомендації не є поточними вимогами. Чинні рішення власника
> збережені; актуальні джерела — `package.json`, `build.js`,
> [LOCAL_BASELINE](audit/LOCAL_BASELINE.md).

Оцінка сторонніх проєктів під задачі DPD Assistance: Gmail, barcode/OCR,
AI-обробка. Для кожного — що воно робить, чи підходить нам, і мінімальний приклад.

---

## ⚠️ Головне обмеження: у нас немає збірки

Це не деталь, а **гейт для всього списку нижче**.

Зараз проєкт влаштований так:

```
package.json  →  "type": "module", devDependencies: eslint
node_modules  →  відсутній
manifest.json →  "service_worker": "src/background/background.js", "type": "module"
```

Chrome завантажує `.js` файли **напряму, як є**. Немає webpack/vite/rollup.

🎓 **Що це означає на практиці**
Коли ти пишеш `import { X } from 'some-npm-package'`, браузер намагається знайти
файл за буквальним шляхом `some-npm-package`. Такого файлу немає — це "bare module
specifier", і Chrome його не резолвить. Node.js вміє шукати в `node_modules`,
браузер — ні. Розв'язує це збирач (bundler): він заздалегідь склеює твій код разом
з кодом бібліотек в один файл, де вже немає bare-імпортів.

**Висновок:** жодну npm-бібліотеку з цього документа не можна підключити,
поки не буде додано bundler. Тому кожен пункт нижче має позначку:

| Позначка | Значення |
|---|---|
| 🟢 | Працює вже зараз, без збірки |
| 🟡 | Потрібен bundler |
| 🔴 | Не рекомендую для цього проєкту |

---

## Блок 1 — AI-агенти для розробки (не входять у продукт)

Це інструменти для нас як розробників. Вони не потрапляють у код розширення,
тому обмеження зі збіркою на них не діє.

### 1. Aider 🟢

CLI-помічник, який робить правки і **одразу комітить кожну зміну окремим
комітом**. Найкорисніше для повторюваних рефакторингів.

```bash
pip install aider-chat
cd ~/Documents/Coding/Projects/gmail-ai-assistant

# Дати йому лише ті файли, які має чіпати — так дешевше і точніше
aider src/parser/extractPhoneNumber.js src/parser/extractEmailData.js
> додай підтримку стаціонарних ірландських номерів (01, 021, 091)
```

Кожна правка = окремий git-комміт. Не подобається результат — `git revert`.

### 2. OpenHands 🟢

Автономний агент у Docker-пісочниці: сам відкриває файли, пише код, запускає тести.
Підходить для задач формату "ось issue — зроби".

```bash
docker run -it --rm --pull=always \
  -e SANDBOX_VOLUMES=$PWD:/workspace:rw \
  -p 3000:3000 \
  docker.all-hands.dev/all-hands-ai/openhands:latest
```

Далі задача в UI на `localhost:3000`, наприклад:
_"Реалізуй watchEmails() — має тягнути непрочитані листи з INBOX через Gmail API"_.

### 3. Cline 🟢

Розширення для VS Code. Сильніше за звичайний автокомпліт на багатофайлових
змінах — читає весь `src/`, будує план, потім виконує.

Встановлення: VS Code → Extensions → `saoudrizwan.claude-dev`.

### 4. Continue.dev 🟢

Open-source альтернатива Copilot з кастомними командами під наш проєкт.

```json
// .continue/config.json
{
  "customCommands": [{
    "name": "new-parser",
    "prompt": "Створи новий екстрактор у src/parser/ за зразком extractTrackingNumber.js: чиста функція, без імпортів, повертає null якщо не знайдено."
  }]
}
```

---

## Блок 2 — Gmail та парсинг листів

### 5. googleapis (Node SDK) 🔴 — НЕ підходить

Офіційний SDK, але він написаний під Node.js: використовує `http`, `stream`, `fs`.
У Service Worker цих модулів немає. Навіть з bundler'ом доведеться тягнути
поліфіли на сотні кілобайт.

Наш поточний підхід у [src/gmail/readEmail.js](../src/gmail/readEmail.js) —
прямий `fetch` до REST API — **правильніший** для розширення. Залишаємо як є.

### 6. postal-mime 🟡 — рекомендую (замість mailparser)

Уточнення до попередньої розмови: `mailparser` теж Node-only (залежить від
`stream` та `iconv`). Браузерний еквівалент — `postal-mime`.

Але спершу треба зрозуміти, **чи він нам взагалі потрібен**:

Gmail API вже віддає розібрану структуру (`payload.headers`, `payload.parts`),
і [readEmail.js](../src/gmail/readEmail.js) її обробляє. Парсер сирого MIME
потрібен лише якщо тягнути `format=raw`. Реальна користь — на складних кейсах:
переслані листи, вкладені `.eml`, поламані кодування, вкладення.

```js
import PostalMime from 'postal-mime';

const raw = await fetchGmailRaw(messageId);   // format=raw, base64url
const email = await PostalMime.parse(raw);

email.subject;                    // 'Where is my parcel?'
email.from.address;               // 'customer@example.com'
email.text;                       // чистий текст без HTML
email.attachments[0].content;     // ArrayBuffer — сюди піде barcode-декодер
```

**Ключове:** саме `attachments` роблять його цінним — це шлях до PDF/PNG
етикеток прямо з листа.

### 7. LangChain.js 🔴 — НЕ підходить

Дає structured output і retry-логіку, але важить кілька мегабайт і тягне
десятки залежностей. Для нашої задачі (один промпт → одна відповідь) це
надлишок у десятки разів.

Той самий результат дає нативний Gemini API — **без жодної залежності**:

```js
// Розширення src/ai/gemini.js — Gemini сам гарантує форму відповіді
body: JSON.stringify({
  contents: [{ parts: [{ text: prompt }] }],
  generationConfig: {
    responseMimeType: 'application/json',
    responseSchema: {
      type: 'OBJECT',
      properties: {
        reply:      { type: 'STRING' },
        confidence: { type: 'NUMBER' },
        needsHuman: { type: 'BOOLEAN' }
      },
      required: ['reply', 'needsHuman']
    }
  }
})
```

🎓 `responseSchema` змушує модель повернути валідний JSON заданої форми.
Це прибирає найчастіший баг AI-інтеграцій — коли модель відповідає текстом
вигляду "Ось ваш JSON: ```json{...}```", і `JSON.parse` падає.

Це варто додати в наш код незалежно від решти рішень.

---

## Блок 3 — Штрих-коди та OCR

Зараз розпізнавання етикеток працює через Gemini Vision
([driveScanner.js](../src/depot/driveScanner.js)). Це працює, але має три ціни:
мережевий запит на кожне фото, ліміт 1500 запитів/добу, і модель іноді
"додумує" цифри, яких на фото немає.

Декодер штрих-коду таких проблем не має: він або зчитав код, або ні.

### 8. @zxing/library 🟡 — головна рекомендація

Порт ZXing від Google. Бібліотека підтримує багато форматів, але наш production
allowlist містить лише PDF417 і Code128 — саме їх підтвердив повторний аудит 69
приватних DPD label-фото. DataMatrix у цій вибірці не знайдено.

```js
import { BrowserMultiFormatReader } from '@zxing/browser';

const reader = new BrowserMultiFormatReader();

async function readBarcode(imageDataUrl) {
  try {
    const result = await reader.decodeFromImageUrl(imageDataUrl);
    return result.getText();          // '051129987189428'
  } catch {
    return null;                      // код не знайдено — йдемо у fallback
  }
}
```

Найважливіше: результат далі йде в **уже існуючу** функцію
[parseBarcode()](../src/depot/labelBarcode.js) — вона розбирає штрих-кодовий
вміст (PDF417 / Code128). Тобто інтеграція чіпає лише крок отримання
рядка, а логіка розбору не змінюється.

### 9. QuaggaJS 🔴 — НЕ потрібен

Пропонувався як fallback, але після перевірки: проєкт без релізів з 2017 року,
вміє тільки 1D-коди (PDF417 з етикеток DPD не читає) і на статичних
зображеннях програє ZXing. Форк `@ericblade/quagga2` живий, але дублює
можливості ZXing.

Правильний fallback до ZXing — не другий декодер, а **Gemini Vision, який у нас
уже працює**.

### 10. Tesseract.js 🟡 — умовно, лише якщо буде потреба

OCR у браузері. Може читати текст під штрих-кодом, коли сам код пошкоджений.

```js
import { createWorker } from 'tesseract.js';

const worker = await createWorker('eng');
const { data } = await worker.recognize(imageDataUrl);
await worker.terminate();
```

Чесна оцінка: важить ~2 МБ + мовні дані, і на фото з телефона під кутом
показує гірший результат, ніж Gemini Vision. Оскільки Gemini у нас уже
підключений і робить те саме краще — **сенс з'явиться лише тоді, коли треба
буде працювати офлайн або впертись у денний ліміт API**.

---

## Підсумок: що я справді рекомендую

| # | Інструмент | Вердикт | Причина |
|---|---|---|---|
| 1 | Aider | ✅ Ставити | Git-коміт на кожну зміну = безпечно відкотити |
| 2 | OpenHands | ⏸ Пізніше | Корисно, але спершу закрити Gmail-флоу |
| 3 | Cline | ✅ Ставити | Найкраще для багатофайлових правок |
| 4 | Continue.dev | ⏸ Опційно | Дублює Cline |
| 5 | googleapis | ❌ Ні | Node-only, наш fetch кращий |
| 6 | postal-mime | ⚠️ Якщо треба вкладення | Тільки разом з bundler |
| 7 | LangChain.js | ❌ Ні | Замінюється `responseSchema` безкоштовно |
| 8 | @zxing/library | ✅ Так | Точність замість "здогадок" AI |
| 9 | QuaggaJS | ❌ Ні | Мертвий, дублює ZXing |
| 10 | Tesseract.js | ⏸ Пізніше | Gemini робить те саме краще |

**Порядок дій, якщо йдемо цим шляхом:**

1. Додати bundler (esbuild — один файл конфігу, без магії)
2. Підключити `@zxing/library`, залишити Gemini Vision як fallback
3. Додати `responseSchema` у `gemini.js` — покращення без залежностей
4. `postal-mime` — тільки коли реально знадобляться вкладення з листів

Кроки 1–2 варто робити разом: bundler без конкретної потреби — це складність
заради складності.

---

## Рішення за підсумками обговорення

Узгоджено: пріоритет — Gmail auto-reply; етикетки приходять **вкладеннями в
листах**; обсяг **300–500 листів/день**; на першому етапі — **тільки чернетки**;
збирач — **esbuild** (додано).

### Формати штрих-кодів — визначено по реальній етикетці

Розбір `labels_example/label_example.png` показав два коди:

| Код | Тип | Вміст |
|---|---|---|
| Довгий 1D зверху | **Code128** | `%93K A9P0 5112 9987 1894 2328 372N` — маршрутизація |
| Великий складений 2D-код | **PDF417** | повний semicolon-record посилки |

QR-коду на етикетці немає. Consignment `05112998718942` вже коректно
обробляється наявним [labelBarcode.js](../src/depot/labelBarcode.js).

Етикетка на фото **перевернута на 180°** і зім'ята. Поточний crop/rotation
прохід ZXing читає PDF417 і Code128 у таких фото; це підтверджено приватним
label-аудитом, а не припущенням за зовнішнім виглядом коду.

### Два обмеження, які виявились уже після вибору бібліотек

**1. У service worker немає DOM.**
Приклад з `BrowserMultiFormatReader` вище працює лише там, де є `document`.
У MV3 background-контексті немає ні `document`, ні `Image`, ні `canvas` —
код впаде. Рішення — [Offscreen Documents](https://developer.chrome.com/docs/extensions/reference/api/offscreen):
прихована сторінка з повноцінним DOM. Для `/reschedule barcodes` вона сама
завантажує Drive-фото й запускає ZXing, а service worker виконує лише вузькі
depot lookup/reschedule запити.
Потребує дозволу `offscreen` у маніфесті.

**2. ZXing не читає PDF.**
Він працює з пікселями, а PDF — це векторні інструкції. Оскільки етикетки
приходять вкладеннями, серед них будуть PDF. Потрібен проміжний крок:
`pdf.js` рендерить сторінку в canvas → далі canvas іде в ZXing.

Через це послідовність для вкладення виглядає так:

```
вкладення з листа
   ├─ PDF?  → pdf.js рендерить у canvas
   └─ PNG/JPG? → одразу в canvas
        ↓
   ZXing: PDF417 + Code128       ← швидко, без мережі, без "здогадок"
        ↓ не зчиталось
   Gemini Vision                 ← наявний fallback, уже працює
        ↓
   parseBarcode()                ← без змін
```

Gemini лишається другим кроком, а не першим: декодер або зчитав код точно,
або чесно повернув null. Модель же може впевнено повернути неправильну цифру.

### Ліміти, які визначили дизайн Gmail-флоу

| Ліміт | Значення | Наслідок для коду |
|---|---|---|
| Service worker MV3 | вмирає після ~30 с простою | Батч по 5 листів за тик, решта — наступного разу |
| Gemini free tier | 1500 запитів/добу | 500 листів вкладаються, але запас невеликий |
| Gmail `is:unread` | це не черга | Потрібен власний облік оброблених ID |

Останній пункт — найкритичніший. Gmail-пошук повертає лист доти, доки його
не відкрили, тому без обліку та сама відповідь створювалась би на кожному
тику. Це вирішує [processedStore.js](../src/storage/processedStore.js).

## S09-15: local report image composition
Bot-only pinned sharp0.35.5 (Node>=20.9), installed on current Node20.14 Mac. Separate reportImage adapter, lazy import so native-load failure does not stop bot startup. No browser canvas/server, no external image processor, no AI alteration of evidence. Uses rotate/contain/composite, strips metadata; 8MiB input/output,20M input pixels,1600px width,864px height and processing timeout. Full photo and map attribution preserved. Native binary must be installed through npm ci in bot on target host; fallback preserves text when unavailable.
Official references: [composite](https://sharp.pixelplumbing.com/api-composite/), [installation](https://sharp.pixelplumbing.com/install/).

## S09-18 Discord Web clipboard helper
Separate IIFE bundle injected in ISOLATED world via explicit activeTab popup action; no persistent Discord content script/host grant. clipboardWrite is used only on copy click; clipboardRead absent. No background bridge/CDN credentials or Discord API. CORS fetch of exact attachment URL uses HTTPS allowlist (cdn.discordapp.com/media.discordapp.net), redirects error, credentials omit, no-store,5s abort,8MiB streamed limit; JPEG dimensions<=2000 each checked before bitmap decode. Local PNG conversion for clipboard. Observer is singleton/debounced and WeakMap tracks mounted rows, no history storage.
Sources: [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab), [content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts). Discord markup/CORS are external compatibility boundaries; fail with operator-readable status and use existing export fallback.

S09-18 update6.3.0.86: owner requested automatic loading. Existing IIFE now registered as static isolated/top-frame content script matching only https://discord.com/channels/* at document_idle; popup activation module/UI and activeTab removed. No broader host match. Login-to-channels SPA transition may require one reload; browser site-access policy still applies.

Find map adapter scanMapImage uses existing guarded Maps Static request with one red scan marker, fixed zoom17, no geocoding/destination route. /report mapImage remains unchanged. Optional per-scan coords require extension6.3.0.87; old payload safely omits selected map.

## S09-19 PDF reports — 2026-11-29

Local PDFKit 0.17.2 (pinned for current Node20.14 compatibility; latest0.21 dependencies
require newer Node) renders selectable Unicode text and URI annotations without HTML,
browser or remote rendering. Noto Sans Regular/Bold are bundled under SIL OFL in
bot/assets/fonts; source: https://github.com/notofonts/noto-fonts/tree/main/hinted/ttf/NotoSans.
PDF uses bounded normalized sharp raster input, contain without crop, readable pagination
and no real-data filesystem cache. Files are capped at8MiB; text16000 characters/pages16.
Official docs: https://pdfkit.org/docs/text.html, https://pdfkit.org/docs/images.html,
https://pdfkit.org/docs/annotations.html. Font license shipped alongside assets.

## S09-19 road geometry — 2026-11-29
Existing Google Maps key additionally needs Routes API enabled and allowed by its API
restrictions. No new key/config setting or dependency. One POST to computeRoutes per
prepared report snapshot requests only routes.polyline.encodedPolyline, DRIVE,
TRAFFIC_UNAWARE, OVERVIEW. Same bounded request adapter: 1s deadline including body,
256KB JSON, redirects refused, no retry/raw errors; validated encoded geometry <=4000
characters keeps Static Maps URL comfortably below16384 bytes for normal API keys.
Static map renders enc: polyline; no geometry => markers-only with explicit caption.
No live billed request used in tests; check enabled APIs in Google Cloud before live smoke.
Routes usage may incur additional charges under the account's Google Maps billing.
Official references: https://developers.google.com/maps/documentation/routes/compute_route_directions
and https://developers.google.com/maps/documentation/maps-static/start.
EEA guidance restricts descriptions/steps with maps; neither is requested or displayed:
https://developers.google.com/maps/comms/eea/routes.

## S09-19 connector restoration — 2026-11-30
Supersedes the road-geometry section above: Routes API integration removed at owner
request. mapImage sends the two coordinate pairs as the Static Maps path. No Routes
API enablement/billing required; existing Geocoding and Static Maps usage still applies.

## S09-20 local SQLite adapter
Current Mac/Node20 uses /usr/bin/sqlite3 (verified3.51.0), no new npm/native dependency.
execFile without shell, -init /dev/null -batch -bail -json; SQL supplied on stdin,
values encoded as hex text literals.5s timeout/2MB output, generic errors only.
One table route_assignments(depot,date,route,driver,captured_at), TEXT composite key.
Serialized bot writes, BEGIN IMMEDIATE plus compare-and-swap guard, atomic batch;
unchanged rows retain capture time. Before changing existing day data, VACUUM INTO
creates a rolling .backup; this is not an audit log or off-machine disaster backup.
On another host supply a compatible SQLite CLI adapter; no implicit download/install.


S09-28 email cases reuse the system sqlite3 CLI already required by driver/tasks storage;
no dependency added. Versioned10-message pages keep queue payloads bounded; first7days,
then persisted watermark with overlap. No history.watch/webhook infrastructure required
for one operator. Poll cadence remains2min,5pages/turn; ongoing backlogs are shown as partial.


## Todo Tree workspace setup — 2026-12-11
Owner requested activation and roadmap check. Todo Tree is recommended in
.vscode/extensions.json; machine-local settings remain Git-ignored. Enable highlights,
workspace scanning and tree counts; exclude dependencies, dist, runtime data, private
analysis/photos/configuration and historical checks. Version0.0.226 activates on startup;
showInExplorer is deprecated and ignored, so use View: Show Todo Tree to reveal it.
Todo markers do not replace roadmap/state or authorize implementation of the next task.


### 2026-12-12 — inert email HTML parsing
S09-35 adds pinned parse5 7.3.0 to extract plain text from HTML-only Gmail messages
without DOM execution or external-resource fetches. Version7 remains compatible with
the installed Node20.14 toolchain (8.1.1 pulls entities9 requiring20.19+). It is bundled
locally into the extension. The existing strict legacy MIME/draft path is unchanged.
