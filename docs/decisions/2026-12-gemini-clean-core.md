# Gemini clean-core (Phase 6.1+)

Статус: **6.1 в работе (2026-12-11)**. Qwen-пилот принят: `docs/decisions/2026-12-clean-core-strangler.md`.

## Факты

Текущая регистрация (жёстко в `core/background.ts`):

- id `ai-cm-gemini-intercept-v20`, `world: MAIN`, `runAt: document_start`, `allFrames: false`;
- matches: `https://gemini.google.com/*` + `https://aistudio.google.com/*` (AI Studio дополнительно
  регистрируется своим `ai-cm-aistudio-intercept-v2` — пересечение существует и до refactor'а);
- 22 classic-скрипта в фиксированном порядке: debug → turns → batchexecute-parser →
  intercept-logic → hidden-scroll → diag → rpc → parse → sse → pagination → loader-scroll →
  files → payload → ingest → overlay → archive → oracle → diag-dump → spa-lifecycle →
  active-refresh → state → intercept;
- `core/gemini-intercept.js` использует `with (aiCmGeminiState)` — это classic-контракт,
  бандлить его в esbuild-entry нельзя без смены семантики.

Объём кластера: ~600 КБ, 16 `core/gemini-*`, 4 `utils/gemini-*`, 1 adapter.
Ключевые роли: `state` (namespace), `intercept` (оркестратор), `rpc`/`sse`/`parse`/`ingest`
(сеть и разбор), `files`/`payload` (вложения и текст), `loader-scroll`/`oracle`/`archive`
(полнота истории), `overlay`/`diag` (UX и диагностика).

## Волны

### 6.1 — SSOT + wiring (эта задача)

**Статус: PASS 2026-12-11.** Evidence: `docs/acceptance/2026-12-11-gemini-registry/p0-registry.json`.
Регистрация реально прогнана через registry-ветку: сняли v20 → reload → `allPassed: true`,
22 скрипта в точном порядке, Gemini-виджет после F5 показывает 37.9%.

- Добавить `gemini` в `core/platforms/registry.json`: matches, registrationId v20,
  unregisterIds v1–v19, 22 скрипта, `world: MAIN`, `document_start`.
- Сделать `entry` необязательным в схеме registry/gen/build: у Gemini нет
  bundle-входа, файлы регистрируются как classic-скрипты.
- Удалить жёсткий блок регистрации Gemini из `core/background.ts`; регистрация
  идёт общим registry-циклом.
- Поведение не меняется: тот же id, тот же `js[]`, тот же порядок.
- Приёмка: SW probe показывает `ai-cm-gemini-intercept-v20` с теми же 22 файлами;
  на Gemini виджет и адаптер живы; Qwen-регистрация не задета.
- Откат: вернуть блок в `background.ts`, убрать запись из registry.

### 6.2 — перенос кластера

**Статус: PASS 2026-12-11** (commit `1aff615`). Evidence:
`docs/acceptance/2026-12-11-gemini-registry/p1-move-v21.json`.

- 17 файлов перенесены в `core/gemini/` (имена сохранены);
- `scripts[]` → `core/gemini/gemini-*.js`, id `v20 → v21` (v20 в `unregisterIds`);
- архитектурный lint: Gemini убран из flat-grandfathered, 0 нарушений;
- SW probe: v21, 22 скрипта в точном порядке, старые id сняты, Qwen цел;
- Gemini после F5: виджет 38.7%, live-источник.

- `core/gemini-*.js` → `core/gemini/` (по образцу `core/qwen/`), обновить `scripts[]`.
- Смена путей в `js[]` требует бампа id (MV3 не перечитывает `js[]` под старым id):
  v20 → v21, v20 в `unregisterIds`.
- Глобалы `window.AiCmGemini*` не переименовываются — это контракт между файлами.

### 6.3 — приёмка Gemini

- Аналог Qwen P0–P10: регистрация, холодная история, live-SSE, reasoning,
  вложения, длинная история, SPA, экспорт, F5, пустой чат, cross-platform sanity.
- Починить SW-пробник: проверять бандл `content.js`, а не `.ts`-пути.
- Разобрать `full-history-fail Not_Found` (общий хвост с Qwen).

## Риски

- `with`-контракт Gemini исключает bundle-entry; не пытаться «оптимизировать» это в 6.1.
- Пересечение matches с AI Studio: не трогаем в 6.1, фиксируем как известное.
- Любая правка `scripts[]` = обязательный бамп `registrationId`.

## 6.3 smoke — результат 2026-12-11

G0 (регистрация) PASS, G1 (холодная история 132 хода) PASS, G2 (live-SSE) PASS,
G4 (вложения: текст включён в секцию) PASS, G6 (SPA: ходы без подмешивания) PASS.

**G7: PASS после фикса D1.** Провал в SPA-ветке (см. ниже) исправлен и
перепроверен: после F5 + SPA-возврата экспорт даёт 4 сообщения, маркер
`[FILE: pilot-note.txt]` с телом, без `partial` и без `[LOW CONFIDENCE]_`.

**D1 (data completeness, fixed 2026-12-11).** После ухода в другой чат и возврата
без F5 база пересобиралась без файловой секции и полноты. Причины и фикс:

- `sanitizeRestoredTurn()` вырезал сохранённую секцию `[FILE:]` при восстановлении
  ленты, а файловый модуль после SPA пуст → секция терялась. Теперь restore
  сохраняет текст, идемпотентность остаётся в `emitBaseSnapshot` (strip+append);
- `tape-restore` не возвращал полноту. Лента пишется только при `baseComplete`,
  поэтому теперь restore ставит `historyFullByQuiet/reachedStart`
  (`reason=tape-complete`) и пере-эмитит базу.

Проверка: `baseLen 604`, `baseComplete=true`, `lowConf=false`, маркеры в базе,
экспорт без `partial`.

Итог smoke:

| Шаг | Результат |
| --- | --- |
| G0 регистрация v20 (6.1) | PASS |
| G1 холодная история (132 хода) | PASS |
| G2 live-SSE | PASS |
| G3 reasoning | N/A — Gemini в этом сценарии не отдаёт reasoning-блок в payload |
| G4 вложения (текст в секции) | PASS |
| G5 длинная история | PASS (132 хода, reachedStart) |
| G6 SPA-переключение | PASS (после фикса D1) |
| G7 экспорт JSON/MD/TXT | PASS (TXT с ролями USER/ASSISTANT (TXT_ROLE_MARKER_SITES расширен 2026-12-11)) |
| G8 F5 | PASS |
| G9 пустой чат | PASS |
| G10 cross-platform | PASS |

Evidence: `docs/acceptance/2026-12-11-gemini-smoke/`.
