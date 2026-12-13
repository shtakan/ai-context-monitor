# Wave 4: остатки аудита (2026-12-12/13)

Статус: **выполнено.** Основание — `docs/audits/2026-12-12-project-audit.md`,
остатки после Волн 1–3.

## 1. Retry/stream-скелет (`95b780e`)

В `utils/intercept-common.ts` добавлены:

- `createRetryBackoff({ baseMs=30000, factor=2, capMs=120000 })` —
  один таймер, `schedule(fn)`, `clear()`, `delay()`; задержка удваивается
  сразу после планирования (как в прежнем коде).
- `consumeStream(resp, { onText, onDone, onError, onCallbackError,
  decodeOptions })` — clone → reader → TextDecoder, без финального flush
  (поведение прежнее), не бросает синхронно.

Claude и Perplexity переведены на оба хелпера:

- сохранены точные логи, причины `после стрима` / `после стрима (err)`,
  convId-guard Claude, обработка ошибок parse/read;
- удалены дублирующиеся read-loop и retry-контроллеры;
- Perplexity больше не держит никогда не читаемый `chunks`.

Тесты: 12 unit-сценариев (`tests/intercept-common.test.js`) + все
Claude/Perplexity/GSA-сьюты (239+285 тестов). Qwen/GSA-перехватчики не
трогались.

## 2. Индекс архивов (`6a8f580`)

- `aiCmArchiveIndex` — отсортированный массив convId без префикса
  `aiCmArchive:`.
- Импорт архива добавляет id в тот же storage patch; удаление убирает id.
- `aiCmListArchiveSourceKeys` больше не использует `getKeys` и не читает
  тела архивов: сначала индекс; если его нет — один `get(null)` для
  миграции, запись индекса, дальше только индекс.
- Тесты: импорт/удаление/листинг без `get(null)`/однократная миграция.
- `options.js` **75 659 / 76 000** (headroom 341).

## 3. Coverage-полы для core (`43a335c`)

Добавлены в `collectCoverageFrom` и `coverageThreshold`:

| Файл | Stmts | Branch | Funcs | Floors (st/br/fn/line) |
|---|---:|---:|---:|---|
| `core/platforms/reconcile.ts` | 100 | 92,85 | 100 | 95/89/95/95 |
| `core/platforms/runtime.ts` | 97,82 | 100 | 75 | 94/95/70/94 |
| `core/qwen/pagination.ts` | 100 | 93,93 | 100 | 95/90/95/95 |
| `core/qwen/dualrun.ts` | 97,16 | 73,91 | 100 | 94/70/95/94 |
| `core/aistudio/dualrun.ts` | 93,38 | 81,45 | 100 | 90/78/95/90 |
| `core/metrics-dualrun.ts` | 85,81 | 66,66 | 76,92 | 82/63/73/82 |

Итог coverage: **88,18 % statements / 76,62 % branches / 93,77 % functions**.

Stage-модули (`content-threshold-policy`, `content-snapshot-policy`,
`content-model`, `content-observer`) не добавлены: их тесты используют
source-eval harness и реальный модуль не импортируют (0 %), а `state.ts`
имеет 9 % functions — meaningful floor невозможен. Это зафиксировано, а не
замаскировано.

## 4. Dependabot (`43a335c`)

Для npm и github-actions добавлен `ignore` на `semver-major`. Причина:
Dependabot открыл PR на `@babel/parser` 7→8 и `actions/*` 4→7; Lint в таких
PR красный, но `main` это не блокирует. Мажоры теперь требуют ручного
решения, а не шумят.

## 5. Гейты

```text
Jest        350 suites / 5245 passed / 7 skipped
coverage    88.18 % st / 76.62 % br / 93.77 % fn
tsc         default / strict / strict-core / unused — 0
eslint      0
arch        8 / 255 / 0
content     399 415 / 412 000 (headroom 12 585)
background   37 138 / 63 000 (headroom 25 862)
options      75 659 / 76 000 (headroom 341)
```

## 6. Известные ограничения

- Options headroom 341 B — следующая правка страницы настроек требует
  упрощения или отдельного решения по бюджету.
- Core-модули, живущие только в concat-бандле, не получают coverage-полов
  без перевода их тестов на реальный импорт.
- Worker-warning полного Jest остаётся из других lifecycle-тестов.

## 7. Откат

Каждый пакет — отдельный коммит: вернуть inline retry/read-loop, убрать
индекс и вернуть `getKeys/get(null)`, убрать floors/ignore.

## 8. Пост-фикс остаточных ограничений (2026-12-13)

- **Options budget:** 76 000 → **78 000**. Причина: archive index +
  storage error reporting съели старый запас (оставалось 341 B); страница
  настроек не на стартовом пути. Content/SW бюджеты не менялись.
  Текущий `options.js` — 75 659 / 78 000 (headroom 2 341).
- **`content-threshold-policy.ts` переведён на ESM** и импортируется из
  `content.ts`; из manifest удалён. Это дало −238 B content и позволило
  тестам импортировать реальный модуль.
- **Stage-тесты `threshold-policy` и `snapshot-policy` переведены с
  source-eval на прямой `require` TS-модуля** — V8 coverage теперь
  атрибутируется файлам.
- **Coverage-полы добавлены:**
  - `content-threshold-policy.ts` — измерено 100 / 94,91 / 100 / 100,
    полы 95/90/95/95;
  - `content-snapshot-policy.ts` — измерено 98,9 / 90,9 / 100 / 98,9,
    полы 95/87/95/95.
- **Worker-warning:** `--detectOpenHandles` по всему сюиту чист (350
  suites, 186 с, ни одного handle). Предупреждение в параллельном прогоне —
  teardown воркеров Jest, а не утечка продукта; код не менялся,
  ограничение снято как non-actionable.
- **`content-model.ts` / `content-observer.ts`** остаются без coverage-полов:
  source-eval harness и stateful-DI no-go; это осознанно.

Итоговые метрики: **350 suites / 5 248 passed / 7 skipped**, coverage
**88,6 % statements / 77,32 % branches / 94,03 % functions**, content
399 177 / 412 000, options 75 659 / 78 000.
