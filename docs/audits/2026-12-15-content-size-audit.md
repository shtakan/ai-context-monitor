# Аудит размера content.js (2026-12-15)

Статус: **аудит завершён; решение владельца (2026-12-15) — бюджет `content.js`
поднят 412 000 → 420 000 B (+8 000) отдельным коммитом `be0bdab`
(`chore(budget): raise content limit to 420 KB with rationale`), код продукта
не менялся.**

## Вводные

- `dist/content.js` (prod): **406 855 / 412 000 B**, headroom **5 145 B** (~1,25 %).
- Бюджет `content.js` не менялся с 2026-12-09 (`a4c89f6`); поднимали только
  `options.js` 76 000 → 78 000 (`96e4a24`).
- История: 2.5.0 — 410 045 (запас 1 955); Wave 2 extraction → 2.5.1 — 399 177
  (−10 868); 2.5.2 — 406 866 (+7 689); после #16 — 406 855 (−11 B).
  То есть одна средняя фича масштаба 2.5.2 уже съедает запас целиком.

## Что показал замер (только чтение)

Метод: production-сборка `.build/entry-content.js` (esbuild: `format=iife`,
`platform=browser`, `target=es2020`, `minify=true`, `legalComments=none`)
воспроизведена с точностью до байта (**406 855**). Вход разбит на 31
классическую секцию (конкатенация `manifest.content_scripts[0].js`) + 35 ESM-
модулей, подтянутых импортами (метафайл esbuild). Вклад классических секций
оценён абляцией (секция удаляется, разница размеров); цифры **индикативные**:
глобальный mangle и tree-shaking дают шум (у `state.ts` абляция дала −5 198 B,
сумма оценок превышает baseline), поэтому это карта приоритетов, а не точная
бухгалтерия.

### ESM-модули из импортов — 131 868 B (35 входов)

| Модуль | Байт в бандле |
|---|---:|
| `utils/export-emit-pipeline.ts` | 33 263 |
| `utils/google-search-folwr-parser.ts` | 21 720 |
| `utils/model-config.ts` | 18 528 |
| `utils/export-text-builders.ts` | 12 308 |
| `utils/metrics/limit-catalog.ts` | 5 702 |
| `core/aistudio/dualrun.ts` | 4 927 |
| `utils/debug.ts` | 4 271 |
| `utils/messages/canonicalize.ts` | 3 105 |
| `utils/gemini-dom-parser.ts` | 2 398 |
| `utils/events.ts` | 2 265 |
| `utils/gemini-ui-model.ts` | 2 223 |
| `utils/export/native-chain.ts` | 2 188 |
| `core/qwen/dualrun.ts` | 1 638 |
| `utils/metrics/limits.ts` | 1 617 |
| `utils/export/sections.ts` | 1 551 |
| `core/metrics-dualrun.ts` | 1 533 |
| `utils/tokenizer.ts` | 1 412 |
| `core/content-threshold-policy.ts` | 1 390 |
| `core/content-diag.ts` | 1 261 |
| `utils/metrics/snapshot.ts` | 1 215 |
| остальные 15 модулей | ~11 500 |

### Классические секции — крупнейшие (оценка собственного вклада)

| Секция | Оценка, B | Raw, B |
|---|---:|---:|
| `core/content.ts` | 77 675 | 182 190 |
| `core/export-manager.ts` | 45 515 | 169 397 |
| `core/widget.ts` | 41 205 | 100 984 |
| `adapters/qwen-adapter.ts` | 12 282 | 42 754 |
| `core/hybrid-tail.ts` | 11 579 | 37 950 |
| `core/base-handler.ts` | 9 253 | 36 359 |
| `adapters/chatgpt-adapter.ts` | 9 091 | 25 420 |
| `adapters/aistudio-adapter.ts` | 7 622 | 17 386 |
| `core/content-aistudio.ts` | 6 948 | 26 620 |
| `adapters/deepseek-adapter.ts` | 6 748 | 19 381 |
| `core/content-pdf.ts` | 6 387 | 16 030 |
| `core/content-archive.ts` | 5 779 | 15 000 |
| `core/content-manual-export.ts` | 5 437 | 20 578 |
| `adapters/google-search-adapter.ts` | 4 979 (+15 857 ESM при удалении) | 13 492 |
| `core/content-byok.ts` | 4 550 | 17 212 |
| `core/content-publish.ts` | 4 006 | 15 883 |
| `core/content-tape-restore.ts` | 3 860 | 12 285 |
| `core/content-qwen.ts` | 3 443 | 17 526 |
| `core/content-model.ts` | 3 420 (+2 223 ESM) | 12 645 |
| остальные 12 секций (включая `content-process-prelude`, `gemini-adapter`, `content-metrics`, `content-resync`, `content-url`, `perplexity/claude/base-adapter`, `content-observer`, `content-autoexport`, `content-metric-diag`, `state.ts`) | ~16 500 суммарно (шумно) | |

### Строковые литералы (AST acorn, без имён свойств и синтаксиса)

- Всего **115 301 B** = **28,3 %** бандла, 6 919 литералов/шаблонов.
- `< 100 B` — 79 819 B (ключи, короткие теги, fallback-подписи);
- `100–999 B` — 29 964 B (сообщения, подсказки, описания);
- `5 518 B` — один CSS-шаблон виджета;
- диагностические сообщения (`[AI CM]`, `[content-trace]`, `[AistudioAdapter]`,
  `reason=…` и т.п.) — несколько КБ, но разбросаны и закреплены тестами/пинами;
  безопасно вырезать «в один клик» нельзя.

### Крупные связные кластеры

- **Экспорт:** `export-manager` 45,5 + `export-emit-pipeline` 33,3 +
  `export-text-builders` 12,3 ≈ **91 КБ** (~22 % бандла).
- **Платформенный слой:** GSA (adapter 5,0 + folwr-parser 21,7 ≈ 26,7),
  AI Studio (adapter 7,6 + content-aistudio 6,9 + dualrun 4,9 ≈ 19,4),
  Qwen (adapter 12,3 + content-qwen 3,4 + qwen dualrun 1,6 ≈ 17,3),
  ChatGPT 9,1, Gemini ~8,4, DeepSeek 6,7, Claude/Perplexity ~3,5 —
  суммарно порядка **~90 КБ** (оценка по секциям/импортам).
- **Каталог моделей:** `model-config.ts` 18,5 КБ данных/методов (60 записей);
  сокращать только ценой каталога или отдельного runtime-среза — вне размера
  как такового.

## Варианты и оценка

| Вариант | Потенциал | Трудозатраты / риск | Вердикт |
|---|---|---|---|
| Оставить бюджет 412 000, код не трогать | 0 | 0 | не выбран: 2026-12-15 владелец решил явно поднять бюджет до 420 000 B |
| Точечные микро-сокращения (диагностика, дубли fallback-строк, модель-конфиг, мёртвый код) | ориентир 0–3 КБ, не гарантировано (ESM-пилот: −92 B, кандидат +163 B; чистые модули закончились) | ~0,5–1 день, низкий риск | не окупается как отдельная задача; делать только попутно с фичей |
| Ленивый split платформ (spike 2026-12-12: `docs/audits/2026-12-lazy-platforms-spike.md`) | верхняя оценка **100–150 КБ**, реалистично платформенный слой ~85–90 КБ | 2–4 дня, высокий риск (7 платформ, Firefox, порядок инициализации, async-адаптеры); триггеры spike: headroom < ~1 КБ, perf-потребность или полный ESM — **не сработали** | no-go сейчас; первый кандидат на пилот — GSA (26,7 КБ) |
| Поднять бюджет (прецедент: options 76 → 78 КБ, `96e4a24`) | 0 | 0 кода; явное решение в PR с обоснованием в `tools/check-bundle-size.mjs` | **выбран 2026-12-15: content 412 000 → 420 000 B (`be0bdab`)** |

## Решение

1. **2026-12-15, решение владельца:** бюджет `content.js` поднят
   **412 000 → 420 000 B (+8 000)** отдельным коммитом
   `be0bdab` (`chore(budget): raise content limit to 420 KB with rationale`) —
   явно, с обоснованием в `tools/check-bundle-size.mjs`, по образцу options
   76 000 → 78 000 (`96e4a24`). Запас после поднятия — **13 145 B** (≈ одна
   релизная фича масштаба 2.5.2, +7 689 B, после неё останется ~5,4 КБ).
   `background.js` (63 000) и `options.js` (78 000) не менялись; код продукта
   и размеры бандлов не тронуты (`content.js` 406 855 B, `background.js`
   37 138 B, `options.js` 75 659 B).
2. Триггер пересмотра остаётся: падение headroom ниже **~1 КБ** или фича,
   требующая больше остатка запаса; тогда — либо 1-пилотный lazy-split
   (GSA: adapter + folwr-parser ≈ 26,7 КБ по оценке), либо новый явный
   пересмотр бюджета.
3. Повторный полный size-аудит — не раньше следующего крупного релиза или
   срабатывания триггера.
