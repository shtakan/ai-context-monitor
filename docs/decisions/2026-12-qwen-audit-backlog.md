# План — Qwen Code audit backlog (отложенные пункты)

Дата: 2026-12-10. Статус: **план утверждён, реализация по фазам**.
Источник: `docs/audits/2026-12-09-qwen-code.md`, раздел «Что отложено».
Релизы на время работ приостановлены; изменения идут в `main` маленькими
коммитами, по одной фазе.

## Контекст

Внешний аудит Qwen Code оставил четыре пункта. Разведка 2026-12-10 (read-only)
показала, что пункты разного класса:

| Пункт | Факт | Класс |
| --- | --- | --- |
| Группировка `core/` | 68 плоских файлов; пути перечислены в `manifest.json`, `build.mjs`, `js[]` регистраций, `package-source.mjs` и тестах | механический рефакторинг |
| Общий pipeline в `base-adapter` | 187 строк, только `_getTextContent`/`_safeQuerySelector(All)`/`countMessages`; адаптеры принципиально разные (DOM vs история) | измерение |
| Weekly DOM-фикстуры | есть коллектор `tools/ai-cm-dom-snapshot-collector.js`, `accept-compare`, 10 HTML-фикстур; нет replay-раннера и workflow | инфраструктура |
| Coverage-ratchet адаптеров | direct-import A1–A5 сделаны, per-file thresholds в `package.json`, weekly `coverage.yml` есть | закрытие контура |

## Решение

Порядок: **1) coverage-контур → 2) DOM-фикстуры → 3) профайлер base-adapter →
4) политика группировки `core/`**. Каждая фаза — отдельный коммит и гейты;
следующая начинается после подтверждения предыдущей.

### Фаза 1 — coverage-контур (закрыть долг, без нового кода продукта)

- `coverage.yml`: убрать устаревший комментарий про 5,07 %, публиковать
  summary в `$GITHUB_STEP_SUMMARY`, при падении thresholds создавать/обновлять
  issue (образец — `audit.yml`), при зелёном прогоне закрывать его.
- Зафиксировать baseline: **86,10 % st / 73,96 % br / 93,19 % fn** (2026-12-10,
  A1–A5). Правило: порог не снижаем; новый адаптер получает запись в
  `coverageThreshold`.
- `docs/TESTS.md`: короткая секция «Coverage ratchet» с командой и правилом.
- Гейты: `npm run test:coverage`, docs-hygiene, `actionlint`-совместимость
  (YAML проверяется глазами + прогоном workflow_dispatch после пуша).

### Фаза 2 — weekly DOM-фикстуры (основная ценность)

Статус: **закрыта 2026-12-10**. Пилот Qwen + Gemini, 7 кейсов; live-сеть
в CI не тянется.

1. Формат корпуса: `tests/fixtures/dom/<platform>/<case>.json` — выход
   коллектора (`bodyOuterHTML`, `bodyInnerText`, `counts`, `meta`).
   Лимит корпуса ~5 МБ; только синтетика или вычищенные данные (без личных
   чатов, ключей, email).
2. `tools/dom-replay.mjs`: jsdom + реальные адаптеры через существующий
   `tests/helpers/adapter-direct.js`; на выходе export-like JSON
   (`messages`, роли, counts, `roleHash`).
3. Golden-эталоны рядом с кейсами; сравнение через `accept-compare` (K1/K2),
   отчёт `dom-replay-report.json`.
4. `.github/workflows/dom-fixtures.yml`: weekly + `workflow_dispatch`,
   artifact с отчётом, issue при drift (по образцу `audit.yml`).
5. Пилот: **Qwen + Gemini**. Остальные платформы — после зелёного пилота.
   Stop-условие: если jsdom не воспроизводит адаптер (нужны сеть/расширение),
   фиксируем ограничение в отчёте и не тащим live-сеть в CI.

Реализация 2026-12-10:

- корпус `tests/fixtures/dom/` — 4 кейса Qwen (basic, reasoning+MCP,
  legacy-селекторы, контейнер-узел) + 3 кейса Gemini (turn-container, fallback,
  data-turn); коллектор-формат, `meta.synthetic: true`, ~12 КБ;
- `tools/dom-replay.mjs` — jsdom + `tests/helpers/adapter-direct.js` + реальный
  `AiCmExportBuilders`; выход `schema/platform/case/domSha256/messages/model/
  counts/roles/roleHash`, сравнение с `<case>.golden.json` через K1/K2;
- `tests/dom-replay.test.js` — тот же прогон в `npm test` + гигиена корпуса
  (5 МБ, синтетичность, нет email/ключей/Bearer);
- `.github/workflows/dom-fixtures.yml` — weekly (Mon 06:30 UTC) +
  `workflow_dispatch`, artifact, issue при drift, закрытие при зелёном;
- `docs/TESTS.md`, `tests/fixtures/dom/README.md`, `package.json`
  (`dom:replay`, `dom:replay:update`, devDependency jsdom).

Ограничение jsdom: `innerText` не реализован, Qwen идёт структурным фолбэком
(`_innerTextFallback`), `bodyInnerText` коллектора в replay не используется.
Это зафиксировано в README корпуса; на поведение адаптера в браузере не влияет.
Наблюдение (не фикс фазы 2): `qwen/reasoning-mcp` фиксирует текущее поведение,
при котором `hiddenReasoning` включает текст вложенной `tool-status-card`;
кандидат на отдельную задачу, golden пока пин.
Гейты: Jest **342/5124/7**, tsc 0, eslint 0/0, arch 7/240/0,
build:prod 53 `.js`, size OK, coverage **86,10 / 73,96 / 93,19**.

### Фаза 3 — профайлер `base-adapter` (решение по данным)

Статус: **закрыта 2026-12-10, no-go**. Код продукта не менялся.

- Замер `extractMessages` / `countMessages` / `getFullDialogText` по адаптерам
  на DOM-фикстурах и, где доступно, на живых страницах.
- Критерий выноса в базу: шаг повторяется ≥3 раз и даёт ≥30 % времени
  extraction. Иначе — ADR «no-go» с цифрами, код не трогаем.
- Deliverable: `docs/audits/2026-12-base-adapter-profile.md` + решение.

Реализация 2026-12-10:

- `tools/adapter-profile.mjs` — jsdom-лента 50 сообщений на платформу, реальные
  адаптеры, 25 замеров + instrumented-доли; отчёт
  `adapter-profile-report.json` (gitignored), smoke-тест
  `tests/adapter-profile.test.js`;
- base-хелперы: `_getTextContent` — 0 вызовов, `_safeQuerySelector` — 0,
  `_safeQuerySelectorAll` — 1 вызов/extract только у Qwen (2,68 % времени);
- `_cleanText` — 2 активных DOM-адаптера (Gemini 4,09 %, AI Studio 13,51 %),
  у Claude/Perplexity DOM-заглушки без вызовов;
- текстовое извлечение — 4 адаптера, но ≥30 % только у ChatGPT (70,20 %) и
  DeepSeek (53,18 %); реализации разные (markdown/reasoning/clone);
- итог: ни один кандидат не набирает ≥3 адаптера и ≥30 % одновременно;
  общий pipeline не выносим, `base-adapter` оставляем как есть.
  Гейты: Jest **343/5125/7**, tsc 0, eslint 0/0, arch 7/240/0,
  build:prod 53 `.js`, size OK, coverage 86,10 / 73,96 / 93,19.

### Фаза 4 — группировка `core/` (политика, не big-bang)

Статус: **закрыта 2026-12-10**. Big-bang нет; Qwen-кластер перенесён в
`core/qwen/` в Clean core Phase 1; следующие кандидаты — Gemini и DeepSeek.

- `ARCHITECTURE_STANDARDS.md`: новые файлы платформы создаются в
  `core/<platform>/`; перенос существующего кластера — только вместе со
  следующим касанием платформы, отдельным коммитом.
- Первый перенос — Qwen (4 файла), выполнен 2026-12-10.
- Big-bang перенос 68 файлов **не делаем**: риск конфликтов и нулевая
  пользовательская ценность, рекомендация самого аудита.

Реализация 2026-12-10:

- `ARCHITECTURE_STANDARDS.md` — раздел «Группировка `core/` по платформам»:
  список платформ, shared-исключения, порядок переноса;
- `tools/architecture-lint.mjs` — правило `core-platform-subdir`: новый
  плоский `core/<platform>-*` падает, 34 существующих пути заморожены
  allow-list'ом; подкаталоги и shared-файлы проходят;
- `tests/architecture-lint-rules.test.js` — 3 теста правила (плоский ловится,
  подкаталог/shared/замороженный проходят);
- переносов файлов нет — только политика и guard; `big-bang` не делали.
  Гейты: Jest **343/5128/7**, tsc 0, eslint 0/0, arch **8/240/0**,
  build:prod 53 `.js`, size OK, coverage 86,10 / 73,96 / 93,19.

## Stop-условия

- Любая фаза ломает гейты (`npm test`, tsc, eslint, arch, build, size) —
  откат коммита, разбор, продолжение только после зелёного.
- DOM-фикстуры требуют реальных сетевых запросов — стоп, только offline.
- Профайлер не даёт воспроизводимых цифр — фиксируем ограничение, не выносим.

## Гейты каждой фазы

`npm test`, `npx tsc --noEmit`, `npm run lint:strict`, `npm run lint:baseline`,
`npm run lint:arch`, `npm run build:prod`, `npm run check:size`,
`npx jest tests/docs-hygiene.test.js --coverage=false`.

## Журнал

- 2026-12-10 — план утверждён; начата Фаза 1.
- 2026-12-10 — Фаза 1 закрыта: coverage ratchet, baseline, `docs/TESTS.md`.
- 2026-12-10 — Фаза 2 закрыта: корпус Qwen+Gemini, `dom-replay.mjs`,
  golden K1/K2, PR-гейт и weekly workflow; live-сеть не используется.
- 2026-12-10 — Фаза 3 закрыта: `adapter-profile.mjs`, 8 адаптеров, 50
  сообщений; решение **no-go** (нет шага ≥3 адаптера и ≥30 %), код не менялся.
- 2026-12-10 — Фаза 4 закрыта: политика `core/<platform>/` + arch-lint guard
  `core-platform-subdir`; 38 плоских путей заморожены, big-bang нет.
- 2026-12-10 — Clean core Phase 1: Qwen-кластер (4 файла) перенесён в
  `core/qwen/`, allow-list сокращён до 34; поведение и goldens не менялись.
