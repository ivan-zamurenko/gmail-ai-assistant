# Агенти: відповідальність і передача роботи

Рішення власника від 2026-10-25: розподілити роботу між агентами, прості рішення,
стислий журнал кожного завершеного кроку, консультація щодо специфіки DPD.
Пріоритет — **driver report S09-13 і його залежності**. Цей документ призначає
області, а конкретне доручення визначає задачу й дозволений обсяг реалізації.

## Швидкий старт для будь-якого агента

1. Прочитай [AGENTS](../AGENTS.md), [CURRENT](../.workflow/CURRENT.md), останні
   записи [WORKLOG](../.workflow/WORKLOG.md), [рішення](decisions.md) та свою картку.
   Далі — обов'язковий контекст AGENTS і лише релевантні контракти/код/тести.
2. Звір `git branch --show-current`, `git rev-parse HEAD`, `git status --short`.
   Не читай приватні конфіги. Чужі зміни не включай у свій commit.
3. Знайди конкретне доручення в CURRENT. Якщо немає виконавця, задачі й дозволених
   файлів — запропонуй наступне доручення інтегратору; не призначай себе сам.
4. Для реалізації застосуй [dpd-task-delivery](../.agents/skills/dpd-task-delivery/SKILL.md).
   Якщо клієнт не підтримує skills, прочитай цей файл як інструкцію вручну.
   Не стверджуй, що автоматичне підключення skill перевірено.
5. До зміни поведінки сформулюй очікування й мінімальний тест на конкретний ризик.
   Спершу відтвори збій, потім зміни код. Якщо поведінка вже правильна, використай
   наявне покриття або characterization і перевір чутливість тесту; не вигадуй RED.
   Наявні тести не дублюй і не послаблюй.

## Категорії: один відповідальний на кожну задачу

Це переносні назви ролей, а не прив'язка до моделі чи постійного процесу.
Будь-яку роль може виконати Codex, Claude Code, Copilot або субагент.
Імена Priya/Marek/Sofia тощо в TEAM — перспективи перевірки, не запущені агенти.
Статуси всіх задач зберігаються тільки в [state.json](../.workflow/state.json).

| Роль | Задачі roadmap | Що має робити |
|---|---|---|
| `toolchain_owner` | S00-01…S00-05; S01-03…S01-05; S08-01…S08-04 | Збірка, CI, безпечна діагностика, API-помилки, конфігурація, перевірки й підготовка випуску |
| `extension_owner` | S01-02; S03-01…S03-05; S07-01…S07-03; S09-05; S09-18 | Depot, точний lookup, MV3, listener, preview/apply, popup |
| `drive_owner` | S01-01; S02-01…S02-03; S04-01…S04-05 | Barcode, фізична посилка, іменування, Drive batches і recovery |
| `gmail_ai_owner` | S02-04; S05-01…S05-05; S06-01…S06-05 | Номери з тексту, Gmail, підтверджені факти, AI proposal і чернетки з ручною перевіркою |
| `discord_owner` | S09-01…S09-04; S09-06…S09-17 | Queue contract/rules, доступ, доставка відповіді, Maps, картки й report |

Усього 59 задачі, кожна має одну основну роль. Завершені задачі не виконувати
повторно. Інший фахівець допомагає review, а не створює другу реалізацію.
`integrator` координує доручення, перевіряє результат і веде спільний стан.
Поточний writer може поєднувати свою роль та integrator після явної передачі.

## Черга до report

Це пріоритет власника, а не зміна залежностей у tasks.json. Доступність перевіряти
за поточним state. `roadmap.mjs next` обирає першу доступну задачу в загальному
списку; він не враховує цей продуктовий пріоритет і не видає дозвіл.

| Порядок | Задача | Відповідальний | Результат для report |
|---|---|---|---|
| 1 | S09-01 | discord_owner | Сумісний контракт бота й розширення |
| 2 | S09-02 | discord_owner | Перевірений доступ і параметри команд |
| 3 | S01-03 | toolchain_owner | Безпечні помилки й діагностика |
| 4 | S01-04 | toolchain_owner | Обмежені повтори, зрозумілі API-помилки |
| 5 | S02-04 | gmail_ai_owner | Перевірене витягування номера з тексту для lookup |
| 6 | S03-01 | extension_owner | Перевірені depot HTML і результати lookup |
| 7 | S09-04 | discord_owner | Результат не губиться через збій Discord reply |
| 8 | S09-06 | discord_owner + review extension_owner | Правильні дані картки й посилки |
| 9 | S09-07 | discord_owner | Збій Maps не руйнує основну відповідь |
| 10 | S09-13 | discord_owner + review extension_owner | Компактний англомовний driver report |

Це послідовність реалізації в спільній папці. Read-only аналіз і макет можна
готувати паралельно. S09-13 не потребує виконання всіх S02–S08. Drive та решта
Gmail/AI наразі чекають окремого доручення. S00-05 не блокує цей шлях.

## Як не заважати один одному

- У спільному checkout **один writer**, інші агенти — read-only reviewers.
  Кілька відкритих чатів не створюють ізоляцію. Reviewers не змінюють файли,
  Git index, state, не запускають install/build із записом спільних артефактів.
- До редагування integrator записує в CURRENT: task, роль, конкретну сесію,
  режим, base SHA, дозволені файли, поточний крок і наступну дію.
  Для продуктової задачі оновлює єдині `active_task` та `in_progress` у state.
- CURRENT — передача, а не атомарний lock. Якщо інший агент уже пише або
  статус незрозумілий, новий агент лишається read-only до явної передачі.
  Давня дата запису не є дозволом перебрати роботу.
- WORKLOG/CURRENT/state, evidence, рішення, shared docs, manifest, packages/locks,
  START_HERE та Git index оновлює тільки integrator. Writer передає потрібні
  зміни інтегратору; якщо це одна сесія — виконує їх сам.
- Обидва queue contract.js і firestore.rules узгоджуються як один контракт.
  `executor.js`, `lookup.js`, `depotScript.js`, `depotFlow.js`, `gmailFlow.js`,
  bot `index.js`/`render.js` перетинають категорії: область не дає ексклюзивного
  дозволу на весь каталог, потрібен список шляхів конкретного доручення.
- Справді паралельне редагування — лише після узгодження окремих робочих дерев,
  гілок і непересічних задач. Зараз інфраструктуру для цього не додаємо;
  чинне правило гілки `codex` зберігається.

## Прості рішення та корисні логи

Зберігати наявний стек. Один модуль — одна відповідальність; handlers лише
оркеструють, бізнес-правила не дублюються між popup і Discord. Новий framework,
сервіс логів або універсальна абстракція потребують конкретної користі.

Для майбутніх змін достатньо подій на межах операцій та при збоях:
`component`, `operation`, `phase`, `outcome`, стабільний `errorCode`, за потреби
`durationMs`, `attempt`, випадковий технічний `correlationId`.
Це цільова домовленість, а не твердження про вже реалізований logger.

Синтетичний приклад: `component=discord operation=reply phase=send
outcome=failed errorCode=DISCORD_REPLY_FAILED attempt=1`.
Окремо відрізняти виконання depot, запис queue, доставку Discord і optional Maps/POD.
Помилка доставки відповіді не запускає повтор depot-операції.
Не логувати payload, raw error/provider body, URL сесії, фото, токени, адреси,
телефони або tracking IDs. Повторювані progress-події обмежувати за частотою.
Перевіряти наявні safe-error helpers, а не створювати нові для кожного модуля.

## Коли радитися з власником

Не вгадувати семантику сканів, parcel/event, календар і статуси DPD. Питати,
коли відповідь змінює поведінку, дані для передачі, права, витрати чи великий
рефакторинг. Дати короткий приклад і рекомендований варіант. Решту незалежної
роботи продовжувати; вже погоджені рішення повторно не перепитувати.

Для report ще потрібно визначити спосіб виклику (команда чи дія у /find),
вибір посилки/події та остаточний макет. English, Discord first, без scan history,
Recorded delivery point і ручне перенесення у WhatsApp вже погоджені.
Live/deploy/register, email send та зовнішні дані не дозволяються самим ownership.

## Запис кроку й передача

Після аналізу, test-first, реалізації, перевірки або блокера reviewer/writer
надсилає integrator 1–3 речення. Integrator додає рядок у WORKLOG і актуалізує
CURRENT. Не записувати кожну команду в журнал: точні checks — в evidence задачі.

Шаблон доручення (заповнює integrator у CURRENT):

```text
Task / роль / виконавець-сесія:
Режим: implementation або read-only review
Checkout / branch / base SHA:
Дозволені шляхи:
Поточний крок / зроблено:
Перевірки / неперевірене:
Блокер або питання власнику:
Наступна дія / кому передано:
```

При завершенні: scoped diff, фактичні checks, evidence, status, commit/push,
залишковий ризик, наступна конкретна дія. Не ставити done за результатом аналізу.
Після явної передачі нова сесія звіряє Git заново й починає з незавершеного кроку.

Промпт для підключення будь-якого агента:

```text
Прочитай AGENTS.md, docs/AGENT_ASSIGNMENTS.md і .workflow/CURRENT.md.
Твоя роль: <role>. Доручення: <task ID і scope>. Режим: <implementation/review>.
Спочатку звір фактичний Git і поточного writer. Не бери зайняті файли.
Для реалізації прочитай .agents/skills/dpd-task-delivery/SKILL.md.
Спілкуйся українською, дотримуйся мінімального test-first, передавай короткі
підсумки інтегратору. Питання про специфіку DPD не вирішуй припущеннями.
```

### Report-first update — 2026-11-02

Owner prioritized immediate S09-13 with direct Maps links (no provider calls).
S09-07 is no longer its hard dependency; /find Maps isolation remains open.
Do not infer S09-07 completion from report implementation.

### Report follow-up — 2026-11-03
S09-14 belongs to discord_owner, depends on completed S09-13/S09-07. Owner-approved destination override/navigation/map implemented offline; activation remains separate. Current roadmap has55 tasks.

### Autonomous pass handoff — 2026-11-03
29/55 done; no active writer. See [full roadmap review](ROADMAP_REVIEW_2026-11-03.md) for completed commits and all26 deferred reasons. No ready task without pending policy/access/dependencies. Do not redo completed report/Maps tasks or activate live services from an offline evidence entry.

### S09-15 — WhatsApp-ready report
Owner approved single combined image + copy-ready caption. discord_owner/root implementation, whatsapp_review independent read-only review. New total56 tasks; historical roadmap review remains a dated snapshot.

### S09-16 response cleanup
Owner approved14min private/30min normal and DM. discord_owner/root writer; cleanup_review read-only. Current roadmap57 tasks. Timer lifecycle is separate from queue recovery and never replays depot.

### S09-17: two-button export
Owner verified synthetic WhatsApp Web workflow. discord_owner/root integrates local HTML attachment; share_export_review read-only. Total58 tasks; no extension or slash-command change.

### S09-18 Discord Web buttons
Owner approved extension copy helper. extension_owner/root implementation; discord_copy_review read-only. Total59 tasks. No bot/queue/rules changes; work-PC extension update and live DOM/CORS check pending.

### S09-19 — dual-format driver report, 2026-11-29
Owner approved PDF and image+text picker, recipient/phone and spaced layout. discord_owner/root sole writer; report_review read-only. Current roadmap60 tasks. Bot-only runtime change; live activation separate.

### S09-20 — daily driver archive, 2026-11-30
Owner approved dated route/driver storage and authenticated GET sync. Root/integrator
owns source/queue/bot integration; report_review read-only.61tasks. One SQLite table,
private exact historical lookup; real source DOM and work-PC rollout need verification.

### S09-23 — persistent delivery task board, 2026-12-01
Owner approved report-to-task workflow, assignment and operator✅. Root sole writer/integrator; product_review read-only.65tasks. Bot-only feature; channel privacy and live operator smoke remain deployment boundaries.

### S09-24 — problem tasks from /find, 2026-12-01
Owner approved; root sole writer/integrator, product_review read-only.66tasks. Bot-only attention type/modal on exact find snapshot, shared task board and dedupe.

### S09-25 — Depot overview, 2026-12-03
Owner approved created overview channel; root sole writer, overview_review read-only.67 tasks. One durable aggregate message, existing private admin actions, explicit freshness, owner-confirmed Pending menu prerequisite. See CURRENT/evidence for activation and remaining live smoke.


### S09-34 — retained reschedule reports, 2026-12-11
Owner approved rescheduled-📅 channel, sender-style categories/12h retention and timing.
Root integrates; report_module owns isolated report module/test, blue_audit read-only.
Current roadmap76 tasks. No automatic replay or live depot changes for validation.


### S09-35 — private email review/send, 2026-12-12
Owner approved emails→emails-ai-reply and explicitly confirmed Gmail sending from
Discord. Root integrates; gmail_transport owns adapter/contracts, mail_workflow owns
isolated domain/store/tests, mail_review read-only.77tasks; no actual send for testing.

### S09-36 — Collections backlog, 2026-12-23
Owner explicitly deferred Collections. discord_owner primary, integrator coordinates
Gmail/depot work after resumption. 78 tasks. Blocked; no discovery or implementation
authorized by this roadmap entry. See roadmap/tasks/S09-36.md.
