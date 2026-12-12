# Wave 2: бандл и registry (2026-12-12)

Статус: **выполнено, кроме общего retry/stream-скелета (перенесён в
отдельную волну).** Основание — `docs/audits/2026-12-12-project-audit.md`,
раздел 5.

## 1. Gemini-политика вынесена из service worker (`1f1b87c`)

**Проблема.** `core/background.ts` импортировал два символа из
`utils/gemini-intercept-logic.ts` (2 495 строк). Top-level зеркала
`window/self.GeminiInterceptLogic = api` удерживали весь модуль в SW-бандле:
27 048 B из 62 224 B (43,5 %).

**Решение.**
- `utils/proactive.ts` — `PROACTIVE_THRESHOLDS`,
  `normalizeProactiveThresholds`, `getProactiveThresholds`,
  `pickProactiveThreshold`.
- `background.ts` импортирует только этот модуль.
- `gemini-intercept-logic.ts` импортирует символы обратно и оставляет их в
  `api` — classic MAIN-потребители не меняются.
- `build.mjs` конкатенирует `utils/proactive.ts` с Gemini-логикой перед
  classic-артефактом: `import` в classic-скрипте не резолвится.
- `IMPORT_LINE_RE` расширен на многострочные `import { … } from '…'`.

**Замер.** background **62 289 → 36 208 B (−26 081)**, headroom
776 → 26 792.

## 2. MAIN-парсеры больше не тянутся в ISOLATED целиком (`1f1b87c`)

**Проблема.** `core/content.ts` импортировал два парсера ради side-effect
(`window.GeminiBatchexecuteParser`, `window.GoogleFolwrUtils`), а GSA-парсер
дополнительно втягивался `require` из адаптера. Esbuild metafile: 34 351 B
(8,4 % `content.js`).

**Решение.**
- Window-зеркала вынесены из ESM-парсеров в
  `utils/gemini-batchexecute-parser-publish.ts` и
  `utils/google-search-folwr-parser-publish.ts`; build конкатенирует их с
  classic-артефактами.
- `content.ts` импортирует только нужные функции (алиасы против коллизий
  общего скоупа) и публикует минимальный фасад под прежними именами:
  `PARSER_VERSION`, `sanitizeGeminiText`; `answerTextOf`, `answerDomNodes`,
  `resolveUserQuestionForTurn`, `stripGsaUserEcho`, `stripGsaAssistantEcho`.
- `export-manager` и GSA-адаптер не менялись — фасад сохраняет их
  `window`-контракт.
- Тесты MAIN-мира грузят publish-модуль (или namespace) вместо side-effect
  парсера.

**Замер.** content **410 544 → 398 206 B (−12 338)**, headroom
1 456 → 13 794.

## 3. Desktop MAIN-список из registry (`3c45e69`, apps `b7a379d` / `d19a581`)

- `tools/sync-desktop-apps.mjs`: `platformId`, `extraScripts`, генерация
  `ai-context-monitor/pake-main-world.json` из
  `core/platforms/registry.json`; extras (`core/pdf-bytes.js`) вставляются
  после `utils/debug.js`.
- `--check` пересчитывает ожидаемый список в памяти и ловит stale/missing
  JSON.
- Оба `build-pake-bundle.js` читают JSON, проверяют каждый файл и падают с
  подсказкой запустить sync при отсутствии.
- DeepSeek: 13 скриптов (12 registry + pdf-bytes), Google: 3.
- Тесты sync-тула и `--check`: 14/14.

## 4. Что перенесено

**Общий retry/stream/SPA-скелет Claude/Perplexity** не делался в этой волне.
Причина: дублирование ~100–150 строк, но оба файла — live MAIN-перехватчики
без behavior-тестов на retry/stream; выигрыш несоизмерим с риском регресса.
Условие возврата: behavior-тест на retry/stream + live smoke.

## 5. Гейты после Волны 2

```text
Jest        348 suites / 5209 passed / 7 skipped
tsc         default / strict / unused — 0
eslint      0
arch        8 rules / 254 files / 0
content     398 206 / 412 000 (headroom 13 794)
background   36 208 / 63 000 (headroom 26 792)
options      74 772 / 76 000 (headroom 1 228)
```

`catch` whitelist: 418 записей (удалена мёртвая запись `geminiParserVersion`);
`console` whitelists без изменений; `gen:check` — OK.

## 6. Известное ограничение

`npm run desktop:check` остаётся красным (9 changed): `dist/` содержит
post-2.5.0 код, приложения собраны из опубликованного 2.5.0. Drift
`pake-main-world.json` устранён; синхронизация — со следующим релизом.

## 7. Откат

Каждый пункт — отдельный коммит. Возврат `proactive` в
`gemini-intercept-logic.ts` и window-зеркал в парсеры восстанавливает
предыдущее состояние без изменения runtime-id.
