# Changelog

## [2.5.2] - 2026-12-15

Патч-релиз: полнота истории и badge на Gemini, инициализация ChatGPT/Claude
и lifecycle виджета Gemini. Разрешения и формат хранения не менялись.

### Fixed

- **Gemini: противоречивый пол истории.** `floorContradictionVerdict` и
  `writeRepairedFloor` заменяют запись пола, которая описывает меньше ходов
  при вдвое большем тексте, чем текущая база; оракул больше не подтверждает
  полноту по такому полу (`floor-confirm`, `loader-stable-stop`).
- **Gemini: сохранение MAIN-парсера в single-world окружении.**
  `pickGeminiParserApi` сохраняет полный `GeminiBatchexecuteParser` (в hub),
  двухполевая заглушка остаётся только для ISOLATED-мира расширения; ingest
  больше не строит assistant-only базу.
- **Gemini: приоритет DOM-базы при неполной или раздутой сети.** Если в
  сетевой базе нет ни одного user-хода или число сообщений совпадает с DOM,
  а текста больше в 1.5×, content использует DOM-адаптер; поздние сетевые
  снимки не перезаписывают DOM-базу. Меньший сетевой снимок для того же чата
  игнорируется, если он меньше текущей базы более чем в 1.5×.
- **Gemini: устаревшая tape-лента.** Восстановленная лента не принимается
  поверх полной базы (`skip reason=base-complete`,
  `restored-overridden-by-net`); при `reachedStart` с restored-only ходами
  лента инвалидируется (`shouldInvalidateTape`/`checkTapeInvalidate`), и
  следующая загрузка собирает историю из сети.
- **Gemini: плавание badge на разморозке.** `badge-unfreeze` пересчитывает
  `processAndSend()` по текущей базе вместо замороженного pre-freeze снимка
  (устранено 38.9 % → 37.9 % → 38.8 % на длинном чате).
- **Gemini: lifecycle виджета.** `createWidget` создаёт Trusted Types policy
  для разметки, ensure-loop раз в 1.5 с пересоздаёт виджет после замены
  `document.body` и уважает `showWidget=false`.
- **ChatGPT: скрытые узлы прошлого чата.** DOM-адаптер игнорирует
  скрытые/`aria-hidden` узлы прошлого диалога и легаси-слой на `/`; новый
  пустой чат остаётся `—`, а не наследует процент.
- **ChatGPT: инициализация после SPA-перехода.** После
  `ai-cm-conversation-changed` observer повторяет проверку через 500/1500/3000
  мс и инициализирует чат, открытый из истории позже загрузки `/`.
- **Claude и ChatGPT: первый badge.** Claude поднимает `isInitialized=true`
  на первой сетевой базе; ChatGPT показывает первый badge без
  10-секундной задержки.

### Tooling

- В `types/core-globals.d.ts` объявлен `GeminiTapeStore.remove`; исправлен
  strict `tsc --noEmit` для инвалидации tape.
- Dev-lockfile обновлён по `npm audit` (`cross-spawn` 7.1.2, `minimatch`
  11.0.13, `babel-plugin-istanbul` 8.0.2); `@babel/parser` 7.29.18.
- **Тесты:** Jest **357 suites / 5300 passed / 7 skipped**; coverage
  **88,59 % statements / 77,34 % branches / 93,75 % functions**.

## [2.5.1] - 2026-12-13

Патч после аудита 2.5.0: устойчивость storage, контракт cross-world события,
lifecycle виджета, размер бандлов и release-гейты. Новых пользовательских
возможностей нет.

### Changed

- **Список архивов больше не читает всё хранилище.** `aiCmArchiveIndex`
  поддерживается при импорте/удалении; `get(null)` остаётся только для
  однократной миграции на браузерах без `getKeys`.
- **Общие retry/stream-хелперы.** `createRetryBackoff` и `consumeStream`
  вынесены в `utils/intercept-common.ts`; Claude и Perplexity используют их
  с прежними таймингами, логами и обработкой ошибок.
- **Вес бандлов.** Proactive-политика вынесена из Gemini-модуля в
  `utils/proactive.ts`; публикация MAIN-парсеров — в `*-publish.ts`;
  `content-threshold-policy.ts` переведён на ESM. `background.js`
  62 224 → **37 138**, `content.js` 410 045 → **399 177**.
- **Options budget** поднят до 78 000 B (страница настроек не на стартовом
  пути; archive index + storage-ошибки).

### Fixed

- **Storage:** все 22 записи `storage.local.set` проверяют
  `chrome.runtime.lastError`; импорт архива больше не показывает «готово»
  при quota-отказе.
- **BYOK-кэш:** TTL 1 час и удаление при смене чата — полный текст прошлой
  переписки не остаётся в `storage.local`.
- **`ai-cm-full-history`:** обязательный конверт (`text`/`count`/`messages`)
  проверяется всегда; битый снимок игнорируется с одним предупреждением.
- **AI Studio:** file-queue мост привязан к `site`; пустая очередь Gemini
  больше не отвечает `drained:true` за AI Studio.
- **Виджет:** `themeObserver` и `matchMedia`-listener снимаются при
  пересоздании/удалении; повторного observer на detached-контейнере нет.
- **Desktop Pake:** в DeepSeek-бандл возвращён `core/pdf-bytes.js`
  (`window.AiCmPdf`), PDF-текст вложений снова извлекается.
- **`bump-version`:** обновляются только корневые версии `package-lock.json`;
  транзитивные пакеты с совпадавшей версией больше не портятся.
- **Prune истории** выполняется не чаще раза в минуту, а не полным
  `get(null)` на каждый publish.

### Tests

- Jest: **350 suites / 5 248 passed / 7 skipped**.
- Coverage: **88,6 % statements / 77,32 % branches / 94,03 % functions**;
  полы добавлены для `content-threshold-policy`, `content-snapshot-policy`,
  `platforms/reconcile`, `platforms/runtime`, `qwen/pagination`,
  `qwen/dualrun`, `aistudio/dualrun`, `metrics-dualrun`.
- Coverage-полы проверяются на каждом PR/push; strict-core tsconfig;
  GSA-тесты больше не оставляют реальных интервалов.

### Tooling

- Release workflow: тесты, `gen:check`, `lint:arch`, `lint:baseline`, `tsc`,
  проверка tag↔version, timeout/concurrency.
- CI: `cache: npm`, timeout/concurrency, syntax-check `.mjs`, Dependabot
  покрывает actions и игнорирует semver-major.
- `babel-jest` объявлен явно, неиспользуемый `@types/chrome` удалён,
  комментарий pdfjs обновлён, добавлен `.nvmrc` (22).


## [2.5.0] - 2026-12-12

Релиз-волна: пользовательские изменения формата TXT, каталога моделей и
live-фиксы платформ, плюс clean-core Phase 6 и архитектурные гейты.
**Пользовательские изменения поведения есть** — см. Added/Changed.

### Added

- **TXT-роли на всех 8 платформах.** Экспорт в TXT (`qwen`, `gemini`,
  `deepseek`, `chatgpt`, `claude`, `perplexity`, `aistudio`, `google_search`)
  помечает реплики `USER:` / `ASSISTANT:`; сообщения без роли остаются без
  маркера. MD-контракт не менялся: `### USER`/`### ASSISTANT` — только Qwen.
  Evidence: `docs/decisions/2026-12-txt-role-markers.md`.
- **Каталог моделей: дефолты из UI и семейные правила.** `siteDefaults` для
  AI Studio (`gemini-3.8-flash`), Claude (`Sonnet 5`), Perplexity (`turbo`),
  DeepSeek (V4.1); `familyDefaults` Gemini 3.x (Pro/Flash/Flash Lite/Ultra);
  `gemini-3.8-flash` — статическая запись (1 048 576), без рантайм-запроса.
  Evidence: `docs/audits/2026-12-12-model-catalog-audit.md`.
- **Архитектура: платформенный registry.** Все 7 сайтов описаны в
  `core/platforms/registry.json`; `manifest.json` (`host_permissions`,
  `content_scripts.matches`) генерируется из registry; регистрации
  перехватчиков сверяются идемпотентно, старые id снимаются автоматически.
- **AST-гейты для catch/console.** Whitelists привязаны к
  `<scope>#<kind>#<ordinal>`, а не к номерам строк; добавлены
  `tools/ast-sites.cjs` и repin-инструменты.
- **Контракт `ai-cm-full-history`.** Схема `utils/event-contracts.ts`:
  дешёвый runtime-гейт конверта на первом снимке (только под debug) и полная
  проверка полей в тестах.

### Changed

- **Каталог моделей сокращён 144 → 121.** Удалены алиасы Gemini 1.5/2.0;
  эффективный кап по умолчанию 128 000, исключения `capExempt` (Claude 1M,
  DeepSeek V4.1, Qwen, новые Gemini).
- **clean-core Phase 6 завершён:** кластеры всех платформ перенесены в
  `core/<platform>/`, wiring идёт от registry; `content` — 410 045 / 412 000.
- **`sync-desktop-apps.mjs` чистит stale-файлы.** После копирования `dist/`
  удаляются файлы прошлых раскладок (кроме app-only `polyfill.js`,
  `pake-bundle.*.js`, `LICENSE`) и опустевшие каталоги.
- **ESM-пилот:** `content-diag.ts` и `content-snapshot-policy.ts` вынесены в
  ESM-модули; stateful-модули и lazy-платформы — no-go по бюджету.

### Fixed

- **AI Studio (D4):** реальная модель сохраняется при SPA-восстановлении.
- **DeepSeek (D3):** live-файлы: история перезапрашивается после отправки,
  `ref_file_ids` определяется на XHR-пути завершения.
- **Qwen:** вложения берутся из тела completion-запроса; full-history GET
  пропускается, если корень подтверждён базой.
- **Gemini (D1):** вложения и полнота сохраняются при SPA-восстановлении.
- **Claude (D5):** metrics-resync пишет срез истории, а не только метку.
- **Perplexity (D6):** повторная инициализация и запуск observer по
  network-emit.

### Tests

- Jest: **347 suites / 5 199 passed / 7 skipped**.
- Event contract: 21 сценарий на валидные формы и типовые расхождения.
- Desktop sync: prune stale-файлов на temp-деревьях.
- Offline DOM replay corpus и weekly fixtures.


## [2.4.7] - 2026-12-10

Патч-релиз: производительность Gemini, тихий старт Service Worker и
инфраструктура тестов. **Пользовательских изменений поведения нет** — экспорт,
метрики, проводные события, ключи хранилища и разрешения манифеста не менялись.

### Changed

- **Gemini: узкий скан scroll-контейнера + кэш результата.** `findScrollContainer()`
  сначала проверяет закэшированный scroller (под `chat-history`, видимый,
  `scrollHeight > clientHeight + 50`) и только при промахе сканирует поддерево
  `infinite-scroller.chat-history` вместо всех `*` под `main`. Fallback на полный
  обход сохранён для песочниц без chat-history; generic best-fallback по-прежнему
  не используется.
- **Тихий старт Service Worker.** Startup-диагностика (`Service Worker запущен`,
  `COLD_START`, регистрация восьми перехватчиков, `установлен`) переведена с
  `console.log` на `debugLog`: по умолчанию консоль браузера чистая, под
  `aiCmDebug` сообщения остаются на месте.

### Tests

- **A1–A5: direct-import coverage всех `adapters/*.ts`.** Adapter-классы
  экспортируются под guard `typeof module !== 'undefined'` (в браузере не
  срабатывает), что даёт unit-покрытие без изменения classic-скоупа бандла.
  Общий coverage **86,10 % statements / 73,96 % branches**; per-file ratchet для
  9 файлов. Итог: **340 suites / 5 109 passed / 7 skipped / 0 failed**.

### Tooling

- **CI-гард истории.** `.github/workflows/lint.yml` проверяет checkout с
  `fetch-depth: 0` и падает, если `docs/videos/` снова достижим из любого ref —
  merge старого клона/форка не вернёт удалённые блобы молча.
- **CI-гейты:** Node 22, проверка разрешений манифеста, бюджет размера бандла,
  weekly coverage report для `parser/` и `adapters/`, автоматическая
  постановка audit-issue.
- **Bump-инструментарий:** `tools/bump-version.mjs` обновляет версионные
  литералы в README/BUILD-доках и тестах, CHANGELOG-скелет и обязательный
  catch-repin; `npm run catch:repin` идемпотентен.

## [2.4.6] - 2026-12-06

Патч-релиз: диагностика Qwen и упаковка. **Пользовательских изменений
поведения нет** — экспорт, метрики и проводные события не менялись.

### Added

- **Qwen: метрика `applyMs`.** В `qwen-history event=emit` добавлено поле
  `applyMs` — длительность MAIN-пути payload → history emit, измеренная
  через `performance.now()`. Пишется только под `aiCmDebug`, дополняет
  `aiCmPerf` адаптера и не влияет на production-лог.

### Changed

- **Evidence P1 Qwen/Firefox восстановлена в репозитории**
  (`acceptance/02.12.26/qwen-perf/`): PLAN/summary, perf-report, ключевые
  FF-логи, Chrome dump и скриншот. Полные экспорты чата и сырой
  Firefox-профиль остаются вне git.
- Dev-зависимости: jest 30.5.2, eslint 10.16.0, @types/chrome 0.3.9,
  globals 17.15.0 (runtime-код не менялся).
- `perf-report.mjs` печатает `applyMs` из `qwen-history event=emit`.

## [2.4.5] - 2026-12-04

Патч-релиз: внутренняя централизация, тесты и упаковка. **Пользовательских
изменений поведения нет** — проводные строки событий, ключи хранилища и тексты
экспорта не менялись.

### Changed

- **P2-1: Qwen-runtime вынесен в отдельный модуль.** SPA-реактивация,
  терминальный пересъём, hold-stale BUG-26/BUG-28, архив в idle и Stop-детектор
  BIG-02 переехали из `content.ts` в `core/content-qwen.ts` (311 строк; ядро
  3200 → 2918 строк). Модуль подключён в manifest непосредственно перед
  `content.ts`, общий classic-скоуп сохранён; построчное сопоставление
  3200/3200 — без изменений кода.
- **P2-3: единый каталог событий.** `utils/events.ts` — полный реестр из
  49 имён; литералы `ai-cm-*` в call-позициях заменены константами. Седьмое
  правило `events-catalog` в architecture-lint запрещает литералы в
  `addEventListener`/`removeEventListener`/`dispatchEvent`/`CustomEvent`/`emit`.
  Границы classic-скриптов (`base-handler`, `export-manager`, `adapters/*`,
  runtime-registered MAIN-копии) остаются на литералах и проверяются
  membership-режимом.
- **P2-3: единый каталог ключей хранилища.** `utils/storage-keys.ts` —
  12 ключей (`AI_ARCHIVE_PREFIX`, `AI_CM_LIVE_TAIL_PREFIX`,
  `AI_CM_V2_*` и др.); дубли между `content.ts`, `archive-import.ts`,
  `content-archive.ts`, `background.ts`, `export-emit-pipeline.ts` и
  `options.ts` убраны. Значения заморожены тестом.
- **P2-5: контур `noUnused`.** `tsconfig.lint.json` покрывает ESM-модули
  (`utils/**`, `adapters/**`, options/print/parser) и блокирует сборку на
  мёртвых символах; 10 находок разобраны, мёртвый код удалён. `core/*`
  намеренно вне контура (общий classic-скоуп даёт ложные срабатывания).
- **P2-6: аудит desktop-приложений.** `tools/sync-desktop-apps.mjs --check` —
  read-only проверка SHA-256 `dist` ↔ встроенная копия, версий
  manifest/polyfill/README, `package.json` ↔ CHANGELOG, синтаксиса Pake-бандла
  и общего `check-version-sync`; добавлен `npm run desktop:check`.

### Tests

- **P2-2: golden-фикстуры парсеров.** Behavior-only тесты Claude
  (`claude-post-body-pasted`, 13) и Qwen (`qwen-payload-text`, 15) на реальных
  телах; extraction не выполнялся — цифры review оказались артефактом
  brace-скана.
- Итог: **332 suites / 4 959 passed / 7 skipped / 0 failed**;
  `tsc --noEmit` 0; `eslint` 0/0; catch-hygiene 13/13 (51 файл / 422 записи);
  architecture-lint 7 правил / 231 файл / 0.

### Tooling

- **P2-4: Chrome ZIP через tool.** Шаг `Create ZIP` в release-workflow переведён
  на `node tools/package-chrome.mjs`; shell-скрипт сокращён на 114 строк,
  проверки целостности и состава читают фактический архив.
- **P2-4b: остальные ассеты автоматизированы.** Firefox ZIP, source ZIP и
  `SHA256SUMS.txt` собираются тем же коммитом (`package-firefox.mjs`,
  `package-source.mjs`, `release-checksums.mjs`); релиз публикует 4 ассета.
  Prod-ZIP: 73 entries / 53 `.js` / 3 438 835 B.
- `tools/bump-version.mjs` (dry-run, CHANGELOG-скелет, обязательный repin),
  идемпотентный `tools/repin-catch-whitelist.mjs` и `tools/package-chrome.mjs`
  закреплены скриптами `release:bump`, `catch:repin`, `release:package`.

## [2.4.4] - 2026-12-02

### Fixed

- **Qwen: полнота истории.** `GET /api/v2/chats/<id>` без query отвечает HTTP 200
  с `success:false` (`data.code=Not_Found`), а не пустым списком. Прежний код
  ставил `fh=done` до проверки конверта, терял пагинацию и оставлял
  `baseComplete=false` → бейдж «~22.2 %» и файл `[LOW CONFIDENCE]_`. Теперь
  конверт проверяется до `fh=done`; ошибка/пустой документ уходят в fallback на
  базовую страницу, `complete=true` — только при `has_more_older=false` базы.
  Live: `baseComplete=1`, файл без префикса, тело экспорта побайтово равно 2.4.3.
- **Claude: paste-queue.** Текущий `size_bytes` — размер blob (113 563), а не
  текста (10 811), поэтому точный size-match дормантен. Добавлен узкий fallback
  для `attachments[]`: ровно одна вставка в очереди + имя `pasted`/`pasted.txt`
  + `file_kind=blob`. Несколько вставок или обычный файл — заглушка; путь
  `files[]` оставлен на exact/preview, чтобы не дублировать inline-текст.

### Changed / Performance

- **Qwen P1.** Prelude больше не извлекает DOM (`countMessageNodes`); один снимок
  адаптера на task; canonical и `tryInit` делят снимок; бейдж перерисовывается
  на границе окна «Загрузка полной истории…» (20 с); токенизатор на
  `charCodeAt` (×7–10); `qwen-dom-diag` только под `aiCmDebug`. Firefox: снимок
  истории 12 943 → 3 482 мс; Chrome: 3 809 → 1 337 мс; один обход DOM вместо 3–4.
- **Qwen P1b.** Снимок живёт между task'ами (ключ `site|convId|DOM-revision|
  countMessageNodes`, TTL 10 с). Live: 3 тяжёлых обхода вместо 4, бюджет 3 401 мс;
  второй пред-исторический обход инвалидируется новым текстом консервативно.

### Changed / Decisions

- **AI Studio:** автоматическое `kind=count` в Chrome не наблюдается, native
  header (`aiCmAistudioNativePromptTokens`) остаётся авторитетным numerator;
  паритет принят как ограничение, код не менялся.
- **`aiCmPerf`:** диагностика оставлена под гейтом `sessionStorage.aiCmPerf`,
  по умолчанию выключена (один `sessionStorage.getItem` на `extractMessages`).

### Tests

- 321 suites / 4870 passed / 7 skipped; `tsc --noEmit` 0; eslint 0;
  catch-hygiene 13/13 (422); architecture-lint 0 (228 файлов);
  `build` / `build:prod` exit 0, `dist/` 53 `.js`.
- Qwen FF: `ff-run-h1/j1/k1`; Chrome: `chrome-run-a1`; Claude unit 9 тестов;
  desktop sync tool — 3 интеграционных теста на temp-фикстурах.

### Tooling

- `tools/sync-desktop-apps.mjs` + `docs/DESKTOP-SYNC.md`: синхронизация `dist` в
  DeepSeek-Monitor и Google-AI-Monitor, версии, Pake-бандл, version-sync;
  `--dry-run` / `--msi`. В ZIP расширения не входит.

## [2.4.3] - 2026-12-02

### Changed

- **TypeScript-миграция оставшихся MAIN-кандидатов (Stages 21–24).**
  `core/aistudio-files.ts`, `core/claude-intercept.ts`,
  `core/qwen-intercept.ts`, `core/google-search-intercept.ts` — in-place TS:
  ambient-типы, аннотации сигнатур и состояния; поведение не менялось.
  `MAIN_INTERCEPTS` переведён на `.ts`, `js[]` в `background.ts` не менялся.
- **`claude-intercept`: paste-queue fallback.** В `applyMessageFiles` ветка
  `attachments[]` обращалась к необъявленному `ptext` (ReferenceError,
  вложение оставалось заглушкой). Исправлено на `aptext`; добавлены
  4 регресс-теста `tests/claude-attachments-paste-queue.test.js`.

### Tests

- 318 suites / 4836 passed / 7 skipped; `tsc --noEmit` 0; eslint 0;
  architecture-lint 0 (228 файлов); `build:prod` exit 0, `dist/` 53 `.js`.
- Live Chrome: Claude inline-вставка 120 строк → экспорт `[File pasted]:`
  120/120 без обрезки; paste-queue ветка для текущего формата Claude
  дормантна (backlog).

## [2.4.2] - 2026-12-01

### Changed

- **TypeScript-миграция MAIN завершена (Stages 12–20).** Переведены
  `options/options.ts`, `options/i18n-apply.ts`, `print/print.ts`,
  `parser/pdf-text.ts`, `parser/pdf-host.ts`, `parser/offscreen.ts`,
  `core/pdf-bytes.ts`, `core/pdf-parser.ts`, `core/aistudio-intercept.ts`,
  `core/gemini-payload.ts`, `core/qwen-pagination.ts`, `core/gemini-parse.ts`,
  `core/gemini-rpc.ts`, `core/perplexity-intercept.ts`,
  `core/page-intercept.ts`. Поведение не менялось: это типизация и
  type-stripped сборка, а не новая логика.
- **Qwen history parser вынесен в `utils/qwen-history-parser.ts` (Stage 19).**
  `parseQwenHistory` + helper-семейство (thinking/tool-extras/files/chain)
  вынесены из `core/qwen-intercept.js` (2916 → 2296 строк); диагностика
  осталась в ядре и передаётся в парсер callback'ом. `reindexByChain` и
  `mergeRestoredLiveTail` осознанно оставлены в ядре (состояние `turns`/`pq`
  и live-tail).
- **`core/qwen-files.ts` и `core/gemini-files.ts` — in-place TS (Stage 20).**
  Classic-IIFE, `window.AiCmQwenFiles`/`AiCmGeminiFiles` и пути `js[]` не
  менялись; `build.mjs` сам снимает типы в `dist/core/*.js`.
- **Сборка MAIN-бандлов.** `.ts`-исходники MAIN-перехватчиков собираются
  esbuild'ом в те же `dist/core/<name>.js`; classic runtime-скрипты
  (`qwen-files`, `gemini-files`) проходят type-strip без смены формата.
- **Документация.** Версия 2.4.2 в README/README.en, `docs/index.html`,
  `BUILD_INSTRUCTIONS.md`; STATE/handoff Stages 12–20.

### Tests

- 317 suites / 4832 passed / 7 skipped; `tsc --noEmit` 0; eslint 0;
  architecture-lint 0 (224 файла); `build`/`build:prod` exit 0,
  `dist/` 53 `.js`.
- Live Chrome + Firefox: AI Studio, Gemini, Qwen, Perplexity, ChatGPT;
  Qwen 350/364, `baseComplete=1`, SSE `serverTokens=30342`;
  Gemini-вложение `stage20-attach.txt` → `gemini-files-fetch-done`.

## [2.4.1] - 2026-11-29

### Fixed

- **BUG-25 (Qwen): потеря последнего ответа после F5.** Незавершённый ход
  (`done=false`, пустой `content_list`) больше не выбрасывается как пустой:
  снимок сохраняет pending-assistant и помечает причину
  `history-not-finalized`; базовый счётчик полноты не понижается.
- **Восстановление текста ответа Qwen.** Per-conversation журнал
  `aiCmLiveTail:qwen:<convId>` в `chrome.storage.local` возвращает
  завершённый live-ответ после перезагрузки и сливает его только в пустой
  pending-ход (по chatId + responseId/userKey/вопросу). Хранится только
  текст ответа: TTL 24 ч, cap 256 КБ, без URL, JWT и вложений.
- **Уборка журнала.** Просроченные записи `aiCmLiveTail:*` старше 24 ч
  удаляются при старте браузера и обновлении расширения, даже если чат
  больше не открывался.
- **BUG-28 (Qwen/Firefox): бейдж «—» после SPA-переходов.** Эталон
  отпечатка берётся из последнего прохода (не из DOM события), скрытый
  контейнер старого чата отбрасывается, пустой снимок истории больше не
  блокирует adapter-базу, а полная история кэшируется в MAIN и
  переигрывается после SPA-сброса (`qwen-history event=cache-replay`).
  Живой прогон: возврат в чат — бейдж за 0.7–1.1 с, без вечного hold.

### Added

- **Opt-out журнала.** Чекбокс «Восстанавливать последний ответ после
  перезагрузки (Qwen)» в options (по умолчанию включён). Выключение
  останавливает запись и чтение журнала и удаляет сохранённые записи.
- **Метрика Qwen по объёму переписки.** Бейдж считает диалог и вложения без
  веб-панелей (`web_search`/`web_extractor`), `bio` и служебных ходов;
  экспорт не меняется. Тултип показывает три числа: «Переписка» (токены и
  % окна), «В модель ушло» (SSE `usage.input_tokens`, хранится per-conv
  24 ч) и «Архив с веб-панелями» (прежнее значение). При сжатии
  переписки > 3 — предупреждение «Qwen сжал переписку в X раз: модель
  получила Y % объёма» и оранжевое кольцо.
- **Состояние загрузки полной истории.** Пока Qwen не отдал полную историю,
  бейдж показывает «…» и «Загрузка полной истории… / Получено сообщений: N»;
  после 20 с — частичное число с «~» и пометку «история ещё загружается».
  Если в этом браузере ещё не было SSE-ответа, тултип показывает заглушку
  «В модель ушло: — (появится после ответа модели)».
- **README (ru/en):** раздел «Бейдж Qwen: как считается контекст» — конвейер,
  формулы, три числа, ограничения и диагностика.

### Tests

- 317 suites / 4831 passed / 7 skipped; tsc 0; eslint 0; architecture-lint 0;
  `build` / `build:prod` зелёные. Новый `tests/qwen-dialog-metric.test.js`
  (22 теста: выбор текста, поля перехватчика, ratio/порог, отрисовка тултипа
  в jsdom, состояние загрузки и таймаут, storage save/restore/TTL).

## [2.4.0] - 2026-11-27

### Added

- **Нативный экспорт по активной цепочке:** Qwen (`currentId` + `parentId`) и
  ChatGPT (`mapping` + `current_node`); DeepSeek уже на `parent_id`; линейные
  адаптеры (Claude/Perplexity/GSA) без изменений.
- **Qwen JSON:** `files[]` — безопасный манифест (`id`, `name`, `file_type`,
  `type`, `file_class`, `size`, `status`); raw signed URL, вложенный `file` и
  транспортные поля в файл не пишутся.
- **Браузерная рутина:** `bsk` по умолчанию, CDP — ниша; глобальная инструкция
  `browser-mediators/GLOBAL.md`, проектная схема `docs/BROWSER-MEDIATORS.md`.

### Changed

- **`content.ts` 3 924 → 3 005:** Stage 0–9, move-only выносы
  `content-model`, `content-resync`, `content-manual-export`,
  `content-observer`, `content-archive`, Stage 8 effect clusters.
- **`processAndSend` 845 → 397:** чистые решения и effect-кластеры вынесены без
  изменения поведения.
- **PDF Firefox:** в мёртвом extension-контексте `connect` больше не пишет
  `Extension context invalidated` в console/errors; локальный pdf.js-fallback
  подтверждён живьём.

### Fixed

- 2.3 live: BUG-22 (полная база Qwen → бейдж), BUG-23 (stale-ход в усечённой
  странице), BUG-24 (user-реплики-контейнеры Qwen).
- AI Studio PDF/диагностика: повтор после F5, метки и MD↔JSON совпадают.
- Qwen live PDF: после F5 вложение попадает в экспорт (`[FILE: …]`).

### Tests

- 309 suites / 4743 passed / 7 skipped; eslint 0 errors; catch-hygiene 13/13;
  architecture-lint 0; `build:prod` зелёный.

## [2.2.0] - 2026-11-24

### Added

- **Единая модель сообщений (2.2):** канонизация и сверка ходов, dual-run
  `capture + network` для AI Studio и Qwen, `roleHash` и K1/K2 в приёмке;
  сообщения больше не расходятся между DOM и сетью.
- **LimitModel (фаза 5):** каталог окон, порогов показа и лимитов аккаунта
  по площадкам и тарифам. В попапе и файле — «Окно модели», «Порог показа»,
  «Лимит аккаунта» с источником (`api`/`catalog`/`observed`/`unknown`).
- **Токенизатор v3:** калиброванная линейная оценка вместо эвристики,
  18-точечная приёмка (18_64), shadow-лог v2/v3.
- **ChatGPT context-full:** баннер «Контекстное окно заполнено» даёт 100 %
  и `context-saturated: 1` в ручном файле.
- **Инструменты приёмки:** живой лимит-тест `tools/live-limit-test.js`
  (метки в первом/последнем сообщении, серверный баннер, бюджет) и
  BSK cheatsheet §11–12.

### Fixed

- **ChatGPT:** длинный стрим и смена аккаунта не морозят бейдж; финальный
  assistant читается из DOM; новые ходы добавляются, когда сеть кончается
  user-сообщением; false stale на новом чате подавлен.
- **Gemini:** новый чат без F5 (`hNvQHb`), метка «Авто» после reload,
  очистка stale-бейджа, лимиты Free 32K / AI Plus 128K / AI Pro 1M.
- **GSA:** service-эхо снимается при файловой проекции; окно 1M,
  порог показа 128K.
- **AI Studio:** роли и ходы при экспортной проекции, dedupe файлов,
  auto-export по сетевой базе, сброс бейджа на SPA-переходе.
- **Claude:** артефакты из `tool_use` (BUG-09).
- **Perplexity:** `sources` как данные верхнего уровня, не `[source]`.
- **Экспорт:** ручной файл берёт разрешённый лимит из снимка, а не legacy
  `computeEffectiveLimit`; секции и completeness на верхнем уровне.

### Changed

- **`gpt-6-mini`:** закрыт как not-separable (18_69). В UI билда 2026-11
  нет выбора модели, чат по умолчанию обслуживает `gpt-6`; схлопывание
  в GPT-6 оставлено осознанно, без выдуманного окна.
- **ChatGPT Free limit:** формулы нет; баннер — единственный авторитетный
  сигнал (18_65/18_66).

### Notes

- Приёмки: 18_64 (токенизатор), 18_65/18_66 (ChatGPT), 18_67 (Gemini/GSA),
  18_68 (Qwen), 18_69 (`gpt-6-mini`).
- Гейты: 300 suites / 4653 passed / 7 skipped; tsc, strict tsc, ESLint,
  lint:arch — 0.

## [2.1.5] - 2026-11-19

### Fixed
- **DeepSeek: stop/truncated (BUG-02, `6107bf4`)** — `aiCmDeepseekStopActive()` проверяет последние три `ds-message` на «Остановлено»; `metric-partial: 1` + `reason=stopped` доходят до MD/JSON. Живой ретест D пройден.
- **Qwen: stop и метка (BUG-02/BUG-10, `9c9bc2f`)** — capture-listener на `button.stop-button[aria-label="Стоп"]` (30 с, per `convId`); `'qwen': 'Qwen'` в `siteLabels`. Живой ретест D: `partial: 1`, MD `Платформа: Qwen`.
- **Claude: tool-маркеры в теле (BUG-01, `5192a60`)** — `parseHistory` больше не вставляет `[tool: …]`; `create_file`/`present_files`/`web_search`/`memory_*` не экспортируются. Ретест A/E/L/D чистый.
- **Gemini: дубль пары user+assistant (BUG-04, `123913c`)** — `aiCmGeminiPairDedupe()` сверяет пару по содержимому с хвостом базы; vf5-копия с другим `r-id` не добавляется. Ретест L: +1/+1.
- **Gemini: повторные user-промпты (BUG-04, `a4fdc03`)** — меж-сообщенческий dedupe схлопывает повторы только для Deep Research-формы; одинаковые промпты в обычном диалоге сохраняются. Ретест A: 60U/60A, 0 A+A.
- **AI Studio: повторный короткий ответ (BUG-04, `3821d59`)** — `OK` на разные вопросы больше не схлопывается dedupe. Ретест L: 7U/7A, `OK` в файле.
- **AI Studio: шум диагностики (P3, `cfa315d`)** — `snapshot miss` не печатается вне чат-маршрутов `/prompts/` (restricted/library/apps).
- **AI Studio: legacy-маршрут и метрика (BUG-26/BUG-27)** — `/app/prompts/<id>` и текущий `/prompts/<id>` работают; после Reload расширения метрика восстанавливается (5 697 → 12 375, без `1 136`).
- **Gemini: модель 4 Hydrogen (BUG-17)** — окно `1 048 576` в бейдже/попапе; порог отображения остаётся настраиваемым (832 %/Авто).

### Notes
- Финальная приёмка 2.1.5: 8 провайдеров Chrome + Firefox smoke — **OK**; P2/P3 (ChatGPT image-only A+A, Gemini base64/URL drift, GSA F3/F4, DeepSeek C+A, artifact-секция) — цель 2.2.0.
- Счётчики сьюта: 270 suites / 4 388 passed / 7 skipped / 0 failed.

## [2.1.4] - 2026-11-17

### Fixed
- **GSA: полнота пассивного снимка (BUG-M, BUG-P; `7bfc0a5`, `da25743`, `0d4dc1a`)** — вердикт больше не завязан на тип запроса (`isFull`) и на сессионный `mstk`/`AUtEx`: полноту доказывает тишина потока (`SETTLE_MS=1000` на тред, повторный эмит тем же `emitDetail`), а покрытие проверяется по вопросам живого DOM. Дубль вопроса после неудачной генерации (stub `Что-то пошло не так…` + полный ответ, разные `jsuid`) больше не даёт ложный `passive-incomplete:net-lt-dom`. Живая приёмка `rerun5`: SPA-first `8bTpaveu` — 46 (23u/23a), 13 593 (10.6 %), без `[LOW CONFIDENCE]_`, автоэкспорт сработал; `net-lt-dom`/`history-cursor`/`probe 400` — 0.
- **GSA: порядок folif-тела (BUG-O; `da25743`)** — безусловный `turns.reverse()` заменён на `orderTurnsByDom`: серверное new→old реверсится, клиентский кэш old→new сохраняется, 1 ход — no-op, `no-evidence` — прежнее поведение. SPA-переход `dE_8au` — old→new.
- **GSA: дубли и потерянные вопросы при DOM-доборе (BUG-N, BUG-H; `74e9de5`)** — DOM-добор только fill-only; `dedupeTurns` переносит `userText`; вопрос A-only хода берётся из обёртки-эха (`canonicalizeTurnForThread` + `wrapperQuestion`). `8bTpaveu` — 46 (23u/23a), 0 дублей, вопрос «API DeepSeek полностью восстановлен» как user ровно 1.

### Notes
- Счётчики сьюта: 265 suites / 4355 passed / 7 skipped / 0 failed.
- `dist/content.js` (prod): 314 637 B, sha256 `2b86f83edd96aa4589137642ffdd2682745727a362e61a4f3ce62983de8876fd`.

## [2.1.3] - 2026-11-17

### Fixed
- **GSA: порядок холодной загрузки (BUG-J, `1418072`/`8661f8d`)** — после F5 (`folwr-open`) экспорт шёл new→old: безусловный `turns.reverse()` в парсере (`utils/google-search-folwr-parser.ts:826-829`) при фактически упорядоченном old→new документе, а `msgOrder:2` ставился без проверки. Порядок теперь проверяется, и шаг probe при `added=0` больше не пересобирает базу из сырого порядка. Живая приёмка 18:35: `messages[0]` — первый вопрос, `messages=10` (5u/5a), имя файла без `[LOW CONFIDENCE]_`.
- **GSA: lifecycle probe — watchdog, retry, TTL (BUG-I, `0a2c4c2`)** — «окно сбора» держалось на липком глобальном флаге `aiCmGsaProbeRunning`: probe не завершался, снимок удерживался (`partial=true`), бейдж замирал на первом замере. Добавлены watchdog 5 с, busy-retry, сброс `probedTids` и timestamp + TTL 15 с; неизвестный непустой `cid` больше не поднимает глобальный флаг. Приёмка 18:35: `probe завершён` (cursor-repeat), `gsa-latch point=set`, `probeRunning=0`, бейдж 4.3 % обновляется.
- **GSA: цикл open/pagination чужого треда (BUG-K, `4374c11`)** — после F5 при активном треде `vx_7apaCCcG-zMsPtPfd6A4` запускался цикл открытия и пагинации чужого `8bTpaveuJtWckdUP46iumAo` (24 хода, ответы 3.9 МБ, ~30 с). Для чужого `tid`: `gained=0`, `foreign=1`, `tail=skip` — хвост не стартует. Живая F5: в логе только активный тред, foreign-цикла нет.
- **GSA: монотонный вердикт полноты и латч O-43 (BUG-L, `ab7bee9`)** — `historyComplete=1` от probe не доживал до content: поздний open с `complete=0` сбрасывал вердикт, JSON уходил `partial=true/incomplete`. Введены `emitSite` на мосту и `completedTids` в MAIN: поздний open получает монотонный `historyComplete=1` и взводит `gsa-latch`. F5: probe `historyComplete=1` → `gsa-latch point=set`; JSON без `partial`, 16 (8u/8a), 5 %.
- **GSA: вопрос A-only по телу ответа (BUG-H, `205db12`)** — вопрос хода, отсутствующий и в сети, и в DOM (ни `h2.iMqumd`, ни пузыря), восстанавливается из эха ответа (`byAnswer`); 37 целевых тестов. Живой A-only-тред недоступен (удалён владельцем), в доступных тредах A-only не возникает — закрыто по тестам.
- **Qwen: слаг вне каталога вместо `siteDefaults` (BUG-02, `7e8b64c`)** — нераспознанная модель подменялась на `Qwen3.7-Plus`. Теперь слаг сайта попадает в `model` и бейдж как есть, лимит берётся из `siteDefaults`. Живая приёмка 20:13 на `Qwen4-Max`: `model="qwen4-max"`, `limit=1000000`, бейдж/попап `qwen4-max`.

### Changed
- **Строгий TypeScript (`tsconfig.strict.json`)** — strict-трек закрыт: `types/**` + `adapters/**/*.ts` + `utils/**/*.ts` + 8 core-файлов (`content`, `widget`, `state`, `base-handler`, `hybrid-tail`, `export-manager`, `background`, `gemini-diag-dump`); `npx tsc -p tsconfig.strict.json` — 0 ошибок (adapters 11 → 0, utils B1–B6 16/38/40/99/144/176 → 0, core B7–B11 33/38/59/77/100 → 0). Поведение не менялось; основной `tsconfig.json` не ужесточён.
- **`@types/chrome` 0.3.7 + `tsconfig.chrome.json`** — отдельный конфиг (extends main, `types: ["chrome"]`, `noEmit`); chrome-счётчик 28 → 0, main/strict остаются 0 через шим `types/chrome-any.d.ts`.
- **Контракты сообщений (`types/messages.d.ts`)** — дискриминированные union'ы в обе стороны: SW-запросы (9 вариантов) и ответы (`AiCmSwResponseFor<T>`), content-запросы/ответы (C2: `aiCmDiag`, `aiCmExportCurrent`, `aiCm-byok-key-changed`, `GET_STATS`), broadcast `CONTEXT_UPDATE`; листенеры `core/background.ts`, `core/content.ts`, `options/options.js` типизированы, `[key: string]: any` и `any` в них — 0.
- **`options/options.js` в checkJs + JSDoc** — 17 → 0 ошибок без изменения поведения: 21 аннотация DOM-элементов, локальные JSDoc-формы записей storage (`AiCmStateRecord`/`AiCmHistoryRecord`/`AiCmSourceRecord`), предикат `aiCmIsThenable` вместо `any`; `@ts-ignore`/`@ts-nocheck`/`as any` — 0.
- **`RELEASE_CHECKLIST.md` → архив** (с 2026-11-16 не применяется); гейт P0/P1 перенесён в `docs/STANDARDS-MATRIX.md`.

### Notes
- Счётчики сьюта: 264 suites / 4313 passed / 7 skipped / 0 failed; `npm run test:mutation` — 8 KILLED / 0 SURVIVED / 0 ERROR (2026-11-16).
- `dist/content.js`: 731 058 B, sha256 `3405acba722bb9ca4052b73de730a5c54d6927920eddc5f99973ed1d36dd39cb`.

## [2.1.2] - 2026-11-16

### Added
- **Единое каноническое тело экспорта (S1.1–S1.3, `283cdc8`/`670601a`/`77cead5`/`2ecb657`):** одна функция `canonicalBodyText`; файл и тело снимка строятся из одного канонического массива сообщений. Инвариант: `getEffectiveText()` побайтово равен `canonicalBodyText(getEffectiveMessages())` (`tests/inv-s1-2-snapshot-body.test.js`).
- **Снимок контекста — единственный источник бейджа, панели и попапа (S2.1/S2.1a/S2.2, `0bffbd7`/`9a96e7e`/`ab41184`):** один снимок на чат, канонический `convId` на запись и чтение; пустой чат не публикует нулевой снимок (`3ac5838`).
- **Gemini, ручной JSON:** поле `sourceTier` берётся из того же снимка, что и в авто-экспорте. Значения: `[ARCHIVE]`, `[MERGED: ARCHIVE+LIVE]`, `[BEST-EFFORT: LIVE CAPTURE]` (не `dom`/`net`/`server`).
- **Пин-гигиена и mutation-check (S6):** 8 пинов = 8 мутаций, `npm run test:mutation` → 8 KILLED / 0 SURVIVED / 0 ERROR.
- **Каталог моделей:** Claude Haiku 5.5 (`c0a7918`).

### Changed
- **Ручной JSON:** `platform` — сырой ключ сайта (`google_search`, `aistudio`, `chatgpt`…), как в авто-JSON, а не локализованная метка (`e22c894`). Видимое изменение данных в файле.
- **Снимок привязан к чату (S4, `3e452ec`):** high-water, храповик монотонности и hold удалены; окно сбора — только флаги loader/probe/net-pending. Падение процента при повторном чтении допустимо и регрессией не считается.
- **`src` (источник данных):** допустимы только `dom` / `net` / `server`.
- **Ручной JSON собирается общим сборщиком (S5, `0195009`):** один канонический массив и одна схема у ручного и авто-пути; MD-тело совпадает с JSON-телом (I3c′).
- **Проекция экспорта (S5.1, `1ad8f1b`/`e4150ec`):** OFF-файлы qwen/deepseek несут метку `[AI-CM projection: applied]` и `"bodyProjection": true`, поле `reasoning` в них исключено; ON-файлы — без метки и ключа. Токены, бейдж и снимок не меняются, MD == JSON в обоих режимах.
- **Метрика токенов (R1, `c8758ec`):** бейдж, шапка файла и `GET_STATS` читают один снимок `aiCmTokenSnapshot`; порядок `resync → flush` в loader-stop.
- **UI:** edge-mode закрыт как wont-fix, шкала типографики переведена на токены (`a839166`).

### Fixed
- **Gemini: дубли последних ходов (BUG-C, `bdfbdc3`)** — граница базы сверяется двусторонним скелетом (секции вложений сняты с базы, UI-хром — с DOM), поэтому ход, уже лежащий в базе, не попадает в хвост второй раз. Живая приёмка: было 167 сообщений / 96 521 (75.4 %), стало 159 / 95 692 (74.8 %).
- **Gemini: остатки BUG-C (BUG-C-2, `3e48b1a`)** — совпавший хвост сверяется с концом базы позиционно (роль + скелет ≥ `ANCHOR_MIN`), повторная отправка того же длинного текста не вычёркивается; карточка файла ленты (`report.pdf 1.2 MB`) снимается по именам вложений базы. Живая приёмка: 165 сообщений (159 + 3 хода), «Ещё N» — 0.
- **Частичный снимок (S2.3, `2b62aee`):** снимок помечается `metric-partial` / `partial` в теле MD/JSON и в payload всех писателей истории; автоэкспорт при `partial` не стартует, ручной и pre-trim остаются доступны.
- **GSA: порядок и слияние ходов (BUG-D…BUG-G):** единый порядок old→new в парсере, слияниях и снимке (`944f4a3`); склейка разорванного последнего хода после SPA-перехода (`15f0f7e`); неполное слияние повышает A-only эхо-ход до полной формы (`1a3cc07`); вопрос из DOM-пузыря по эхо-валидации, `userText` — fill-only по каноническому ключу (`c672bd8`).
- **Qwen:** результаты MCP-инструментов синхронизированы между адаптером и сетью, экспорт ждёт `baseComplete` (`eec2ca2`); длина диалога dom/net согласована для MCP-токенов (`b6859a5`).

### Notes
- Счётчики сьюта: 255 suites / 4204 passed / 7 skipped / 0 failed; `npm run test:mutation` — 8 KILLED / 0 SURVIVED / 0 ERROR.
- `dist/content.js`: 725 785 B, sha256 `f8963afb19c0d29ac0c6d2c087a589fe10fac4ed1b2f99d562f3b7d440d3ac49`.
- Ранее выданные ON-файлы S5.1 с меткой `[AI-CM projection: applied]` / `"bodyProjection": true` — дефектные (метка попадала на неизменное тело); пересоздать текущей сборкой.

## [2.1.1] - 2026-11-10

### Fixed
- **Gemini:** устранена петля обратной связи в определении модели (имя файла экспорта распознавалось как текущая модель `3.1 Pro`). Теперь приоритет отдается UI, а режим «Авто» корректно обрабатывается.

### Added
- **Тесты:** 31 jsdom-тест для `gemini-ui-model` (T1), каскад `resolveCurrentModel`, контрактные тесты на реальных payload для Claude/Perplexity (§8).

### Changed
- **Code Quality:** 492 предупреждения ESLint сведены к 0. Зафиксирована граница TypeScript (MAIN-мир остаётся на JSDoc).

### Notes
- Счётчики сьюта: 234 suites / 4010 passed / 7 skipped / 0 failed.

## [2.1.0] - 2026-11-09

### Added
- **Полная миграция на TypeScript (Фаза 1):** 95% кодовой базы (26 483 строки) переведено на TS с полной типизацией интерфейсов и стейт-машин.

### Fixed
- **Claude:** восстановлено обновление бейджа в реальном времени после SPA-переходов (фикс `activeRefresh` через `lastOrgPrefix`).
- **Gemini:** устранено падение метрики токенов при использовании `GF_SECTION_TEXT_CAP` (исключено вычитание пула токенов для вложений с меткой `[FILE: name (size)]`).
- **ChatGPT:** добавлена поддержка распознавания новых моделей `gpt-6` и `gpt-6-turbo`.
- **Fetch-обёртки:** добавлен перехват `onfreeze` ошибок для предотвращения падений в консоли при переходе вкладки в спящий режим.

### Notes
- Счётчики сьюта: 230 suites / 3951 passed / 7 skipped / 0 failed.

## [2.0.44] - 2026-11-08

### Refactored
- **Phase 3 (Step 14):** 15 разрозненных блоков `__bind` в `gemini-intercept.js` сгруппированы в единую логическую секцию. Ядро сокращено до 1164 строк.

### Fixed
- **Perplexity:** исправлено инлайн-позиционирование меток `[Image: <src>]` в экспорте (парсер извлекает их из `entry.attachments`).

### Notes
- Счётчики сьюта: 228 suites / 3929 passed / 7 skipped / 0 failed.

## [2.0.43] - 2026-11-08

### Added
- **Phase 3 (Декомпозиция ядра):** вынос `gemini-payload.js`, `gemini-state.js` (101 переменная), `gemini-spa-lifecycle.js`, `gemini-active-refresh.js`. Ядро сокращено с 4000+ до ~1150 строк.

### Fixed
- **Gemini:** восстановлена работа `originalFetch` в `gemini-active-refresh.js` (Illegal invocation).
- **Gemini:** устранена заморозка бейджа при `baseComplete` (учёт bounded DOM-хвоста в `hybrid-tail.js`).
- **Perplexity:** поддержка роутинга `/session/` для корректного отображения бейджа.
- **AI Studio:** автоэкспорт ждёт завершения скачивания вложений (`aiCmFilesDrainDefer`).
- **Gemini:** защита от падения бейджа (монотонность) при неполной базе.

### Notes
- Счётчики сьюта: 227 suites / 3920 passed / 7 skipped / 0 failed.

## [2.0.42] - 2026-11-08

### Added
- **ESM Phase 2 завершена:** `utils/*` полностью переведены на ES-модули. Сборка полностью управляется esbuild.

### Fixed
- **Firefox:** устранена потеря последнего сообщения при экспорте (race condition пустого live-ответа).

### Notes
- Счётчики сьюта: 221 suites / 3872 passed / 7 skipped / 0 failed.

## [2.0.41] - 2026-11-07

### Added
- **ESM Phase 2:** `utils/markdown.js`, `buildReferenceText.js`, `platform.js`, `intercept-common.js`, `stream-frames.js`, `debug.js` переведены на модули. Сборка переведена на esbuild-граф.

### Fixed
- **GSA Badge Inflation:** при SPA-возврате перестановка абзацев вызывала дублирование ходов (`bodiesParagraphPermutation`).
- **M1:** `fileTextCache` теперь использует LRU (лимит 50).
- **M2:** страховочные `setInterval` приостанавливаются при скрытой вкладке.

### Notes
- Счётчики сьюта: 219 suites / 3855 passed / 7 skipped / 0 failed.

## [2.0.40] - 2026-11-06

### Fixed
- **GSA:** устранена инфляция токенов при SPA-переходах; префикс-совместимая идентичность хода и сброс храповика на раздутой базе.

### Notes
- Счётчики сьюта: 215 suites / 3833 passed / 7 skipped / 0 failed.

## [2.0.39] - 2026-11-05

### Fixed
- **Gemini:** HTTP 403, дедупликация вложений по позиционной дельте пулов, синхронизация метрик, Xray-совместимость и отсев CID-мусора PDF в Firefox, отвязка автоэкспорта от рендера.

### Notes
- Счётчики сьюта: 214 suites / 3822 passed / 7 skipped / 0 failed.

## [2.0.38] - 2026-11-02

### Fixed
- **Qwen: полная история через нативный `/api/v2/chats/{id}`** (`a7819e9`, `061a6cf`, `a9e9a07`, `816b2a5`). История читается нативным GET вместо одной лишь страницы пагинации сайта: страница не перезаписывает полную историю, отсутствие курсора в ней не объявляет конец, старая страница вливается в начало по публичному `?cursor=`.
- **Qwen: изоляция состояния, латч автоэкспорта, abandoned-ветки** (`8b89057`, `3dadb2a`, `4794ffc`). Чат без `convId` не пишется и не читается; SPA-возврат в уже экспортированный чат не даёт второго файла; abandoned-ветки не попадают в экспорт и метрики.
- **Qwen: структурные маркеры `[REASONING]`/`[ANSWER]`** (`b389c87`). Литеральные маркеры в прозе ответа больше не режут текст: границы блоков reasoning/answer определяются структурой кадра, а не вхождением подстроки.
- **DeepSeek: приоритет живых сигналов модели при F5** (`6905d1c`, `d00fece`). Активная настройка модели из `/client/settings` приоритетнее исторического `chat_session.model_type` — после перезагрузки бейдж и экспорт не показывают прежнюю модель.

### Notes
- Счётчики сьюта: 211 suites / 3757 passed / 7 skipped / 0 failed.

## [2.0.37] - 2026-11-01

### Added
- **Универсальный парсер PDF через pdf.js** (`b0481dd`). Один конвейер вложений-PDF для Gemini, AI Studio, Qwen и DeepSeek: MAIN-хелпер `core/pdf-bytes.js` (`AiCmPdf.fromUrl`) тянет байты тем же `originalFetch`, брокер `core/pdf-parser.js` в service worker выбирает хост — offscreen-документ `parser/offscreen.html` в Chrome (`reasons:['WORKERS']`, лениво, один на профиль, закрытие по 120 с простоя) или event page `parser/pdf-host.js` в Firefox, — а разбор делает pdf.js 4.8.69 (`lib/pdf.min.mjs` + `pdf.worker.js`, `isEvalSupported:false`, `disableFontFace:true` — контракт по CVE-2024-4367). Текст страниц собирает `parser/pdf-text.js`: `items` → строки с пробелами и переводами строк по `hasEOL`/геометрии. Лимиты: 10 МиБ байт, 64 чанка, 200 000 символов, 500 страниц, watchdog 20 с.
- **DOCX: текст вложений** (`672706c` для Gemini). `gfDocxText` распаковывает zip без внешних зависимостей (`DecompressionStream('deflate-raw')` → `word/document.xml`), поэтому DOCX попадает в экспорт обычным текстом; в Google AI Studio DOCX не разбирается — остаётся метка с причиной.
- **Сканы: PDF без текстового слоя** обрабатываются предсказуемо. Разбор завершается `ok:false` с причиной `pdf-no-text`, в экспорт идёт прежняя метка `[FILE: имя — mime, размер; текст не извлекается: pdf-no-text]`, очередь и экспорт не рвутся. Отдельные причины: `pdf-password`, `pdf-invalid`, `pdf-too-large`, `pdf-aborted`, `pdf-timeout`, `pdf-host-error`, `pdf-unavailable`.

### Fixed
- **Наблюдаемость pdf-конвейера** (`b6348ae`). Метка «текст не получен / не извлекается» теперь несёт причину (`[FILE: … — note: reason]`) в Gemini, AI Studio, Qwen и DeepSeek; `parser/pdf-host.js` печатает info-лог завершения разбора (страницы, длина текста, код причины), брокер — лог сессии, падение pdf.js больше не тонет в общем `warn`.
- **Стабильный инжект `AiCmPdf`** (`b6348ae`). `ensurePdfHelper` регистрирует `core/pdf-bytes.js` в MAIN под своим id `ai-cm-pdf-bytes-v1` (четыре сайта, `js[]` только хелпер) до перехватчика ChatGPT и в отдельном `try`; повторная регистрация не делается, самопроверка `hello`/`ready` даёт `helper-missing` без ожидания и `console.warn` с причиной при провале.
- **Роутинг PDF в Qwen** (`ea7238f`). PDF-вложение уходит в `AiCmPdf`, а не в текстовый загрузчик (тот резал тело по `QF_BODY_MAX` 8 МиБ и читал бинарь как текст); без хелпера в запись пишется `pdf-unavailable`, а не тишина.

### Notes
- Счётчики сьюта: 208 suites / 3706 passed / 7 skipped / 0 failed.

## [2.0.36] - 2026-10-31

### Fixed
- **Gemini: экспорт вложений с текстом** (`672706c`). Новый модуль `core/gemini-files.js` (MAIN-мир, нативный `fetch` через `__bind`, `credentials: 'include'`): документы (PDF/DOCX) качаются по download-URL `contribution.usercontent.google.com`, изображения — по CDN `lh3.googleusercontent.com` как `[IMAGE: имя] URL`; DOCX распаковывается без зависимостей (`DecompressionStream('deflate-raw')` → `word/document.xml` → текст), PDF не парсится — в экспорт едет мета-секция с mime и размером; FIFO-очередь (concurrency 2, дедуп `convId|token|name`), лимиты 200 000 симв./файл, 2 000 000/чат, тело 200 КБ, таймаут 15 с; пока очередь не пуста, база не объявляется полной.
- **Gemini: устранение дублей вложений и ходов** (`7de77ab`). Повторная эмиссия/F5/restore больше не даёт вторую копию: `stripAttachmentSections` снимает уже сохранённые блоки `[FILE: …]`/`[IMAGE: …]` перед вклейкой; позиционный `idxN` заменён на устойчивый `stableTurnFallbackId` (FNV-1a от `ts|r1|содержимого`), из-за которого `turnsMap` дублировал один и тот же ход со второй страницы ленты.
- **Gemini: исправлен двойной счёт метрики** (`7de77ab`). Если секции `[FILE: …]` уже входят в `fullText`, legacy-оценка вложений (`netAttachTokens`) больше не добавляется, и aistudio-компенсация `aiCmAistudioNativePromptTokens` вычитает ровно ту же добавку — без двойного счёта и без «минуса».
- **Gemini: размер PDF через Range** (`7de77ab`). `gfSizeFromContentRange` берёт полный размер из `content-range` ответа на safelisted `Range: bytes=0-0` (без preflight); `content-length` — запасной путь для серверов, игнорирующих Range; тело ответа сразу отменяется.

### Notes
- Счётчики сьюта: 204 suites / 3671 passed / 7 skipped / 0 failed.

## [2.0.35] - 2026-10-30

### Fixed
- **Google AI Studio: восстановлен автоэкспорт** (`c052f5a`). AI Studio не шлёт `ai-cm-full-history`, поэтому все четыре пути «база готова» (`baseComplete` / `baseSeen` / gsa-латч / `domBaseTrusted`) для него были закрыты и кнопки экспорта оставались мёртвыми. Полноту знает только сетевой ingest: добавлен флаг `aiCmNetReadyAistudio` — карта по ключу чата (`aiCmNetReadyKey()`), взводится ТОЛЬКО на полном снимке (`historyComplete === true`, т.е. `!shrunk`) и только если снимок относится к текущему пути; читает её ровно один предикат `aiCmAutoExportTrustedBase` (`core/content.js`), сброс — `aiCmNetReadyAistudioReset()` из `core/widget.js` при смене разговора (доверие не перетекает в чужой чат). Диагностика: `diagNetReady` в trace.

### Notes
- Счётчики сьюта: 203 suites / 3652 passed / 7 skipped / 0 failed.

## [2.0.34] - 2026-10-30

### Fixed
- **BYOK: UI восстановлен на Chrome 148+** (`aa2a0e9`). Определение движка переведено с `typeof browser` на `aiCmIsFirefox()` (`utils/platform.js`, схема URL расширения): Chrome 148+ тоже выставляет глобал `browser`, из-за чего блок BYOK в настройках ложно считался отключённым. `utils/platform.js` добавлен в `js[]` манифеста.
- **Google AI Studio: надёжный разбор истории, `convId`, peak-guard** (`666bc90`). История парсится устойчиво к вариантам формы ответа, причина пустого разбора диагностируется (`aistudio-history-skip`), `convId` извлекается из сетевого ответа, а `peak-guard` не пропускает ход с завышенным пиком токенов.
- **Claude / Perplexity: экспорт из сетевого снимка, анти-шум, шаблон** (`0dd4227`). Экспорт разблокирован при пустом DOM, если сеть отдала реплики (`netBaseMsgs` в `state`); заглушка адаптера логируется уровнем `debug` один раз на разговор и помечается `adapter=stub`; общий гейт экспорта вынесен в `tests/helpers/options-export-gate.js`.
- **Google AI Studio: экспорт вложений через Drive API** (`e5cdb05`). Новый модуль `core/aistudio-files.js` добирает файлы ходов через Drive API по идентификаторам из перехвата; вложения попадают в выгрузку рядом с текстом, добавлены тесты модуля и drain-пути.

### Notes
- Счётчики сьюта: 202 suites / 3638 passed / 7 skipped / 0 failed.

## [2.0.33] - 2026-10-29

### Fixed
- **Qwen: полная история чата.** История пролистывается курсорной пагинацией (`22a273d`): в экспорт попадает весь диалог от начала, а не только первый экран. Порядок ходов исправлен (`c22eadb`): ходы выстраиваются в порядке диалога, а не в порядке прихода страниц пагинации; автоэкспорт на промежуточных страницах не срабатывает.
- **Qwen: экспорт вложений.** Вложения ходов выгружаются вместе с текстовым содержимым (`b5e6af7`), а не только упоминаются в разметке ответа.

### Notes
- Счётчики сьюта: 197 suites / 3558 passed / 7 skipped / 0 failed.

## [2.0.32] - 2026-10-28

### Fixed
- **R2 — гигиена версии:** комментарии изменений, помеченные `v2.0.32` (`adapters/aistudio-adapter.js`, `core/aistudio-intercept.js`, `core/content.js`), больше не опережают манифест — версия `2.0.32` теперь наибольшая во всех точках вывода; перечень в аппендиксе v105 §4 (4 точки) сверен с фактом (14 строк в 3 файлах) и признан неполным.
- **R1 — статусы документации:** две статусные строки (v99 §4 п. 1 и v103 §5) приведены в соответствие с фактом (`9055b1d`).
- **N1 — docs:** номера строк в `docs/COORDINATION-RULES.md` §5 сверены после разделения handoff — `L199` версия / `L200` тесты / `L976` исторический максимум (`64f410d`).

### Changed
- `PROJECT_HANDOFF.md` разделён на активный файл и `docs/HANDOFF_ARCHIVE.md`: активный корпус и архивная история читаются по отдельности, docs-hygiene считает корпус по склейке (`0d6b123`, `e1e6234`).

### Notes
- Кода расширения релиз не меняет: между `2.0.31` и `2.0.32` — только документация и релизная гигиена. Счётчики сьюта неизменны: 194 suites / 3476 passed / 7 skipped / 0 failed.

## [2.0.31] - 2026-10-27

### Added
- Google AI Studio (`aistudio.google.com`): точный счёт токенов — prompt-токены из заголовка чата (`775d840`), сетевая история из перехвата `$rpc` и разбор `usage`/`DriveResource`, кэш разобранной истории в `sessionStorage` и снимки DOM как резерв (`f5e7c00`, `daa2790`); сервис-ключ AI Studio и палитра виджета с миграцией `safePct` (`2306321`).

### Fixed
- BYOK: чекбокс точного подсчёта (`exactCount`) автоматически гаснет, когда API-ключ отсутствует, вместо обещания точности без ключа (`8c21e85`).
- Firefox: Xray-фикс шести мостов ISOLATED→MAIN — `detail` передаётся строкой `JSON.stringify`, MAIN-мир разбирает её хелпером `aiCmBridgeDetail(ev)` (см. `## [2.0.29]`).
- Метрика: приоритет точных `countTokens` над эвристикой на всех путях расчёта процента.
- CI: починена сборка Lint #266 — tsc-швы AI Studio-глобалов в `types/` (`aiCmMigrateSafePct`, `__aiCmNetModelSlug`, `__aiCmNetMsgs`) и `dist-firefox/**` в `ignores` eslint. Релиз v2.0.30 не состоялся: номер версии не был поднят, ZIP собрался с именем `ai-context-monitor-v2.0.29.zip`; в v2.0.31 номер исправлен.

## [2.0.29] - 2026-10-26

### Fixed
- Firefox: устранены Xray-ошибки (`Permission denied to access property`) на мостах ISOLATED→MAIN. `detail` всех шести `CustomEvent`-мостов теперь передаётся строкой `JSON.stringify` (Primitive через границу компартментов), а MAIN-мир разбирает её хелпером `aiCmBridgeDetail(ev)`: DeepSeek `ai-cm-deepseek-net-sync` / `ai-cm-deepseek-files-drain`, Gemini `ai-cm-archive-restore` / `ai-cm-restored-history` / `ai-cm-cache-refresh`, `ai-cm-auto-export-fired`.

## [2.0.28] - 2026-10-26

### Fixed
- Gemini: устранен скачок индикатора после F5 (экстраполяция токенов теперь только при `baseComplete === true`).

## [2.0.27] - 2026-10-25

### Fixed
- Gemini: заморозка метрик (бейдж больше не зависает на 34.6% при схлопывании базы дедупликатором).
- Gemini: визуальные прыжки страницы (устранены избыточные скроллы после снятия оверлея).

## [2.0.26] - 2026-10-24

### Added
- Google AI Studio (`aistudio.google.com`) в список поддерживаемых платформ.

### Fixed
- Gemini: автоэкспорт больше не блокируется ложным cursor-live.
- Gemini: сокращены визуальные эффекты (автоскролл) при загрузке истории.
- Gemini: принудительный пересчет метрик (msgs/pct) после догрузки базы.

## [2.0.25] - 2026-10-24

### Added
- Google AI Studio (`aistudio.google.com`): новый `AistudioAdapter`, парсинг `ms-cmark-node`, поддержка ролей.

### Fixed
- BYOK: приоритет точных токенов (`countTokens`) над эвристикой — устранены скачки процента при ожидании ответа API.
- Токенизатор: глобальная калибровка для кириллицы (делитель 1.8 → 3.3, отказ от `Math.ceil`).
- Catch-hygiene: очистка 38 пустых `catch` вне whitelist.

## [2.0.24] - 2026-10-24

### Fixed
- DeepSeek: догрузка текста вложений (`ty=r` вместо `ty=t`, устранены 400 без CORS).
- DeepSeek: JSON-вложения (сырое тело дампа вместо пустой метки).
- DeepSeek: порядок текстовых файлов (ход из вложений на своём месте в цепочке).
- DeepSeek: изоляция кэша файлов по convId (файл из одного чата больше не попадает в экспорт другого).
- types: объявление `aiCmExportFilesThenNetSync` для `tsc --noEmit`.

## [2.0.23] - 2026-10-23

### Fixed
- Gemini: добавлен ранний выход из цикла скролла (`base-complete-stall`), если сервер подтвердил полноту, но курсор ложно «жив» (устранено 108-секундное залипание на верху чата).
- DeepSeek: старые чаты без `conversation_mode` теперь корректно определяются как V4.1 Flash (1M) вместо fallback V3 (128K).

## [2.0.22] - 2026-10-22

### Fixed
- Gemini: автоскролл теперь корректно завершается, если сработал автоэкспорт (устранены 10-секундные визуальные эффекты).

## [2.0.21] - 2026-10-22

### Fixed
- CI: исправлена упаковка ZIP-архива (терялись бандлы `background.js`, `content.js`, `options.js`, `print.js`, `shared-i18n.js`: zip исполнялся в корне репозитория, а пути приходили из `dist/`).
- CI: усилена проверка целостности ZIP (двусторонняя проверка: каждый `.js` из `dist/` обязан быть в архиве, плюс пин rewired-манифеста `"service_worker": "background.js"`).

## [2.0.20] - 2026-10-22

### Fixed
- Gemini: имя модели теперь вылавливается из сетевых ответов (с приоритетом над DOM).
- Gemini: исправлен приоритет ручного выбора модели в попапе (H19).
- Gemini: выбор самой свежей версии модели из массива.
- Gemini: цикл скролла прерывается мгновенно (export-done) после сетевых пауз.
- Tests: фикс флейка в `gemini-source-tier.test.js`.

## [2.0.19] - 2026-10-21

### Fixed
- Gemini: добавлена метка достоверности источника в файл (`[BEST-EFFORT: LIVE CAPTURE]`, `[MERGED: ARCHIVE+LIVE]`).
- Gemini: цикл скролла прерывается мгновенно при автоэкспорте (`sleepUntilFired`).
- Gemini: добавлен курсорный гейт для автоэкспорта (защита от усечения).
- Gemini: исправлена логика `findScrollContainer` (строгий якорь и clientHeight).
- Tests: обновлены пин-тесты под новые инварианты.

## [2.0.18] - 2026-10-19

### Fixed
- Gemini: устранено зависание белого экрана (`ui-timeout` 30с, `stall-cap`, `autoscroll gate`)
- Gemini: исправлен скролл сайдбара (`findScrollContainer` привязан к `<main>`)
- Tests: защитный пин против identity-replace в `print.js` (R1)

## [2.0.17] - 2026-10-16

### Fixed
- BYOK: content-script больше не читает `chrome.storage.session` — запрашивает у service worker только boolean-флаг `hasKey` (security hardening)

### Changed
- README (RU/EN) + docs/TESTS.md: датированный снимок тестов синхронизирован с релизом v2.0.17

## [2.0.16] - 2026-10-14

### Fixed
- Claude: индикатор не обновлялся после ответа ассистента — добавлен settle-цикл по UUID ассистентского сообщения (E.4)
- Claude: захват settle-target из gzip/deflate-тела POST `/completion` (E.4-follow)
- Qwen: устранена фабрикация слаг-имени `qwen3.8-max` в фолбэке `detectModel`/`MODEL_DEFAULT`; `siteDefaults.qwen → qwen3.7-plus`
- Qwen: P5-контракт-тест защищён от отсутствия `tools/` в CI (skip)
- Виджет: `getServiceKey` теперь знает `perplexity.ai` и `chat.qwen.ai` (изоляция per-service `safePct`)
- Экспорт: закрыта convId-ловушка `/app/prompts/*`, `/app/new/*`, `/app/apikey/*` (aistudio, 5 точек + 2 остаточных)
- ChatGPT: DOM-адаптер восстановлен — turn-based (`[data-turn-key]`), удалена нормализация `unknown → user`
- Адаптеры: локале-агностичный срез префиксов вопросов/ответов — GSA de-DE (`Du hast Folgendes gesagt/gesendet`), ChatGPT (`ChatGPT сказал`)

### Added
- Property-based контракт-тесты для ChatGPT и Google Search AI на живых DOM-снимках (§п.8-B)
- Harness: comment-aware scan замка `aiCm*` — устранено ложное срабатывание на комментарий в `google-search-adapter.js:206`

### Changed
- README (RU/EN): датированный снимок тестов синхронизирован с релизом v2.0.16 (пересмотр аппендикса v58 §3)

## [2.0.15] - 2026-10-12

### Исправлено
- Регресс PK1 (аудит 2026-08-26): релизный ZIP содержал служебные файлы `step-*.diff` (3 шт.), `tsc_err.txt` и demo-видео `docs/videos/…mp4` (31 MB) — размер asset вырос до 32.9 MB (норма v2.0.12 — 611 KB). Фильтр `.github/workflows/release.yml` расширен исключениями `^step-.*\.diff$`, `^tsc_err\.txt$`, `^docs\/videos/`; шаг «Verify ZIP integrity» дополнен проверкой (4) на `.diff$`/`.txt$`/`docs/videos/` с `exit 1`; `.gitignore` дополнен тремя правилами. Файлы `step-*.diff`/`tsc_err.txt` убраны из трекинга (сохранены на диске).

### Notes
- jest: 170 suites / 3012 passed / 6 skipped / 0 failed.
- Затронуто: `.github/workflows/release.yml`, `.gitignore`, 4 файла удалены из трекинга (коммит `b4b0c98`).
- Историческая запись [2.0.14] НЕ переписывается — это релиз, отозванный сразу после публикации (утечка + размер), тег снесён.

## [2.0.14] - 2026-10-12

### Добавлено
- §п.8-A: property-based контрактные тесты на реальных payload — новый harness `tests/helpers/adapter-harness.js` + loader `tests/helpers/contract-fixture-loader.js`; 21 пин на 3 из 7 адаптеров (qwen/gemini-net/deepseek) + 2 C-zero-пина (claude/perplexity). Закрыт пункт 8 аудита 2026-09-28 (полный аудит — 10/10). Адаптерные инварианты переформулированы `I1–I5 → C1–C5` (неймспейс от сервисных `I-1…I-8`).
- E.2c: каналы логирования A/B/C разведены — 132 `swallow → swallowSoft` (канал B: ring-буфер всегда, console только под гейтом `aiCmDiagOn`), 14 `console.warn → aiCmDiagWarn`, gate `no-bare-console-warn` зелёный. Новые хелперы `swallowSoft` (utils/debug.js:264) и `aiCmDiagWarn` (utils/debug.js:289).

### Изменено
- `getServiceKey()` знает claude.ai (core/widget.js:366): per-service ключ порога `ai_cm_safe_pct_claude`, изоляция от `ai_cm_safe_pct_chatgpt`; гард `THEME_CONFIGS[serviceKey] || THEME_CONFIGS.chatgpt` (core/widget.js:435) против TypeError на claude.ai.
- E.2d: `aiCmDiagWarn` — `console.warn` → `console.log` (utils/debug.js:299) — диагностика под гейтом `aiCmDebug` больше не эскалируется Chrome в `chrome://extensions/errors`.
- FIX-SETACCESSLEVEL-INVALID-VALUE: `'TRUSTED_CONTEXTS_ONLY'` → `'TRUSTED_CONTEXTS'` (core/background.js:71) — действительное значение Chrome API.

### Исправлено
- E.4 (Medium): индикатор на Claude не обновлялся после ответа ассистента до следующего GET страницы. Детерминированный settle-цикл по `assistant_message_uuid` из тела POST-запроса `/completion`: расписание `[2000, 5000, 10000, 15000, 30000]` мс, ≤5 попыток, сверка `lastMsg.id === assistant_message_uuid`; фолбэк без ключа — последний ход assistant.

### Notes
- jest: 170 suites / 3012 passed / 6 skipped / 0 failed.
- Новые пины: `tests/adapters/contract-{qwen,gemini-net,deepseek,claude,perplexity}.test.js` (21).
- Контрактные инварианты адаптеров: `C1–C5` (см. PROJECT_HANDOFF.md аппендикс v63 §Секция 3).
- Живые приёмки: E.4 (claude.ai-1791725392333.log), getServiceKey (логи 20:12:27 / 20:13:09, site=claude), §п.8-A (5/21/0 локально; CI Lint #131 зелёный).

## [2.0.13] - 2026-09-29

### Исправлено
- Кольцо индикатора: цвет считается по НАСТРОЕННЫМ порогам (`chrome.storage.local` → `aiCmProactiveThresholds` = [low, medium, high]) вместо жёстких 50/80. `core/widget.js`: `aiCmRingBounds()` возвращает `[low, high]`, `zoneColor(p)` — pct < low зелёный, low ≤ pct < high жёлтый, pct ≥ high красный. Кольцо трёхзонное, поэтому `medium` в нём не участвует (он остаётся порогом уведомлений/автоэкспорта). Пороги не заданы или битые (не три целых 1–100, не строго возрастают) → дефолт [70,85,95] ⇒ границы 70/95 — прежнее поведение «из коробки».
- Контент читает пороги сам: `aiCmLoadRingThresholds()` (`chrome.storage.local.get(['aiCmProactiveThresholds'])`) + `chrome.storage.onChanged` → `aiCmRepaintRing()` перекрашивает кольцо и пересобирает доступное имя СРАЗУ при смене настроек в options, без перезагрузки страницы. Звать `getProactiveThresholds()` нельзя: `utils/gemini-intercept-logic.js` не подключён в `manifest.json` content_scripts.
- Доступное имя индикатора (`aiCmSetWidgetA11yLabel`) считается по тем же границам, что и цвет: имя больше не может противоречить видимому цвету.
- Подсказка `options_ring_zones_hint` (RU+EN, `options/options.html`) переписана: кольцо и пороги больше не «разные настройки».

### Changed
- **Решение владельца (m00001) против зафиксированного инварианта.** ARCHITECTURE_STANDARDS.md «Оси порогов — разные сущности (не унифицировать)» объявлял widget zoneColor 50/80 и proactive [70,85,95] разными осями. Владелец свёл КОЛЬЦО к настраиваемым порогам; раздел стандарта обновлён. Архивные записи о прежнем решении (docs/UI_AUDIT_QWEN_2026-09-28.md:64, :167-181, PROJECT_HANDOFF.md:654) НЕ переписаны — это исторические факты.
- Новых ключей storage нет, миграция не требуется (тот же ключ, тот же формат).
- Не тронуты (do-not-touch): уведомления и цвет бейджа (`core/background.js:aiCmZoneColorFor` + `utils/gemini-intercept-logic.js:PROACTIVE_THRESHOLDS`/`pickProactiveThreshold` — байтово прежние), автоэкспорт pct 1–100, шкала страницы настроек `options/options.js:percentColor` (своя ось 50/80), плавная анимация кольца `transition: stroke 0.18s ease, stroke-dashoffset 0.4s ease`.

### Notes
- jest: 144 suites / 2769 passed / 6 skipped (2775 total). Новые пины: tests/ring-color-thresholds-current.test.js (15 тестов: D20a–d зоны/дефолт/битые пороги, R9a–e живой перекрас из storage без перезагрузки, do-not-touch контур).
- Обновлены пины, державшие прежние границы: tests/popup-overrides-display.test.js:234/260, tests/widget-collision-a11y-uiaudit.test.js D19/D19b.
- Живая приёмка (≥2 чата) — см. RELEASE_CHECKLIST.md (раздел v2.0.13).

## [2.0.12] - 2026-09-27

### Исправлено
- Gemini: parseByBytes (O-51/O-51b/O-52) — корректная обработка chunked/fragmented ответов, id-evidence, JSON boundary guard, vf5-subset reset
- Gemini: parseByBytes pre-req (O-48/O-49) — подготовительные контракты для парсера
- Gemini: parseByBytes (O-50) — интеграция с state-machine
- GSA: per-thread guard + re-entrancy virtualScrollBackfill (петля GSA, коммит 1dc6a1e)
- Qwen: точные классы + контейнер-чистка + class-token роли + многострочный текст (коммит 2301079)
- Финальный синк residual-упоминаний (e88a6e7 + 655175a)

### Наблюдения (живая приёмка GSA 2026-09-26 11:27–11:34)
- (i) Дозревание базы GSA на SPA-входе без probe: закрыто как поведение по дизайну (измерение 2026-09-27: baseComplete=0→1 через 2–3 applyTurns, задержка ~2.3 с, гард not-complete штатен)
- (ii) Телеметрия consent-редирект fetch: диаг-строка gsa-fetch-telemetry под гейтом aiCmDebug (коммит e456c4b, пины D1–D4/R1–R2/S1, граница живой приёмки как у O-27)

## [2.0.11] - 2026-09-21
### Fixed
- O-39(B): Qwen history reasoning — перехват истории через XHR-хук (помимо fetch), парсинг reasoning из `content_list[].phase='thinking_summary'` (живая приёмка: SPA-переход/F5, `[REASONING]`/`[ANSWER]` на месте)
- O-40: санация инъекций Better DeepSeek из экспорта DeepSeek (6 форм: F1–F6, F3 расширена на спан внутри сообщения; живая приёмка: 0 совпадений `<BetterDeepSeek>`, файл 268 КБ → 23 КБ)
- O-42: санация конверта tool-continuation (4 дескриптора: `local_file_read`, prose-continuation, `original_task`, `tool_results`; живая приёмка: `tool_results=0`, `<local_file_read>=0`)
- Qwen reasoning toggle: OFF-путь очищает поле `msg.reasoning` в `core/export-manager.js` после `prepareReasoning`, чтобы text-builder не вставлял `[REASONING]` секции безусловно (живая приёмка: OFF→0, ON→45 совпадений `[REASONING]`)
- Claude md: нормализация роли `'human'` → `'user'` в 5 точках (корень: `core/content.js:653` запись сетевой базы; защита: `base-handler.js:54`, `export-manager.js:178/215`, `export-emit-pipeline.js:567`, `export-text-builders.js:300`; живая приёмка: чередование `## Пользователь` / `## Ассистент`)
- Регресс шести платформ точечно: DeepSeek/Perplexity/ChatGPT/Gemini/GSA — все 4 проверки зелёные

### Changed
- Подпись тумблера «Включать reasoning и инъекции расширений (DeepSeek++, Better DeepSeek) в экспорт» обновлена в `options/options.html` и `_locales/ru|en/messages.json` (i18n-инвариант ru ↔ fallback)

### Notes
- Отклонения (приняты владельцем через делегирование senior-рекомендации 2026-09-21):
  - O-40: спан формы A (`local_file_read`) внутри сообщения не снимается (0 измеренных спанов в артефакте; литеральный паттерн ломает 11 замороженных тестов)
  - O-42: пустая пара `<original_task>` и пара `<tool_results>` снимаются только внутри распознанного конверта (якорь prose-continuation); иначе F5/F6 после O-40 выпадали бы из экспорта
  - O-42: подпись тумблера обновлена также в `_locales/ru|en` (i18n-инвариант)
  - Claude md: 4 точки нормализации (base-handler:54, export-manager:178/215, export-emit-pipeline:567) не были корнем (корень = content.js:653), но оставлены как защита от прямой подачи `'human'` в билдер

## [2.0.10] - 2026-09-19
### Fixed
- O-14 (попап не держит старый снимок после сброса чата, RESET): `resetConversationState` удаляет `aiCmState` и `aiCmState` с ключом хоста из `chrome.storage.local`, `storage.onChanged` попапа обрабатывает удаление ключей per-host и показывает «Нет данных» до нового снимка.
- O-22 (DeepSeek): payload-точный гард повторного диспатча `ai-cm-full-history` в `emitBaseSnapshot` — тройной диспатч идентичного снимка больше не даёт тройной эмит и обновление бейджа, запись в storage остаётся одиночной.

## [2.0.9] - 2026-09-18
### Fixed
- O-7 (зачистка экспорта DeepSeek, OFF-путь, спецификация S1–S5): дефолтный OFF-экспорт DeepSeek теперь содержит только вопросы и ответы — санация инъекций O-20 (`deepseek-pp-visible-user-prompt`) остаётся (S1); секции `[REASONING]…[ANSWER]…` обрезаются до части после `[ANSWER]` (S2); user-ходы, целиком состоящие из `[TOOL_RESULTS]…[/TOOL_RESULTS]` с необязательным хвостом «Continue answering based on the tool results above.», удаляются (S3); в текстах ассистента вырезаются XML-блоки тул-коллов DeepSeek++ (18 browser-call-тегов + memory/web/shell/python/skill) (S4); сообщения, опустевшие после S3/S4, отсеваются (S5). ON-путь байтово прежний; база/метрики/бейдж от тумблера не зависят. 12 пинов O-7 S3/S4/S5 + регресс-контур O-11/O-31/O-27/O-33/O-15…O-20; live-приёмка 2026-09-18 09:37–09:54: txt-файлы OFF — 0 совпадений findstr по 5 маркерам, ON — совпадения есть; md-шапки OFF=ON по tokens/limit/percent (61414/128000 (48%); 149224/128000 (116.6%)).
### Changed
- Тумблер «Включать reasoning-цепочки и инъекции DeepSeek++ в экспорт» (default OFF): OFF-путь относительно v2.0.8 изменил поведение — дефолтный экспорт DeepSeek больше не содержит секций размышлений и инъекций (только вопросы и ответы), тогда как в v2.0.8 секции были в обоих путях. База, метрики и бейдж от тумблера не зависят (защита только на выходе экспорта).
- Версия 2.0.9 во всех точках вывода: `manifest.json`, `package.json`, `package-lock.json`, футер `docs/index.html`, метаданные листинга Edge; версионные пины тестов переведены 2.0.8 → 2.0.9 (логика тестов не изменялась, кроме R-1: литерал перенесён на 2.0.9, добавлены проверки 2.0.9 > 2.0.8 > 2.0.7 и «2.0.8 не осталось в манифесте/пакете/локе»). `package-lock.json` gitignored (конвенция уточнена в PROJECT_HANDOFF.md 2026-09-18).

## [2.0.8] - 2026-09-17
### Fixed
- O-33 (блок автоэкспорта по DOM-базе до сетевого снимка): экспорт не стартует, пока база ещё не пришла из сети — при DOM-оценке выше порога фиксируется `reason base-pending` (после пороговой проверки, а не вместо неё); лог пишется только на смене состояния. Live-приёмка 15:33–15:42; 24 пина R-D (`tests/o33-autoexport-base-pending.test.js`).

## [2.0.7] - 2026-09-17
### Fixed
- O-1 (щит бейджа ChatGPT): щит взводится на старте документа независимо от `convId` — индикатор не показывает занижённую DOM-оценку при перезагрузке; отпускание по первой записи базы (`baseSeen`) или фолбэк 10 c; до первого значения отображается плейсхолдер «—». Live-приёмка 10:21–10:22; 16 пинов R-D (`tests/chatgpt-o1-badge-hold.test.js`).
### Changed
- Версия 2.0.7 во всех точках вывода: `manifest.json`, `package.json`, `package-lock.json`, футер `docs/index.html`, метаданные листинга Edge; версионные пины тестов переведены 2.0.6 → 2.0.7 (логика тестов не изменялась).

## [2.0.6] - 2026-09-16
### Fixed
- O-27 (защитный гард от мусорного экспорта GSA): сужение валидатора базы до формы XSSI-мусора (`)]}'` + 0 непустых ходов) + пост-гард в точке скачивания (блокировка при пустом имени или XSSI-префиксе в первых байтах). Live-приёмка: здоровый чат экспортируется байтово как прежде; юнит-пины по правилу R-D на каждом пути записи базы.
### Note
- O-32 (индикатор 0.8%) переведён в низкий приоритет (механизм не воспроизведён в 5+ прогонах); правило R-D добавлено в конвенции проекта.

## [2.0.5] - 2026-09-16
### Fixed
- O-11 (гард коллизии имён автоэкспорта): два файра в одну минуту дают разные имена с суффиксом `-2`, а не chrome-овское ` (1)`; унификация маски имён через единую функцию `buildAutoExportFileName` + синхронный реестр имён до старта скачивания.
- O-31 (сегментация сетевой базы Google Search AI по разговору): смена треда сбрасывает накопитель, экспорт и процент считаются только по ходам текущего разговора; live-приёмка: файлы 15:58 чистые per-conversation, pct стабилен 1.4%/3.5%.
### Note
- O-30 объяснён путём записи базы (network vs adapter/dom), O-28 закрыт как поведение по дизайну (гейт `baseComplete`, оценка event-driven).

## [2.0.4] - 2026-09-16
### Fixed
- O-9-подпись: `snapshot-at-manual` на Perplexity печатает реальные ходы и тексты из канонической базы (`buildHistoryMessages`); приоритет MAIN-моста (Gemini/DeepSeek O-17) и семантика дефолтов не тронуты.

## [2.0.3] - 2026-09-15
### Fixed
- O-20: санация маркеров сторонних расширений в экспорте DeepSeek — user-текст обрезается до видимого между парой маркеров `deepseek-pp-visible-user-prompt`; tokens/percent не пересчитываются (f71f7d1).
### Added
- O-26: диагностика походового usage DeepSeek и счётчиков netMsgs/domMsgs в svc-emit-trace под гейтом `aiCmDebug` — измерение без изменения поведения (1e0bb14).
### Docs
- Актуализация `PROJECT_HANDOFF.md`: вердикты O-19/O-20/O-26, продуктовые решения (инъекции соседа и его тул-коллы остаются в серверной истории), отклонение O-25, очередь low.

## [2.0.2] - 2026-09-14
### Fixed
- O-15: DeepSeek-экспорт — парность ходов и целостность фрагментов reasoning/answer (c77fb90).
- O-16: усечение ответа при автоэкспорте во время активного стрима — debounce + flush (a094920).
- O-17: полнота базы и turnsMap в SPA-созданном чате, экспорт без F5 (07f45ce).
- O-18: ресинхронизация SSE-парсера фрагментов (белый список типов + resync из сырого кольца)
  и сетевой дозапрос истории в момент экспорта (072ae6a).

## [2.0.1] - 2026-09-14

### Fixed
- O-1 (ChatGPT, бейдж после F5): индикатор больше не мигает при перезагрузке страницы —
  контейнер виджета снят с отрисовки, пока не пришёл первый валидный расчёт. Показ выполняет
  `updateWidget` (значение уже разложено по circle/text/tooltip) либо таймаут-страховка, если
  сеть молчит: пользователь не видит ни placeholder «0.0%» из разметки, ни заниженную
  DOM-оценку. Новые точки: `aiCmRevealWidget()` в `core/widget.js`, гейт `aiCmBadgeHoldActive()`
  в `core/content.js`.

### Changed
- Ручная установка без магазина: в `README.md`, `docs/index.html` и локалях (`_locales/ru`,
  `_locales/en`) добавлена секция со ссылкой на GitHub Releases.
- Версия 2.0.1 во всех точках вывода: `manifest.json`, `package.json`, `package-lock.json`,
  футер `docs/index.html`, метаданные листинга Edge; восемь версионных сьютов перепинованы
  2.0.0 → 2.0.1 (skip-логика CI-хотфикса не тронута).

## [2.0.0] - 2026-09-14
### Changed
- v2.0, этап 1/3 (commit `370a217`): декомпозиция `core/content.js` (3622 → 1897 строк) на пять
  модулей — `core/state.js`, `core/widget.js`, `core/base-handler.js`, `core/hybrid-tail.js`,
  `core/export-manager.js`; 153 элемента перенесены байтово. Логика, сигнатуры и порядок вызовов
  не изменены, тесты обновлены только в строках резолва источника (23 файла).
- v2.0, этап 2/3 — частичная декомпозиция (commit `994ae26`): `core/gemini-intercept.js`
  5064 → 4800 строк, вынесен `core/gemini-hidden-scroll.js` (356 строк: 13 функций + 10 констант,
  своя IIFE и UMD-экспорт `window.AiCmGeminiHiddenScroll`; живое состояние ядра — через `__bind`
  с геттерами/сеттерами, не копии). Кластеры network/parser/pagination/loader неотделимы по AST
  (замыкание 84–95%, 218 общих имён из 259) — оставлены до этапа 3/3.
- v2.0, этап 3/3 (commit `be1a4a6`): миграция id регистрации перехватчика Gemini —
  `ai-cm-gemini-intercept` → `ai-cm-gemini-intercept-v2` + `unregisterContentScripts` старого id
  в `core/background.js` (`world:'MAIN'`, `runAt:'document_start'` сохранены). Там же зафиксировано
  отложение ES modules для content scripts до введения бандлера: `"type":"module"` Chrome
  игнорирует («Cannot use import statement outside a module»), а `registerContentScripts`
  отвергает поле `type` и в `ISOLATED`, и в `MAIN` (пробы Chrome 153.0.8010.36 / Edge 153.0.4234.32).
  Решение — `ARCHITECTURE_STANDARDS.md`, раздел «ES modules в content scripts».
- CI-хотфикс (commit `322fd7e`): зелёный Lint на чистом чекауте — `.gitattributes` (`eol=lf`) и
  условный skip версионных сьютов, зависящих от gitignored `tools/edge-listing-metadata.txt`;
  ассерты не ослаблены, пропуск печатается явно.
- Версия 2.0.0 во всех точках вывода: `manifest.json`, `package.json`, `package-lock.json`,
  футер `docs/index.html`, метаданные листинга Edge; восемь версионных сьютов перепинованы
  1.19.3 → 2.0.0 (skip-логика CI-хотфикса не тронута).

### Fixed
- Убран ключ-комментарий `//ESM` из `manifest.json`: Chrome функционально игнорирует неизвестные
  ключи, но выводит manifest-warning «Unrecognized manifest key '//ESM'» на плитке расширения —
  для публикации в Edge Add-ons манифест должен быть чистым. Решение по ES modules уже
  зафиксировано в `ARCHITECTURE_STANDARDS.md` («ES modules в content scripts — отложено
  до бандлера»). `tests/manifest-smoke.test.js`: `//ESM` удалён из allow-листа — строгость
  проверки возвращена (верхний уровень манифеста снова содержит только Chromium-MV3 ключи).

## [1.19.3] - 2026-09-13
### Fixed
- M-14 (Perplexity, SPA домашняя→тред без F5): bootstrap больше не учит голый `/rest/thread/{slug}` —
  адрес истории строится с полным набором query-параметров (`with_parent_info`,
  `supported_block_use_cases`), как у сниффинг-URL страницы.
  Дефект: после SPA-перехода домашняя→тред bootstrap отдавал урезанный снимок (textLen 5764, 1.4%),
  тогда как собственный запрос страницы с полным набором параметров даёт textLen 11164, 2.6%.
  Причина: гейт M-12 отбрасывает чужие снимки ДО выучивания шаблона, полный адрес с домашней
  больше не приезжает, а SPA-клик переиспользует кэш — нового сниффинга нет до F5.
  Фикс: в обеих ветках отклонения гейта M-12 («нет slug страницы» и «чужой снимок») у отклонённого
  снимка выучивается только АДРЕС (`historyUrlTemplate`, id-сегмент → `{slug}`), и лишь если URL
  несёт параметры полного набора; данные отклонённого снимка по-прежнему не эмитятся, состояние
  (`snapshotReceived`/`lastHistoryUrl`) не трогается, уже выученный шаблон не перетирается.
  REST-fallback bootstrap использует ту же константу полного набора. Гейт-логика M-12,
  settings-путь M-13, латчи/backoff и прочие адаптеры не тронуты. `core/perplexity-intercept.js`;
  пин `tests/perplexity-spa-bootstrap-m14.test.js` (SPA home→thread: base/textLen === сниффинг-эталон,
  textLen полного набора ≠ textLen голого REST, чужой снимок не эмитится).

## [1.19.2] - 2026-09-13
### Fixed
- M-12 (Perplexity, пассивный сниффинг): снимок истории эмитится в бейдж/историю ТОЛЬКО когда
  его slug доказуемо совпал со slug страницы (`/search/<id>` или `/thread/<id>`).
  Дефект 13.09 17:24: гейт «нет slug — не тред» стоял только на bootstrap, поэтому на домашней
  странице perplexity.ai (URL без slug) сниффинг ловил снимки ЧУЖИХ тредов (e2ffa178, 193399cd,
  bf464421…) и каждый перерисовывал бейдж (2.7→0.8→0.4→…), а также уходил в запись истории.
  Теперь на странице без slug сниффинга-эмита нет вовсе (виджет держит «—»); пропущенный чужой
  снимок не трогает и состояние (`snapshotReceived`/`lastHistoryUrl`/шаблон) — виртуальный F5
  не уводится на чужой адрес. `core/perplexity-intercept.js`; bootstrap и виртуальный F5 не тронуты.
- M-13 (настройки автоэкспорта): попап пишет настройки ТОЛЬКО полным объектом
  `{enabled, pct, fmt}` из текущих значений формы — частичная запись исключена.
  Дефект 13.09 17:33 (тред `/search/5fe65fcb`, галка включена, порог 20, baseComplete=true,
  convId непустой): сохранение порога из попапа (~17:12) теряло флаг `enabled` в storage, и
  `maybeAutoExport()` молча выходил на `if (!s || s.enabled !== true) return;` — ни одной строки
  модуля автоэкспорта. Инициализация формы — строго из `chrome.storage` (при отсутствии/битом
  значении нормализованное значение сразу фиксируется полным объектом, форма и хранилище не
  расходятся). `options/options.js`.
- M-13 (content.js): `loadAutoExportSettings()` нормализует флаг — нет БУЛЕВА `enabled` в
  загруженном объекте → `enabled=false` И обязательная строка
  `[AI CM][auto-export] настройки: флаг enabled отсутствует — автоэкспорт выключен`
  (тихий путь закрыт, антиспам — одна строка на эпизод).

## [1.19.1] - 2026-09-13
### Fixed
- M-11 (автоэкспорт Perplexity): `utils/export-emit-pipeline.js` — `extractConvIdFromUrl()`
  распознаёт живой URL диалога `perplexity.ai/search/<id>` наравне с `/thread/<id>`.
  Прежде ветки `/search/` не было: `aiCmAutoExportConvId()` возвращал '', и `maybeAutoExport()`
  (core/content.js) молча выходил на `if (!cid) return;` при зелёных гейтах — автоэкспорт
  на Perplexity не стрелял вовсе (контрольный прогон 13.09 16:31: порог 2%, факт 2.6%,
  baseComplete=true, fired=false, ни строки модуля автоэкспорта, файла нет).
  Путь `/search` без id-сегмента (`google.com/search` → GSA) по-прежнему не матчится:
  у GSA идентификатор даёт threadId снапшота. Гейты, латчи, GSA- и gemini-пути не тронуты.
### Changed
- Подпись секции автоэкспорта: «Автоэкспорт чатов (все поддерживаемые платформы)» /
  «Chat auto-export (all supported platforms)» (ru/en и фолбэк разметки настроек).

## [1.19.0] - 2026-09-13
### Added
- Полная локализация ru/en: страница настроек (включая футер, подсказки, статусы ключа, метку кэша),
  попап, печать, футер руководства, карточка расширения, политика конфиденциальности и docs.
- Дедупликация Deep Research в Gemini (intra/cross/coreText) и честный бейдж по схлопнутой базе.
- Потолок чтения архива 50 МБ: понятное сообщение вместо молчаливого отказа.
- Passive scroll при прокрутке списка архивов; метаданные листинга Edge Add-ons в tools/.
### Changed
- BYOK-ключ Google AI Studio — только в session-памяти; прежний plaintext переносится и удаляется.
- История: TTL storage 30 дней (автоочистка при старте/обновлении).
- Гигиена подсчёта токенов: таймаут 10 с, debounce 800 мс, кэш 200 FIFO, лог cache-hit.
- Футер настроек берёт версию из `chrome.runtime.getManifest()`; руководство входит в пакет.
### Fixed
- Бейдж и полнота больше не считают задвоенные ходы Deep Research (ложное «complete» на дубль-базе).
- a11y/WCAG: доступные имена и группы, live-region, focus-visible, контраст пар ≥ 4.5:1.
### Verified
- Пины версии: `manifest.version` === верхняя запись CHANGELOG; jsdom — футер настроек рендерит
  версию из манифеста; обновлены версии руководства и метаданных листинга.

## [1.18.0] - 2026-09-12
### Added
- GSA (Google Search AI): автоэкспорт по порогу (convId=threadId, latch site+convId, форматы txt/md/json).
- GSA: модель снапшота в имени файла автоэкспорта (например, `ai-context-monitor-google_search-Gemini-Search-AI-<дата>.txt`).
- Privacy Policy: страница `privacy/privacy.html` (9 разделов, ред. 2), ссылка в футере настроек, `homepage_url` в манифесте.

## [1.17.0] - 2026-09-12
### Fixed
- GSA: диагностика пагинации folwr + классификатор страницы продолжения (`classifyFolwrContinuation`: kind=cursor-repeat|no-new-turns при ok=200 → complete=true). Устранён цикл перезагрузок при `data-mstk` (сессионный токен, не курсор пагинации).

## [1.16.0] - 2026-09-12
### Added
- Импорт архивов истории (Gemini Takeout, ChatGPT Export, Perplexity, Claude) как первый ярус.
- Механизм self-heal пола (auto-lower при доказанном чистом конце истории).
- Гейт archive-pending-live (блокировка экспорта, пока база = только архив).
- Правильный порядок: архив = голова (старшая история), live = хвост.
- Объединённый экспорт (архив + live) без префикса `[LOW CONFIDENCE]` при полной базе.
### Fixed
- Циклические перезагрузки страницы при завышенном поле (floor > msgs).
- Преждевременный автоэкспорт на архивных сообщениях (4 вместо 110).
- Потеря live-истории при экспорте (брался только архив).

## [1.15.3] - 2026-09-09
### Fixed
- Gemini (H12 A5b): scroll-top-proof удалён — циркулярный оракул полноты; complete только из
  серверно-авторитетных точек (utils/gemini-intercept-logic.js, core/gemini-intercept.js).
- Gemini (H13 inner-cursor): курсор глубоких окон ищется в inner (turns[1]); потолок
  classifyOpaque 600→2000, зоны wide — inner затем rest, приоритет длиннейшему (utils/
  gemini-intercept-logic.js, core/gemini-intercept.js).
- Gemini (H14/H15 hex-marker): короткие hex-маркеры ([0-9a-fA-F] <40) НЕ opaque — ложный
  cursorFound устранён (utils/gemini-intercept-logic.js).
- Gemini (H16/H17 mime-garbage): MIME-префиксы и b64-мусор 8..15 НЕ opaque, нижняя граница
  wide 8→16 (utils/gemini-intercept-logic.js).
- Popup (H19): оверрайды selectedModel/customLimit попапа теперь читаются и применяются к
  лимиту и токенизации (core/content.js, options/options.js).
- Options (H20): поле «Лимит контекста» пишется по дебаунсу ~500мс, а не на каждый keystroke
  (options/options.js).
- Autexport (H21): инвариант порядка логов — «fired» ДО (цитата первой строки санитизирована — см. локальный леджер)
  (core/content.js).
- Theme (H22): виджет/оверлей следуют in-app тёмной теме Gemini (core/content.js,
  core/gemini-intercept.js).
- Claude (H23): ретейн последнего emit-детейла + ре-эмит по handshake — потеря снимка из-за
  гонки (цитата первой строки санитизирована — см. локальный леджер) устранена (core/claude-intercept.js, core/content.js).
- Theme (H24): адаптация палитры на in-app тёмные темы ВСЕХ сервисов (проб [body,
  documentElement]; правило паритета H22 сохранено) (core/content.js).
- Theme (H25): живой перекрас виджета при смене темы без reload — страховочный опрос
  isDarkMode()≠применённая палитра (core/content.js).
### Verified
- Полный jest: 47 suites / 722 tests green. Детали, live-цитаты и осознанные остатки —
  RELEASE_CHECKLIST, секция (цитата первой строки санитизирована — см. локальный леджер).

## [1.15.2] - 2026-09-05
### Fixed
- Gemini (H10 PROBE-TERMINAL GATE): контрольный probe полноты (v73) объявлял complete строго по
  ответу — `newOlder=0` + широкий курсор не найден — но в классе e292 (floor=108, база усеклась
  до 80) probe попадал на ОКНО-ДУБЛЬ хвоста: сервер отдаёт уже имеющееся в базе окно 1..80,
  контент глубины 81..108 живёт вне hNvQHb-канала, а курсор продолжения лежит В turns (не в rest),
  поэтому `extractCursorWide` (сканирует только rest) давал `cursorFound=no` → ложный
  `oracle=complete reason=probe-terminal` на усечённой базе 80 (fired при floor=108). Теперь пол
  (HWM из localStorage) авторитетнее ответа probe: чистый предикат
  `GeminiInterceptLogic.probeTerminalGate({floorCount,baseCount,pbError})` вызывается ПЕРЕД
  взводом `historyFullByQuiet`/`reachedStart` в терминальной ветке; `base < floor` →
  block (`reason=below-floor-probe-terminal`) → `probeIncomplete(reason)` → loader-restart
  (утренний путь докрутки: нативный скрытый скролл добирает глубину как src=passive →
  `oracle=complete reason=loader-stable-stop msgs=108 floor=108` → fired по полной базе).
- Gemini (H10 PB-ERROR): pb-ответ-ошибка (error-страница Bard, `lastHnvPageError=true`, битый
  парс-путь) тоже блокирует probe-terminal (`reason=pb-error-page`) — complete по не-данным
  запрещён. e292 это НЕ лечит (там данные-дубль), гейт закрывает сломанный парс отдельно.
### Added
- Чистая функция `GeminiInterceptLogic.probeTerminalGate` + интеграция в core (терминальная ветка
  probe-terminal, ~3189) с логом `[AI CM][completeness] probe-terminal blocked reason=…` и
  inline-дублём правила на случай недоступного логика-скрипта.
- Тесты: 8 unit-тестов H10 (gemini-intercept-logic.test.js) + 4 пина-теста core (гейт до взвода
  complete, литералы reason, pbError=lastHnvPageError, block → probeIncomplete).
### Verified
- Полный jest: 38 suites / 542 tests green (530 базовых без регрессий + 12 новых H10; байтово-зелёные
  gemini-fallback-probe / gemini-untrusted-top / gemini-err1177-bypass).
- Живой прогон (Chrome 152, unpacked из MAIN, порт 9222, ext=1.15.2): conv-A холодный F5 без
  тейпа — `probe-terminal blocked reason=below-floor-probe-terminal msgs=80 floor=108 pbError=0` →
  `oracle=incomplete reason=below-floor-probe-terminal` → `loader-restart reason=incomplete-oracle`
  → fired по фактической базе (пол самоизлечен clean-end-путём после ужатия чата на сервере);
  с тейпом — fired msgs=108, файл e292 начинается (цитата первой строки санитизирована — см. локальный леджер); conv-B первый визит (floor=0) — probe-terminal НЕ блокирован, fired msgs=80,
  файл начинается (цитата первой строки санитизирована — см. локальный леджер); повторный вход
  (floor=80=base) — гейт пропускает, fired msgs=80 без регресса. Детали и цитаты — RELEASE_CHECKLIST,
  секция H10.

## [1.15.1] - 2026-09-05
### Fixed
- Gemini (H9b RETAIN): wide-курсор контрольного probe читался из единственного волатильного
  слота `lastPaginateOuter` (перезаписывается каждым успешным парсом hNvQHb), и ОБОРВАННЫЙ
  финальный шаг тихой пагинации (битая/терминальная страница без opaque-строк) затирал его
  ровно тогда, когда нужен probe → `probeIncomplete('no-wide-cursor')` (oracle (b)) /
  fallback-top `probe-unavailable` → полнота первого визита зависала в консервативной
  неполноте. Теперь last-good (широкий курсор + метаданные запроса) фиксируется на ЗДОРОВОМ
  шаге пагинации (added>0 ИЛИ живой курсор, шаг не сломан, src='pag'; монотонное правило
  `updateProbeMetaRetain` по образцу saveFloor: сломанный шаг НЕ перезаписывает) и подаётся
  ВХОДОМ запроса probe в обеих точках (oracle (b): `extractCursorWide(lastPaginateOuter) ||
  lastGoodWideCur`; fallback-top fbWideCur/fbMeta аналогично, same-convId гард). Источником
  complete retained НЕ является: complete по-прежнему только серверный probe-terminal
  (0 новых старших ходов + курсора нет); сбросы — resetForNewConversation, disjoint-reset,
  после probe-terminal; probe-парс состояние пагинации не мутирует.
- Убран риск повторного «застревания»: retained не перетекает между чатами (convId-обвязка)
  и между циклами полноты (сброс после терминального ответа).
### Added
- Чистая функция `GeminiInterceptLogic.updateProbeMetaRetain(prev, incoming, stepOk)` +
  интеграция в core (поля `lastGoodWideCur`/`lastGoodProbeMeta` рядом с serverFirstHash).
- Тесты: 6 unit-тестов H9b (gemini-intercept-logic.test.js) + 2 пина-теста core
  (gemini-fallback-probe.test.js: retained держится/сбрасывается, подача в обе точки,
  безprobe-путь не возвращён).
### Verified
- Полный jest: 38 suites / 530 tests green (522 базовых без регрессий + 8 новых H9b).
- Живой прогон (Chrome, unpacked из MAIN, порт 9222): чат conv-B — первый визит SPA
  (floor/tape очищены): тихая пагинация 3 окна (20+20+20), финальный шаг здоровый, но
  lastPaginateOuter без opaque-строк → БЕЗ H9b здесь был no-wide-cursor (прогон-контроль),
  С H9b: `retained-wide-cur fed reason=oracle-b` → `oracle=complete reason=probe-terminal
  firstHash=0d61ca newOlder=0 cursorFound=no` → fired msgs=80 с верной головой, ложного
  fired из слабой точки нет; холодный рестарт: `[AI CM][COLD_START] … ext=1.15.1` +
  aiCmLastSwStart=COLD_START@1788615465872 (до рестарта @1788615283000); знакомый вход с
  полом — tape-restore action=used → fired msgs=80=floor; без тейпа (удалён только tape) —
  досбор vf5+pag при floorApplied=true на каждом шаге → fired msgs=80 без просадки.
  Детали и цитаты — RELEASE_CHECKLIST, секция H9b.

## [1.15.0] - 2026-09-05
### Fixed
- Gemini (1177-BYPASS): сервер отвечает ошибкой Bard (code 1177 «повторите позже») на запросы
  глубоких/старых окон hNvQHb при серийном докачивании истории. Ретраи того же окна (до 3,
  backoff 2/4/6с, `paginateErrorRetryDecision`) исчерпаны → цепочка НЕ объявляется «концом»:
  `paginateErrorEscalation` поднимает эскалацию на нативный скрытый скролл лоадера (сайт сам
  запрашивает старшие окна своими токенами в своём темпе, src=passive сливается в базу),
  один раз на чат (`nativeEscalationUsedMap`); между окнами после серии 1177 — пауза
  (`paginatePaceDelayMs`, анти-троттлинг), в штатном режиме паузы нет.
- Gemini (OLDER-UNSTARTED / CLEAN-END-UNSCROLLABLE): (цитата первой строки санитизирована — см. локальный леджер)
  чаты (msgs < порога скрытия, scrollH > 8000; чат conv-D: 22 хода, h≈26k) с чисто
  завершённой пагинацией и базой ≥ пола зависали в not-hidden-wait-cap (~60с пустых итераций)
  и не подтверждали полноту → экспорт уходил с [LOW CONFIDENCE]_. Теперь hide применяется при
  старшей истории и недостигнутом начале независимо от msgs (reason=older-unstarted); при
  недоступном скрытом скролле и чистом конце сети лоадер останавливается сразу
  (reason=clean-end-unscrollable → clean-end-stable).
- Убран опасный fbb-фолбэк курсора в тихой пагинации (fbb-строки — префиксы ID ходов, а не
  континуационный курсор): подстановка такого токена стабильно возвращала 1177 и обрывала
  цикл. Продолжение — только по настоящему opaque-курсору (extractCursor).
### Added
- Чистые функции `GeminiInterceptLogic.isBardErrorPage` / `paginateErrorRetryDecision` /
  `paginateErrorEscalation` / `paginatePaceDelayMs` + интеграция в тихий цикл и лоадер;
  инварианты полноты: (3а) `quietEndedClean=true` только при НЕоборванном финальном шаге
  (`lastPagStepBroken=false`), (3в) `clean-end-unscrollable` не стреляет при floor=0 (класс
  первого визита). H9-гейты (untrusted-top, last-step-broken) остаются авторитетными.
- COLD-START маркер Service Worker (aiCmSwBootTs / aiCmLastSwStart + лог [AI CM][COLD_START]).
- Тесты: tests/adapters/gemini-err1177-bypass.test.js (17), gemini-error-page-retry.test.js (9),
  +3 additive-кейса (д/е/ж) в gemini-collapse-guard.test.js.
### Removed
- Dead-code обработчик `UPDATE_CONTEXT_INFO` в background.js (SW эти данные не использует).
### Verified
- Полный jest: 38 suites / 522 tests green (493 базовых без регрессий + 29 новых).
- Живой прогон (Chrome 152, unpacked из MAIN, порт 9222): conv-A F5 — oracle=complete
  loader-stable-stop msgs=108 floor=108, fired lowConf=false count=108; SPA первый визит
  conv-B (floor/tape очищены) — ложного fired до физического верха нет (COPY-код давал
  fired msgs=80 done=collapse floor=0), после done reason=top — fired count=90 lowConf=false.

## [1.14.1] - 2026-09-03
### Fixed
- Gemini: неполный автоэкспорт старых чатов — устранены две причины (баг чата conv-A, 2026-09-02):
  - FB-PROBE: fallback-top объявлял полноту по круговой проверке `base >= floor` (floor мог быть сохранён из такой же ложной полноты при прерванной загрузке). Теперь полнота только после серверного подтверждения v73-probe (0 новых старших ходов, курсор исчерпан); без метаданных сети/курсора полнота не объявляется — экспорт по усечённой базе не стреляет.
  - SHRINK-GUARD: обрезанные сетевые копии ходов ((цитата первой строки санитизирована — см. локальный леджер)) больше не затирают полные restored-тексты ленты — сжатие базы (textLen 147811→124495 при том же числе ходов) устранено; дозаполняются только r1/turnId.
### Added
- Чистые хелперы `GeminiInterceptLogic.fallbackProbeReady` / `decideRestoredMerge` + 14 unit-тестов (gemini-fallback-probe, gemini-shrink-guard).
- O3: кросс-табовый латч already-fired в `chrome.storage.session` — двойной экспорт одного чата из двух окон (…22-12.txt + …22-12(1).txt, 2026-09-02) больше невозможен: `firedSessionKey/isFiredInSession/sessionFiredPatch` в export-emit-pipeline.js, кэш + `storage.onChanged`-синхронизация в content.js, `setAccessLevel('TRUSTED_AND_UNTRUSTED_CONTEXTS')` в background.js; +6 unit-тестов. Латч живёт в рамках сессии браузера (по дизайну storage.session очищается при перезагрузке расширения — это соответствует сценарию гонки вкладок).
### Verified
- Живая проверка: три последовательных экспорта чата conv-A байт-идентичны (MD5 794f7995…), 100% покрытие ручной копии; полный jest 23 сюиты / 365 тестов зелёные; запись session-латча подтверждена в живом браузере.

## [1.14.0] - 2026-08-31
### Added
- Gemini: нециркулярный оракул полноты: probe-terminal, no-older-history (короткие чаты), loader-stable-stop (только при done reason=top и base >= floor).
- Gemini: high-water-mark (tape) держится после F5; бейдж сразу на полу.
### Fixed
- Gemini: зависание «белого экрана» — overlay вместо скрытия контейнера; fallback-скрытый скролл только как страховка тихой пагинации.
- Gemini: тайминг-дыра автоэкспорта при запоздалом base-complete (re-check на переходе 0→1).
- Gemini: ложный [LOW CONFIDENCE]_ и усечённые экспорты — гейты loader-max-not-top / below-floor.
### Changed
- Автоэкспорт явно обозначен как фича Gemini в popup.

## v1.13.1 — 2026-08-28
- Gemini: scroll-confirmed base completeness — лоадер подтверждает полноту базы по скролл-доказательству (hide-applied + stable/no-growth + pendingCursor=0), устраняет «ложную неполноту» когда сервер не отдаёт reachedStart (v59).
- Gemini: stale-conv isolation — тегирование запросов convId+epoch и дроп ответов от старых разговоров после SPA-перехода; ручные и авто-экспорты всегда по текущему convId (v59).
- Gemini: отмена висящего deferred-таймера после успешного экспорта (v54-косметика).


## v1.13.0 — 2026-08-27
- Gemini: realtime DOM catch-up — процент виджета обновляется сразу после завершения стриминга ответа (дебаунс DOM-мутаций, локальный пересчёт токенов, эмит без сетевого запроса); устраняет «лаг в одну реплику» (v57).
- Stream-ingest (I4z33b/Bsxleb): запасной источник ходов из финального кадра стримингового ответа с alias-маппингом rc_* → r_* при поступлении снапшота; не заменяет основной пайплайн, а дополняет его (v58).

## v1.12.0 — 2026-08-27
- Gemini: детектор обрезки истории — suspect→confirmed только при historyComplete; спасательный экспорт до потери данных: reason=pre-trim, суффикс файла -pretrim, независимый латч preTrimExportFired (v54).
- Проактивные пороги 70/85/95%: бейдж на иконке (зелёный/жёлтый/красный), каждый порог один раз за разговор, латчи в storage.session; opt-in Chrome-уведомления с кнопкой «Открыть чат»; блок «Проактивные пороги» в попапе (v55).
- SPA-фиксы: при смене разговора отменяется отложенный экспорт старого разговора (guard reason=stale-conv) и сбрасывается бейдж вкладки (v56).
- CI: фикс сборки Release ZIP — фильтр трекаемых файлов до zip вместо -x после (исправляет exit 123).
- Permissions: добавлено "notifications" (для opt-in уведомлений).



## v1.11.0 — 2026-08-27
- Gemini: гейты полноты экспорта — запись aiCmHistory отложена до (baseComplete && !loaderRunning), flush по loader-stop, таймаут 60с фиксирует «как есть» (v52).
- Gemini: курсор-авторитетный лоадер — data-complete только при !pendingCursor; stall-retry до 90×1с при живом курсоре; cursorEpoch сбрасывает noGrowth/stall на каждый history-write с курсором; по капу done reason=timeout (v53).
- Автоэкспорт: гейт лоадера + SPA already-fired + атрибуция issuedAtConvId + .catch (v51).
- Харденинг: manifest (убран activeTab, google.com/* → /search*), release.yml (zip через git ls-files -z с исключениями -x), background.js (DEBUG=false, лог message.data под флаг), page-intercept.js (try/catch преамбулы fetch/XHR), model-config.js (дедуп ключей), claude-intercept.js (LRU fileTextCache, лимит 50).
- Docs: добавлен docs/QUALITY_AUDIT.md.


## v1.10.0 — 2026-08-26
- Fixed:
  - Автоэкспорт не стреляет до финиша лоадера Gemini: гейт loader-running + re-check после стопа.
  - already-fired переживает SPA-переключения в сессии — без дублей экспорта.
  - Сетевые ответы привязаны к чату в момент отправки (issuedAtConvId) — нет межчатного загрязнения после SPA.
  - Reject промиса лоадера финализирует состояние (нет зависшего «loader-running»).
  - Критерий скрытия невидимого лоадера — height+msgs; лоадер не стартует без старшей истории.
- CI: live-sample тест скипается при отсутствии образца.
- Docs: новый английский README со скриншотами; MIT LICENSE; docs/TESTS.md (карта тестов, фикстуры, смоук-матрица 6×4); docs/AUDIT.md (аудит по классам багов с v1.9.0).

## v1.9.0 — 2026-08-26
- Gemini: пересобран невидимый лоадер полной истории — скролл с первой итерации, при скрытом скроллере стоп только по стабилизации скролла (noGrowth≥3 + контрольные 2с), data-стоп для видимых, порог скрытия 8000px, пауза 800мс в скрытой фазе, возврат в низ.
- Gemini: бейдж из кэша <1с при SPA-переходах; (цитата первой строки санитизирована — см. локальный леджер) на каждый вход в чат; виджет заморожен во время скрытой догрузки и перерисовывается после.
- Gemini: тихая консоль без флага «Подробные логи».
- Автоэкспорт: срабатывает только при полной истории (baseComplete), один раз на чат, skip-логи not-complete/already-fired/below-threshold.
- Тесты: синтетическая min-фикстура парсера Gemini (tests/fixtures), 159 passed / 0 skipped; в CI добавлен шаг npm test.
- Инфраструктура: сброс cacheRefreshPlanned при смене чата; восстановлен синтаксис content.js после внешнего прерывания сессии.


## v1.8.0 — 2026-08-25
- Новое: автоэкспорт чата при достижении порога заполнения контекста (порог 50–99% в options, формат txt/md, один раз на чат с гистерезисом).
- Автоэкспорт скачивает ту же полную историю, что ручной экспорт; пустой снапшот не скачивается.
- Claude: исправлен рост процента при долгом простое — токены вложений пересчитываются с нуля на каждом парсе; полный сетевой снапшот заменяет базу вместо max-merge.
- Claude: диагностический emit-stat под флагом «Подробные логи».
- Исправлены кракозябры (двойная кодировка) в manifest.json и core/claude-intercept.js; manifest сохранён без BOM.
- Options: поле порога удобно в работе (ширина, стрелки, clamp 50–99, синхронизация с storage).
- Инфраструктура: тесты зелёные (156 passed + 1 skipped), jest не сканирует .kilo worktrees.

## v1.7.0 — 2026-08-25
- Claude: экспорт PASTED-вложений — текст из attachments[].extracted_content; фолбэки gzip-кэш completion и paste-очередь; блоки [File …] без дублей
- Claude: защита от кросс-чатной грязи — снапшоты только по convId из ответа (snapshotConvIdOf), tape-restore игнорирует чужой кэш, пропуск устаревших снимков
- Claude: идемпотентность парса (нет умножения блоков), SPA-гарды бейджа, post-send refetch
- Экспорт txt: BOM + префикс [File …] (ASCII) — читаемо в Windows
- Gemini: независимый лоадер полной истории (старт по convId, идемпотентность, ранний выход no-growth), инвалидация done при уходе, фолбэк-рефреш бейджа; лента с учётом аккаунта /u/N
- Надёжность: retry с backoff вместо вечного latch (Perplexity/Claude); DeepSeek-перехватчик перерегистрирован под новым id
- Вежливость/гигиена: cooldown и лимиты страниц в Google Search AI; флаг «Подробные логи» (консоль тихая без флага); попап per-host
- Инфраструктура: зелёные тесты (null-гарды options.js, мок DOM), jest игнорирует .kilo, фикс с fixture — skip при отсутствии файла


## v1.6.0 — 2026-08-19
- Экспорт истории в PDF через печатную форму (кнопка «Сохранить .pdf»), markdown-оформление: таблицы, код, списки
- Gemini: тишина vf5-поллера при полной истории (baseComplete + reachedStart), поллинг возобновляется мгновенно при DOM-мутациях, пассивных batchexecute-снимках и смене чата
- Печать: автозакрытие вкладки после сохранения PDF (afterprint + фолбэк-таймаут 2с)

## v1.5.2 — 2026-08-19
- ChatGPT: начало диалога из истинного корня, включая голосовые сообщения (audio_transcription); entity-токены заменяются видимым текстом, cite/PUA вырезаются; сброс базы/индикатора при смене чата, без спама 404, токены по видимой ветке
- Google Search AI: полные тексты ответов (фикс отсечения по чипу веб-поиска), списки в markdown; активная загрузка истории, модель из сети без ложного 2.5-flash, честная полнота по курсору, защита базы от сжатия, сериализация запросов по threadId/authuser
- Gemini: ожидание готовности DOM перед автоскроллом и retry; защита англоязычных ответов (эвристики только в fallback)

## v1.5.1 — 2026-08-18
- Gemini: хронологический порядок истории по r1-цепочке, начало диалога из сети, версионирование restored-ленты (g3)
- Gemini: вырезание «мышления» и дублей, канонический markdown-ответ без plain-копии
- Попап: кнопка «Экспорт диагностики»
- Экспорт: ограждения блоков кода сохраняются
- README: описание ручного лимита без упоминания GPT

## v1.5.0 — 2026-08-15
- Самодиагностика интеграций: если в DOM есть диалог с сообщениями, но сетевой снимок не пришёл за 12 секунд — попап показывает (цитата первой строки санитизирована — см. локальный леджер), виджет показывает «—» вместо 0.0%; на пустых чатах не срабатывает
- Google Search AI: таблицы и подзаголовки ответов учитываются в расчёте и экспорте (markdown-таблицы); исправлен разбор живого HTML — контент ответа собирается глобально, а не только внутри turn-контейнеров
- Google Search AI: корректный процент при SPA-переключении тредов — кэш полных снимков по threadId и сброс базы при смене треда (возврат на тред без F5 показывает его процент)
- Попап: версия читается из манифеста, а не хардкодом

## v1.4.0 — 2026-08-15
- Экспорт истории из попапа: кнопки «Сохранить .md» и «Сохранить .json» с метаданными (платформа, модель, дата экспорта, токены X / Y (Z%)) — сохраняет диалог до того, как модель начнёт терять контекст
- Перехватчики всех платформ передают роли сообщений в событии (поле messages); при отсутствии поля content.js использует фолбэк-чередование user/assistant

## v1.3.0 — 2026-08-15
- Google Search AI: полная история треда при открытии — разбор большого HTML-потока /async/folwr (ходы по data-scope-id="turn", вопросы из h2.iMqumd, ответы из чанков n6owBd с фолбэками aimfl/TgQPHd); процент виден сразу без F5
- Google Search AI: handshake адаптера и перехватчика — ранние снимки больше не теряются при F5; слияние стрим-обновлений с полной базой — baseCount не уменьшается после обмена репликами
- Автотесты парсера folwr-open на санитизированной фикстуре — всего 27 тестов

## v1.2.2 — 2026-08-14
- ChatGPT: процент появляется сразу при открытии чата, в том числе кликом по сайдбару без F5 (historyComplete в событии + восстановление DOM-инициализации при SPA-переходе)
- ChatGPT: realtime учитывает ответ ассистента — cache-buster активного снимка и серия ретраев до 16 секунд (для аккаунтов, где сервер отдаёт историю с задержкой)
- ChatGPT: активный запрос истории при открытии стал отложенным фолбэком для аккаунтов, где сайт не грузит историю сам; красные 404 в консоли устранены (bootFetch удалён)
- Нейтральный стартовый баннер в консоли вместо слогана про DeepSeek

## v1.2.1 — 2026-08-13
- Исправлен регресс Perplexity после рефакторинга парсера: emitSnapshot больше не обрывается молча (пустые catch заменены логами ошибок), контракт window.parsePerplexityThread и emitSnapshot приведён к единому формату { model, messages, text, count }
- Лендинг и README: Claude и Perplexity добавлены в список поддерживаемых платформ, скриншоты docs/screenshots/claude.png и docs/screenshots/perplexity.png

## v1.2.0 — 2026-08-12
- Добавлена поддержка Perplexity (perplexity.ai и www.perplexity.ai): перехват истории /rest/thread/{slug}, стрим perplexity_ask с виртуальным F5, bootstrap по выученному шаблону URL, SPA-детектор переключения тредов
- Trim-устойчивый парсер Perplexity (сервер отдаёт JSON с пробелами в ключах) вынесен в utils/perplexity-parser.js — единый источник для боевого кода и тестов
- Модели Perplexity в конфиге: turbo (Perplexity Sonar), sonar, sonar-pro, sonar-reasoning, sonar-deep-research
- Автотесты парсера Perplexity с фикстурой пробельных ключей — всего 24 теста
- README: новый раздел «Порог» и пункт в «Как это работает» — документация пользовательского порога заполнения

## v1.1.0 — 2026-08-12
- Добавлена поддержка Claude.ai: перехват GET истории чата, SSE-стрима completion, активный bootstrap-снимок при загрузке страницы, виртуальный F5 после ответа
- Попап показывает живые данные активной вкладки: сайт, модель, токены, лимит, заполнение (live-обновление без перезакрытия)
- Автотесты парсеров всех пяти платформ (Claude, ChatGPT, Gemini, DeepSeek, Search AI) — 20 тестов
- GitHub Actions: автоматическая сборка ZIP при публикации релиза
- ChatGPT: убрана красная ошибка 404 от bootFetch при открытии чата (пропуск, если пассивный снимок уже получен или нет auth-заголовков)
- model-config: добавлен claude-sonnet-5 (Claude Sonnet 5), окно 200 000

## [1.0.0] - 2026-08-11

### Первый публичный релиз

- Поддержка 4 платформ: Google Gemini, ChatGPT, DeepSeek, Google AI Search
- Индикатор заполнения контекстного окна в углу экрана
- Автоматическое подтягивание полной истории без прокрутки
- Realtime-обновление при обмене репликами
- Определение модели из сетевого ответа
- Опциональный точный подсчёт через Gemini API (с ключом пользователя)
- Учёт прикреплённых изображений (оценочно)
