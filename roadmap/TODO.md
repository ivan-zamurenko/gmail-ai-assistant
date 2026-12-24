# Roadmap — Todo Tree

Автоматичне представлення [tasks.json](tasks.json) та [state.json](../.workflow/state.json).
Статуси змінюються у state.json; цей файл не редагується вручну.
Оновлення: `node tools/todo-tree.mjs`. Перевірка: `node tools/todo-tree.mjs --check`.

Усього: 78. Завершено: 64. Заплановано: 10. У роботі: 0. Заблоковано: 4.

Завершення реалізації не означає виконання live-перевірок: межі в evidence і CURRENT.
Наступна доступна задача є рекомендацією, а не дозволом починати роботу.

## BLOCKED · 3

- BLOCKED S00-05 — Проверить обнаружение инструкций в выбранном агенте
  [Картка](tasks/S00-05.md) · [Перевірки](../.workflow/evidence/S00-05.json)
  Причина: Потрібен список файлів із Chat: Open Customizations → Instructions або References відповіді; власник підтвердив лише «без помилок», References порожні, debug-логів Copilot Chat за 2026-10-23 немає.

- BLOCKED S04-05 — Проверить Drive на разрешённой тестовой папке
  [Картка](tasks/S04-05.md)
  Причина: Чекає ручного прогону власника в робочій папці Drive: спершу Dry run (скрін + чи Drive не змінився), потім Live з Cancel.

- BLOCKED S09-36 — Prelabeled Collections from Gmail with Discord route selection
  [Картка](tasks/S09-36.md)
  Причина: Owner paused Collections on 2026-12-23. Resume only on explicit owner instruction; Network discovery and implementation are not active.

## ENV_BLOCKED · 1

- ENV_BLOCKED S09-35 — Private email cards, AI review and Discord-confirmed Gmail sending
  [Картка](tasks/S09-35.md) · [Перевірки](../.workflow/evidence/S09-35.json)
  Причина: Очікується приватність emails-ai-reply, яку налаштовує власник, і live-перевірка AI email workflow. Остання перевірка ACL16.12: everyone deny відсутній. Work-PC146 підтверджено18.12; bot43 активовано. Push виконано18.12. Попередні блокери client144/bot rollout/push більше не актуальні.

## TODO · 10

- TODO S06-01 — Зафиксировать контракт и выбор AI provider
  [Картка](tasks/S06-01.md)

- TODO S06-04 — Проверить AI в разрешённом shadow режиме
  [Картка](tasks/S06-04.md)

- TODO S06-05 — Связать ответ ИИ, ручную проверку и черновик Gmail
  [Картка](tasks/S06-05.md)

- TODO S07-01 — Показывать фактический прогресс и partial outcomes
  [Картка](tasks/S07-01.md)

- TODO S07-03 — Проверить клавиатуру, ошибки и устойчивость popup
  [Картка](tasks/S07-03.md)

- TODO S08-01 — Проверить собранное расширение в Chrome
  [Картка](tasks/S08-01.md)

- TODO S08-02 — Собирать чистый релизный артефакт
  [Картка](tasks/S08-02.md)

- TODO S08-03 — Провести ограниченный межсервисный пилот
  [Картка](tasks/S08-03.md)

- TODO S08-04 — Подготовить допуск, остановку и rollback релиза
  [Картка](tasks/S08-04.md)

- TODO S09-12 — Провести разрешённый пилот существующего бота
  [Картка](tasks/S09-12.md)

## DONE · 64

- DONE S00-01 — Безопасно принять существующий репозиторий
  [Картка](tasks/S00-01.md) · [Перевірки](../.workflow/evidence/S00-01.json)

- DONE S00-02 — Воспроизводимо установить и собрать toolchain
  [Картка](tasks/S00-02.md) · [Перевірки](../.workflow/evidence/S00-02.json)

- DONE S00-03 — Создать независимый fixture test harness
  [Картка](tasks/S00-03.md) · [Перевірки](../.workflow/evidence/S00-03.json)

- DONE S00-04 — Подключить обязательные CI проверки
  [Картка](tasks/S00-04.md) · [Перевірки](../.workflow/evidence/S00-04.json)

- DONE S01-01 — Сделать Drive Dry Run действительно немутирующим
  [Картка](tasks/S01-01.md) · [Перевірки](../.workflow/evidence/S01-01.json)

- DONE S01-02 — Проверять вкладку, origin и границу инъекции
  [Картка](tasks/S01-02.md) · [Перевірки](../.workflow/evidence/S01-02.json)

- DONE S01-03 — Убрать чувствительные данные из журналов и ошибок
  [Картка](tasks/S01-03.md) · [Перевірки](../.workflow/evidence/S01-03.json)

- DONE S01-04 — Разделить API ошибки и ограничить повторы
  [Картка](tasks/S01-04.md) · [Перевірки](../.workflow/evidence/S01-04.json)

- DONE S01-05 — Валидировать локальную конфигурацию двух runtime
  [Картка](tasks/S01-05.md) · [Перевірки](../.workflow/evidence/S01-05.json)

- DONE S02-01 — Зафиксировать поддерживаемые barcode форматы
  [Картка](tasks/S02-01.md) · [Перевірки](../.workflow/evidence/S02-01.json)

- DONE S02-02 — Не скрывать неоднозначность номера и parcel
  [Картка](tasks/S02-02.md) · [Перевірки](../.workflow/evidence/S02-02.json)

- DONE S02-03 — Уточнить дату и детерминированное именование
  [Картка](tasks/S02-03.md) · [Перевірки](../.workflow/evidence/S02-03.json)

- DONE S02-04 — Проверять извлечение consignment из текста
  [Картка](tasks/S02-04.md) · [Перевірки](../.workflow/evidence/S02-04.json)

- DONE S03-01 — Проверять depot HTML и результаты lookup
  [Картка](tasks/S03-01.md) · [Перевірки](../.workflow/evidence/S03-01.json)

- DONE S03-02 — Реализовать согласованный рабочий календарь
  [Картка](tasks/S03-02.md) · [Перевірки](../.workflow/evidence/S03-02.json)

- DONE S03-03 — Зафиксировать eligibility policy статусов
  [Картка](tasks/S03-03.md) · [Перевірки](../.workflow/evidence/S03-03.json)

- DONE S03-04 — Показывать полный немутирующий depot preview
  [Картка](tasks/S03-04.md) · [Перевірки](../.workflow/evidence/S03-04.json)

- DONE S03-05 — Безопасно применять подтверждённый reschedule
  [Картка](tasks/S03-05.md) · [Перевірки](../.workflow/evidence/S03-05.json)

- DONE S04-01 — Проверять Drive folder scope и полный список файлов
  [Картка](tasks/S04-01.md) · [Перевірки](../.workflow/evidence/S04-01.json)

- DONE S04-02 — Согласовать Drive plan/apply и коллизии имён
  [Картка](tasks/S04-02.md) · [Перевірки](../.workflow/evidence/S04-02.json)

- DONE S04-03 — Выбрать и реализовать восстанавливаемый runner
  [Картка](tasks/S04-03.md) · [Перевірки](../.workflow/evidence/S04-03.json)

- DONE S04-04 — Добавить journal, cancel и сверку неопределённых writes
  [Картка](tasks/S04-04.md) · [Перевірки](../.workflow/evidence/S04-04.json)

- DONE S05-01 — Обрабатывать все страницы Gmail очереди
  [Картка](tasks/S05-01.md) · [Перевірки](../.workflow/evidence/S05-01.json)

- DONE S05-02 — Нормализовать Gmail message и MIME без side effects
  [Картка](tasks/S05-02.md) · [Перевірки](../.workflow/evidence/S05-02.json)

- DONE S05-03 — Связать candidates письма с подтверждёнными depot фактами
  [Картка](tasks/S05-03.md) · [Перевірки](../.workflow/evidence/S05-03.json)

- DONE S05-04 — Определить безопасную reply/draft policy
  [Картка](tasks/S05-04.md) · [Перевірки](../.workflow/evidence/S05-04.json)

- DONE S05-05 — Создавать подтверждённый draft без повторных эффектов
  [Картка](tasks/S05-05.md) · [Перевірки](../.workflow/evidence/S05-05.json)

- DONE S06-02 — Валидировать AI output и игнорировать инструкции из данных
  [Картка](tasks/S06-02.md) · [Перевірки](../.workflow/evidence/S06-02.json)

- DONE S06-03 — Создать synthetic evaluation и критерии качества
  [Картка](tasks/S06-03.md) · [Перевірки](../.workflow/evidence/S06-03.json)

- DONE S07-02 — Отображать только реально доступные capabilities
  [Картка](tasks/S07-02.md) · [Перевірки](../.workflow/evidence/S07-02.json)

- DONE S09-01 — Зафиксировать совместимость bot/extension queue контракта
  [Картка](tasks/S09-01.md) · [Перевірки](../.workflow/evidence/S09-01.json)

- DONE S09-02 — Проверить доступ и параметры Discord-команд
  [Картка](tasks/S09-02.md) · [Перевірки](../.workflow/evidence/S09-02.json)

- DONE S09-03 — Проверить Firestore rules на локальном Emulator
  [Картка](tasks/S09-03.md) · [Перевірки](../.workflow/evidence/S09-03.json)

- DONE S09-04 — Сохранить результат при сбое доставки Discord reply
  [Картка](tasks/S09-04.md) · [Перевірки](../.workflow/evidence/S09-04.json)

- DONE S09-05 — Проверить listener lifecycle и границу runtime messages
  [Картка](tasks/S09-05.md) · [Перевірки](../.workflow/evidence/S09-05.json)

- DONE S09-06 — Проверить карточки find, историю и минимизацию данных
  [Картка](tasks/S09-06.md) · [Перевірки](../.workflow/evidence/S09-06.json)

- DONE S09-07 — Изолировать optional Maps от основного ответа find
  [Картка](tasks/S09-07.md) · [Перевірки](../.workflow/evidence/S09-07.json)

- DONE S09-08 — Проверить изоляцию и устойчивость личного todo
  [Картка](tasks/S09-08.md) · [Перевірки](../.workflow/evidence/S09-08.json)

- DONE S09-09 — Связать Discord CAD с общей проверкой preview/apply
  [Картка](tasks/S09-09.md) · [Перевірки](../.workflow/evidence/S09-09.json)

- DONE S09-10 — Перевірити й укріпити наявний режим parcel
  [Картка](tasks/S09-10.md) · [Перевірки](../.workflow/evidence/S09-10.json)

- DONE S09-11 — Перевірити й укріпити наявний режим barcodes
  [Картка](tasks/S09-11.md) · [Перевірки](../.workflow/evidence/S09-11.json)

- DONE S09-13 — Створити короткий driver report для повторної доставки в Discord
  [Картка](tasks/S09-13.md) · [Перевірки](../.workflow/evidence/S09-13.json)

- DONE S09-14 — Report: ручний Eircode, навігація та карта
  [Картка](tasks/S09-14.md) · [Перевірки](../.workflow/evidence/S09-14.json)

- DONE S09-15 — Готовий до пересилання report: карта та POD одним зображенням
  [Картка](tasks/S09-15.md) · [Перевірки](../.workflow/evidence/S09-15-IRELAND-IMAGE.json)

- DONE S09-16 — Автоочищення всіх відповідей бота
  [Картка](tasks/S09-16.md) · [Перевірки](../.workflow/evidence/S09-16.json)

- DONE S09-17 — WhatsApp export з двома кнопками копіювання
  [Картка](tasks/S09-17.md) · [Перевірки](../.workflow/evidence/S09-17.json)

- DONE S09-18 — Кнопки копіювання report у Discord Web через розширення
  [Картка](tasks/S09-18.md) · [Перевірки](../.workflow/evidence/S09-18.json)

- DONE S09-19 — Driver report: PDF та Image + text з приватним вибором формату
  [Картка](tasks/S09-19.md) · [Перевірки](../.workflow/evidence/S09-19-IRELAND-PDF.json)

- DONE S09-20 — Daily Route/Driver snapshots and report lookup
  [Картка](tasks/S09-20.md) · [Перевірки](../.workflow/evidence/S09-20.json)

- DONE S08-05 — Змістовні назви змінних у власному коді
  [Картка](tasks/S08-05.md) · [Перевірки](../.workflow/evidence/S08-05.json)

- DONE S09-21 — Parcel-level Pending review policy
  [Картка](tasks/S09-21.md) · [Перевірки](../.workflow/evidence/S09-21-FIRST-CAD.json)

- DONE S09-22 — Read-only /pending review command
  [Картка](tasks/S09-22.md) · [Перевірки](../.workflow/evidence/S09-22.json)

- DONE S09-23 — Persistent delivery task board from reports
  [Картка](tasks/S09-23.md) · [Перевірки](../.workflow/evidence/S09-23.json)

- DONE S09-24 — Problem parcel tasks from private find
  [Картка](tasks/S09-24.md) · [Перевірки](../.workflow/evidence/S09-24.json)

- DONE S09-25 — Single-message depot overview
  [Картка](tasks/S09-25.md) · [Перевірки](../.workflow/evidence/S09-25-WORKDAY.json)

- DONE S09-26 — Food and pharma sender lists
  [Картка](tasks/S09-26.md) · [Перевірки](../.workflow/evidence/S09-26.json)

- DONE S09-27 — Operator readiness and channel usability
  [Картка](tasks/S09-27.md) · [Перевірки](../.workflow/evidence/S09-27.json)

- DONE S09-28 — Persistent email cases without reply generation
  [Картка](tasks/S09-28.md) · [Перевірки](../.workflow/evidence/S09-28.json)

- DONE S09-29 — English application interface
  [Картка](tasks/S09-29.md) · [Перевірки](../.workflow/evidence/S09-29.json)

- DONE S09-30 — Protect food and pharma from rescheduling
  [Картка](tasks/S09-30.md) · [Перевірки](../.workflow/evidence/S09-30-REFACTOR.json)

- DONE S09-31 — Sender status categories and compact private lists
  [Картка](tasks/S09-31.md) · [Перевірки](../.workflow/evidence/S09-31-READ-ERRORS.json)

- DONE S09-32 — Bot-owned sender registry and reschedule filtering
  [Картка](tasks/S09-32.md) · [Перевірки](../.workflow/evidence/S09-32-BLUE-ENTRYPOINTS.json)

- DONE S09-33 — Unread Inbox-only synchronization
  [Картка](tasks/S09-33.md) · [Перевірки](../.workflow/evidence/S09-33-HEADERS.json)

- DONE S09-34 — Retained reschedule channel reports and operation timing
  [Картка](tasks/S09-34.md) · [Перевірки](../.workflow/evidence/S09-34.json)
