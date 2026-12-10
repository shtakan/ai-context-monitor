# Adapters coverage — direct-import слой (A1–A5)

**Дата:** 2026-12-10. **Ветка:** `main`, база `10eb1fc` (post-rewrite;
до перезаписи — `2347311` после `cbec0d4`, см.
`docs/HISTORY-REWRITE-2026-12-10.md`).
**Задача A:** дать V8-coverage реальный сигнал по `adapters/*.ts`, не меняя runtime
и classic-загрузку через `<script>`. Ниже — подзадачи A1–A5: инвентаризация,
контракт экспорта, bootstrap, пилот Claude и остальные адаптеры.

## A1. Инвентаризация адаптеров

| Файл | Класс (родитель) | CJS-хвост до | Top-level side effects | Внешние глобалы | Зависимости / браузерные API |
| --- | --- | --- | --- | --- | --- |
| `base-adapter.ts` (187) | `BaseAdapter` | **есть** | нет | `aiCmDiagWarn` | `document` |
| `chatgpt-adapter.ts` (500) | `ChatGPTAdapter` (`BaseAdapter`) | нет | `const CHATGPT_ANSWER_PREFIX_RE` | `debugLog`, `aiCmDiagOn`, `aiCmDiagLine`, `swallowSoft` | `document`, `window` (методы) |
| `gemini-adapter.ts` (146) | `GeminiAdapter` (`BaseAdapter`) | нет | нет | `debugLog` | `document`, `localStorage` |
| `aistudio-adapter.ts` (351) | `AistudioAdapter` (`GeminiAdapter`) | **есть** | нет | `debugLog` | `document`, `window.location`, `sessionStorage` |
| `deepseek-adapter.ts` (412) | `DeepSeekAdapter` (`BaseAdapter`) | нет | нет | `debugLog`, `aiCmDiagOn`, `aiCmDiagLine`, `aiCmDebug`, `aiCmIncludeHiddenInExport`, `swallow`, `swallowSoft` | `document`, `localStorage`, `sessionStorage` |
| `google-search-adapter.ts` (316) | `GoogleSearchAdapter` (`BaseAdapter`) | нет | `gsaFolwrUtils()`, `gsaAnswerText()`, `gsaAnswerNodes()`; `require('../utils/google-search-folwr-parser.ts')` | `aiCmDebug`, `aiCmDiagOn`, `aiCmDiagLine`, `swallowSoft` | `document`, `window` (listener + `CustomEvent`), `console` |
| `claude-adapter.ts` (120) | `ClaudeAdapter` (`BaseAdapter`) | нет | нет | `debugLog`, `getCurrentConvId` (typeof-гард) | `window.location`, `window.addEventListener` в конструкторе |
| `perplexity-adapter.ts` (123) | `PerplexityAdapter` (`BaseAdapter`) | нет | нет | `debugLog`, `getCurrentConvId` (typeof-гард) | `window.location`, `window.addEventListener` в конструкторе |
| `qwen-adapter.ts` (882) | `QwenAdapter` (`BaseAdapter`) | **есть** | `QWEN_BLOCK_TAGS`, `QWEN_CUT_MARKER`, `aiCmPerf*` (state + функции) | `debugLog`, `aiCmDropContainerMessages`, `aiCmContainerRules`, `aiCmQwenSpaReshoot`, `aiCmAdapterBaseCount`, `swallow`, `swallowSoft` | `document`, `sessionStorage`, `performance`, `window.AiCmExportBuilders` (typeof-гард) |

Проверка top-level `window`/`document`/`localStorage`/`sessionStorage` по нулевому
уровню вложенности: **обращений нет** ни в одном адаптере. Всё, что трогает
`window`, — конструкторы (`addEventListener('ai-cm-full-history')`, GSA-dispatch
`ai-cm-google-search-ready`) и методы; конструкторы уже под
`if (typeof window !== 'undefined')`, поэтому A2-требование про guard выполнено
исходно, дополнительных правок не потребовалось.

## A2. Контракт экспорта

Хвост добавлен в шесть адаптеров без CJS-экспорта:

- `chatgpt-adapter.ts` → `ChatGPTAdapter`
- `gemini-adapter.ts` → `GeminiAdapter`
- `deepseek-adapter.ts` → `DeepSeekAdapter`
- `google-search-adapter.ts` → `GoogleSearchAdapter`
- `claude-adapter.ts` → `ClaudeAdapter`
- `perplexity-adapter.ts` → `PerplexityAdapter`

Форма — как у `base-adapter.ts`/`qwen-adapter.ts`:

```ts
if (typeof module !== 'undefined' && module.exports) {
  module.exports = XAdapter;
}
```

`base-adapter.ts`, `aistudio-adapter.ts`, `qwen-adapter.ts` уже имели хвост.
В браузере `module` отсутствует — guard не срабатывает, classic-скрипт и общая
лексическая область content-бандла не меняются. `build.mjs` склеивает исходники
в один entry, поэтому `module.exports` остаётся мёртвой веткой и в бандле
(проверено сборкой и contract-тестами).

## A3. Bootstrap для direct-import тестов

`tests/helpers/adapter-direct.js`:

- ставит на `global` `BaseAdapter` (реальный `require('adapters/base-adapter.ts')`),
  `debugLog`-рекордер, `swallow`/`swallowSoft`, `getCurrentConvId`,
  `normalizeUsage` и все `aiCm*`-заглушки, которые вызывают адаптеры;
- перед `require` чистит `require.cache` адаптера, чтобы каждый тест получил
  класс, привязанный к текущим глобалам;
- `cleanup()` удаляет кэш и восстанавливает все перезаписанные глобалы;
- `fire(type, detail)` диспатчит настоящий `CustomEvent` — listener'ы
  `ai-cm-full-history` проверяются без ручного вызова замыканий;
- **ограничение jsdom:** `window` и `window.location` — unforgeable
  (`configurable: false`), подменить hostname в рантайме нельзя. Тестовый файл
  задаёт URL через docblock `@jest-environment-options {"url": "..."}`;
  helper умеет менять только `pathname` (same-origin, `history.replaceState`)
  и восстанавливает его в `cleanup()`. При попытке сменить hostname — явная
  ошибка с готовым docblock-шаблоном.

## A4. Пилот `claude-adapter`

`tests/claude-adapter-unit.test.js` (9 тестов, URL `https://claude.ai/chat/abc`):

- конструктор: `siteName`, `defaultModel`, подписка на `ai-cm-full-history`;
- событие сети: `modelSlug`, пустой `detail`, чужой `siteName`;
- `isOnDialogPage`: `/chat/` true, `/settings` false, catch при падении `debugLog`;
- `extractMessages`: пустой массив, анти-спам «один лог на разговор»,
  смена `getCurrentConvId`, catch при исключении;
- `detectModel`: default → сеть, лог один раз, catch;
- `_cleanText`: пустая строка и схлопывание пробелов/переводов строк.

Факт: **100 % statements / 86,36 % branches / 100 % functions / 100 % lines**.
Ratchet в `package.json`: `95 / 80 / 95 / 95` (запас 3–7 п.п.).

## A5. Остальные адаптеры

Порядок и фактические метрики direct-import тестов (все — один коммит на адаптер):

| Адаптер | Тестов | Stmts | Branch | Funcs | Lines | Ratchet (st/br/fn/ln) |
| --- | --- | --- | --- | --- | --- | --- |
| `perplexity` | 9 | 100 | 84 | 100 | 100 | 95 / 79 / 95 / 95 |
| `gemini` | 11 | 100 | 96,29 | 100 | 100 | 95 / 91 / 95 / 95 |
| `chatgpt` | 19 | 98,60 | 73,61 | 100 | 98,60 | 95 / 69 / 95 / 95 |
| `deepseek` | 19 | 99,02 | 72,34 | 100 | 99,02 | 95 / 68 / 95 / 95 |
| `google-search` | 16 | 99,36 | 85,71 | 100 | 99,36 | 95 / 81 / 95 / 95 |
| `aistudio` | 20 | 98,86 | 78,29 | 100 | 98,86 | 95 / 74 / 95 / 95 |
| `qwen` | 32 | 98,86 | 72,83 | 97,50 | 98,86 | 95 / 68 / 93 / 95 |

Покрыты: сетевые события модели, DOM-фикстуры каждого сайта, fallback-слои
(legacy-разметка, structural text, role selectors), catch-ветки через
управляемые `document`/`debugLog`, диагностические гейты (`aiCmDiagOn`,
`aiCmPerf`, `sessionStorage.aiCmDebug`), container-drop и MCP/reasoning-панели
Qwen. Contract-тесты по каждому адаптеру остаются зелёными.

## Итоговые гейты

- `npm test` — **339 suites / 5108 passed / 7 skipped**.
- `npx jest --coverage` — общий coverage **86,10 % statements / 73,96 % branches /
  93,19 % functions**; все per-file thresholds проходят.
- `npx tsc --noEmit`, `npm run lint:strict`, `npm run lint:baseline` — чисто.
- `npm run build:prod` — content 407 858 B; `check:size` — content
  407 858 / 412 000 (headroom 4 142), background 61 542 / 63 000,
  options 73 790 / 76 000.
- `check:permissions` — 4 permissions / 10 host permissions, OK.
- docs-hygiene — 31/31.
