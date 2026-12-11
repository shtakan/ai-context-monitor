# AI Studio clean-core (Phase 8.1+)

Статус: **8.1 и 8.2 — работы приняты (2026-12-11); 8.3 (smoke) — ожидает прогона**.

## Инвентарь

- Регистрация: id `ai-cm-aistudio-intercept-v2`, `world: MAIN`, `runAt: document_start`,
  `allFrames: false`, matches `https://aistudio.google.com/*`.
- 3 classic-скрипта: debug → intercept → files. Это classic-кластер
  (`__bind`-связка `AiCmAistudioIntercept` ↔ `AiCmAistudioFiles`), bundle-entry
  нет — регистрация остаётся scripts-only (как у DeepSeek).
- Было: 3 `core/aistudio-*.ts` (~108 КБ) + `adapters/aistudio-adapter.ts`.
- Прежний id `ai-cm-aistudio-intercept` (v1) снимается через `unregisterIds`.

## Волны

### 8.1 — SSOT + wiring

**Статус: PASS 2026-12-11** (commit `59f7510`). Evidence:
`docs/acceptance/2026-12-11-aistudio-registry/p0-registry.json` — SW-проба
`allPassed: true`, id v2, 3 скрипта в порядке, старый id снят, Qwen/Gemini/DeepSeek целы.

- `aistudio` добавлен в `core/platforms/registry.json` (scripts 3, id v2,
  `unregisterIds: ['ai-cm-aistudio-intercept']`, без `entry`).
- Ручной блок регистрации удалён из `core/background.ts`; регистрация — общим
  циклом `platformRuntimes(PLATFORM_REGISTRY)`.
- Проверка: `platform-registry.test.js` (descriptor), `aistudio-files-drain.test.js`
  (порядок scripts из registry), полный jest 344/344, `lint:arch` 0 нарушений,
  `build` зелёный.
- SW-проба: `tools/aistudio-registry-probe.js` (id v2, 3 скрипта в точном
  порядке, старый id отсутствует, Qwen/Gemini/DeepSeek целы).

### 8.2 — перенос кластера

**Статус: PASS 2026-12-11** (commit `abdb7b8`).

- `core/aistudio-intercept.ts` → `core/aistudio/intercept.ts`
- `core/aistudio-files.ts` → `core/aistudio/files.ts`
- `core/aistudio-dualrun.ts` → `core/aistudio/dualrun.ts`
- `scripts[]` обновлены (`core/aistudio/intercept.js`, `core/aistudio/files.js`);
  registrationId **не менялся** — пути в `js[]` разрешаются registry-циклом.
- Относительные импорты `dualrun.ts` пересчитаны на уровень выше;
  `core/qwen/dualrun.ts` импортирует `../aistudio/dualrun`.
- lint: AI Studio убран из flat-grandfathered (правило 4), 0 нарушений.
- Проверка: aistudio-тесты (92), полный jest 344/344, `tsc --strict` чист,
  `build` зелёный; dist содержит `core/aistudio/{intercept,files}.js`.

### 8.3 — smoke

**Статус: BLOCKED (внешний), 2026-12-11.** Evidence:
`docs/acceptance/2026-12-11-aistudio-smoke/g0-preflight.json`.

Preflight пройден: страница AI Studio открывается, content script и бейдж на месте
(панель открывается, «Авто-порог: 0 ток»), регистрация — из registry. **Live-генерация
заблокирована аккаунтом**: Google требует верификацию («unusual account activity»),
ответ модели не приходит, usage-метаданных нет — это не дефект расширения.
Гейты G2/G4/G6 (live-часть) нельзя прогнать до верификации аккаунта или смены аккаунта.

Инструменты: `tools/aistudio-registry-probe.js` (SW),
`tools/aistudio-smoke-probe.js` (страница). Гейты — по аналогии с Gemini/DeepSeek:

| Гейт | Что проверяет |
| --- | --- |
| G1 | холодная история: turns/baseCount/токены после F5 |
| G2 | live-ход: счётчик и бейдж растут без F5 |
| G3 | reasoning/thinking-ответ (если есть в UI) |
| G4 | вложения Drive: `[FILE:]`-секции и текст после догрузки |
| G5 | reasoning OFF/ON не меняет состав истории |
| G6 | SPA: переключение чатов без протечки turns |
| G7 | экспорт JSON/MD/TXT (счётчики, секции файлов, BOM) |
| G8 | F5 на чате с вложениями — данные целы |
| G9 | пустой чат: файла нет, бейдж «—» |
| G10 | cross-platform: Qwen/Gemini/DeepSeek-регистрации не задеты |

## Риски

- `with`-кластера нет; `__bind` ленивый, порядок scripts[] фиксирован.
- Любая правка `scripts[]` = новый registrationId (MV3 не перечитывает `js[]`).
- `types/aistudio-files.d.ts` остаётся глобальным контрактом (`AiCmAistudioFiles`),
  путь в комментариях обновлён.

## Ссылки

- `docs/acceptance/2026-12-11-aistudio-registry/` — evidence 8.1/8.2 (SW-проба).
- `docs/acceptance/2026-12-11-aistudio-smoke/` — evidence 8.3 (после прогона).
