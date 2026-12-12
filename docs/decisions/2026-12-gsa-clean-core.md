# Google Search AI clean-core (Phase 11.1+)

Статус: **11.1, 11.2 и 11.3 — PASS (2026-12-12); G6/G9 — N/A live.**

## Инвентарь

- Регистрация: id `ai-cm-google-search-intercept-v2`, `world: MAIN`,
  `runAt: document_start`, `allFrames: false`, matches `https://www.google.com/*`.
- 3 classic-скрипта: `utils/debug.js`, classic-артефакт `utils/google-search-folwr-parser.js`
  и бандл `core/google-search/intercept.js` (ESM: `intercept-common`, `events`).
- Было: `core/google-search-intercept.ts` (~155 КБ) в `MAIN_INTERCEPTS`; парсер уже жил
  в `utils/google-search-folwr-parser.ts` (classic-артефакт собирает `writeGsaParserClassic`).

## Волны

### 11.1 — SSOT + wiring

**Статус: PASS 2026-12-12.** Evidence: `docs/acceptance/2026-12-12-gsa-registry/p0-registry.json`
— SW-проба `allPassed: true`, id v2, 3 скрипта, остальные платформы целы.

- `google-search` добавлен в `core/platforms/registry.json` (id `google-search`:
  дефис обязателен валидатором registry).
- Ручной блок регистрации удалён из `core/background.ts`; hardcoded-регистраций
  в background больше не осталось (кроме page-intercept ChatGPT).
- `platform-registry.test.js` — дескриптор; R-пин `qwen-provider-wiring` сокращён
  до page-intercept.

### 11.2 — перенос кластера

**Статус: PASS 2026-12-12** (commit `002eef3`). Evidence — та же SW-проба:
`scripts = ['utils/debug.js','utils/google-search-folwr-parser.js','core/google-search/intercept.js']`, id v2.

- `core/google-search-intercept.ts` → `core/google-search/intercept.ts`; импорты `../../utils/…`.
- `entry` в registry; из `MAIN_INTERCEPTS` убран.
- `scripts[]` обновлены; registrationId **v1 → v2**, v1 в `unregisterIds`.
- GSA убран из flat-grandfathered; путь обновлён в 39 файлах.

### 11.3 — smoke

**Статус: PASS (2026-12-12), G6/G9 — N/A в этой сессии.** Evidence:
`docs/acceptance/2026-12-12-gsa-smoke/`.

| Гейт | Результат |
| --- | --- |
| G1 холодная история | PASS (4 сообщения 2/2, 255 токенов, 0.2%, `Gemini (Search AI)`) |
| G2 live AI Mode | PASS (ответ «OK», бейдж обновился без F5) |
| G4 вложения | N/A — не создавались |
| G6 SPA | N/A live; логика кэша тредов не менялась, покрыта `gsa-o31-thread-segmentation` |
| G7 экспорт JSON/MD/TXT | PASS (4 сообщения, user 29+56, assistant 821+2; MD 2+2; TXT BOM, без ролей) |
| G8 F5 | PASS (история/бейдж восстановлены) |
| G9 пустой запрос | N/A — не создавался |
| G10 cross-platform | PASS (все остальные платформы без изменений) |

Ранняя проба (1 assistant, 22 токена) была снята до мержа полной базы; после мержа
запись содержит оба хода — дефекта нет.

## Риски

- Парсер GSA — отдельный classic-артефакт; при переносе intercept путь парсера
  в `scripts[]` не трогать.
- Любая правка `scripts[]`/`entry` = новый registrationId.
