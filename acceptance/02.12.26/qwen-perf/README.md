# P1 Qwen/Firefox — evidence (2026-12-02)

Живой замер Qwen на Firefox и Chrome: чат `56131c00` (376 сообщений,
~4.1 МБ), сборка `dist-firefox` / `dist`, `aiCmPerf=1` + `aiCmDebug=1`.
Исторические `PLAN.md` и `summary.md` не переписаны — это исходные документы
замера; ниже индекс и пояснения.

## Что лежит здесь

| Файл | Назначение |
|---|---|
| `PLAN.md` | план P1: гипотезы, baseline, методика A/B |
| `summary.md` | результаты: Firefox 12 943 → 3 482 мс, Chrome 3 809 → 1 337 мс |
| `perf-report.mjs` | разбор console-логов (Firefox text / Chrome JSON), окно + steps |
| `profile-report.js` | разбор Firefox-профиля (self/inclusive) |
| `inspect-profile.js`, `inspect2.js`, `inspect3.js` | вспомогательная инспекция профиля |
| `callers-stat.js`, `heavy-stat.js`, `node-diag-stat.js` | статистика вызовов/узлов |
| `smoke-perf-gate.js` | jsdom-проверка perf-гейта |
| `ff-run-c1.log` … `ff-run-k1.log` | ключевые Firefox-прогоны (C1–K1) |
| `chrome-run-a1.json` | Chrome CDP console dump |
| `report-chrome-a1.txt` | читаемый отчёт Chrome |
| `ff-baseline-report.txt`, `chrome-baseline-report.txt` | baseline Stage 19 |
| `chrome-qwen-p1-2026-12-02.png` | скриншот бейджа Chrome |

## Как читать

```powershell
node .\perf-report.mjs .\ff-run-j1.log
node .\perf-report.mjs .\chrome-run-a1.json
node .\profile-report.js <profile.json.gz>
```

`perf-report.mjs` печатает окно `qwen-payload-shape → qwen-history emit`,
`[AI CM][perf] qwen.extract` и разбивку `steps=`.

## Новая in-product метрика (2026-12-06)

В `core/qwen-intercept.ts` добавлен `applyMs` — длительность MAIN-пути
`applyHistoryPayload` (payload → history emit), измеренная через
`performance.now()`. Поле пишется в существующий diag:

```
[AI CM][diag] qwen-history ... event=emit ... applyMs=123.4 ...
```

Метрика появляется только при `sessionStorage.aiCmDebug='1'` (как и весь
`diagTag`), поэтому в production не создаёт лишнего лога. `perf-report.mjs`
печатает её отдельной строкой. Она дополняет `aiCmPerf` адаптера
(`extractMessages`) и не меняет поведение.

## Что не закоммичено

Полные экспорты чата (3 × 678 КБ) и сырой Firefox-профиль
(`Firefox 2026-12-02 15.43 profile.json.gz`, ~12 МБ) остаются вне
репозитория: там пользовательский текст и большой бинарный артефакт.
Они лежат в исходном архиве `C:\Users\oleg\Desktop\Prompts\acceptance\02.12.26\qwen-perf\`.
