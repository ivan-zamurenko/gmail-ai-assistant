<div align="center">
  <img src="assets/icon128.png" width="80" alt="DPD Assistance">
  <h1>DPD Assistance</h1>
  <p><strong>Chrome Extension + Discord Bot · Logistics Automation · Computer Vision · AI planned</strong></p>

  ![Manifest V3](https://img.shields.io/badge/Chrome%20Extension-MV3-blue?logo=googlechrome)
  ![ZXing](https://img.shields.io/badge/ZXing-PDF417%20%2F%20Code128-000000)
  ![Firebase](https://img.shields.io/badge/Firebase-Firestore-FFCA28?logo=firebase)
  ![Discord](https://img.shields.io/badge/Discord.js-Bot-5865F2?logo=discord&logoColor=white)
</div>

---

Automation toolkit for a **DPD Ireland parcel depot**, built around a real operational problem: the internal system has no batch tools, so every parcel reschedule is a separate sequence of clicks. This project replaces hours of manual clicking with one action — from the browser **or** from Discord.

It is a small **distributed system**: a Chrome MV3 extension does the work inside the live depot session, and a Discord bot drives it remotely. The two halves never call each other directly — they communicate through a shared Firestore task queue, so either side can be updated independently without breaking the other.

---

## Робота з проєктом

Комплект виконання v1.2 інтегровано зі збереженням чинного продукту.
Початок: [інструкція](00_READ_FIRST.md), [поточна задача](.workflow/CURRENT.md),
[актуальний стан](docs/audit/LOCAL_BASELINE.md), [план](roadmap/ROADMAP.md).
Для локального читання всіх керованих документів відкрийте `START_HERE.html`.
План містить майбутні задачі; їх наявність не означає реалізацію або дозвіл запуску.

## Engineering Highlights

- **Two-process architecture over a shared queue.** Discord bot (Node) and Chrome extension (browser) exchange tasks via Firestore. A versioned contract keeps them decoupled; a version skew degrades gracefully instead of crashing.
- **Real-world computer vision.** Reads DPD labels from hand-held phone photos using local **ZXing-C++ WebAssembly** (PDF417 + Code128), with the proven JavaScript crop/rotation reader as a fallback; the current private 69-photo set remains **69/69 parseable**.
- **Works within MV3's hard limits.** The depot session lives in the tab URL (not cookies), so a service worker can't reach it alone; work is dispatched into the live tab via `executeScript` in the **MAIN world** (the depot rejects POSTs from an isolated world). The queue is polled with `chrome.alarms` because MV3 kills idle workers.
- **Separate runtime credentials.** Discord tokens and service accounts stay in the Node bot. The extension uses **anonymous Firebase Auth** and security rules. Its static local configuration is embedded in `dist`; gitignore keeps values out of Git, not out of browser bundles.
- **Domain-correct logic.** Next-working-day calculation skips weekends and Irish bank holidays; delivery truth is read from scanning history, not the (often stale) arranged date.
- **Modular by default.** UI orchestrates, services hold business rules, adapters hide providers (Drive / Gmail / Firestore) — swapping a provider touches one module. Bundled with **esbuild**, linted with **ESLint 9** flat config.

---

## What It Does

### 1 · Reschedule future-dated parcels
Reads the current depot list and checks each series against physical-parcel history: Pending with today’s CAD or cancelled OFD without any return on that parcel; Goods Held with a confirmed date change to today; OFD/Delivered with a remaining parcel whose latest CAD is today. It computes the next Irish working day and changes the whole series. **Dry-run mode** shows eligibility, reasons and target date without writes; live execution rechecks evidence before Save.

Automatic and manually selected dates use **Europe/Dublin**, excluding weekends and Irish public/bank holidays (including Good Friday and Christmas bank closures). The verified calendar covers **2026–2027**; dates outside coverage stop with an update message. Dry-run shows the target date and calendar version. Retry expires at Irish midnight; old recovery records from before this calendar release are discarded rather than reinterpreted.

### 2 · Scan parcel labels from Google Drive
Drivers photograph labels into a shared Drive folder; the extension reads each photo's barcode (local ZXing decoders), normalises standard 9-digit labels and legacy 8-digit parcel cards, verifies them in the depot, reschedules each exact verified consignment directly (without relying on Pending List), and files processed photos under `YYYY/MM`. Before a live reschedule it persists the exact targets locally; server errors can be retried from the popup or Discord on the same processing day without downloading Drive photos or decoding barcodes again. A previous-day recovery batch expires instead of being moved to a new "tomorrow".

> **Real label used during development:**
>
> ![DPD Label](labels_example/label_example.png)

### 3 · Control from Discord
A Discord bot exposes the same actions remotely and returns a **console-style per-parcel report** right in the channel:

```
/reschedule all       [dry_run]   → scan CAD list
/reschedule parcel    con_id new_date [dry_run]
/reschedule barcodes  [dry_run]   → scan Drive labels
/reschedule retry     [dry_run]   → retry today's saved server errors, no Drive scan
/find        con_id               → live parcel status + route map
/todo add|list|done|clear         → operator to-do list
```

`/reschedule barcodes` runs the same Drive adapter, ZXing parser, exact depot
verification, file naming, recovery queue, and reschedule rules as the popup.
The offscreen document supplies the DOM/canvas that MV3 service workers lack.
Long scans acknowledge immediately and send their final private report by DM;
Google Drive must first be authorized once from the extension popup.

`/reschedule parcel` first resolves exactly one consignment, then applies the
operator-selected future working date. It defaults to dry-run; explicitly
selecting `dry_run:false` confirms a live Save. Dates use `YYYY-MM-DD` in Discord
and are converted to the depot's `DD/MM/YYYY` only inside the executor.

`/find` looks up any consignment live and returns a rich card: status colour, full scan history, the straight-line distance between where the parcel was last scanned and its **Eircode** (resolved via Google Geocoding — Eircodes are proprietary, so OSM can't), and a route map. For a **multi-parcel** consignment it groups the scans per parcel and shows a `(delivered/total)` count with a per-parcel breakdown — so you can see at a glance that parcel 1 is delivered while parcel 2 is still at the depot.

Legacy eight-digit numbers require an explicit leading-zero marker in `/find`:
enter `0` followed by all eight digits. Bare eight-digit input is rejected; the
marker is removed only inside depot Quick Search. Normal 9- and 14-digit numbers
are searched unchanged, and ambiguous results still stop for manual review.

### 4 · Gmail auto-reply *(in progress)*
The popup reads the labelled queue count. Message normalization and source-linked case modules are prepared and tested offline; automatic processing, AI generation and draft creation are not connected. Future replies require human review.

---

## System Architecture

```mermaid
flowchart LR
    U[Operator] -->|slash command| B[Discord Bot<br/>Node · discord.js]
    B -->|enqueue task| F[(Firestore<br/>task queue)]
    SW[Extension Service Worker<br/>chrome.alarms poll] -->|claim| F
    SW -->|executeScript MAIN| T[Live Depot Tab<br/>wsInterlink]
    T -->|per-parcel result| SW
    SW -->|write status + details| F
    F -->|onSnapshot| B -->|reply| U
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Extension | Chrome MV3, `chrome.scripting` (MAIN world), `chrome.alarms`, `chrome.identity` |
| Bot | Node.js, `discord.js` |
| Queue | Firebase Firestore (REST + anonymous Auth from the extension, Admin SDK from the bot) |
| Vision / OCR | Local ZXing JavaScript + WebAssembly (PDF417 · Code128) |
| Google APIs | Drive v3, Gmail, OAuth 2.0 via `chrome.identity`; Geocoding + Maps Static (bot side) |
| Build / Quality | esbuild bundling, ESLint 9 flat config |
| UI | Vanilla JS + CSS (Apple-inspired) |

---

## Project Structure

```
src/                     # Chrome extension
├── background/          # Service worker — event wiring only
├── queue/               # Firestore listener: contract · adapter · executor
├── depot/               # Injected depot scripts, barcode + lookup logic
├── gmail/               # Gmail labels as a work queue
├── popup/               # UI (thin orchestrator + feature flows)
├── auth/  · config/  · utils/
bot/                     # Discord bot
└── src/                 # commands · queue · Firestore · todo
```

Each half is independently deployable: update the bot **or** the extension without touching the other, unless the shared queue contract itself changes.

---

## Roadmap

| Status | Milestone | Notes |
|:---:|---|---|
| ✅ | Reschedule future-dated parcels | CAD scan, dry-run, Irish-holiday aware |
| ✅ | Drive label scanning | Local ZXing, historical 69/69 on the current private validation set, auto-filing |
| ✅ | Discord bot + Firestore queue | `/reschedule`, `/todo`, distributed contract |
| ✅ | Extension queue listener | service-worker poll → depot tab → result |
| ✅ | Console-style per-parcel reports in Discord | dry-run list + live actions |
| ✅ | `/find` live parcel lookup | status, Eircode distance, route map, multi-parcel `(x/n)` |
| ✅ | `/reschedule parcel` executor | exact lookup + chosen-date dry-run/live reschedule |
| ✅ | `/reschedule barcodes` executor | offscreen Drive/ZXing scan + ephemeral progress bar + private DM result |
| 🚧 | Gmail auto-reply | depot-grounded drafts, human-in-the-loop |
| 📋 | Delivery verification | delivered-vs-expected → mini-report in Discord |
| 📋 | Carrier adapter layer | swap DPD for another carrier without touching logic |
| 📋 | Processing history | timestamped audit log of every reschedule |

---

## Setup

**Extension**
1. `npm install` → `npm run build` (bundles to `dist/`)
2. `chrome://extensions` → **Developer mode** → **Load unpacked** → select `dist/`
3. Copy `src/config/local.example.js` → `local.js`; add Drive folder and Firebase web config (`apiKey`, `projectId`)

**Bot**
1. `cd bot && npm install`
2. Copy `config/local.example.js` → `local.js`; add the Discord token and Firebase service account
3. `npm start`

> OAuth consent is handled by the signed-in Chrome profile — no manual token setup. All secrets stay in gitignored `local.js`.

---

## Why I Built This

I work at a DPD Ireland depot. The management system has no batch tooling, so I built one — and used it as a testbed for production-shaped problems: MV3 constraints, OAuth, a distributed queue with a clean contract, and applied computer vision on genuinely messy real-world images.

---

*Chrome MV3 · Discord.js · Firebase · ZXing · Google APIs*

`/report con_id:<number> [eircode:<correct destination>]` produces a compact driver report. Without override it uses the depot Eircode; invalid values require correction. Two navigation links, optional overview map and POD/404 can be forwarded manually. Manual Eircode changes only the report; verify it matches the shown street address. Updated command registration/runtime activation still pending.

WhatsApp forwarding: `/report` now returns one combined map/POD JPEG and a clean caption. Save the image, copy the report text and paste it as the WhatsApp image caption. Navigation URLs stay clickable text; no automatic WhatsApp send.

New bot replies are automatically removed on a best-effort basis: private replies (including deferred progress), normal/channel messages and DMs5min after successful sending. Edits do not extend the timer; private followups have their own5min timer capped by the interaction token window. Mail notifications also expire; unfinished mail stays in the local list. Timers require the Mac bot to stay running and reset on restart. Existing messages are not purged.

For easier WhatsApp Web transfer, open the report attachment `open-for-whatsapp.html` locally in Chrome. Copy/paste the image first, then copy/paste the caption using the two buttons. No WhatsApp API or automatic sending; saved report files remain after Discord cleanup.

Discord Web copy buttons: update the extension, open the Discord chat, click DPD extension → “Увімкнути копіювання report у Discord”. Use the two buttons beside report to copy image then caption. Re-enable after page refresh. This requires Chrome Web Discord, not the desktop Discord application; HTML export remains available as fallback.

Owner update2026-11-03: HTML report export has been removed. Use the extension copy buttons in Discord Web; unusually long reports still attach complete .txt text. Earlier HTML-export instructions describe retired behavior.

### Driver report formats — 2026-11-29

Ready `/report` now opens a private Discord card with **PDF report** and **Image + text**.
PDF is one document with clickable navigation, optional recipient name/phone, source map
and POD. Long addresses flow onto extra pages. Image + text retains the existing caption,
JPEG and Discord Web copy controls. Both formats use the same selected parcel/event snapshot;
format buttons expire after14minutes and never rerun depot work. Forward files manually in
WhatsApp. Bot0.3.5 uses the owner-selected two-column PDF: event facts beside POD, recipient/contact
beside the map, small header logo and plain clickable navigation. No watermark or image
frames; extension/commands/rules unchanged.

Report maps draw a straight connector between scan and destination markers.
This is a visual connection, not a driving route. Routes API is not used.
Existing Geocoding and Maps Static services remain in use.

Report files use `conId_YYYY-MM-DD_HHmmss` with generation time in Europe/Dublin.
Discord Web copy support for these names requires extension6.3.0.116 or later;
older report filenames remain supported.

Extension6.3.0.117 replaces the previous copy controller on reinjection instead of
reusing its stale filename matcher. Refresh Discord after updating the extension.

Daily driver archive (bot0.3.6/extension6.3.0.118): `/drivers sync` reads Route/Driver
via authenticated depot GET and archives dated assignments in local SQLite;
`/drivers list date:2026-11-30` shows the saved day. Private `/report` picker shows
assigned driver for the exact historical scan depot/date/route. No driver in exports.
SQLite CLI `/usr/bin/sqlite3` required; data/rolling backup stay in ignored bot/data.
Real Drivers Routes HTML is still awaiting owner smoke; incomplete responses fail closed.

Discord copy controls: install extension6.3.0.124 from `dist/`, reload it in Chrome and refresh Discord Web. The helper survives login-to-channel navigation and recognizes image-only JPEG previews. Select **Image + text** for copy controls; PDF is a separate format. Real browser DOM/CORS still requires a work-PC smoke check.

## Обов’язкові доставки — S09-23

`/report` → вибери точну посилку/подію → **‼️ Додати задачу**. Картка у погодженому
`delivery-tasks-‼️` зберігається до завершення (виняток із5хв очищення відповідей).
**Водій** показує сьогоднішній архів `/drivers sync`, окремо від попереднього водія.
**Взяти в роботу / Проблема / Виконано** змінюють лише локальну задачу.
Реакція **✅ від автора задачі з поточними Administrator правами** також закриває її.
Це не Delivered scan і не повідомлення водієві. **Звіт** повторно читає точну подію
через чинну queue, зберігаючи виправлений Eircode; відповідь залишається приватною.

`/delivery list` показує приватний список у Discord: по 5 задач на сторінку, зі статусами, водіями та посиланнями на картки. ID для ручного закриття міститься внизу кожного блоку.
`/delivery close task_id:<ID>` дозволяє явно закрити задачу з недоступною карткою.
Невизначена публікація ніколи не повторюється автоматично: перевір канал перед
закриттям/повторним додаванням. Закриті задачі лишаються в локальній історії.
Архів: `bot/data/delivery-<guild>.sqlite` на Mac (0600), без фото, адреси чи телефону;
лише ідентифікація посилки/події, необов’язковий Eircode override, водії та історія.
Реєстрація команд і рестарт бота потрібні; розширення для цієї функції не змінюється.
Канал має бути єдиним текстовим каналом із цією назвою; власник дозволив видимість для `@everyone`;
боту потрібні View Channel, Send Messages, Read Message History. Права каналу
автоматично не змінюються. Імпорт із `/pending review` у задачі ще не реалізований.

Drivers sync update6.3.0.125: keep the authenticated **Dashboard** open and run `/drivers sync`.
The extension reads Drivers Routes through GET without opening that view. Rows with an empty Driver
are omitted; saved assignments are never cleared by omission. Invalid nonempty rows still stop import.

## Проблемна посилка без доставки — S09-24

`/find con_id:...` → вибери конкретний **Parcel**, якщо їх кілька →
**‼️ Позначити проблемною** → введи коротку причину (1–240 символів).
Наприклад: «Затримка доставки», «Перевірити адресу», «Знайти в депо» або власний текст.
Причина буде видима в погодженому каналі `delivery-tasks-‼️`.
Картка має назву **Проблемна посилка**; попередня доставка або CAD-класифікація не потрібні.
Кнопка **Картка посилки** робить приватний точний `/find` для цієї фізичної посилки.
Якщо її немає у свіжому результаті, інша посилка замість неї не показується.
Вибір водія, стани, ✅ і `/delivery list` спільні з повторними доставками.
Активний дубль для тієї самої посилки не створюється навіть між двома типами задач.
За відсутності підтвердженого номера фізичної посилки з історії сканів додавання недоступне;
невідомий номер не вгадується. Статус у depot не змінюється. Фото/контакти/адреси/Notes
зі знайденої картки не копіюються в задачу; зберігається лише введена оператором причина.
Оновлення розширення й реєстрація нових slash-команд для цієї функції не потрібні.
