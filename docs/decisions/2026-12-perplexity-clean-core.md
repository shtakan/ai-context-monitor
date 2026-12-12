# Perplexity clean-core (Phase 10.1+)

Статус: **10.1 и 10.2 — код и тесты зелёные (2026-12-12); SW-проба и 10.3 — впереди**.

## Инвентарь

- Регистрация: id `ai-cm-perplexity-intercept-v2`, `world: MAIN`,
  `runAt: document_start`, `allFrames: false`, matches
  `https://www.perplexity.ai/*` и `https://perplexity.ai/*`.
- 2 скрипта: `utils/debug.js` + бандл `core/perplexity/intercept.js`
  (ESM: `utils/intercept-common.ts`, `utils/perplexity-parser.ts`, `utils/events.ts` —
  поэтому **bundle-entry**).
- Было: `core/perplexity-intercept.ts` (~35 КБ) в `MAIN_INTERCEPTS`.

## Волны

### 10.1 — SSOT + wiring

**Статус: PASS 2026-12-12.** Evidence: `docs/acceptance/2026-12-12-perplexity-registry/p0-registry.json`
— SW-проба `allPassed: true`, id v2, 2 скрипта, v1 снят, остальные платформы целы.

- `perplexity` добавлен в `core/platforms/registry.json` (2 скрипта, id v1 на тот момент).
- Ручной блок регистрации удалён из `core/background.ts`.
- `platform-registry.test.js` — дескриптор; R-пин `qwen-provider-wiring` сокращён до
  page + google-search.

### 10.2 — перенос кластера

**Статус: PASS 2026-12-12** (commit `a6bc364`). Evidence — та же SW-проба:
`scripts = ['utils/debug.js','core/perplexity/intercept.js']`, id v2.

- `core/perplexity-intercept.ts` → `core/perplexity/intercept.ts`; импорты `../../utils/…`.
- `entry: "core/perplexity/intercept.ts"` в registry; из `MAIN_INTERCEPTS` убран.
- Путь в `js[]` изменился → registrationId **v1 → v2**, v1 в `unregisterIds`.
- Claude/AI Studio/DeepSeek/Gemini/Qwen не затронуты.

### 10.3 — smoke

**Статус: PASS (2026-12-12).** Evidence: `docs/acceptance/2026-12-12-perplexity-smoke/`.

| Гейт | Результат |
| --- | --- |
| G1 холодная история | PASS (2 сообщения, 1/1, 23 токена, limit 128k, `Perplexity Sonar (turbo)`) |
| G2 live-ход | PASS (ответ «OK», бейдж 0.0% без F5) |
| G4 вложения | не прогонялся (синтетический чат без файлов) |
| G6 SPA | PASS (главная → тред, бейдж восстановлен без reload; захват `GET /rest/thread/…` 200, entries:1) |
| G7 экспорт JSON/MD/TXT | PASS (2 сообщения, MD 1+1, TXT BOM, роли не размечены — легаси) |
| G8 F5 | PASS (история и бейдж восстановлены) |
| G9 пустой чат | PASS (истории нет, бейдж «порог») |
| G10 cross-platform | PASS (claude/aistudio/deepseek/qwen/gemini/gsa/chatgpt без изменений) |

Найден и исправлен **D6**: сетевой снимок приходил до `isInitialized`, а контур
делал только 3 ранние попытки `tryInit` и не поднимал observer. Разбор:
`docs/audits/2026-12-12-perplexity-spa-init.md`.

## Риски

- Любая правка `scripts[]`/`entry` = новый registrationId.
- Perplexity-парсер живёт в `utils/perplexity-parser.ts` (ESM) — менять только вместе
  с бандлом, classic-копии нет.
