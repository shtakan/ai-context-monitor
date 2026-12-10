# SESSION HANDOFF — 2026-12-10 — Qwen audit backlog, фаза 1

Решение по контексту: **продолжать в новом чате с этим handoff.** Причина:
следующая фаза (DOM-фикстуры) — самая «прожорливая» по чтению файлов, а текущая
сессия уже прошла релизы и console-hygiene. Точные SHA и правила — ниже.

## 1. Состояние репозиториев

| Репозиторий | Ветка | HEAD | Версия | Что в HEAD |
| --- | --- | --- | --- | --- |
| `ai-context-monitor` | `main` | `e198614` | 2.4.7 (released) | STATE: coverage workflow validated |
| `deepseek-monitor-desktop` | `main` | `6f746f0` | 1.3.12 | rustfmt updater.rs |
| `google-ai-monitor` | `master` | `7b3ae4e` | 1.2.12 | rustfmt updater.rs |

Рабочие папки:

- `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean` — расширение (здесь работаем).
- `C:\Users\oleg\Desktop\~AI~\ai-desktop-app` — DeepSeek.
- `C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app` — Google.

Незакоммиченного нет. Релизы на паузе до отдельного решения.

## 2. Что закрыто в этой сессии

- **Расширение 2.4.7** — выпущено: commit `39d08ff`, tag `v2.4.7`, GitHub Release
  (4 ассета, Release ZIP #63 success), **AMO 2.4.7 public** (0 errors / 5 warnings).
  Lint #689/#693 зелёные.
- **Desktop 1.3.12 / 1.2.12** — выпущены: `4eda5c2` / `0e6146a`, tags `v1.3.12` /
  `v1.2.12`; MSI `cede76ca…91e6` / `1fce9dbb…cc63`; подписи minisign проверены,
  canary 5→25→100, **E2E установки PASS** (registry `DisplayVersion`).
  Инцидент: параллельный canary-100 для DS взял google-манифест — исправлен
  повторной загрузкой DS-манифеста; проверять endpoint по `version+sha`, не только
  по `rollout`.
- **Desktop CI** — `Build` был красным на `cargo fmt --check`; rustfmt применён
  (`6f746f0` / `7b3ae4e`), **Build #19 и Lint зелёные** в обоих.
- **Console-hygiene** — два батча:
  - `21ea53a`: страж `tests/no-bare-console-log.test.js` + allow-list; 24 точки
    SW/ISOLATED → `debugLog('log', …)`;
  - `df1af8f`: MAIN-мир, 78 точек в 15 файлах → локальные alias-гейты
    `aiCm*Log` → `aiCmPageLog` (utils/debug.ts; гейт `aiCmDebug` или чекбокс,
    в тестах — fallback `console.log`). Страж расширен на MAIN; allow-list 51
    запись. Гейты: 341/5122/7, tsc 0, eslint 0/0, arch 7/240/0.
- **Qwen audit backlog** — план утверждён и Фаза 1 закрыта:
  - `docs/decisions/2026-12-qwen-audit-backlog.md` (`e808e4c`) — порядок фаз,
    stop-условия;
  - `coverage.yml` — ratchet с issue и step summary; `tools/coverage-summary.mjs`;
    baseline **86,10 / 73,96 / 93,19** в `docs/TESTS.md`;
  - `Coverage #2` — **success** (`9cf5b6a`). Урок: `tools/*` в `.gitignore`;
    новый трекаемый инструмент требует negation + `git add -f` (первый прогон
    Coverage #1 упал именно на отсутствии файла в CI).

## 3. Следующая задача — Фаза 2: weekly DOM-фикстуры

План: `docs/decisions/2026-12-qwen-audit-backlog.md`, раздел «Фаза 2».

Порядок:

1. **Корпус** `tests/fixtures/dom/<platform>/<case>.json` — выход существующего
   `tools/ai-cm-dom-snapshot-collector.js` (`meta`, `bodyOuterHTML`,
   `bodyInnerText`, `counts`). Лимит ~5 МБ, только синтетика/вычищенные данные.
2. **Раннер** `tools/dom-replay.mjs`: jsdom + реальные адаптеры через
   `tests/helpers/adapter-direct.js`; выход — export-like JSON (`messages`, роли,
   counts, `roleHash`). Новый инструмент не забыть: negation в `.gitignore` +
   `git add -f`.
3. **Golden** рядом с кейсами, сравнение через `tools/accept-compare.js` (K1/K2),
   отчёт `dom-replay-report.json`.
4. **Workflow** `.github/workflows/dom-fixtures.yml`: weekly + `workflow_dispatch`,
   artifact, issue при drift (образец — `audit.yml`).
5. **Пилот: Qwen + Gemini.** Остальные платформы — после зелёного пилота.

Stop-условия: адаптер требует сети/расширения — фиксируем ограничение, live-сеть
в CI не тащим; персональные данные в фикстуры не попадают.

Что уже есть: коллектор, `accept-compare`, direct-import harness адаптеров,
10 HTML-фикстур (Gemini UI, GSA). Чего нет: replay-раннера, корпуса DOM и
workflow.

## 4. Очередь после Фазы 2

- **Фаза 3** — профайлер `extractMessages`/`countMessages`/`getFullDialogText`;
  вынос в `base-adapter` только при ≥3 повторениях и ≥30 % времени, иначе ADR
  «no-go» с цифрами.
- **Фаза 4** — политика `core/<platform>/`: новые файлы сразу в подкаталог,
  перенос кластера — при следующем касании платформы; big-bang 68 файлов не делаем.
- Внешнее: GitHub Support #5127064 (purge `refs/pull/1..12`; на 2026-12-10 все
  12 refs ещё доступны), CWS/Edge (внешний блок), Windows 11 E2E (опционально).

## 5. Гейты и команды

```powershell
npm test
npx tsc --noEmit
npm run lint:strict
npm run lint:baseline
npm run lint:arch
npm run build:prod
npm run check:size
npm run catch:repin          # после правок catch-строк
npx jest tests/docs-hygiene.test.js --coverage=false
npm run test:coverage        # thresholds + coverage summary
```

## 6. Ограничения

- Релизы — только по явному «да»; коммиты/теги/push — по команде владельца.
- Не понижать `coverageThreshold`; регресс закрывается тестами.
- Не мержить старые ветки/клоны: CI-гард ловит `docs/videos` (Lint).
- DOM-фикстуры: без личных чатов, ключей, email; размер корпуса держать малым.
- `tools/*` игнорируется: для новых инструментов — negation в `.gitignore` и
  `git add -f`, иначе CI их не увидит.

## 7. Итог Фазы 2 (2026-12-10)

Фаза 2 закрыта в рабочем дереве, **без коммита** (по правилу — только по
команде владельца):

- корпус `tests/fixtures/dom/` — Qwen 4 + Gemini 3 кейса, collector-формат,
  synthetic, ~12 КБ; golden рядом (`<case>.golden.json`), K1/K2;
- `tools/dom-replay.mjs` — jsdom + direct-import адаптеры + реальный
  `AiCmExportBuilders`; отчёт `dom-replay-report.json` (gitignored);
- `tests/dom-replay.test.js` — PR-гейт + гигиена корпуса;
- `.github/workflows/dom-fixtures.yml` — weekly + dispatch, artifact, issue;
- `docs/TESTS.md`, `tests/fixtures/dom/README.md`, `STATE.md`,
  `docs/decisions/2026-12-qwen-audit-backlog.md` обновлены;
- гейты: Jest **342/5124/7**, tsc 0, eslint 0/0, arch 7/240/0, build:prod
  53 `.js`, size OK, coverage 86,10 / 73,96 / 93,19.

Следующая — **Фаза 3** (профайлер `extractMessages`/`countMessages`/
`getFullDialogText`), только после подтверждения Фазы 2 владельцем.

## 8. Итог Фазы 3 (2026-12-10)

Фаза 3 закрыта, решение **no-go**, код продукта не менялся:

- `tools/adapter-profile.mjs` — jsdom-лента 50 сообщений на платформу,
  8 адаптеров, 25 замеров + instrumented-доли; отчёт
  `adapter-profile-report.json` (gitignored);
- `tests/adapter-profile.test.js` — smoke-тест профайлера;
- `docs/audits/2026-12-base-adapter-profile.md` — цифры и решение;
- base-хелперы: `_getTextContent` 0 вызовов, `_safeQuerySelector` 0,
  `_safeQuerySelectorAll` только Qwen (2,68 %); `_cleanText` — 2 активных
  адаптера (4,09 / 13,51 %); текст ≥30 % только у ChatGPT (70,20 %) и
  DeepSeek (53,18 %), реализации разные;
- гейты: Jest **343/5125/7**, tsc 0, eslint 0/0, arch 7/240/0, build:prod
  53 `.js`, size OK, coverage 86,10 / 73,96 / 93,19.

Следующая — **Фаза 4** (политика `core/<platform>/`, без big-bang) после
подтверждения Фазы 3 владельцем. Коммит Фазы 3 — `da562ff`.

## 9. Итог Фазы 4 (2026-12-10)

Фаза 4 закрыта, переносов файлов нет:

- `ARCHITECTURE_STANDARDS.md` — раздел «Группировка `core/` по платформам»:
  новые платформенные файлы в `core/<platform>/`, shared-файлы остаются
  плоскими, перенос кластера — только при следующем касании платформы;
- `tools/architecture-lint.mjs` — правило `core-platform-subdir`: новый плоский
  `core/<platform>-*` падает; 34 существующих пути заморожены allow-list'ом
  после переноса Qwen;
- `tests/architecture-lint-rules.test.js` — 3 теста правила;
- Qwen-кластер перенесён в `core/qwen/` в Clean core Phase 1;
  big-bang 68 файлов не делали;
- гейты: Jest **343/5128/7**, tsc 0, eslint 0/0, arch **8/240/0**,
  build:prod 53 `.js`, size OK, coverage 86,10 / 73,96 / 93,19.

## 10. Clean core Phase 1 (Qwen move-only)

- `core/qwen/intercept.ts`, `files.ts`, `pagination.ts`, `dualrun.ts` —
  перенесены из плоского `core/`;
- обновлены импорты, `build.mjs`, `tsconfig`, eslint, arch-lint allow-list/regex,
  тесты и catch/console-пины;
- регистрация `ai-cm-qwen-intercept-v5`, снимаются v1..v4;
- Qwen goldens 4/4; Qwen-тесты 35 suites / 671 passed; общий прогон
  343 suites / 5128 passed;
- поведение не менялось; Chrome smoke — на приёмке после Phase 5.

## 11. Clean core Phase 2 (registry-driven проводка)

- `core/platforms/registry.json` — SSOT: Qwen descriptor (id, matches,
  registrationId v5, unregisterIds, scripts, entry, runAt/world);
- `core/platforms/registry.ts` — generated-снимок без import'ов;
  `tools/gen-platform-registry.mjs` + `npm run gen:check`;
- `core/background.ts` — цикл по `PLATFORM_REGISTRY` вместо Qwen-блока;
  `build.mjs` выводит `MAIN_INTERCEPTS` и runtime-файлы из registry;
- `tsconfig`/eslint — wildcard-пути; `gen:check` добавлен в `lint.yml`;
- Qwen goldens 4/4; общий прогон 344 suites / 5130 passed.

## 12. Clean core Phase 3 (типизированный контракт)

- `core/platforms/runtime.ts`: `PlatformRegistration`, `PlatformRuntime`,
  `platformRuntimes()` — чистый descriptor → registration маппинг;
- `core/background.ts`: `platformRuntimes(PLATFORM_REGISTRY)` вместо ручного
  `js[]`-литерала; `registerSafe` принимает `PlatformRegistration`;
- `tests/platform-registry.test.js`: drift + descriptor → registration;
  `qwen-provider-wiring` проверяет registry/runtime, а не литералы background;
- Qwen goldens 4/4; общий прогон 344 suites / 5131 passed; arch 8/242/0.

## 13. Clean core Phase 4 (Qwen snapshot spike)

- **no-go**; продуктовый код не менялся;
- `tools/qwen-snapshot-spike.mjs`: legacy vs pass-cache vs snapshot на
  50/200/500 сообщениях;
- pass-cache уже 1,99–2,24× против legacy; отдельный snapshot 1,04–1,08×,
  меняет exact-count семантику;
- решение: оставить `aiCmAdapterPassGet/Text`; audit:
  `docs/audits/2026-12-qwen-snapshot-spike.md`.

## 14. Clean core Phase 5 (подготовка приёмки)

- `docs/acceptance/QWEN-PILOT-SMOKE.md` — P0–P10, evidence, stop-условия;
- `tools/qwen-pilot-probe.js` — page probe: snapshot/watch/exportSnapshot;
- `tools/qwen-pilot-sw-probe.js` — SW probe: registration v5, scripts order,
  старые id, manifest 2.4.7;
- ручной Chrome smoke ещё не выполнен; расширение на Gemini — только после
  PASS.
