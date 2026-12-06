# P1 — производительность Qwen/Firefox на истории ~350 сообщений

Статус: **Ф1 выполнена** (гейт `aiCmPerf` + марки), Ф0 — ждёт двух live-прогонов Firefox.
Ветка/дерево: `main`, изменён только `adapters/qwen-adapter.ts` (плюс этот документ вне репозитория).
Цель: разложить синхронный бюджет `qwen-payload-shape → qwen-history emit` по фазам, доказать
доминанту профилем (Firefox Profiler) и только затем выбрать фикс. Экспорт обязан остаться
байт-в-байт: замеры поведение не меняют.

## 1. Что уже измерено (без правок кода)

Источники: `BIG-2026-11/2.4/live/ts-stage19-2026-12-01/console-export-2026-12-1_18-47-20.log`
(Firefox, лог владельца) и `chrome-console-f5.json` (Chrome, CDP). Разбор: `perf-report.mjs`,
результаты — `ff-baseline-report.txt`, `chrome-baseline-report.txt`.

| Фаза | Firefox | Chrome |
|---|---|---|
| parse chain → payload-shape | 23 мс | 24 мс |
| parse-tail + apply + snapshot + detail (MAIN) | **12 мс** | **9 мс** |
| ISOLATED listeners (синхронный `dispatchEvent`) | **7 826 мс** | **2 954 мс** |
| хвост после конца слушателя → возврат emit | **2 584 мс** | 846 мс |
| **итого payload-shape → history emit** | **10 422 мс** | **3 809 мс** |
| idle-архив после emit (та же токенизация 4 МБ) | +1 067 мс | +1 018 мс |

Внутри ISOLATED (Firefox): `extractMessages()` №1 2 526 мс, №2 2 395 мс, №3 2 419 мс,
`qwen-dom-diag` 29 мс, `aiCmCanonicalTokens(4 079 962)` 238 мс, остальное ~200 мс.
В хвосте — `extractMessages()` №4 2 482 мс (второй проход `processAndSend`, триггер не
атрибутирован).

Выводы:

1. `applyHistoryPayload`/`emitSnapshot` в MAIN — 12 мс, не виноваты.
2. ~92 % бюджета Firefox — **четыре** вызова `QwenAdapter.extractMessages()` (≈2.4 с каждый);
   в Chrome те же четыре вызова стоят 0.74–0.89 с.
3. Вызов из `core/content-process-prelude.ts:31` существует только ради строки трассы
   `svc-emit-trace`.
4. DOM виртуализирован: 171 узел из 350; сравнение «DOM vs сеть» всегда выбирает сеть.
5. Цифра STATE «Chrome ~2 с» архивом не подтверждается (3.8 с) — baseline переснимаем.
6. Архивный замер снят с `aiCmDebug=1`, а diag-режим сам раздувает адаптер
   (`qwen-adapter.ts:582-595` читает `textContent`+`innerText` по каждому узлу и текст панелей).
   Поэтому нужен A/B: diag ON (сравнимость с архивом) и diag OFF (production-цена).

## 2. Ф1: что добавлено (гейт `aiCmPerf`)

Файл: `adapters/qwen-adapter.ts` — единственная точка, где видны **все** вызовы
`extractMessages` (в `content.ts` их 24). Вставки сделаны **после** последнего
запиненного catch (строки 316/535/541), поэтому `tests/fixtures/catch-whitelist.json`
(422 записи, пин по `file:line`) не сдвинут — re-pin не потребовался.

Добавлено:

- `aiCmPerfOn()` — гейт: `sessionStorage.getItem('aiCmPerf') === '1'`; выключен → false.
- `aiCmPerfStart()` — 0 при выключенном гейте (дальше всё no-op), иначе `performance.now()`
  и номер вызова за жизнь документа.
- `aiCmPerfEnd()` — одна строка: `[AI CM][perf] qwen.extract n=… ms=… nodes=… kept=…
  dropped=… diag=0|1 caller=fn<-fn`.
- `aiCmPerfCaller()` — два кадра стека без URL (по ним ищется второй проход `processAndSend`).
- счётчики в `extractMessages` (успех и исключение).

Чтение флага поставлено в **уже существующий** `try` рядом с `diagOn` (там же читается
`aiCmDebug`), поэтому бросок `sessionStorage` не меняет поведение извлечения: марка просто
не появится. Новый `catch` не заводился — молчащие catch пинуются по `file:line`
(`tests/catch-hygiene.test.js`). Замер начинается после `_messageNodes()`: селектор-запрос
в бюджет не входит (он однократный и дешёвый), измеряется цикл по узлам.

Smoke (jsdom, вне репозитория): гейт off → `perfLines=0`, гейт on → ровно одна строка на
вызов, результат извлечения не меняется.

### Ф1b: разложение внутри `extractMessages`

Профиль Firefox (Ф2) окно не поймал (см. ниже), поэтому self-time внутри обхода снимается
своими марками: на прототип ставятся обёртки `_readableText`, `_mcpPanelsOf`, `_mcpPanelText`,
`_reasoningText`, `_detachJournal`, `_restoreJournal`. Вставки внутрь методов сдвинули бы
запиненные catch'и, поэтому обёртки живут **ниже** класса (после последней запиненной строки).
Вне вызова `extractMessages` обёртка — один `null`-check.

Строка получает поле `steps=readable:2400/750,reasoning:300/49,panels:40/376,…` — мс и число
вызовов на шаг, за один вызов `extractMessages`. Шаги **включающие** (panelText содержит
readable): читать как «сколько времени ушло на этот метод», а не как непересекающиеся корзины.
`perf-report.mjs` печатает шаги по каждому вызову и сумму.

Гейт отделён от `aiCmDebug` специально: diagnostика раздувает измеряемый адаптер, поэтому
границы (`payload-shape`, `mcp-diag`, `qwen-history emit`) берутся из `aiCmDebug`, а стоимость
`extractMessages` — из `aiCmPerf`. Это и есть A/B.

### Включение (консоль страницы, затем F5)

```js
// прогон A: границы + стоимость под diag (сравнимо с архивом)
sessionStorage.setItem('aiCmPerf', '1');
sessionStorage.setItem('aiCmDebug', '1');

// прогон B: production-цена (diag выключен, границы в логе отсутствуют)
sessionStorage.setItem('aiCmPerf', '1');
sessionStorage.removeItem('aiCmDebug');
```

Выключить: `sessionStorage.removeItem('aiCmPerf')`.

### Гейты, снятые после правки

`tsc --noEmit` 0; `eslint` 0 (файл); Jest **318 suites / 4836 passed / 7 skipped**;
`lint:arch` OK (228 файлов); `npm run build` — 53 `.js` в `dist/`; catch-hygiene 13/13 (422).

## 2б. Ф2: что дал профиль (2026-12-02 15:43)

Файл: `Firefox 2026-12-02 15.43 profile.json.gz` (11.7 МБ, processed profile, interval=1 ms).
Разбор: `profile-report.js` (self/inclusive по `shared.*` + `samples.timeDeltas`).

- Запись ~51 с, но окно **не совпало** с работой расширения: логи сняты в 15:35–15:41,
  профиль — в 15:43. Наших кадров в стеке 1 мс; `extractMessages` не попал в сэмплы.
- Что профиль всё же показал: content-процесс Qwen занят раздачей мутаций —
  `nsTArray<RefPtr<nsDOMMutationObserver>>::ApplyIf` 9.8 с, `operator==(RefPtr<nsDOMMutationObserver>…)`
  5.8 с, `ZwWaitForAlertByThreadId` 5.1 с за 51 с записи. То есть страница mutation-heavy,
  и наш observer получает те же мутации.
- Вывод: для self-time внутри обхода профиль не понадобился — его даёт `steps=` (Ф1b).
  Профиль остаётся полезен как независимое подтверждение mutation-нагрузки.
- Методическая поправка на будущее: запись начинать **до F5** и не после того, как чат
  успокоился; иначе окно пустое.

## 3. Протокол Ф0 (live baseline)
Окружение: Firefox **без** `-marionette`, профиль `hJ2udkW2.Профиль 1`, сборка — `npm run build`
(неминифицированная, имена функций читаемы; wall-clock потом сверить на `build:prod`).
Чат: `https://chat.qwen.ai/c/56131c00-7acb-4314-9223-47ba1b9b4ed0` (350 сообщений, 4 МБ).

1. Загрузить `dist-firefox` как temporary add-on, открыть чат.
2. Консоль страницы (не DevTools во весь экран), выполнить блок «прогон A».
3. Записать профиль: `about:profiling` → пресет Web Developer, поток content → Start →
   F5 → дождаться бейджа и тишины ~5 с → Stop → Save.
4. Сохранить консоль тем же способом, что и в Stage 19 (`console-export-*.log`).
5. Повторить 3 раза (A1–A3), затем 3 раза прогон B (B1–B3, `aiCmDebug` off).
6. Chrome для контроля: один прогон A (CDP console dump, как `chrome-console-f5.json`).

Минимум для отчёта: **A1, A2, B1, B2** + один профиль. Три прогона — чтобы взять медиану.

Правила замера: devtools закрыт; в логе — только наши строки (фильтр `[AI CM]`/`[perf]`);
ноутбук от сети; одинаковый зум; не мерить сразу после другой тяжёлой вкладки; фиксировать
момент появления баннера «расширение замедляет Firefox».

## 4. Что чем измеряется

| Что | Марка | Гейт |
|---|---|---|
| parse chain → payload-shape | `qwen-chain` → `qwen-payload-shape` | aiCmDebug |
| apply + snapshot + detail (MAIN) | `qwen-payload-shape` → `qwen-mcp-diag` | aiCmDebug |
| весь ISOLATED | `qwen-mcp-diag` → `o22-call725` | aiCmDebug |
| dom-diag | `o22-listener-entry` → `qwen-dom-diag` | aiCmDebug |
| токенизация 4 МБ (trace) | `qwen-dom-diag` → `badge-recv` | aiCmDebug |
| canonical-блок | `badge-recv` → `qwen-canonical` | aiCmDebug |
| tryInit | `qwen-init event=tryinit-*` | aiCmDebug |
| **каждый `extractMessages`** | `[AI CM][perf] qwen.extract ms=… caller=…` | **aiCmPerf** |
| хвост (второй проход) | `o22-call725` → `qwen-history event=emit` | aiCmDebug |
| idle-архив | `archive tokens=` | всегда |

## 5. Ф3: offline microbench (MAIN, без браузера)

Фикстура — реальный payload 4 МБ в `C:\Temp\aicm-perf\qwen-history-350.json` (вне git:
личная переписка). Получить: DevTools → Network → ответ `/api/v2/chats/<id>?direction=up&limit=10`
→ Save Response (или `fetch(..., {credentials:'include'})` в bsk-Chrome, где есть логин).

Бенч (Node, песочница из `tests/helpers/qwen-source.js` + `fnDecl`/`with(ctx)`):
`parseQwenHistory`, `applyHistoryPayload` (с no-op `dispatchEvent`), `buildSignature`,
`buildSnapshotData`, `prepareExportMessages(4 МБ)`, `canonicalBodyText`, `Tokenizer`.
5 итераций, p50/p95. Цель MAIN ≤150 мс суммарно.

Ограничение: jsdom не реализует `innerText` → DOM-часть адаптера offline не воспроизводится;
её измеряют только L1/L2.

## 6. Ф4: сводка и решение

Шаблон:

| Фаза | FF A (diag on) | FF B (diag off) | Chrome | вызовов | self-time (профайлер) |
|---|---|---|---|---|---|
| parse | | | | | |
| apply+snapshot | | | | | |
| dom-diag | | | | | |
| токенизация trace | | | | | |
| extractMessages | | | | 4 | |
| tryInit | | | | | |
| processAndSend | | | | | |
| хвост/второй проход | | | | | |
| архив idle | | | | | |
| **не объяснено** | | | | | ≤5 % |

Критерий: две независимые серии согласуются ±15 %, фаза «не объяснено» ≤5 %.
Только после этого — выбор фикса.

Кандидаты (ожидаемый выигрыш, риск):

1. Single-flight `extractMessages` на проход (кэш по `convId` + счётчику DOM-мутаций) —
   до 3×2.4 с FF. Риск: SPA-смена чата; инвалидация обязательна.
2. `qwen-canonical`: не звать адаптер, когда сеть полная и кратно длиннее (сейчас 2.4 с за
   заведомо проигрышное решение `pick=net`). Риск: сценарий «DOM полнее сети».
3. Убрать diagnostic-вызов из `content-process-prelude.ts:31` (строка трассы) — 2.4 с.
4. `tryInit`: дешёвый селектор-счётчик вместо полного извлечения — 2.4 с.
5. Токенизатор: `charCodeAt`-диапазоны вместо regex на каждый символ — 238 мс + ~1 с idle.
6. `qwen-dom-diag`: гейт/дешёвый замер (29 мс FF, 242 мс Chrome).
7. Архив: инкрементально/по кэшу на сообщение — ~1 с idle.

Все варианты: экспорт байт-в-байт, регресс-тесты на порядок/содержимое, live-матрица.

## 7. Ограничения методики

- `catch-whitelist` пинует молчащие catch по `file:line`: марки в `content.ts`/
  `qwen-intercept.ts` сдвинули бы сотни записей → границы берём из существующих diag-марок.
- `aiCmDebug=1` раздувает адаптер (двойной `innerText` на узел) — поэтому A/B, а не одна цифра.
- Открытый devtools/профайлер завышает всё; сравниваем доли фаз, не абсолюты между сериями.
- Пагинация асинхронна (`full-history` пришёл через 29 с) — в синхронный бюджет не входит.
- Профайлер — неминифицированная сборка; wall-clock — на `build:prod`.

## 8. Evidence

```
acceptance/02.12.26/qwen-perf/
  PLAN.md                  — этот файл
  perf-report.mjs          — разбор лога (FF text / Chrome JSON), бюджет + steps
  profile-report.js        — разбор профиля Firefox (self/inclusive)
  inspect-profile.js       — структура профиля (диагностика формата)
  ff-baseline-report.txt   — архивный FF-лог Stage 19
  chrome-baseline-report.txt
  ff-run-a{1..2}.log       — прогоны A (aiCmDebug on, aiCmPerf on)
  ff-run-b{1..2}.log       — прогоны B (aiCmDebug off, aiCmPerf on)
  Firefox 2026-12-02 15.43 profile.json.gz — первый профиль (окно мимо)
  smoke-perf-gate.js       — jsdom-проверка гейта
  summary.md               — итоговая таблица Ф4 (после прогона со steps)
```
