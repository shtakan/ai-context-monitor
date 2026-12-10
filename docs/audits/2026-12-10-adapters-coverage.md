# Adapters coverage — direct-import слой (A1–A4)

**Дата:** 2026-12-10. **Ветка:** `main`, база `2347311` (handoff-коммит после `cbec0d4`).
**Задача A:** дать V8-coverage реальный сигнал по `adapters/*.ts`, не меняя runtime
и classic-загрузку через `<script>`. Ниже — подзадачи A1–A4: инвентаризация,
контракт экспорта, bootstrap, пилот Claude.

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

## Гейты после A1–A4

- `npx jest tests/adapters tests/claude-adapter-unit.test.js` — **94 suites,
  1372 passed, 7 skipped**; contract-тесты адаптеров зелёные.
- Полный `npm test` — **332 suites / 4982 passed / 7 skipped**.
- `npx jest --coverage` — общий coverage **25,15 %** (было 19,1 %), thresholds
  проходят; `claude-adapter.ts` — **100 / 86,36 / 100 / 100**.
- `npx tsc --noEmit`, `npm run lint:strict`, `npm run lint:baseline` — чисто.
- `npm run build:prod`: content 407 858 B; `check:size` — content
  407 858 / 412 000 (headroom 4 142), background 61 542 / 63 000,
  options 73 790 / 76 000.
- `check:permissions` — 4 permissions / 10 host permissions, OK.
- docs-hygiene — 31/31.

## Дальше по плану

Порядок A5: `perplexity` → `gemini` → `chatgpt` → `deepseek` →
`google-search` → `aistudio` → `qwen`. Один коммит на адаптер, после каждого —
per-file threshold с запасом 3–5 п.п. и зелёные contract-тесты.
