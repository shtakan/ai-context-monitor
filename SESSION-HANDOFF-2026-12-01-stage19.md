# SESSION HANDOFF — 2026-12-01 — Stage 19 (Qwen history parser)

**Читать первым:** `STATE.md` (актуальные SHA, гейты, evidence).
**Репозиторий:** `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean`.
**Ветка:** `feature/2.2`; HEAD — docs-коммит поверх **`e79ad51`**
(Stage 18b, последний код), ahead 6; `origin/feature/2.2` = `28fbd8f`.
**Push:** шаг владельца, без запроса не делать.

## 1. Что уже закрыто

| Stage | Commit | Файлы |
|---|---|---|
| 15 | `7861007` | `core/aistudio-intercept.ts` |
| 16 | `42dbf54` | `core/gemini-payload.ts`, `core/qwen-pagination.ts` |
| 17 | `7093883` | `core/gemini-parse.ts`, `core/gemini-rpc.ts` |
| 18a | `672509c` | build-инфраструктура `.ts` MAIN-бандлов + `core/perplexity-intercept.ts` |
| 18b | `e79ad51` | `core/page-intercept.ts` |

Гейты на HEAD: **317 suites / 4832 passed / 7 skipped**, `tsc` 0,
eslint 0, architecture-lint 0 (222 файла), `build`/`build:prod` exit 0.
Live evidence — `acceptance/BIG-2026-11/2.4/live/ts-stage15…18b-2026-12-01/`.

MAIN-миграция в целом закрыта. Остались classic только `with(D)`-модули
(Gemini/DeepSeek-цепочки, pagination, loader-scroll, state/overlay/oracle
и т.п.) — внутри `with` типы не дают эффекта, это осознанно.

## 2. Задача Stage 19

Вынести из `core/qwen-intercept.js` (2916 строк, ESM-бандл MAIN,
`MAIN_INTERCEPTS`) исторический payload-парсер в новый
`utils/qwen-history-parser.ts`, не меняя регистрацию и порядок загрузки.

Целевой кластер (ориентир по AST, сверить на старте):

- `parseQwenHistory` (~159 строк);
- `qwenParseFullChain` (~105);
- `qwenPayloadShapeOf` (~43);
- helper-семейство: `walkHistoryMessages`, `findHistoryChatId`,
  `historyChatIdOf`, `historyAnswerOf`, `historyThinkingOf`,
  `historyUsageOf`, `historyMessageId`, `historyFilesOf`,
  `contentListOf`, `isHistoryMessageNode`, `thinkingTextOf`,
  `collectToolPayloadText`, `extrasContainWebTool`,
  `toolExtrasTextOf`, `dialogToolTextOf`, `cleanQwenFileText`,
  `isNonDialogPhase`, `qwenReasoningOf`, `qwenContentText`,
  `qwenThinkingItem`, `reindexByChain`, `mergeRestoredLiveTail` —
  точный список получить картой зависимостей, не по памяти.

Итого ~54 «чистых» функции / ~723 строки, но часть замыкается на
`diagTag`/`diagLine`, `fullParsed`, `PHASE_THINKING` и состояние
`recordTurn/emitSnapshot`. Сначала — карта зависимостей и шов (deps или
callback), потом перенос.

## 3. Ограничения и риски

- `core/qwen-intercept.js` остаётся `.js` в этом stage: он уже
  `MAIN_INTERCEPTS`-бандл и импортирует `utils/stream-frames.ts` /
  `utils/intercept-common.ts`. Новый модуль просто добавляется в импорт;
  `background.ts`, `js[]`, id, порядок — не меняются.
- `utils/qwen-history-parser.ts` — обычный ESM-модуль, без `window`,
  DOM и сети; diag-хук передаётся снаружи (callback), чтобы не тащить
  MAIN-гейт в парсер.
- Тела функций переносить бережно: source-пины режут `parseQwenHistory`
  и helper’ы по имени/тексту; после переноса они должны читать новый
  модуль (или конкатенацию `qwen-intercept + parser`), иначе 19 тестов
  упадут.
- Catch-whitelist: 20 записей Qwen; удаление кода из qwen-intercept
  сдвинет строки — перепривязать через `git diff -U0`/`_repin` и
  `catch-hygiene`.
- `tsconfig.json` + `tests/helpers/core-src.js` STRIPPED для нового
  модуля; `jest` уже умеет `.ts`.
- Не менять формат MAIN-бандлов и не добавлять `import` в classic
  `with(D)`-модули.

## 4. План Stage 19

1. Карта: все функции/константы, их зависимости, потребители в
   `qwen-intercept.js`, тесты и source-пины.
2. Создать `utils/qwen-history-parser.ts`: типы payload/сообщений,
   `parseQwenHistory(payload, deps)` + helper’ы; экспорт named.
3. Переключить `qwen-intercept.js` на импорт; удалить перенесённые
   тела; сохранить `recordTurn/emitSnapshot` и diag-вызовы в ядре.
4. Обновить тесты/пины/catch-whitelist; `tsconfig`/STRIPPED.
5. Гейты: `tsc`, eslint, arch, полный Jest, build/build:prod.
6. Live Qwen: чат 346 сообщений (`56131c00…` из Stage 16), F5,
   история/бейдж/модель; SSE нового ответа для `serverTokens`;
   пагинация — если чат отдаст `has_more_older`.
7. Коммит: `refactor(2.4): extract qwen history parser to TypeScript (Stage 19)`.

## 5. Полезные факты из Stage 16–18

- Qwen-чат `56131c00-7acb-4314-9223-47ba1b9b4ed0`: 346 сообщений,
  360 nodes, `hasUsage=0`, `serverTokens=0` до SSE; badge 21.1 %
  (211 219) — эвристика; history endpoint на таком чате ~36 с.
- `qwen-pagination` в этом чате не стартовала: history пришёл одним
  payload; live cursor-путь не проверен.
- Qwen model в live — `Qwen3.7-Plus`, но badge в другом чате показывал
  `qwen3.8-flash`; модель определяется из сети/SSE, не хардкод.
- Firefox live: профиль `hJ2udkW2.Профиль 1`, temporary add-on; bsk
  управляет Chrome, Firefox — ручной console export.
- Для Qwen source-пинов уже есть `tests/helpers/qwen-*` и
  `qwen-provider-wiring`; сверить, что они читают после переноса.

## 6. После Stage 19

- `qwen-files.ts` / `gemini-files.ts` — in-place TS: **выполнено в Stage 20**
  (`5e59f2c`), см. `SESSION-HANDOFF-2026-12-01-stage20.md`.
- `with(D)`-цепочки не трогать.
- `STATE.md`/handoff обновлены; следующее — решение по релизу 2.4.x.

## 7. Результат Stage 19 (2026-12-01)

**Commit:** `4536929 refactor(2.4): extract qwen history parser to TypeScript (Stage 19)`.

### Что фактически вынесено

Карта зависимостей (Babel AST, 130 деклараций IIFE) дала **24 функции + 3
константы / 568 строк** вместо ориентира «~54 / ~723»:

- навигация payload: `contentListOf`, `isHistoryMessageNode`,
  `walkHistoryMessages`, `historyMessageId`, `historyChatIdOf`,
  `findHistoryChatId`, `historyFilesOf`;
- reasoning: `thinkingTextOf`, `historyThinkingOf`, `qwenThinkingItem`,
  `qwenContentText`, `qwenReasoningOf`;
- tool/web (BUG-27/MCP): `TOOL_EXTRA_KEYS`, `TOOL_EXTRA_SKIP`,
  `collectToolPayloadText`, `toolExtrasTextOf`, `isNonDialogPhase`,
  `isWebToolName`, `extrasContainWebTool`, `dialogToolTextOf`,
  `cleanQwenFileText`;
- ответ/usage: `historyAnswerOf`, `historyUsageOf`;
- форма/цепочка/вход: `qwenPayloadShapeOf`, `parseQwenHistory`,
  `qwenParseFullChain`, `PHASE_THINKING`.

`reindexByChain` (мутирует `turns`/`pq.orderFloor`) и `mergeRestoredLiveTail`
(live-tail журнал + `currentChatId`/`userTurns`) **оставлены в ядре** — это
состояние, а не разбор payload. `diagTag` передаётся как `deps.diag`;
`PHASE_THINKING` импортируется из парсера (один литерал на SSE/history).

### Файлы

- `utils/qwen-history-parser.ts` — новый ESM-модуль (728 строк).
- `core/qwen-intercept.js` — 2916 → 2296 строк; импорт + `deps.diag`;
  удалены два региона (665–944 / 946–1155 и 2606–2745).
- `tests/helpers/qwen-source.js` — stripped-исходник парсера для пинов.
- `tests/qwen-pagination.test.js`, `tests/qwen-o39-history-reasoning.test.js`,
  `tests/adapters/qwen-mcp-sync.test.js`, `tests/adapters/qwen-files-module.test.js`
  — читают конкатенацию ядра и парсера; в песочницу добавлен `normalizeUsage`.
- `tests/fixtures/catch-whitelist.json` — 20 записей Qwen перепривязаны
  (`tools/_s19-repin-whitelist.js`, delta last −482); totalEntries 422.
- `tests/fixtures/behavior-gate-whitelist.json` — новый helper (count 1);
  у `qwen-files-module` count 25 → 22 (3 пина ушли в helper-property).

### Гейты

| Гейт | Результат |
|---|---|
| `tsc --noEmit` | 0 |
| `eslint . --max-warnings 0` | 0 |
| `lint:arch` | 0 (224 файла) |
| Jest | 317/317 suites, 4832 passed, 7 skipped |
| `build` / `build:prod` | exit 0, dist 53 `.js` |
| runtime identity | 22/24 тел байтово равны; 2 — только `deps`/`diag` |

### Live

Chrome 158, bsk Agent Window, extension 2.4.1 из `dist/`; чат `56131c00`:

- холодная загрузка: 348 сообщений / 362 узла / 174 хода / 49 reasonings,
  `qwen-payload-shape` и `qwen-mcp-diag` на месте, бейдж 21.1 %/211 476;
- F5: 350 / 364, `baseComplete=1`, снимок 348/174, модель Qwen3.7-Plus,
  `qwen-export-snapshot native=1 nativeFresh=used lastSource=history`;
- SSE: Chrome **N/A** — провайдер вернул «issue connecting to Qwen3.7-Plus»
  до запроса; Firefox **PASS** — `serverTokens=30342`, `output=266`,
  `total=30608`, tooltip 3.0 %;
- пагинация: **N/A** — history одним payload, старого курсора нет;
- Firefox: **PASS** (лог владельца) — 350/364, бейдж 21.2 %/212 010,
  `baseComplete=1`, live-tail restore; один site-side `TypeError`
  (`configFYEx`) и уведомление о замедлении (см. STATE §6).

Evidence: `acceptance/BIG-2026-11/2.4/live/ts-stage19-2026-12-01/`
(`README.md`, `chrome-console-load.json`, `chrome-console-f5.json`,
`chrome-console-f5-complete.json`, `chrome-console-sse-attempt.json`,
`chrome-live.json`, `chrome-qwen-stage19.png`,
`console-export-2026-12-1_18-47-20.log` — Firefox).
