# Clean core — Phase 0: инвентаризация и baseline

Дата: 2026-12-10. Коммит baseline: **`ee96868`**. Код на момент baseline не
менялся. Phase 1 (Qwen move-only) выполнена после этого снимка; документ
фиксирует состояние **до** переноса.
План: `docs/decisions/2026-12-clean-core-strangler.md` (утверждён владельцем:
схема `core/qwen/` + `core/platforms/registry.*`, Phase 1 как «следующая задача
по Qwen», Wave 2 — после Phase 0–3 и замеров).

## 1. Baseline (текущий код, до переносов)

| Гейт | Значение |
| --- | --- |
| `npm test` | **343 suites / 5128 passed / 7 skipped / 0 failed** |
| `npx tsc --noEmit` | 0 |
| `npm run lint:baseline` | 0/0 |
| `npm run lint:arch` | **8 rules / 240 files / 0 violations** |
| `npm run catch:repin` | 51 file / 422 entries, без изменений |
| `npm run build:prod` | 53 `.js` (5 bundles + 48 runtime) |
| `npm run check:size` | content 407 814 / 412 000; background 61 446 / 63 000; options 73 790 / 76 000 |
| `npm run test:coverage` | 86,10 % st / 73,96 % br / 93,19 % fn (3830/4448, 926/1252, 178/191) |
| `npm run dom:replay` | **7/7**; Qwen roleHash: basic `3fa01a79`, container-node `3fa01a79`, legacy `544325e3`, reasoning-mcp `544325e3` |
| `npm run profile:adapters` (Qwen) | extract median **13,3 ms**, p95 18,25; count 0,223 ms; fullText 12,096 ms; base helpers 2,913 % |

Профиль Qwen (25 замеров / 5 instrumented): `countMessages` не вызывает
`extractMessages` (0), `getFullDialogText` вызывает один раз (1); base-хелперы:
`_getTextContent` 0, `_safeQuerySelector` 0, `_safeQuerySelectorAll` 5 вызовов
(2,913 %). Это baseline для сравнения после Phase 1–4.

## 2. Qwen-кластер: состав

| Файл | Роль | Размер / строк | Импорты |
| --- | --- | ---: | --- |
| `core/qwen-intercept.ts` | MAIN-world SSE-перехватчик chat.qwen.ai | 144 390 B / 2334 | `../utils/stream-frames.ts`, `../utils/intercept-common.ts`, `../utils/qwen-history-parser.ts`, `../utils/events.ts` |
| `core/qwen-files.ts` | очередь вложений Qwen (MAIN, classic) | 45 434 B / 885 | нет (глобальные `window.AiCmQwenFiles`) |
| `core/qwen-pagination.ts` | курсорная пагинация (MAIN, classic IIFE) | 17 895 B / 304 | нет |
| `core/qwen-dualrun.ts` | dual-run messages (ESM) | 5 207 B / 133 | `../utils/messages/canonicalize`, `./aistudio-dualrun`, `../utils/debug` |

Не входят в кластер и не переезжают: `core/content-qwen.ts`,
`adapters/qwen-adapter.ts`, `utils/qwen-history-parser.ts`.

## 3. Проводка и конфиги

| Место | Строки | Что меняется при переносе |
| --- | --- | --- |
| `build.mjs` | 190 | `MAIN_INTERCEPTS`: `core/qwen-intercept.ts` → `core/qwen/intercept.ts` |
| `core/background.ts` | 475, 482, 485–488 | id `ai-cm-qwen-intercept-v4` → `-v5`; снять `v1..v4`; `js[]` → `core/qwen/pagination.js`, `core/qwen/files.js`, `core/qwen/intercept.js` |
| `tsconfig.json` | 60, 63, 69 | пути `core/qwen/*.ts` (или `core/qwen/**/*.ts`) |
| `eslint.config.mjs` | 301 | parser-config: `core/qwen-intercept.js` → `core/qwen/intercept.js` |
| `tools/architecture-lint.mjs` | 97–100 | убрать 4 пути из allow-list |
| `tools/architecture-lint.mjs` | 53 | `MAIN_INTERCEPT_RE` сейчас только плоский `core/*-intercept`; расширить на `core/<platform>/*-intercept` |
| `core/content.ts` | 2705 | `./qwen-dualrun.ts` → `./qwen/dualrun.ts` |
| `core/qwen-intercept.ts` | 58–64 | `../utils/*` → `../../utils/*` |
| `core/qwen-dualrun.ts` | 10–17 | `../utils/*` → `../../utils/*`; `./aistudio-dualrun` → `../aistudio-dualrun` |
| `manifest.json` | — | не меняется: Qwen-кластер регистрируется динамически из `background.ts` |
| `tools/package-source.mjs` | — | не меняется: `core/` включается рекурсивно |

## 4. Тесты, helpers и пины

| Файл | Что читает/проверяет |
| --- | --- |
| `tests/helpers/core-src.js` | `core/qwen-pagination.ts`, `core/qwen-files.ts`, `core/qwen-intercept.ts` (stripped-список) |
| `tests/qwen-intercept.test.js` | `qwen-intercept.ts` через `readCore` + `loadAsClassic` |
| `tests/qwen-mcp-sync.test.js` | `qwen-intercept.ts` |
| `tests/o47-qwen-badge-metric.test.js` | `qwen-intercept.ts` |
| `tests/qwen-dialog-metric.test.js` | `qwen-intercept.ts` |
| `tests/qwen-gate-diag-o35.test.js` | `qwen-intercept.ts` |
| `tests/qwen-o39-history-reasoning.test.js` | `qwen-intercept.ts` |
| `tests/qwen-r4-files-only.test.js` | `qwen-intercept.ts`, `qwen-files.ts` |
| `tests/qwen-spa-dom-settle.test.js` | `qwen-intercept.ts` |
| `tests/qwen-bug25-tail-pending.test.js` | `qwen-intercept.ts`, `qwen-files.ts` |
| `tests/native-chain-stage6.test.js` | `qwen-intercept.ts` |
| `tests/adapters/qwen-files-module.test.js` | `qwen-files.ts`, `qwen-intercept.ts`, background `js[]` order |
| `tests/adapters/qwen-mcp-sync.test.js` | `qwen-intercept.ts` |
| `tests/qwen-pagination.test.js` | `require('../core/qwen-pagination.ts')`, `qwen-intercept.ts` |
| `tests/qwen-r1-timecap.test.js` | `qwen-pagination.ts`, `qwen-intercept.ts` |
| `tests/qwen-payload-text.test.js` | `require('../core/qwen-files.ts')` |
| `tests/pdf/providers.test.js` | `loadProvider('core/qwen-files.ts')` (4 раза) |
| `tests/qwen-messages-dualrun.test.js` | `require('../core/qwen-dualrun.ts')` |
| `tests/qwen-provider-wiring.test.js` | id `v4`, пути `core/qwen-*.js`, порядок `js[]`, unregister-список |
| `tests/architecture-lint-rules.test.js` | `core/qwen-intercept.ts` как пример «замороженного» пути |
| `tests/no-bare-console-log.test.js` | `files.has('core/qwen-intercept.ts')` |
| `tests/fixtures/catch-whitelist.json` | 9 записей: `core/qwen-files.ts` (1), `core/qwen-intercept.ts` (8) |
| `tests/fixtures/console-log-allow.json` | 1 запись: `core/qwen-intercept.ts` |
| `tools/_r4-repin-catch.js` | one-off: `FILE = 'core/qwen-intercept.js'` |
| `tools/_s19-repin-whitelist.js` | one-off: `REL = 'core/qwen-intercept.js'` |

Исторические документы (`docs/history/*`, `docs/HANDOFF_ARCHIVE.md`,
`acceptance/*`, `CHANGELOG.md`) не переписываем: они фиксируют прошлые пути.
Обновляем только текущие: `ARCHITECTURE_STANDARDS.md`, `STATE.md`, handoff,
ссылку на кластер в текущих комментариях/README, если она вводит в заблуждение.

## 5. Чек-лист Phase 1 (move-only)

1. `git mv core/qwen-intercept.ts core/qwen/intercept.ts` и аналогично
   `files.ts`, `pagination.ts`, `dualrun.ts`.
2. Импорты: `qwen-intercept` (`../../utils/*`), `qwen-dualrun`
   (`../../utils/*`, `../aistudio-dualrun`), `content.ts` (`./qwen/dualrun.ts`).
3. `build.mjs`: `MAIN_INTERCEPTS` → `core/qwen/intercept.ts`.
4. `core/background.ts`: id `v4 → v5`, снять `v1..v4`, `js[]` на новые пути;
   порядок: `utils/debug.js` → `pagination.js` → `files.js` → `intercept.js`.
5. `tsconfig.json`, `eslint.config.mjs`: новые пути.
6. `tools/architecture-lint.mjs`: allow-list минус 4; `MAIN_INTERCEPT_RE` на
   вложенный путь.
7. Тесты/helpers: обновить пути из таблицы выше; `qwen-provider-wiring` —
   id `v5`, новые пути/порядок; `qwen-files-module` — новые строки
   background.
8. Пины: `catch-whitelist.json` (пути), `console-log-allow.json`,
   `no-bare-console-log.test.js`; line numbers при чистом move не меняются,
   но `catch:repin` прогнать.
9. `tests/architecture-lint-rules.test.js`: заменить Qwen-пример на другой
   замороженный путь (например, `core/gemini-parse.ts`) и проверить, что
   вложенный Qwen-путь проходит.
10. Обновить текущие docs/handoff; исторические не трогать.
11. Гейты: `npm test`, tsc, eslint, arch, build, size, catch:repin,
    `dom:replay` (Qwen goldens без изменений), Chrome smoke.

## 6. Parity-чеклист (Phase 1)

- Qwen DOM goldens: 4/4, roleHash не изменились.
- Профайл Qwen: extract median в пределах шума baseline (13,3 ms), count
  ~0,22 ms, fullText ~12,1 ms; `countMessages` всё ещё 0 ре-экстракций,
  `getFullDialogText` — 1.
- Регистрация: id `v5`, старые `v1..v4` снимаются; `js[]` в правильном
  порядке; Chrome грузит пакет без частичного инжекта.
- Qwen smoke: холодный чат, SSE-ход, reasoning, вложения, пагинация,
  SPA-смена чата, экспорт.
- `manifest.json` не изменился; `package-source` включает новые пути
  рекурсивно.
- Никаких изменений в пользовательских данных/схемах storage.

## 7. Registry: решение Phase 0

Принят дефолт:

- `core/platforms/registry.json` — SSOT (id, matches, adapter,
  registrationId, scripts, entry, runAt/world/allFrames);
- `core/platforms/registry.ts` — типизированная обёртка для runtime;
- `build.mjs` читает JSON напрямую;
- `core/background.ts` использует registry вместо Qwen-блока;
- `manifest.json` в Wave 1 не генерируется;
- `gen:check` проверяет существование файлов, уникальность id/matches,
  порядок `js[]` и соответствие build-выхода.

Схема Qwen-дескриптора — в плане, раздел 6. Поля могут уточниться в Phase 2,
но набор «id/matches/adapter/registrationId/scripts/entry/runAt/world» уже
достаточен для пилота.

## 8. Наблюдения и риски Phase 1

- `tests/qwen-provider-wiring.test.js` — самый жёсткий пин: id `v4`, пути,
  порядок и unregister-список зашиты строками; обновлять синхронно с
  `background.ts`.
- `tests/qwen-files-module.test.js` проверяет `background.indexOf` строк
  `core/qwen-files.js` / `core/qwen-intercept.js`; после переноса — новые
  строки, иначе тест сломается.
- `catch-whitelist`/`console-log-allow` — только пути; line numbers не
  сдвигаются при чистом `git mv`, но `catch:repin` обязателен.
- `MAIN_INTERCEPT_RE` в arch-lint не увидит вложенный перехватчик, пока не
  расширен; это не просто allow-list.
- One-off `tools/_r4-repin-catch.js` и `_s19-repin-whitelist.js` содержат
  старый путь; решить в Phase 1: обновить или оставить как исторические
  one-off (они не входят в гейты).
- `tests/deepseek-o42-bds-tool-envelope.test.js` содержит старый путь в
  историческом JSON-фикстуре — не трогать.
- `core/content-qwen.ts`, адаптер, parser не переезжают; не расширять
  кластер без отдельного решения.

## 9. Следующий шаг

Phase 0 закрыта. Phase 1 (move-only) выполнена 2026-12-10; результат и гейты —
в `docs/decisions/2026-12-clean-core-strangler.md`. Этот документ остаётся
снимком состояния **до** переноса.
