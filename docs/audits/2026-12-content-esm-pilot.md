# Content ESM pilot (2026-12-12)

Статус: **пилот завершён, решение — go для модулей, импортируемых только из
`content.ts`; no-go для импорта в classic-модули без их собственной ESM-миграции.**

Roadmap: `docs/decisions/2026-12-architecture-hardening-roadmap.md`, шаг 4
(content ESM-strangler). Цель волны — заменить общий лексический скоуп
content-бандла явными импортами по модулям, не меняя поведение.

## Что мигрировано

| Модуль | Было | Стало |
|---|---|---|
| `core/content-diag.ts` | classic, общий скоуп | ESM: `handleAiCmDiag`, `applyDebugLogs`; импорт в `content.ts` |
| `core/content-snapshot-policy.ts` | classic + `window.AiCmContentSnapshotPolicy` | ESM: `resolveSnapshotPolicy`; UMD-мост удалён |

Из `manifest.content_scripts[0].js` удалены две строки; исходники втягиваются
статическими import'ами и бандлятся esbuild один раз. `content.ts` остаётся
последним classic-модулем, MAIN-перехватчики не затрагивались.

## Замер

Baseline — content-бандл после шага 2 (reconciliation):

```text
content.js 409 666 / 412 000, headroom 2 334
```

После пилота:

```text
content.js 409 574 / 412 000, headroom 2 426
```

Итог: **−92 байта**, headroom вырос на 92 байта. Промежуточные точки:

- после `content-diag`: 409 698 (+32 — модульная обёртка);
- после `content-snapshot-policy`: 409 574 (−124, снят UMD-мост и
  tree-shaken `module.exports`-хвост).

## Что показал третий кандидат

`core/content-threshold-policy.ts` — чистая политика, но её вызывают
`content.ts`, `content-autoexport.ts`, `content-qwen.ts` и `widget.ts`.
Добавление import в `widget.ts` превращает classic-модуль в ES-модуль: его
top-level объявления (`getServiceKey`, `computeEffectiveLimit`) перестают быть
глобальными, и `tsc` падает в `content-metrics.ts`/`content-publish.ts`.

Вывод: **no-go** на импорт в classic-модуль без его собственной ESM-миграции
или явного DI/state-плана. Модуль откачен; это не регресс, а зафиксированная
граница волны.

Четвёртый кандидат, `core/content-metric-diag.ts`, имеет единственного
потребителя — `content.ts`, но читает глобальное состояние (`baseComplete`,
`baseCount`, `lastBounded`, `lastThreadId` и т.п.) и требует импорта
`aiCmDiagLine`. После переноса content вырос с 409 574 до **409 737 (+163
байта)**: модульная обёртка и import-binding дороже 2 КБ исходника. Откачен по
правилу «один модуль = замер».

Итог: чистые модули с единственным потребителем `content.ts` и без глобального
состояния закончились. Дальше — только DI/state-spike.

## Поведение и гейты

- Jest: 346 suites / 5177 passed / 7 skipped.
- tsc default / strict / lint:unused — 0.
- ESLint, architecture-lint — 0.
- build + build:prod OK; size — см. выше.
- `gen:check`, `catch:repin`, `repin-console-allow` — OK.

## Решение

**Go** для модулей, которые импортируются только из уже-ESM `content.ts`
(чистые политики, диагностика, форматтеры). Перенос каждого — отдельный коммит с
замером `check:size`.

**No-go** для механического импорта в classic-модули (`widget.ts`,
`content-autoexport.ts`, `content-qwen.ts`, `content-publish.ts`,
`content-resync.ts`, `content-observer.ts`, `content-url.ts`,
`content-model.ts`) без DI/state-плана: они делят общее состояние content.ts, и
import превращает их в модули, ломая глобальные объявления.

## Следующие шаги (если волна продолжается)

1. Мигрировать ещё чистые модули, у которых единственный потребитель —
   `content.ts`.
2. Для stateful/classic-кластера — отдельный spike на 1 модуль с явным
   host-интерфейсом (какие состояния/колбэки передаются) и замером риска.
3. `content.ts` — последним, после того как большинство модулей станет ESM.

## Откат

Один коммит: вернуть две строки в `manifest.json`, убрать импорты и `export`,
восстановить UMD-мост `content-snapshot-policy`. Runtime-id и регистрации не
затрагиваются.
