# Профайлер base-adapter — 2026-12-10

Статус: **no-go**. Общий pipeline в `base-adapter.ts` не выносим; код продукта
не менялся. Причина — ни один шаг не проходит критерий «повторяется ≥3 раз и
даёт ≥30 % времени extraction» одновременно.

Источник задачи: `docs/decisions/2026-12-qwen-audit-backlog.md`, Фаза 3.
Аудит-контекст: `docs/audits/2026-12-09-qwen-code.md` («Общий pipeline в
`base-adapter.ts` — только по профилировочным данным»).

## Метод

- Инструмент: `tools/adapter-profile.mjs`.
- Среда: jsdom, Node **v24.18.0**, 25 синтетических ходов = **50 сообщений** на
  платформу (25 пар user/assistant), разметка — по селекторам конкретного
  адаптера. Это не live-снимки: живые страницы в сессии недоступны, персональные
  дампы не использовались.
- Для каждого адаптера: 3 прогрева, **25 замеров** `extractMessages()`,
  `countMessages()`, `getFullDialogText()`; медиана и p95.
- Затем отдельный **instrumented-прогон (5 итераций)**: обёрнуты base-хелперы
  (`_getTextContent`, `_safeQuerySelector`, `_safeQuerySelectorAll`) и текстовые
  методы адаптера. Доли считаются от времени instrumented-extraction, а не от
  абсолютных миллисекунд.
- Абсолютные ms зависят от машины/Node; решение принимается по **долям** и
  повторяемости шага, не по ms.

Платформы и DOM-пути:

| Платформа | DOM-путь |
| --- | --- |
| Qwen | реальный fallback: реплики, reasoning-панели, MCP-панели |
| Gemini | `turn-container` |
| ChatGPT | turn-based `[data-turn-key]`, clone + блочный текст |
| DeepSeek | `ds-message`, markdown-абзацы, reasoning |
| AI Studio | `ms-cmark-node`, сетевого кэша нет |
| Google AI Search | `[data-scope-id="turn"]` + общий parser-хелпер |
| Claude | DOM-путь — заглушка (основной источник — сеть) |
| Perplexity | DOM-путь — заглушка (основной источник — сеть) |

## Результаты

| Платформа | msgs | extract med | count med | fullText med | full/extract | count/extract | base calls | base share | текстовые шаги (calls × доля) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| qwen | 50 | 12,919 ms | 0,229 ms | 11,787 ms | 0,912× | 0,018× | 5 | 2,678 % | `_readableText` 500× 9,6 %; `_reasoningText` 125× 13,33 %; `_detachJournal` 750× 9,45 %; `_mcpPanelText` 45× 7,94 %; `_restoreJournal` 250× 4,45 %; `_detectRole` 250× 0,42 %; `_dropContainerNodes` 5× 0,30 % |
| gemini | 50 | 1,637 ms | 1,530 ms | 1,503 ms | 0,918× | 0,935× | 0 | 0 % | `_cleanText` 250× 4,09 % |
| chatgpt | 50 | 7,575 ms | 7,471 ms | 6,914 ms | 0,913× | 0,986× | 0 | 0 % | `_extractText` 375× **70,20 %** |
| deepseek | 50 | 5,267 ms | 5,334 ms | 4,984 ms | 0,946× | 1,013× | 0 | 0 % | `_extractText` 250× **53,18 %** |
| aistudio | 50 | 0,365 ms | 0,333 ms | 0,339 ms | 0,929× | 0,912× | 0 | 0 % | `_readNodeText` 250× 13,05 %; `_cleanText` 250× 13,51 % |
| google_search | 50 | 7,549 ms | 7,329 ms | 7,159 ms | 0,948× | 0,971× | 0 | 0 % | — (общий parser-хелпер) |
| claude | 0 | 0,001 ms | 0,001 ms | 0,001 ms | 1× | 1× | 0 | 0 % | `_cleanText` 0× |
| perplexity | 0 | 0,001 ms | 0,001 ms | 0,001 ms | 1× | 1× | 0 | 0 % | `_cleanText` 0× |

`full/extract` ≈ 0,91–0,95 — это один повторный вызов extraction внутри
`getFullDialogText`, а не два. `count/extract`: у Qwen 0,018× (дешёвый счётчик
`countMessageNodes`), у остальных ≈1× — базовая реализация честно зовёт
`extractMessages()`. Повторные вызовы подтверждены счётчиком:
`countMessages` → 0 у Qwen и 1 у остальных; `getFullDialogText` → 1 у всех.

## Проверка критерия

Критерий Фазы 3: шаг выносим, если он **повторяется ≥3 раз** и даёт
**≥30 % времени extraction**. Проверенные кандидаты:

| Кандидат | Адаптеры с вызовами | Максимальная доля | Адаптеры ≥30 % | Вердикт |
| --- | ---: | ---: | ---: | --- |
| Base-хелперы (`_getTextContent` / `_safeQuerySelector*`) | 1/8 (только Qwen) | 2,68 % | 0 | fail: `_getTextContent` — 0 вызовов, `_safeQuerySelector` — 0, `_safeQuerySelectorAll` — 1 вызов/extract только у Qwen |
| `_cleanText` (одинаковый код в 4 адаптерах) | 2/8 активных DOM-путей | 13,51 % | 0 | fail: у Gemini 4,09 %, у AI Studio 13,51 %; Claude/Perplexity — заглушки, 0 вызовов |
| Текстовое извлечение адаптера (`_extractText` / `_readableText`) | 4/8 | 70,20 % | 2 (ChatGPT, DeepSeek) | fail: нужны ≥3 адаптера ≥30 %; реализации разные (markdown/reasoning/clone), Qwen 9,6 %, AI Studio 26,6 % |
| `getFullDialogText` (join после extraction) | 4/8 переопределяют | ≈1× extract | — | не шаг extraction: join стоит доли процента, базовая реализация уже есть |
| `countMessages` | 8/8 | у Qwen 0,018×, у остальных ≈1× | — | базовая реализация уже есть; Qwen переопределяет дешёвым счётчиком |

Вывод по критерию: **ни один кандидат не набирает одновременно ≥3 адаптера и
≥30 %**. Единственный шаг с высокой долей — текстовое извлечение — имеет разную
семантику: ChatGPT делает clone + блочный обход, DeepSeek вырезает reasoning и
markdown-абзацы, Qwen снимает reasoning/MCP с живого DOM, AI Studio читает
`ms-cmark-node`. Общая функция в `base-adapter` потребовала бы strategy-хуков
на каждый вариант и не убрала бы дублирование, а добавила бы слой.

## Решение

**No-go.** `base-adapter.ts` оставляем как есть: `_getTextContent`,
`_safeQuerySelector(All)`, `countMessages` уже покрывают общий минимум, но
фактически почти не используются (0/0/1 вызов на extraction). Общий pipeline
не даёт выигрыша по коду или времени и повышает риск для платформенных
особенностей.

Повторно вернуться к вопросу, если появится одно из:

1. live-профиль ≥3 адаптеров показывает одинаковый шаг ≥30 % (сейчас live-сеть
   в CI не тянем, а персональные дампы не используем);
2. новый адаптер приносит третий-четвёртый экземпляр той же семантики
   (например, одинаковый reasoning/markdown-парсер);
3. профайлер на реальных страницах подтвердит, что `textContent`/clone-обход
   доминирует одинаково у ≥3 платформ.

## Ограничения

- Синтетическая лента 50 сообщений, jsdom, не live-браузер. Абсолютные ms не
  переносятся на реальные страницы; доли — ориентир для решения.
- Instrumented-доли **inclusive**: `_reasoningText` вызывает `_readableText`,
  поэтому доли Qwen частично пересекаются и не суммируются в 100 %.
- Claude/Perplexity DOM-пути — штатные заглушки (основной источник — сеть);
  их 0,001 ms — стоимость пустого контракта, а не extraction.
- Node v24.18.0 локально; CI на Node 22 может сдвинуть абсолютные ms, но не
  структуру вывода.

## Воспроизведение

```powershell
node tools/adapter-profile.mjs --iterations=25 --instrument-iterations=5 --markdown
# JSON: adapter-profile-report.json (gitignored)
```

Скрипт не ходит в сеть, не поднимает браузер и не использует личные данные.
