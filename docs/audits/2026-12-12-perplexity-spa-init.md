# D6: сетевой снимок Perplexity приходил до инициализации content-контура

Дата: 2026-12-12. Статус: **исправлен и проверен live** (F5 и SPA).

## Симптом

После F5/SPA-перехода в существующий тред Perplexity бейдж оставался в режиме
«Открыть панель порога контекста», хотя перехватчик уже отдал снимок.

## Диагностика

content-лог:

```
[content-trace] EMIT принят baseComplete=true baseCount=2 textLen=59
[content-trace] DRAW seq=0 baseComplete=true baseSeen=true isInitialized=false
```

Снимок применялся к базе, но `processAndSend` выходил по `isInitialized=false`.
Ветка `ai-cm-full-history` делала ровно три попытки `tryInit` (0/500/1500 мс);
Perplexity гидрирует тред позже, а observer инициализации на этом пути не поднимался
(у Perplexity нет H23-re-emit, как у Claude). В итоге бейдж оставался пустым до
следующего хода.

## Фикс

`core/content.ts`, ветка `!isInitialized` в слушателе `ai-cm-full-history`:

- добавлен `aiCmEnsureInitObserver()` — observer дождётся отрисовки ходов и позовёт
  `tryInit` (тот же механизм, что на `conversation-changed`);
- добавлена поздняя попытка `tryInit` через 3 с.

## Проверка

- F5 треда: бейдж `0.0%` без дополнительных действий.
- SPA «главная → тред»: бейдж `0.0%` без перезагрузки; сетевой захват bsk показал
  `GET /rest/thread/3ff…` → 200, `application/json`, 11 043 байта, `entries: 1`,
  `query_str` + 4 блока; парсер даёт 2 сообщения.
- Полный jest — 345/345, tsc/lint/build зелёные. Коммит `66a40c9`.

## Evidence

- `docs/acceptance/2026-12-12-perplexity-smoke/g6-spa.json`
- `docs/acceptance/2026-12-12-perplexity-smoke/g1-cold-f5.json`
