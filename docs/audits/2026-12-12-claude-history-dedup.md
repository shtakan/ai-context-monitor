# D5: первая запись aiCmHistory «съедалась» metrics-resync

Дата: 2026-12-12. Статус: **исправлен и проверен live**.

## Симптом

На Claude синтетический чат (`e33510d1…`, 2 сообщения) не попадал в
`aiCmHistory:claude.ai`: там оставалась запись девятидневной давности (13 сообщений,
6.8%, `Claude Sonnet 5.5`), хотя экспорт из попапа отдавал правильные 2 сообщения,
22 токена и `Claude Sonnet 5`.

## Диагностика (логи под aiCmDebug)

```
o22-svc-emit   histKey=0|0  msgs=2 textLen=58 lastHistKey=(нет)
o22-histkey-dedup histKey=2|58 lastKey=2|58 verdict=dedup-skip
```

`lastKey` становился `2|58` между эмитом и publish — при этом записи в storage не было.
Ни `swallow-soft`, ни `deferred` не срабатывали.

## Причина

`core/content-resync.ts:aiCmResyncMetricsAfterFlush` после обновления базы выставлял
`lastHistoryWroteKey = newKey` («срез записан»), но сам ничего не писал. На холодном
пути Claude порядок такой:

1. `ai-cm-full-history` → база принята (`baseCount=2`);
2. `completeTransition` → `aiCmResyncMetricsAfterFlush('base-complete')` → ключ `2|58`;
3. `processAndSend` → ветка записи истории видит `histKey === lastHistoryWroteKey` →
   `dedup-skip`;
4. в `chrome.storage.local` остаётся старый чат, повторных попыток записи нет.

На других платформах resync обычно вызывается **после** уже состоявшейся записи, поэтому
дефект не проявлялся; Claude — первый путь, где resync идёт раньше первой записи.

## Фикс

`core/content-resync.ts`: ключ теперь **всегда снимается** (`lastHistoryWroteKey = null`)
после принятия нового среза. Следующий `processAndSend` пишет историю сам — уже с
посчитанными токенами, лимитом и моделью.

Первая попытка (писать историю прямо в resync через `aiCmWriteCurrentHistory`) дала
`tokens=0`, `model=""`, `limit=128000`: метрики ещё не посчитаны. От неё отказались.

## Тесты

`tests/metrics-resync-v95.test.js`:
- R1: ключ после ресинка `null`, `processAndSend` вызван;
- R8: выросший срез — ключ тоже `null` (запись сделает publish, дубля нет);
- R2/R3: skip-ветки ключ не трогают.

Полный jest — 345/345, tsc/lint/build зелёные. Коммиты: `a1aff04` (первая попытка),
`d69d17f` (финальный фикс).

## Live-проверка

После reload расширения и F5:

```json
{ "site": "claude", "convId": "e33510d1", "messages": 2,
  "roles": { "user": 1, "assistant": 1 }, "tokens": 22,
  "limit": 1000000, "percent": 0, "model": "Claude Sonnet 5", "ageMin": 1 }
```

Другие платформы не изменились (aistudio 10, deepseek 10, qwen 373, gemini 132,
google_search 4, chatgpt 42).

## Evidence

- `docs/acceptance/2026-12-12-claude-smoke/g1-cold-f5.json`
- `docs/acceptance/2026-12-12-claude-smoke/d5-history-fix.json`
