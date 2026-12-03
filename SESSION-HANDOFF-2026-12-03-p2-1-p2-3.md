# SESSION HANDOFF — 2026-12-03 — P2-1 / P2-3 (Qwen runtime + events)

**Читать первым:** `STATE.md`, затем этот файл.
**Репозиторий:** `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean`.
**Ветка:** `main`, HEAD **`5b8bc99`** (P2-4b) + docs-коммит;
`origin/main` = `2d410bb` (push владельца после P2-5). Версия **2.4.4**,
CHANGELOG не менялся.
**Дерево:** чистое. **Live-матрица P2-1/P2-3 ещё не снималась.**

## 1. Закрыто в этой сессии

### P2-2 — golden-фикстуры (коммиты `ef78647`, `99f7bfd`)
- Рекалибровка: 1685/484 — артефакт brace-скана до EOF; реально 32 и 20 строк.
- Extraction не делался (цепочки state-bound / classic `js[]`).
- 28 behavior-only тестов: `tests/claude-post-body-pasted.test.js` (13),
  `tests/qwen-payload-text.test.js` (15); фикстуры в `tests/fixtures/`.
- Evidence: `acceptance/02.12.26/p2-2/REPORT.md`.

### P2-4 — Chrome ZIP через tool (коммиты `2fea243`, `9ae1000`, `5a2b00f`)
- `release.yml` Create ZIP → `node tools/package-chrome.mjs --dist dist --out ...`
  (−114 строк shell); Verify-шаги оставлены.
- M-6 пины `docs-hygiene` переписаны; 4 legacy-пина «41 MAIN-world» убраны.
- Решение: Firefox/source/SHA256SUMS остаются ручными (автоматизировать только
  вместе, отдельным изменением release-процесса).
- Evidence: `acceptance/02.12.26/p2-4/REPORT.md`.

### P2-1 — Qwen-runtime из `content.ts` (`e522827`, docs `cf85aba`)
- `core/content-qwen.ts` — **311 строк**, `content.ts` **3200 → 2918** (−282).
- Перенесены: SPA-реактивация, terminal reshoot, hold-stale BUG-26/BUG-28,
  архив в idle, Stop BIG-02 + состояние.
- Manifest: `content-qwen.ts` непосредственно перед `content.ts`; общий
  classic-скоуп, без импортов.
- Доказательство: построчное сопоставление **3200/3200** строк — без изменений.
- `types/core-globals.d.ts`: +`aiCmAdapterBaseCount`, +`aiCmAdapterBaseSeen()`.
- Catch: 12 строк переразмечены (`debug-instrumentation`), 51 файл / 422 записи.
- Evidence: `acceptance/02.12.26/p2-1/REPORT.md`.

### P2-3 — первый срез каталога событий (`b37d912`)
- `utils/events.ts` (31 строка): `conversationChanged`, `fullHistory`,
  `qwenProviderUsage` + `AiCmQwenProviderUsageDetail`.
- Мигрированы литералы в `content.ts`, `qwen-intercept.ts`, `content-archive.ts`.
- `tests/events-catalog.test.js` (2 теста) замораживает проводные строки.
- `content-archive.ts` стал ESM-модулем для `tsc` (import), но в бандле всё ещё
  конкатенируется в один скоуп — runtime не менялся.
- Evidence: `acceptance/02.12.26/p2-3/REPORT.md`.

## 2. Гейты (baseline после `b37d912`)

| Гейт | Значение |
|---|---|
| `npx jest --silent` | **332 suites / 4 959 passed / 7 skipped** |
| `npx tsc --noEmit` | 0 |
| `npx eslint . --max-warnings 0` | 0/0 |
| `npx jest tests/catch-hygiene.test.js` | 13/13 |
| `npm run catch:repin` | 51 файл / 422 записи |
| `npm run lint:arch` | **7 rules** / **231 files** / 0 |
| `npm run build` | 53 `.js` |
| `npm run build:prod` + `release:package` | 73 entries / 53 `.js` / 3 438 882 B |

`content.ts` — **2 921** строка; `content-qwen.ts` — **311**;
`utils/events.ts` — **31**. `processAndSend` не менялся (397).

## 3. Что осталось

### P2-4b — Firefox/source ZIP + SHA256SUMS (`5b8bc99`)
- `tools/package-firefox.mjs`, `tools/package-source.mjs`,
  `tools/release-checksums.mjs`; `package-chrome.mjs` отдал общий
  `buildTreeEntries` (один ZIP-writer, фиксированный timestamp).
- source ZIP: `git ls-files` по белому списку (исходники + build + docs/index.html
  + screenshots); без tests/tools/.github/служебных md.
- Workflow: `Create Firefox and source ZIPs` + `Verify Firefox/source assets`,
  Upload публикует 4 файла; `sha256sum -c` проверяет sums.
- E2E: chrome 3 438 835 B, firefox 3 438 921 B, source 3 696 924 B.

### P2-5 — `noUnused`-контур (`5122fea`)
- `tsconfig.lint.json`: `utils/**`, `adapters/**`, `options`, `print`, `parser`
  с `noUnusedLocals`/`noUnusedParameters`; `core/*` вне контура (classic-скоуп
  даёт ложные «не читается в модуле»).
- 10 ошибок разобраны: удалены мёртвые `isThoughtBlock`/`headIsThinking`/
  `fileOwnerKey`, `TAPE_ORDER_VERSION`, `isExtension`; API-параметры
  переименованы в `_m`/`_rest`/`_hasNetworkTexts`/`_prev`; `Api` типизирован
  `ExportPipelineApi`.
- `npm run lint:unused` + blocking-шаг в `.github/workflows/lint.yml`.

### P2-6 — desktop `--check` (`64c5433`)
- Read-only аудит `dist` ↔ `<app>/ai-context-monitor`: SHA-256, исключения
  `polyfill.js`, `pake-bundle.*.js`, `LICENSE`.
- Версии: manifest, polyfill, README/README.ru; `package.json` ↔ CHANGELOG
  (последняя запись должна называть версию расширения).
- `node --check` Pake-бандла + запуск общего `scripts/check-version-sync.mjs`
  (в обоих приложениях файл идентичен).
- `npm run desktop:check`; 7 тестов на временных деревьях.
- Живой прогон: drift ожидаемый (8 файлов от релизной сборки, в `dist` уже
  P2-1/P2-3) + stale `pake-bundle.js` у DeepSeek — удалить вручную.

### P2-3 — строгий `events-catalog` (`cad6a9d`)
- Файл с `import { AI_CM_EVENTS }` не использует литералы: правило подсказывает
  ключ (`AI_CM_EVENTS.<key>`).
- Мигрированы последние 38 точек: `content.ts`, `qwen-intercept`,
  `content-diag`, `content-archive`, `content-tape-restore`, `claude/page/
  perplexity/google-search`-перехватчики.
- `base-handler.ts` и `export-manager.ts` — глобальные скрипты контент-бандла:
  остаются на литералах (membership-режим правила их по-прежнему проверяет).

### P2-3 — `utils/storage-keys.ts` (`759643b`, `5b7b7a6`)
- 12 ключей в одном модуле; убраны дубли префиксов `content.ts` ↔
  `archive-import.ts`, `content-archive.ts` ↔ `background.ts`,
  `export-emit-pipeline.ts` (`aiCmFired:`), `options.ts` (архив/live-tail/BYOK).
- `aistudio-dualrun.ts`, `metrics-dualrun.ts`, inline-ключи background — на
  константах.
- **Граница:** `content-byok.ts` — classic-глобальный скрипт; импорт сломал бы
  `loadByok*` для `content.ts`, поэтому `ai-cm-byok-cache` остаётся литералом
  (записано в шапке каталога). Значения заморожены `tests/storage-keys.test.js`.

### P2-3 — guard `events-catalog` (`fb3781d`)
- Седьмое правило `architecture-lint`: литерал `ai-cm-*` в call-позиции
  (`addEventListener`/`removeEventListener`/`dispatchEvent`/`CustomEvent`/`emit`)
  обязан быть значением `AI_CM_EVENTS`.
- `utils/events.ts` — полный реестр, **49 имён** (143 строки), группы по площадкам.
- Правило грузит каталог AST'ом из `--root`, если там есть `utils/events.ts`,
  иначе из репозитория (фикстуры герметичны, реальные имена — из SSOT).
- `tests/architecture-lint-events.test.js` — 5 тестов на временных деревьях.
- `docs/decisions/architecture-lint.md`: строка правила + план ужесточения
  (файл с `import AI_CM_EVENTS` не должен использовать литералы).

### P2-3 — шаг 2: PDF-мост (`3e9849c`)
- Каталог: `pdfHello`, `pdfReady`, `pdfResult`, `pdfCancel`, `pdfLocalReady`,
  `pdfLocalResult` (events.ts — 43 строки).
- `content-pdf.ts`: 6 точек через константы; `firefox-pdf-fallback` кладёт
  `AI_CM_EVENTS` в vm-sandbox секции `[pdf-bridge:start]`.
- **Границы:** `background.ts`-самопроверка сериализует `func` в
  `executeScript` — константа не доедет; `pdf-bytes.ts` — runtime-registered
  classic-копия без import. Там остаются литералы (2 + 10 точек).

### P2-3 — шаг 1b: каталог во всех ESM-перехватчиках (`8c31217`)
- `claude-intercept.ts` (3 точки), `page-intercept.ts` (2),
  `perplexity-intercept.ts` (2), `google-search-intercept.ts` (1).
- `dist/core/*.js` проверены: литералы на месте, top-level import'ов нет.
- `tests/helpers/ai-cm-events.js` — значения из настоящего каталога;
  `main-intercept.js` вклеивает `var AI_CM_EVENTS = {...}`; песочницы
  `gsa-loop-sandbox`, `gsa-o27/o31/o32`, `claude-export-md-roles`, `o34`
  получают константу в ctx.
- **Граница:** `adapters/*.ts` (импорт делает их модулями → `tsc` теряет
  глобальные классы) и runtime-registered classic MAIN-копии
  (`aistudio/deepseek-*/gemini-*`) импортировать каталог не могут — там остаются
  литералы (3 + 6 точек), их покрывает lint-правило `events-catalog` (`fb3781d`).

### P2-3 (продолжение)
1. Остальные события по одной площадке: `ai-cm-deepseek-files-*`,
   `ai-cm-loader-freeze`, `ai-cm-model-slug`, `ai-cm-request-emit`, paste-канал,
   `ai-cm-diag-*` и т.д. Каждый шаг: константа + миграция производителя/потребителя
   + обновление source-маркеров legacy-тестов; в песочницы — `AI_CM_EVENTS`.
2. ~~`utils/storage-keys.ts`~~ — сделано (`759643b`, `5b7b7a6`).
3. ~~Architecture-lint «литерал вне каталога»~~ — сделано (`fb3781d`,
   `events-catalog`).
4. ~~Ужесточение: файл с `import AI_CM_EVENTS` без литералов~~ — сделано
   (`cad6a9d`). Литералы остались только в адаптерах, classic-копиях и
   глобальных скриптах (`base-handler.ts`, `export-manager.ts`) — membership
   правило их продолжает проверять.

### Очередь после P2-3
- ~~**P2-6** desktop apps: `--check`~~ — сделано (`64c5433`).
- ~~**P2-5** тест-архитектура: `tsconfig.lint.json` + `noUnused`~~ — сделано
  (`5122fea`).
- ~~**P2-4b** `package-firefox.mjs` + `package-source.mjs` + SHA256SUMS~~ —
  сделано (`5b8bc99`).
- **Live-матрица** Chrome 8 / Firefox 3 на текущем `dist`/`dist-firefox`,
  затем `release:bump` + CHANGELOG.
- **P2-2-хвост**: `doAutoExportDownload` 402, `applyHistoryPayload` 280,
  `processAndSend` 397 — только после рекалибровки цифр (могли быть посчитаны
  тем же brace-сканом).

### Live / релиз
- P2-1 и P2-3 не снимались live: перезагрузка unpacked-расширения на новый
  `dist` в сессии не выполнялась (bsk требует strict observation на
  `chrome://extensions`). Перед релизом — общая live-матрица Chrome 8 / Firefox 3.
- Перед релизом: `npm run release:bump`, CHANGELOG, live, AMO; Firefox/source/
  SHA256SUMS — ручной шаг (P2-4 решение).

## 4. Команды

```powershell
cd C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean
git status --short
npx jest --silent
npx tsc --noEmit
npx eslint . --max-warnings 0
npx jest tests/catch-hygiene.test.js tests/behavior-only-gate.test.js
npm run catch:repin
npm run lint:arch
npm run build
npm run build:prod
npm run release:package
```

## 5. Сжатие сессии

Контекст сессии ~50 %. Новая сессия: прочитать `STATE.md` + этот файл; acceptance
лежит рядом с репозиторием — `C:\Users\oleg\Desktop\Prompts\acceptance\02.12.26\`
(`p2-1`, `p2-2`, `p2-3`, `p2-4`).
