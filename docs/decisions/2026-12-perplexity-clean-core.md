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

### 10.3 — smoke (план)

Инструменты: `tools/perplexity-registry-probe.js` (SW),
`tools/perplexity-storage-probe.js` (SW), `tools/perplexity-smoke-probe.js` (страница).

| Гейт | Что проверяет |
| --- | --- |
| G1 | холодная история: turns/токены после F5 |
| G2 | live-ход: счётчик/бейдж без F5 |
| G4 | вложения (если есть в UI) |
| G6 | SPA: переключение тредов без протечки |
| G7 | экспорт JSON/MD/TXT |
| G8 | F5 |
| G9 | пустой чат |
| G10 | cross-platform регистрации не задеты |

## Риски

- Любая правка `scripts[]`/`entry` = новый registrationId.
- Perplexity-парсер живёт в `utils/perplexity-parser.ts` (ESM) — менять только вместе
  с бандлом, classic-копии нет.
