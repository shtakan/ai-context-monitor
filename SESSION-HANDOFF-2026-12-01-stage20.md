# SESSION HANDOFF — 2026-12-01 — Stage 20 (qwen-files / gemini-files → TS)

**Читать первым:** `STATE.md` (актуальные SHA, гейты, evidence).
**Репозиторий:** `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean`.
**Ветка:** `feature/2.2`; код Stage 20 — **`5e59f2c`**, поверх docs Stage 19
`7bb45bd`. Push — шаг владельца, без запроса не делать.

## 1. Что сделано

`core/qwen-files.js` → `core/qwen-files.ts` и `core/gemini-files.js` →
`core/gemini-files.ts` — **in-place TS**, без выноса и без смены формата:

- остались classic-IIFE, `window.AiCmQwenFiles` / `window.AiCmGeminiFiles`,
  UMD-хвост `module.exports`;
- `background.ts` `js[]` по-прежнему называет `.js`-пути: `build.mjs`
  (`scriptSourcePath` → `copyRuntimeScript`) сам находит `.ts`-исходник и
  кладёт type-stripped classic-артефакт в `dist/core/*.js`;
- типы точечные: `D`/`Fn` — `any` (динамический `__bind`), `e?: any` у
  `qfWarn`/`gfWarn`, `gfPendingCount(convId?)`, `opts`/`retry`/`res`/`p`/
  `ref`/`s` — `any` там, где TS выводил слишком узкие литералы. Логика не
  менялась.

## 2. Сопутствующие файлы

- `tsconfig.json` — `core/qwen-files.ts`, `core/gemini-files.ts` в `include`
  (main, non-strict; `tsconfig.strict.json` не трогали).
- `types/globals.d.ts` — `Window.AiCmQwenFiles`/`AiCmGeminiFiles`,
  `Window.Tokenizer`, `AiCmPdf.fromUrl(url, opts?)`.
- `tests/helpers/core-src.js` — оба `.ts` в `STRIPPED` (vm/new Function).
- `tests/fixtures/catch-whitelist.json` — пути переименованы, линии те же:
  qwen 2 (129, 434), gemini 7 (124, 138, 228, 472, 493, 494, 789).
- `tests/fixtures/behavior-gate-whitelist.json` — `qwen-r4-files-only` 2 → 1.
- Тесты, читающие исходник: `qwen-files-module`, `gemini-files-module`,
  `gemini-attachment-architecture`, `pdf/providers`, `qwen-r4-files-only`,
  `qwen-bug25-tail-pending` — переведены на `.ts`/`readCore`/
  `loadAsClassic`.

## 3. Гейты

| Гейт | Результат |
|---|---|
| `tsc --noEmit` | 0 |
| `eslint . --max-warnings 0` | 0 |
| `lint:arch` | 0 (224 файла) |
| Jest | 317/317 suites, 4832 passed, 7 skipped |
| `build` / `build:prod` | exit 0, dist 53 `.js` |
| `node --check` dist qwen/gemini | 0 |

## 4. Live (Chrome 158, extension 2.4.1 из `dist/`)

- **Gemini** `6fbcb956db345166`: приложен `stage20-attach.txt` (108 символов),
  вопрос по файлу. `gemini-files-enqueue files=1` →
  `gemini-files-fetch-done chars=108 truncated=false turns=1 applied=1`,
  `gfStats.texts=1`, `капибара-2026` в DOM. Повтор после F5 — те же
  enqueue/fetch-done.
- **Qwen** `56131c00`: `window.AiCmQwenFiles` — 25 ключей, `qfStats()`
  работает, `qwen-history event=emit messages=352 turns=175`,
  бейдж 21.2 %/212 010, `baseComplete=1`, ошибок JS нет.
  Живая загрузка файла не выполнялась: hidden file-input, видимой attach-
  кнопки в VOM нет; путь покрыт 79 unit-тестами.
- Evidence: `acceptance/BIG-2026-11/2.4/live/ts-stage20-2026-12-01/`
  (`README.md`, `chrome-console-gemini.json`, `chrome-console-qwen.json`,
  2 PNG).

## 5. Что дальше

1. Релиз **2.4.2** выполнен 2026-12-01: PR #6 → CI → merge `a8889ed`,
   tag `v2.4.2`, GitHub Release + AMO 2.4.2 (одобрена, 0 errors/5 warnings).
2. `with(D)`-цепочки Gemini/DeepSeek не трогать — осознанно classic.
3. При желании — отдельная перформанс-задача по Qwen/Firefox (медленный
   `applyHistoryPayload`/`emitSnapshot` на 350 сообщениях, ~10 с).
