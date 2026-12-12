# Google Search AI clean-core (Phase 11.1+)

Статус: **11.1 и 11.2 — код и тесты зелёные (2026-12-12); SW-проба и 11.3 — впереди**.

## Инвентарь

- Регистрация: id `ai-cm-google-search-intercept-v2`, `world: MAIN`,
  `runAt: document_start`, `allFrames: false`, matches `https://www.google.com/*`.
- 3 classic-скрипта: `utils/debug.js`, classic-артефакт `utils/google-search-folwr-parser.js`
  и бандл `core/google-search/intercept.js` (ESM: `intercept-common`, `events`).
- Было: `core/google-search-intercept.ts` (~155 КБ) в `MAIN_INTERCEPTS`; парсер уже жил
  в `utils/google-search-folwr-parser.ts` (classic-артефакт собирает `writeGsaParserClassic`).

## Волны

### 11.1 — SSOT + wiring

- `google-search` добавлен в `core/platforms/registry.json` (id `google-search`:
  дефис обязателен валидатором registry).
- Ручной блок регистрации удалён из `core/background.ts`; hardcoded-регистраций
  в background больше не осталось (кроме page-intercept ChatGPT).
- `platform-registry.test.js` — дескриптор; R-пин `qwen-provider-wiring` сокращён
  до page-intercept.

### 11.2 — перенос кластера

- `core/google-search-intercept.ts` → `core/google-search/intercept.ts`; импорты `../../utils/…`.
- `entry` в registry; из `MAIN_INTERCEPTS` убран.
- `scripts[]` обновлены; registrationId **v1 → v2**, v1 в `unregisterIds`.
- GSA убран из flat-grandfathered; путь обновлён в 39 файлах.

### 11.3 — smoke (план)

Инструменты: `tools/gsa-registry-probe.js`, `tools/gsa-storage-probe.js`,
`tools/gsa-smoke-probe.js`.

| Гейт | Что проверяет |
| --- | --- |
| G1 | холодная история: turns/токены после F5 |
| G2 | live-ход: фолбэк/счётчик без F5 |
| G4 | вложения (если есть) |
| G6 | SPA: новый поиск без протечки |
| G7 | экспорт JSON/MD/TXT |
| G8 | F5 |
| G9 | пустой запрос |
| G10 | cross-platform регистрации не задеты |

## Риски

- Парсер GSA — отдельный classic-артефакт; при переносе intercept путь парсера
  в `scripts[]` не трогать.
- Любая правка `scripts[]`/`entry` = новый registrationId.
