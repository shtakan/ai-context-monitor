# SESSION HANDOFF — 2026-12-03 — P2-2 parsers / P2-4 packaging

**Читать первым:** `STATE.md`, затем этот файл.
**Репозиторий:** `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean`.
**Ветка:** `main`, HEAD **`c077bf8`** = `origin/main`; версия **2.4.4**.
**Состояние:** P1-1, P1-2, P1-3 закрыты и запушены; CI Lint #615 (`c077bf8`)
**success**; дерево чистое. Версия/CHANGELOG не менялись.

## 1. Закрытые задачи

### P1-1 — adapter gateway (`e9ee377`)
- `Adapter.countMessages()`: база — `extractMessages().length`, Qwen —
  `countMessageNodes()` (приближение сверху).
- Gateway `aiCmAdapterCount()`; `GET_STATS` берёт `baseSeen && baseCount`,
  stale/терминал — count; DeepSeek-диагностика — gateway.
- Gemini DOM-base и ChatGPT visible не тронуты.
- 6-е правило architecture-lint `adapter-extract-via-gateway`.
- Live: Qwen 376 / 22.2 %, GET_STATS `messageCount=376` без нового
  `qwen.extract`; Chrome+FF экспорт 678 167 B, тело 594 645,
  SHA-256 `3a08eada…`.
- Evidence: `acceptance/02.12.26/p1-adapter-gateway/RESULT.md`.

### P1-2 — diagnostic/DOM signature measurement
- Замер через временные таймеры только в `dist` (исходники не менялись).
- Qwen cold load: `aiCmDomTextSig` 61.9 мс / 10 вызовов,
  `aiCmDomRealTextLen` 29.4 мс, `countMessageNodes` 43.3 мс / 12;
  `debugLog` ~0.34/с, `aiCmDiagStack` 2.5 мкс — ниже шума.
- На Qwen `findMessageNodes()` даёт 0 узлов: `innerText`-ветка не выполняется.
- Вывод: фикс по цифрам не оправдан; код не менялся.
- Evidence: `acceptance/02.12.26/p1-2/REPORT.md`.

### P1-3 — release tooling (`0ae3d6c`, docs `c077bf8`)
- `tools/bump-version.mjs`: manifest/package/lock, README/BUILD/docs,
  версионные литералы тестов + дата CHANGELOG, CHANGELOG-скелет, pre-check +
  обязательный repin, stale-check, `--dry-run`.
- `tools/repin-catch-whitelist.mjs`: идемпотентный re-pin по факту молчаливых
  catch, без `git diff`; 422 записи, `--check`.
- `tools/package-chrome.mjs`: локальный ZIP из `dist/` (map исключены, LICENSE,
  фикс. timestamp, детерминизм).
- Скрипты: `release:bump`, `catch:repin`, `release:package`.
- Prod-ZIP: 73 entries / 53 `.js` / 3 434 871 B; набор путей совпадает с
  релизным 2.4.4 (отличия: текущий `content.js` и EOL `LICENSE`).
- `release.yml` **не переключён** на tool — это P2-4.
- Evidence: `acceptance/02.12.26/p1-3/REPORT.md`.

## 2. Гейты (baseline)

| Гейт | Значение |
|---|---|
| `npx jest --silent` | **325 suites / 4 904 passed / 7 skipped** |
| `npx tsc --noEmit` | 0 |
| `npx eslint . --max-warnings 0` | 0/0 |
| `npx jest tests/catch-hygiene.test.js` | 13/13 |
| `npm run lint:arch` | 6 rules / 228 files / 0 |
| `npm run build` | 53 `.js` |
| `npm run catch:repin` | 50 files / 422 entries |

`content.ts` — 3 200 строк (цель ≤3 200). `processAndSend` — 397 (цель ≤400).

## 3. Следующая — P2-2 (сначала рекалибровка!)

### Важно: цифры из architecture-report неверны для функций

`REPORT.md` §P2-2 пишет «`processPostBody` 1685 строк,
`qfTextFromBody` 484». Фактически:

- `core/claude-intercept.ts:307 processPostBody` — **~32 строки** (307–338);
  1685 — это весь IIFE `installClaudeInterceptor` (15–1716).
- `core/qwen-files.ts:463 qfTextFromBody` — **~20 строк** (463–482);
  484/895 — это enclosing IIFE / соседний блок, не функция.

Поэтому **не начинать extraction по цифрам отчёта**. Первый шаг P2-2:

1. Подтвердить реальные границы и зависимости:
   - Claude: `findPastedInValue` (128), `applyFoundPasted` (158) — маленькая
     цепочка парсинга body; `processPostBody` только склеивает JSON/form;
   - Qwen: `qfLooksLoginHtml` (440), `qfPayloadText` (449), `qfTextFromBody`
     (463) — чистый разбор payload; `qfCapText` (486) — отдельно.
2. Решить, что реально стоит выносить: скорее эти маленькие parser-хелперы,
   а не «монолиты» из отчёта. Если extraction не даёт измеримой пользы —
   ограничиться golden-фикстурами и не трогать IIFE.
3. Тесты — behavior-only, без `readFileSync` по `core/`:
   - Claude: JSON/form body с вложенными `content`/`files`/`attachments`,
     несколько вставок, мусор; сверить `findPastedInValue`/`applyFoundPasted`.
   - Qwen: JSON `{code!=0}`, вложенный payload, login HTML, plain text,
     пустое тело; сверить `qfTextFromBody`.
   - Существующие: `tests/claude-attachments-paste-queue.test.js`,
     `tests/adapters/claude.test.js`,
     `tests/adapters/contract-claude*.test.js`,
     `tests/adapters/qwen-files-module.test.js`,
     фикстуры `tests/fixtures/claude-conversation.json`,
     `claude-completion-sse.txt`.
4. Критерии: экспорт байт-в-байт, никаких изменений ролей/формата;
   `processAndSend` не трогать; `with(D)`/ESM-границу не ломать.

Оценка после рекалибровки: 0.5–1 день на фикстуры + аккуратный вынос,
если он подтверждён. Не начинать с «переписать 1685 строк».

## 4. После P2-2 — P2-4 (packaging/release workflow)

Уже готово:
- `tools/package-chrome.mjs` собирает локальный ZIP из `dist/` (73 entries,
  53 `.js`, детерминизм).
- Prod-ZIP совпадает по составу с релизным 2.4.4.

Осталось:
1. Переключить `.github/workflows/release.yml` Create ZIP на
   `node tools/package-chrome.mjs`.
2. Одновременно обновить M-6 пины в `tests/docs-hygiene.test.js`: они требуют
   ровно одну строку `grep -zvE`, `Verify ZIP contents`, `docs/index.html`,
   запрет `tests/`, `node_modules/`, `.git/`, `package-lock.json`. Решить,
   какие проверки остаются в workflow, а какие переезжают в tool.
3. Решить судьбу source ZIP / Firefox ZIP / `SHA256SUMS.txt`: сейчас они
   собираются вне Chrome-tool; можно добавить `package-firefox.mjs` /
   `package-source.mjs` или оставить ручными.
4. Проверить, что workflow на Ubuntu Node 20 видит `tools/package-chrome.mjs`
   (файл трекается после `.gitignore`-исключения).

## 5. Ограничения

- Версия **2.4.4**, CHANGELOG не трогать; bump — только отдельным решением.
- Экспорт байт-в-байт; никаких изменений формата/ролей.
- Новые тесты — behavior-only; `tests/behavior-only-gate.test.js` запрещает
  чтение product-исходников.
- `tests/fixtures/catch-whitelist.json` — после вставок в `core/` запускать
  `npm run catch:repin` (идемпотентно) и проверять `catch-hygiene`.
- Не трогать ESM/classic-границу, `with(D)`/`__bind`, пороговые оси.
- `tests/architecture-lint.mjs` — 6 правил, новые `.mjs` в `tools/` не
  сканируются (это ожидаемо).

## 6. Команды

```powershell
cd C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean
git status --short
npx jest --silent
npx tsc --noEmit
npx eslint . --max-warnings 0
npx jest tests/catch-hygiene.test.js --silent
npm run catch:repin
npm run lint:arch
npm run build
npm run build:prod
npm run release:package
```

## 7. Файлы/evidence

- P1-1: `acceptance/02.12.26/p1-adapter-gateway/RESULT.md`
- P1-2: `acceptance/02.12.26/p1-2/REPORT.md`
- P1-3: `acceptance/02.12.26/p1-3/REPORT.md`
- Release 2.4.4: `acceptance/02.12.26/release-2.4.4/LIVE-MATRIX.md`
- Текущие release-инструменты: `tools/bump-version.mjs`,
  `tools/repin-catch-whitelist.mjs`, `tools/package-chrome.mjs`,
  `tests/release-tools.test.js`.
