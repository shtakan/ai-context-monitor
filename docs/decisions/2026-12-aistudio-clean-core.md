# AI Studio clean-core (Phase 8.1+)

Статус: **8.1, 8.2 и 8.3 — PASS (2026-12-11/12); D4 fixed.**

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

**Статус: PASS (2026-12-12).** Live-генерация разблокирована верификацией Google;
G2/G7 пройдены на новом синтетическом чате, G3/G5 — N/A (AI Studio не отдаёт текст
размышлений), G4 — N/A (нет синтетического Drive-файла).

| Гейт | Результат |
| --- | --- |
| G1 холодная история | PASS (10 сообщений, 5/5, 127 ток., 0.1%) |
| G2 live-ход | PASS (2 хода, 4 сообщения, 124 ток., 0.1%, `Gemini 4 Hydrogen`) |
| G3 reasoning | N/A — Thinking High, но reasoning-текст не отдаётся в UI/снимок |
| G4 вложения | N/A — синтетического Drive-файла нет |
| G5 reasoning OFF/ON | N/A — нет reasoning-секций в источнике |
| G6 SPA-переключение | PASS (одна запись истории, пустой чат не создал запись, бейдж восстановился) |
| G7 экспорт JSON/MD/TXT | PASS (4 сообщения, роли 2/2, TXT BOM + роли) |
| G8 F5 | PASS (история и бейдж восстановлены) |
| G9 пустой чат | PASS (истории нет, Run disabled, бейдж в режиме порога) |
| G10 cross-platform | PASS (deepseek/qwen/gemini/gsa/chatgpt/claude без изменений) |

Evidence: `docs/acceptance/2026-12-11-aistudio-smoke/` (B1),
`docs/acceptance/2026-12-12-aistudio-live/` (G2/G7, notes G3–G5).

**Найден и исправлен дефект D4** (не блокирует 8.1/8.2): после SPA-переключения чатов
`modelSlug` в истории фиксировался фолбэком (`gemini-3.1-pro`), пока Run settings не
отрисован. Фикс: честный `detectModelSignal()` + slug из `aria-label` кнопки модели +
чат-локальный кэш `aiCmModelByConv` (без наследования модели другого чата). Live:
после F5 и SPA-перехода `aiCmHistory.model` = `Gemini 3.8 Flash`, 10 сообщений.
Evidence: `docs/acceptance/2026-12-11-aistudio-smoke/d4-model-sticky.json`, разбор —
`docs/audits/2026-12-11-aistudio-model-flap.md`.

Preflight: `docs/acceptance/2026-12-11-aistudio-smoke/g0-preflight.json`.

## Риски

- `with`-кластера нет; `__bind` ленивый, порядок scripts[] фиксирован.
- Любая правка `scripts[]` = новый registrationId (MV3 не перечитывает `js[]`).
- `types/aistudio-files.d.ts` остаётся глобальным контрактом (`AiCmAistudioFiles`),
  путь в комментариях обновлён.

## Ссылки

- `docs/acceptance/2026-12-11-aistudio-registry/` — evidence 8.1/8.2 (SW-проба).
- `docs/acceptance/2026-12-11-aistudio-smoke/` — evidence 8.3 (после прогона).
