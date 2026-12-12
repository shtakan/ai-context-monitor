# Claude clean-core (Phase 9.1+)

Статус: **9.1, 9.2 и 9.3 — PASS (2026-12-11/12); D5 fixed+verified.**

## Инвентарь

- Регистрация: id `ai-cm-claude-intercept-v2`, `world: MAIN`, `runAt: document_start`,
  `allFrames: false`, matches `https://claude.ai/*`.
- 2 скрипта: `utils/debug.js` + бандл `core/claude/intercept.js`
  (ESM-перехватчик: import'ы `utils/intercept-common.ts`, `utils/events.ts` —
  поэтому это **bundle-entry**, а не classic-скрипт).
- Было: один `core/claude-intercept.ts` (~110 КБ) в `MAIN_INTERCEPTS` build.mjs.

## Волны

### 9.1 — SSOT + wiring

**Статус: PASS 2026-12-11.** Evidence: `docs/acceptance/2026-12-11-claude-registry/p0-registry.json`
— SW-проба `allPassed: true`, id v2, 2 скрипта, v1 снят, Qwen/Gemini/DeepSeek/AI Studio целы.

- `claude` добавлен в `core/platforms/registry.json`: id v2, 2 скрипта,
  `unregisterIds: ['ai-cm-claude-intercept']`.
- Ручной блок регистрации удалён из `core/background.ts`; регистрация — общим циклом.
- `platform-registry.test.js` — дескриптор Claude; `qwen-provider-wiring.test.js` R-пин
  сокращён до пяти оставшихся hardcoded-регистраций.

### 9.2 — перенос кластера

**Статус: PASS 2026-12-11** (commit `8b70c50`, id bump `f0d58c2`). Evidence — та же
SW-проба: `scripts = ['utils/debug.js','core/claude/intercept.js']`.

- `core/claude-intercept.ts` → `core/claude/intercept.ts`; относительные импорты
  пересчитаны (`../../utils/…`).
- Дескриптор получил `entry: "core/claude/intercept.ts"`; из `MAIN_INTERCEPTS`
  (build.mjs) Claude убран — entry теперь из registry.
- `scripts[]` обновлены (`core/claude/intercept.js`). Так как изменился путь в `js[]`,
  registrationId сменён **v1 → v2**, v1 добавлен в `unregisterIds` (MV3 не перечитывает
  `js[]` под старым id).
- lint: Claude убран из flat-grandfathered.
- Проверка: `tsc` (оба таргета), `jest` 345/345, `lint:arch` 0, `build` зелёный;
  dist содержит `core/claude/intercept.js` (~97 КБ).

### 9.3 — smoke

**Статус: PASS (2026-12-12).** Evidence: `docs/acceptance/2026-12-12-claude-smoke/`.

| Гейт | Результат |
| --- | --- |
| G1 холодная история | PASS (2 сообщения, 1/1, 22 токена, limit 1M, `Claude Sonnet 5`) |
| G2 live-ход | PASS (ответ «OK», бейдж 0.0% без F5) |
| G3 reasoning/thinking | N/A — отдельного reasoning-поля в экспорте Claude нет |
| G4 вложения | не прогонялся (синтетический чат без файлов) |
| G6 SPA | PASS (новый чат → поиск → назад, история не протекла) |
| G7 экспорт JSON/MD/TXT | PASS (2 сообщения, MD 1+1, TXT BOM, роли не размечены — легаси Claude) |
| G8 F5 | PASS (история и бейдж восстановлены) |
| G9 пустой чат | PASS (истории нет, бейдж «порог») |
| G10 cross-platform | PASS (aistudio/deepseek/qwen/gemini/gsa/chatgpt без изменений) |

Во время smoke найден и исправлен **D5** (общий, не Claude-специфичный): ресинк метрик
помечал `histKey` записанным, не записав историю; на холодном пути Claude это «съедало»
первую запись. Разбор: `docs/audits/2026-12-12-claude-history-dedup.md`.

Инструменты: `tools/claude-registry-probe.js`, `tools/claude-storage-probe.js`,
`tools/claude-smoke-probe.js`.

## Риски

- Любая правка `scripts[]`/`entry` = новый registrationId (MV3 не перечитывает `js[]`).
- Claude-перехватчик — единственный bundle-entry в registry; при переносе нельзя
  случайно сделать его classic (импорты не переживут `esbuild.transform`).
