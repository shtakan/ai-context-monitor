# Hub single-world: сохранить полный Gemini-парсер (2026-12-14)

## Находка

Живой длинный чат в hub показывал **5.0 %** против веб-38.8 %, база —
`60 / 431 586` при **0 user-ходах** (60 assistant). Причина не в floors и не в
stall-guard:

- `core/content.ts` при старте делает
  `Object.assign(window, { GeminiBatchexecuteParser: { PARSER_VERSION,
  sanitizeGeminiText } })` — двухполевую заглушку для ISOLATED-мира
  расширения. В расширении полный парсер живёт в MAIN, поэтому заглушка
  безопасна.
- Hub инжектит **все** модули в один MAIN-мир: `content.js` выполняется после
  `utils/gemini-batchexecute-parser.js` и затирает полный API заглушкой.
- `gemini-ingest` вызывает `window.GeminiBatchexecuteParser.splitTurnMessages`;
  функции нет → fallback `collectContent` → только assistant-текст (без
  вопросов), раздутые сообщения (≈7.2K символов на ход) и «полный» пол
  `60 / 431 586`. Content затем подменял базу DOM-адаптером (20 ходов,
  user+assistant), но `baseComplete` от сети оставался `true` → 5.0 %.
- Тот же дефект объяснял откат после `vf5`: 60 assistant-only против 20 DOM —
  разные наборы, merge/замена вели к 20 ходам.

## Решение

`utils/gemini-parser-api.ts`:

```ts
pickGeminiParserApi(existing, stub) // existing.splitTurnMessages — функция?
  ? existing                        // hub: полный MAIN-парсер
  : stub                            // extension: ISOLATED-заглушка
```

`core/content.ts` использует helper вместо безусловного `Object.assign`.
В расширении поведение не меняется (в ISOLATED `window` пуст → stub);
в hub полный API сохраняется.

## Проверка

- Новый `tests/adapters/gemini-parser-api.test.js` — 7 тестов: полный API
  сохраняется по ссылке, частичный/пустой заменяется stub, проводка в
  `content.ts`.
- Полный Jest — **355 suites / 5 287 passed / 7 skipped**; `lint:strict`,
  `lint:arch` (8 / 256 / 0), eslint — OK; `content.js` 405 048 / 412 000 B.
- Retention: `floorContradictionVerdict`/`writeRepairedFloor` из `64037ff`
  сработали на живой базе: `60 / 431 586` → `80 / 81 731` → `120 / 123 068`.
- Живой прогон (hub debug, копия login-профиля, без чтения текста):
  база **120 / 122 908**, роли **60 user + 60 assistant**, badge
  **29.9 %**, верхняя панель `29.9%`/`ok`, floor `120 / 123 068`.
  Reload: `done reason=data-complete`, `pendingCursor=0`, те же 120/123K,
  откат после `vf5` не воспроизвёлся.
- **Паритет с браузером (2026-12-14):** расширение на том же чате
  показывает **29.9 % / 38 280 токенов**, модель `Gemini 3.6 Flash`, предел
  `Авто = 128 000`, окно `1 048 576`, источник `live (сеть/DOM)`, вложения
  ≈ 2 580 токенов. Hub считает те же 29.9 % (38 280 / 128 000), т.е.
  расхождения с браузером нет. Прежние 38.8 % / 48 499 — другое состояние
  (текущий чат открыт как **ветвь**: 120 / 122 908 вместо 142 440), не
  exact/BYOK: источник остаётся эвристическим (`live сеть/DOM`), ключа нет.
- Desktop-приложения получат фикс при следующей синхронизации bundle.

## Файлы

- `utils/gemini-parser-api.ts` (new), `core/content.ts`,
  `tests/adapters/gemini-parser-api.test.js`.
- Hub: `ai-context-monitor/content.js`, `pake-bundle.hub.js`,
  `docs/GEMINI-PARTIAL-BASE-2026-12-14.md`.
