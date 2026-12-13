# Аудит проекта (2026-12-12)

Статус: **read-only аудит после релиза 2.5.0.** Три параллельных прохода:
архитектура и бандлы, качество/безопасность/тесты, сборка/релиз/тулинг.
Ключевые находки перепроверены по исходникам. Ничего не менялось.

База: `main` `3b812eb`, расширение 2.5.0, desktop 1.3.13 / 1.2.13.

## 0. Статус P0 (Волна 1, 2026-12-12)

| Пункт | Статус | Коммит |
|---|---|---|
| `bump-version` и `package-lock` | ✅ | `6c3e3b9` |
| Release-гейты и tag↔version | ✅ | `6c3e3b9` |
| Desktop PDF-хелпер | ✅ | `0662ace` + app `7b1305b` |
| File-queue scoping (AI Studio) | ✅ | `6dda06b` |
| BYOK TTL и storage quota | ✅ частично: критичные пути | `2fbd6e1` |
| GSA timers | ✅ | `e55f0cb` |

Детали и остаточные ограничения — `docs/decisions/2026-12-12-wave1-p0-fixes.md`.
Полная обёртка всех `storage.local.set` и остальные lifecycle-утечки остаются
в Волне 3.

### Волна 2 (2026-12-12)

| Пункт | Статус | Коммит |
|---|---|---|
| Gemini-политика из SW (−26 КБ) | ✅ | `1f1b87c` |
| MAIN-парсеры без side-effect (−12 КБ) | ✅ | `1f1b87c` |
| Desktop MAIN-список из registry | ✅ | `3c45e69`, apps `b7a379d` / `d19a581` |
| Retry/stream-скелет | ⏸ отдельная волна: нужен behavior-тест | — |

Детали — `docs/decisions/2026-12-12-wave2-bundle-and-registry.md`.

### Волна 3 (2026-12-12)

| Пункт | Статус |
|---|---|
| Storage quota/lastError (22 сайта) | ✅ |
| Обязательный fullHistory envelope | ✅ |
| Widget lifecycle (observer/mql) | ✅ |
| Strict-core + coverage на PR | ✅ |
| Docs/CI/зависимости | ✅ |

Детали — `docs/decisions/2026-12-12-wave3-hardening.md`.

### Волна 4 (2026-12-12/13)

| Пункт | Статус | Коммит |
|---|---|---|
| Retry/stream-скелет Claude/Perplexity | ✅ | `95b780e` |
| Индекс архивов вместо `get(null)` | ✅ | `6a8f580` |
| Coverage-полы для core | ✅ | `43a335c` |
| Dependabot: игнор мажоров | ✅ | `43a335c` |
| Остаточные ограничения | ✅ options budget 78k; +2 coverage-пола; worker-warning non-actionable | `TBD` |

Детали — `docs/decisions/2026-12-12-wave4-leftovers.md`.

## 1. Резюме

Проект в хорошей форме: сборка SSOT-driven, релизы воспроизводимы, тестов
много, опасных sinks (`eval`, `innerHTML =`, remote import) нет. Основные
улучшения — не «переписать всё», а убрать несколько конкретных источников
риска и лишнего веса.

Пять главных находок:

1. **P0. `bump-version` испортит `package-lock.json` на следующем релизе.**
   Скрипт заменяет все `"version": "2.5.0"`, а таких строк четыре: две
   корневые и две у транзитивных пакетов `@cacheable/utils` и `cacheable`.
   После bump 2.6.0 их `version` станет 2.6.0, а `resolved`/`integrity`
   останутся от 2.5.0.
2. **P0. Release workflow не запускает тесты и гейты и не сверяет тег с
   версией.** Релиз может уехать с красного дерева или под тегом `v2.5.0`
   с ассетами `v2.5.1`.
3. **P0. Desktop Pake-бандлы не содержат `core/pdf-bytes.js`.** В обоих
   приложениях `window.AiCmPdf` не определяется, поэтому PDF-текст
   вложений молча недоступен (fallback `pdf-unavailable`).
4. **P0. На `aistudio.google.com` одновременно работают Gemini и AI Studio
   file-queue.** Оба слушают одни и те же DeepSeek-именованные события;
   пустая очередь Gemini может ответить `drained:true` раньше, чем AI Studio
   закончит вложения. Нужен co-existence тест и scoping по платформе.
5. **P1. Два больших измеримых перерасхода бандла.** 43,5 % `background.js`
   (27 КБ) — модуль `gemini-intercept-logic` ради двух функций; 8,4 %
   `content.js` (34 КБ) — два MAIN-парсера ради side-effect. Оба лечатся
   без lazy-loading и без ESM-миграции classic-модулей.

Дополнительно: BYOK-кэш хранит полный текст переписки без TTL; запись в
`storage.local` почти нигде не проверяет quota/`lastError`; GSA-тесты
оставляют реальные секундные интервалы в Jest-воркерах.

## 2. Метод и метрики

- Runtime-исходники: **143 файла / 67 390 строк** (`core`, `adapters`,
  `utils`, `options`, `parser`, `print`, `types`).
- Тесты: **347 файлов / 101 153 строки / 5 004 `test`/`it`**.
- Бандлы: content **410 045 / 412 000** (headroom 1 955), background
  **62 224 / 63 000** (776), options 73 994 / 76 000; print 9 718,
  shared-i18n 1 143.
- MAIN-регистрации: **1 444 749 B** на 7 платформ; Gemini — 688 064 B
  (22 скрипта).
- Платформенный код: **45,9 %** продуктовых строк (30 060 / 65 508).
- Плагиат-метрики: 530 `typeof X === 'function'`, 207 `window.AiCm*`,
  75 `window.__aiCm*`, 139 `CustomEvent`, 54 `with (D)`, 121 `__bind(`.
- Долг типов: 575 any-подобных строк; `strict: false` для `core/**`.
- Ошибки: 1 657 `catch`, 479 пустых (28,9 %); whitelist — 419 входов.
- Чистые счётчики: 22 `storage.local.set`, у 17 нет callback;
  `getBytesInUse` — 0.

## 3. Что уже сделано хорошо

- Нет `eval`/`new Function`, строковых таймеров, remote dynamic import.
- Нет присваиваний `innerHTML`/`outerHTML`; печать и markdown экранируются,
  ссылки протокольно ограничены.
- Сборка проверяет dist: rewired manifest, ровно один локальный script,
  allow-list JS, Firefox-инварианты.
- `registry.json` — реальный SSOT для MAIN-регистраций; reconciliation
  идемпотентен, `gen:check` ловит drift.
- AST-ключи для catch/console вместо line-пинов; сдвиг строк больше не
  требует re-pin.
- Есть per-file coverage ratchet для 9 файлов, DOM replay corpus, weekly
  audit/coverage/dom-fixtures.
- Ограничения осознаны и задокументированы: ESM в content scripts, lazy
  platforms, observer DI — no-go с условиями пересмотра.

## 4. P0 — исправить до следующего релиза

### 4.1. `bump-version` и `package-lock.json`

**Evidence.** `package-lock.json:3,9` — корневые версии; `:557` —
`@cacheable/utils@2.5.0`; `:3687` — `cacheable@2.5.0`.
`tools/bump-version.mjs:120` делает `replaceAll(text, '"version": "2.5.0"',
'"version": "2.6.0"')` по всему lock-файлу.

**Эффект.** Следующий bump сделает lock внутренне противоречивым:
`version` 2.6.0 при `resolved`/`integrity` от 2.5.0. `npm ci` может
отказаться работать или молча переписать lock.

**Fix.** Обновлять только `version` и `packages[""].version` (JSON-разбор
или якорный regex). Добавить фикстуру с транзитивным пакетом той же версии
в `tests/release-tools.test.js`.

**Оценка:** 2–3 ч, низкий риск.

### 4.2. Release workflow: гейты и tag↔version

**Evidence.** `.github/workflows/release.yml` не содержит `npm test`,
`gen:check`, `tsc`, `lint:arch`, `lint:baseline`. Версия берётся из
`manifest.json:18-20`, тег — из события (`:220-230`), сверки нет.
Нет `timeout-minutes`/`concurrency`.

**Эффект.** Релиз может быть собран из красного коммита; тег и имена
ассетов могут разъехаться.

**Fix.** Добавить в release job те же гейты, что в lint; проверку
`tag == "v" + manifest.version`; timeout и concurrency. Это +2–3 минуты
к релизу.

**Оценка:** 3–4 ч, низкий риск.

### 4.3. Desktop: PDF-хелпер вне Pake-бандла

**Evidence.** Chrome SW регистрирует `core/pdf-bytes.js` для DeepSeek,
Gemini, Qwen и AI Studio (`core/background.ts:150-159`). В Pake-бандле
DeepSeek есть только чтения `window.AiCmPdf`
(`ai-context-monitor/pake-bundle.deepseek.js:4137-4145`), определения нет:
`MAIN_WORLD_FILES` (`build-pake-bundle.js:29-42`) этот файл не включает.
Аналогично Google.

**Эффект.** PDF-вложения в desktop-приложениях не извлекаются; ветка
молча уходит в `pdf-unavailable`. Пользователь видит экспорт без текста PDF.

**Fix.** Добавить `core/pdf-bytes.js` в оба списка перед files-модулями и
проверить наличие `window.AiCmPdf =` в собранном бандле. Стратегически —
генерировать список из registry + явные extras (см. 6.3).

**Оценка:** 1–2 ч, низкий риск.

### 4.4. AI Studio: коллизия file-queue

**Evidence.** Gemini и AI Studio оба матчат `aistudio.google.com`
(`core/platforms/registry.json:30-35,120-124`) и оба грузят files-модуль.
Все четыре files-модуля слушают одни и те же события
`ai-cm-deepseek-files-*` (`gemini-files.ts:435-436`,
`aistudio/files.ts:654-655`). `aiCmFilesQueuePending()`
(`core/base-handler.ts:348-368`) читает одно последнее `pending`, а
`aiCmExportFilesDrainThen()` (`:385-426`) резолвится на первом
`drain-done` с тем же request id. Gemini отвечает `drained:true`, если
пуста **его** очередь (`gemini-files.ts:425-427`).

**Эффект.** Экспорт на AI Studio может начаться до завершения вложений;
часть файлов теряется. Per-module тесты это не ловят — нужен co-existence
тест.

**Fix.** Добавить `site`/`platform` в detail запроса/ответа и фильтровать
по нему; `aiCmFilesQueuePending` должен читать ответ для запрошенной
платформы, а не последний. Тест: на одном стенде загрузить оба модуля,
оставить pending только у AI Studio и проверить, что drain не срабатывает.

**Оценка:** 0,5 дня, средний риск (трогает 4 модуля и экспорт).

### 4.5. Storage: quota и BYOK-кэш

**Evidence.** 17 из 22 `storage.local.set` без callback; `getBytesInUse`
не используется; импорт архива показывает «готово», не проверяя
`lastError` (`options/options.ts:1538-1542`). `aiCmPruneHistory()`
запускается на **каждое** изменение `aiCmHistory:*`
(`core/background.ts:1123-1136`) и читает все ключи и значения
(`:993-1088`). `ai-cm-byok-cache` хранит полный текст переписки
(`core/content-byok.ts:111-113`), без TTL и без удаления при сбросе
диалога.

**Эффект.** Тихопотеря истории/настроек при quota; ложное «готово»;
полный текст чата лежит в `storage.local` бессрочно; SW читает мегабайты
архивов на каждый publish.

**Fix (по частям).**
1. Обёртка `storageSet` с проверкой `chrome.runtime.lastError` и diag.
2. `getBytesInUse`/учёт занятого перед импортом; честная ошибка в options.
3. Индекс архивных ключей вместо `get(null)` на каждом изменении.
4. BYOK: TTL 1 ч + удаление при reset/export, либо перенос в
   `storage.session` (только память).

**Оценка:** 1–2 дня, средний риск.

### 4.6. GSA-тесты: реальные интервалы в Jest

**Evidence.** `tests/adapters/gsa-fetch-consent-telemetry.test.js` вызывает
`installStand()` 8 раз, каждый раз исполняет `core/google-search/intercept.ts`,
который запускает `aiCmPoll(..., 1000)` (`:2023-2026`). `useFakeTimers` в
файле нет, teardown интервалов нет; `afterEach` только восстанавливает
моки (`:129-133`).

**Эффект.** Предупреждение «worker process failed to exit gracefully» и
периодические зависания CI.

**Fix.** `jest.useFakeTimers()` до `loadGlobal(MAIN_SRC)` и
`jest.clearAllTimers()`/`useRealTimers()` в `afterEach`; либо тестовый
хук остановки poll.

**Оценка:** 1–2 ч.

## 5. Архитектура: что улучшать дальше

Порядок учитывает действующие no-go: lazy platforms, механическая
ESM-миграция classic-модулей и полный observer DI не предлагаются.

### 5.1. Убрать Gemini-логику из service worker (−26 КБ)

`core/background.ts:104` импортирует только
`getProactiveThresholds`/`pickProactiveThreshold`, но тянет весь
`utils/gemini-intercept-logic.ts` (2 495 строк). Esbuild metafile:
**27 048 B из 62 224 B (43,5 %) `background.js`**. Причина — top-level
`window.GeminiInterceptLogic = api` / `self... = api` (`:2490,2494`).

**Fix.** Вынести блок `:1763-1820` в `utils/metrics/proactive.ts`;
публикацию `window/self`-зеркал перенести в build-обёртку classic-артефакта
(прецедент — `classicIife(..., globalName)`), а не держать в ESM-исходнике.
Ожидаемо: background 62 224 → ~36 000, headroom 776 → ~25 000.

**Оценка:** 0,5–1 день, низкий риск.

### 5.2. Убрать двойной импорт MAIN-парсеров из content (−15…−35 КБ)

`core/content.ts:59,66` импортирует `gemini-batchexecute-parser` и
`google-search-folwr-parser` только ради side-effect (`window.*`).
Метрика: **34 351 B (8,4 %)**; GSA-парсер дополнительно втягивается
`require` из `adapters/google-search-adapter.ts:51` (тестовый путь).
Удаление обоих импортов и require — до **−34,7 КБ**; реалистично 15–28 КБ.

**Fix.** Сделать парсеры side-effect-free ESM; зеркала публиковать в
classic-обёртке; в ISOLATED импортировать только используемые функции;
`export-manager` перевести с `window.GoogleFolwrUtils` на прямые импорты;
`require` в адаптере заменить на инъекцию/настоящий import-edge.

**Оценка:** 2–3 дня, средний риск (парсерные тесты и зеркала).

### 5.3. Desktop: список MAIN-файлов из registry

Сейчас оба `build-pake-bundle.js` держат рукописные списки, а guard
сканирует только один каталог. PDF-хелпер уже потерялся. Нужен
`platformId` в `sync-desktop-apps.mjs`, генерация
`ai-context-monitor/pake-main-world.json` из `registry.scripts[]` + extras,
потребление в обоих приложениях и проверка в `--check`.

**Оценка:** 6–8 ч, средний риск.

### 5.4. Общий скелет retry/stream/SPA для ESM-перехватчиков

Claude, Perplexity, Qwen и GSA уже ESM и уже импортируют
`utils/intercept-common.ts`. Туда можно вынести:
`createRetryBackoff(30s→120s)`, `consumeStream()` (clone/reader/decoder),
`installSpaChangeHook()`. Claude и Perplexity сейчас дублируют retry-контроллер
и read-loop почти построчно (`claude:38-60,1604-1636`,
`perplexity:40-59,570-584`). Выигрыш ~100–150 строк и одна политика retry.

**Оценка:** 1–2 дня, низкий риск.

### 5.5. Adapter factory из registry

`registry.json` содержит `adapter` для всех платформ, но
`core/content.ts:1238-1259` всё ещё хардкодит 8 hostname-веток, и порядок
важен. Сгенерировать `core/platforms/adapters.ts` (platform id →
constructor, ordered matches) и заменить switch. Это завершает SSOT
для ISOLATED-стороны.

**Оценка:** 1–2 дня, средний риск.

### 5.6. Один файловый queue-engine для 4 платформ

Четыре модуля (DeepSeek/Gemini/Qwen/AI Studio) — один и тот же state
machine: 3 871 строка, 3 046 нормализованных, 145 528 B MAIN-артефактов.
Общий classic `utils/files-queue.js` с платформенными хуками
(`refFromPayload`, `fetchText`, `fetchPdf`, `sectionFormat`) уберёт
~1,5–2 тыс. строк. Делать только после 4.4 (scoping событий).

**Оценка:** 4–6 дней, высокий риск.

### 5.7. Снять устаревшее ограничение «только append в конец»

Комментарии `content.ts:326,2554-2557` и `background.ts:1153-1157`
объясняют tail-импорты и дубли хелперов line-пинами catch-whitelist. Но
whitelist уже `@2` с AST-ключами, и тест явно разрешает вставку строк
(`tests/catch-hygiene.test.js:219-221`). После проверки оставшихся пинов
tail-импорты можно поднять наверх, а SW-дубли `swallowSoft`/`aiCmDiagWarn`
заменить импортом (сохранив разную семантику gates).

**Оценка:** 0,5–1 день, низкий риск.

### 5.8. Guardrails: граф бандла и порядок registry

- `check:size` проверяет только три суммы; добавить top-10 вкладчиков из
  esbuild metafile и лимиты для известных тяжёлых модулей.
- Запретить ISOLATED-входу импортировать MAIN-only парсеры (кроме
  разрешённых), включая `require`.
- Валидировать порядок `scripts[]` (сейчас проверяется только `[0]`) и
  покрытие `adapter` в `content_scripts[0].js`.
- Добавить `core/platforms/registry.json` в `watchFiles` — сейчас
  `--watch` не реагирует на его правки.

**Оценка:** 1–1,5 дня суммарно.

### 5.9. Поправка к lazy-platforms spike

В `docs/audits/2026-12-lazy-platforms-spike.md:15-24` «63 %» — это
отношение **исходных** байт к минифицированному бандлу. Реальная
минифицированная доля платформенного кода ≈ **80,8 КБ / 19,7 %**. Это
усиливает прежний no-go: верхняя граница экономии ~81 КБ, а не 259 КБ.
Вернуться к теме стоит только при headroom < 1 КБ или профиле старта.

## 6. Качество кода и тесты

### 6.1. Типы

`tsconfig.json:7` — `strict: false`; `tsconfig.strict.json` покрывает
только `types/` и `adapters/`; `tsconfig.lint.json` исключает `core/**`.
Итог: 575 any-подобных строк, 688 `any`, при 0 `@ts-ignore` и 2
`@ts-expect-error`. Самые «any»-файлы: `qwen/intercept.ts` (37),
`gemini-intercept-logic.ts` (37), `qwen-history-parser.ts` (35),
`archive-import.ts` (30), `aistudio/intercept.ts` (29).

**Рекомендация.** Не включать strict на весь `core` сразу. Добавить
`tsconfig.strict-core.json` с чистыми модулями (`content-threshold-policy`,
`content-snapshot-policy`, `content-model`, `utils/metrics/*`) и расширять
по мере касания. Это даёт эффект без большого рефакторинга.

### 6.2. Покрытие

Coverage-пола есть только для 9 parser/adapter-файлов. `core/**` (content,
widget, interceptors, export-manager) вне полов. При этом PR CI запускает
`npm test` **без** coverage, а ratchet проверяется только weekly
`coverage.yml`.

**Рекомендация.** Запускать `test:coverage` в PR/push (или отдельным
job с кэшем) и добавить полы для 3–5 самых рискованных core-файлов после
стабилизации.

### 6.3. Тихие catch и события

- 419 whitelisted catch / 51 файл; 479 пустых (28,9 %). Приоритет —
  storage/parser/security-adjacent, не массовая чистка.
- 70 dispatch `CustomEvent`, 47 чтений `detail`, 0 проверок provenance.
  Любой page-script может подделать `ai-cm-full-history` и подсунуть
  фейковые метрики/экспорт. Runtime-валидатор проверяет форму, но не
  источник. Минимум: обязательная envelope-проверка (не только debug) и
  sanity-checks (count ↔ messages, convId, длины). Полная аутентификация
  в page-world нереалистична — это надо зафиксировать в threat model.

### 6.4. Lifecycle

`core/widget.ts:959-971` создаёт `themeObserver` и `matchMedia`-listener
без teardown; при повторном `createWidget()` остаётся старый observer на
detached-контейнере. Document-listeners (`:846-847`) тоже не снимаются.
Позитивный пример — safe-bottom observer с teardown (`:756-770`).

**Fix.** Хранить observer/mql в состоянии виджета, disconnect/remove при
уничтожении; заменить 7 886-символьную HTML-строку (`:914`) на
node-construction или локале-фрагменты.

### 6.5. PDF `postMessage('*')`

`core/content-pdf.ts:202-207` и `core/pdf-bytes.ts:227` шлют в `'*'`;
оба receiver'а проверяют `source`/magic, но не `origin`
(`content-pdf.ts:338-341`, `pdf-bytes.ts:826-829`). Это same-window, не
утечка, но контракт слабый. Заменить на `location.origin` и проверять
`ev.origin`.

## 7. Тулинг, CI и документация

### 7.1. Сборка

- Пять почти одинаковых `write*Classic` (`build.mjs:513-672`) — свести в
  таблицу `{source, output, globalName, assert}` (~160 строк).
- Три ручных ESM-exclusion-списка (`:292-317,353-370`) — заменить
  автоопределением импортов.
- Три реализации `.js→.ts` (`build.mjs:708-716,922-930`,
  `tools/gen-platform-registry.mjs:35-42`) — один helper.
- `rewireHtmlText` молча удаляет все локальные `<script>` после первого
  (`:827-837`) — добавить ошибку при >1.
- `watchFiles` не включает `registry.json` (`:1525-1546`).
- `verify()` вырезает только блочные комментарии перед поиском `import(`
  (`:1168`) — line-comment даёт false-positive.

### 7.2. Registry

- Порядок `scripts[]` валидируется только для `[0]`; Gemini/DeepSeek
  order-sensitive.
- Нет проверки, что `adapter` платформы входит в `content_scripts[0].js`.
- `unregisterIds` дублирует versioned-sibling heuristic и растёт вечно.
- `applyPlatformReconcile` и `background.ts` делают unregister дважды.
- GSA: `matches` шире host permission; сужение `/search*` выглядит
  намеренным, но нигде не зафиксировано и не проверяется.
- Overlap Gemini/AI Studio на `aistudio.google.com` не валидируется
  (см. 4.4).

### 7.3. CI

- Нет `cache: npm` в lint/release/audit; нет `timeout-minutes` и
  `concurrency` (lint, release).
- Нет `paths-ignore` для docs-only (но docs-hygiene требует аккуратности).
- `.mjs` не проходит syntax-check (`lint.yml` проверяет только `*.js`).
- Release не переиспользует lint-гейты (см. 4.2).
- Нет Node matrix; CI 22, документация говорит 20.x/24.x,
  `engines: >=22`.
- Dependabot не обновляет GitHub Actions (пины по тегам, не SHA).

### 7.4. Зависимости

- `babel-jest` используется в `jest.transform`, но не объявлен в
  devDependencies — держится на транзитивной зависимости.
- `@types/chrome` объявлен, но `tsconfig.types: []` и код использует
  локальный shim — не нужен.
- Комментарий `build.mjs:1097` говорит про pdfjs-dist 4.8.69, а
  зависимость — 6.5.438.
- Нет `packageManager`/`.nvmrc`.

### 7.5. Документация

- `BUILD_INSTRUCTIONS.md:109` — 332 suites / 4 959 passed; фактически
  347 / 5 199. Node 20.x/24.x против `engines >=22`.
- `docs/README.md:36` — пример bump с датой 2026-12-03.
- `STATE.md:4` — «AMO и MSI — в работе», при том что оба опубликованы.
- `docs/TESTS.md:103` рекомендует `npm install` вместо `npm ci`.
- `docs/TESTS.md:104-105` — dated-снимок 301/4656 без свежего контекста.
- README/README.en — dated-снимок 300/4653 (осознанно, но стоит
  подписывать «на момент v2.2.0»).

### 7.6. Продукт

- Локали только `en` и `ru`; для остальных — английский. Это нормально,
  но стоит явно указать в README, чтобы не выглядело багом.
- `PROJECT_HANDOFF.md` 154 КБ и `CHANGELOG.md` 146 КБ — навигация дорогая;
  handoff уже чистится `split-handoff.js`, CHANGELOG можно архивировать
  по major-версиям.

## 8. Предлагаемый порядок работ

### Волна 1 — P0, до следующего релиза (~2–3 дня)

1. `bump-version`: точечный lock + тест.
2. Release workflow: гейты, tag↔version, timeout/concurrency.
3. Desktop: `core/pdf-bytes.js` + проверка `window.AiCmPdf`.
4. AI Studio file-queue: scoping + co-existence тест.
5. BYOK-кэш: TTL/удаление; storage quota helper (можно частями).
6. GSA-тесты: fake timers.

### Волна 2 — архитектура и вес (~1 неделя)

7. Вынести proactive-thresholds из `gemini-intercept-logic` (−26 КБ SW).
8. Убрать side-effect импорты MAIN-парсеров (−15…−35 КБ content).
9. Desktop: генерация MAIN-списка из registry.
10. `intercept-common`: retry/stream/SPA-скелет для ESM-перехватчиков.

### Волна 3 — устойчивость (~1–2 недели)

11. Adapter factory из registry.
12. Guardrails: metafile-бюджеты, запрет MAIN-парсеров в ISOLATED,
    порядок registry, watch.
13. Storage: индекс архивов, отказ от `get(null)` на каждом publish.
14. CustomEvent provenance + threat model.
15. Widget lifecycle + HTML-шаблон.
16. Strict-core tsconfig и coverage-полы для core.
17. Docs/CI/зависимости: stale-счётчики, cache/timeouts, babel-jest,
    `.nvmrc`, pdfjs-комментарий.

### Что не делать сейчас

- Lazy-loading платформ: no-go; реальная доля ~19,7 %, не 63 %.
- Механическая ESM-миграция classic-модулей: no-go без DI/state.
- Полный observer DI: no-go до behavior-теста.
- Массовая чистка 419 catch: только приоритетные пути.

## 9. Критерии приёмки аудита

- P0-пункты закрыты тестами: lock-фикстура, tag/version gate,
  desktop PDF smoke, AI Studio co-existence, quota/lastError, fake timers.
- Волна 2 подтверждена замерами: background и content до/после, гейты
  Jest/tsc/eslint/arch/size зелёные.
- Ни один пункт не меняет поведение без behavior-теста.
- Откат каждого пункта — один коммит.
