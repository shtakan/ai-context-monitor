# SESSION HANDOFF — live-матрица и релиз 2.4.5

**Читать первым:** `STATE.md`, затем этот файл.
**Репозиторий:** `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean`
**Ветка:** `main`, HEAD **`c0ebcc4`** (код); `origin/main` = `c0ebcc4` — весь код
запушен, этот handoff идёт docs-коммитом сверху.
**Версия:** `2.4.4`; CHANGELOG не менялся. **Дерево:** чистое.
**Следующий релиз:** `2.4.5` (патч; продуктовое поведение не менялось).

## 1. Где мы

Все инженерные пункты P2 закрыты; продуктовый код после 2.4.4 менялся только
структурно:

| Пункт | Коммиты | Суть |
|---|---|---|
| P2-1 | `e522827`, `cf85aba` | Qwen-runtime → `core/content-qwen.ts` (без изменений кода) |
| P2-2 | `ef78647`, `99f7bfd` | golden-фикстуры парсеров, без extraction |
| P2-3 | `b37d912`…`abff6a8` | `utils/events.ts` (49 имён) + strict-lint `events-catalog` |
| P2-3 storage | `759643b`, `5b7b7a6`, `551ee6f` | `utils/storage-keys.ts` (12 ключей) |
| P2-4 | `2fea243`, `9ae1000`, `5a2b00f` | Chrome ZIP через tool |
| P2-4b | `5b8bc99`, `c0ebcc4` | Firefox/source ZIP + `SHA256SUMS` автоматизированы |
| P2-6 | `64c5433`, `9181a90` | `sync-desktop-apps.mjs --check` (drift-аудит) |
| P2-5 | `5122fea`, `2d410bb` | `tsconfig.lint.json` + `noUnused` (10 → 0) |

Evidence: `C:\Users\oleg\Desktop\Prompts\acceptance\02.12.26\`
(`p2-1`, `p2-2`, `p2-3`, `p2-4`, `p2-4b`, `p2-5`, `p2-6`).

### Гейты (baseline)

| Гейт | Значение |
|---|---|
| `npx jest --silent` | **332 suites / 4 959 passed / 7 skipped** |
| `npx tsc --noEmit` | 0 |
| `npm run lint:unused` | 0 |
| `npx eslint . --max-warnings 0` | 0/0 |
| `npx jest tests/catch-hygiene.test.js` | 13/13 (51 файл / 422 записи) |
| `npm run lint:arch` | 7 rules / 231 file / 0 |
| `npm run build` / `build:prod` | 53 `.js` |
| prod-ZIP (локальный) | 73 entries / 53 `.js` / 3 438 835 B |

## 2. Задача 1 — live-матрица

Рекомендуемый порядок: **сначала bump 2.4.5, потом live на релизной сборке**,
чтобы проверялся ровно тот артефакт, который уйдёт в релиз. Если live найдёт
баг — фикс, `build:prod`, повтор проблемных ячеек.

### 2.1. Bump и сборка

```powershell
cd C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean
node tools/bump-version.mjs 2.4.5 --dry-run   # посмотреть список файлов
node tools/bump-version.mjs 2.4.5             # manifest/package/lock/BUILD_INSTRUCTIONS; CHANGELOG skeleton
# заполнить CHANGELOG.md: P2-1…P2-6, без пользовательских изменений поведения
npm run build:prod
```

`bump-version` сам делает catch-repin; после него `git diff` посмотреть глазами.

### 2.2. Chrome 8/8

Расширение: Agent Window `bsk`, unpacked `dist/`, **перезагрузить из новой папки**.

Критерии: бейдж числовой (не `—`/`…`), модель/источник в тултипе, нет
`Uncaught`/`TypeError`/`ReferenceError` от `chrome-extension://`.

| # | Платформа | URL (2.4.4 прогон) | Ожидание |
|---|---|---|---|
| 1 | ChatGPT | `https://chatgpt.com/c/6b054713-8e38-83ed-a11b-c01e463a392a` | numeric, GPT |
| 2 | Gemini | `https://gemini.google.com/app/1984298ffe185ef1` | numeric, full history |
| 3 | DeepSeek | существующий чат («Тест индикатора», `5c0f58ce-…`); старый URL редиректит на home | numeric, model |
| 4 | Claude | `https://claude.ai/chat/0a8f7cfd-95a8-437c-942a-edb51ac4cc9e` | numeric; inline export |
| 5 | Perplexity | `https://www.perplexity.ai/search/69381ab4-125b-4ca6-8010-a3f64c861d0f` (редирект на `/session/…`) | numeric; REST 403 у сайта — не FAIL |
| 6 | Google Search AI | `https://www.google.com/search?udm=50&q=test` | numeric |
| 7 | Qwen | `https://chat.qwen.ai/c/56131c00-7acb-4314-9223-47ba1b9b4ed0` | `baseComplete=1`, 22.2 %, без `~`/`[LOW CONFIDENCE]` |
| 8 | AI Studio | `https://aistudio.google.com/prompts/1Bnf9QEdQtD53oKoMgBK14RC5rQzWkq_l` | число из native header |

Qwen: сверить экспорт с 2.4.4 (`acceptance/02.12.26/release-2.4.4/qwen-chrome-export-2.4.4.md`,
678 167 B, тело 594 645 символов, SHA-256 `3a08eada…`). Ожидается байт-в-байт.

### 2.3. Firefox 3/3

`dist-firefox/` как temporary add-on (`about:debugging` → This Firefox → Load
Temporary Add-on → `manifest.json`). Изменённые зоны + smoke:

| # | Платформа | Ожидание |
|---|---|---|
| 7 | Qwen | `baseComplete=1`, 22.2 %, экспорт без `[LOW CONFIDENCE]` |
| 4 | Claude | numeric, SPA-переход, `baseComplete=1` |
| 2 | Gemini | numeric, tape `baseComplete=1` |

### 2.4. Evidence

Создать `C:\Users\oleg\Desktop\Prompts\acceptance\<дата>\release-2.4.5\`:

- `LIVE-MATRIX.md` по шаблону `acceptance/02.12.26/release-2.4.4/LIVE-MATRIX.md`;
- логи/скриншоты проблемных ячеек, Qwen-экспорт;
- при провале — шаг, лог, гипотеза, фикс-коммит.

### 2.5. bsk-заметки

- Загрузка: `bsk open <url>`; снимок: `bsk observe`; скрин элемента:
  `bsk screenshot --ref @eN`.
- Перезагрузка unpacked: `chrome://extensions` требует strict observation:
  `bsk sync --json` → взять `observation_id` → `bsk navigate "chrome://extensions/" --observation <id>`.
  Если «control state changed» — повторить `sync` и не реплеить действие.
- После reload вернуть вкладку сайта и обновить страницу.
- Не убивать все `chrome.exe`, не направлять CDP в Agent Window; только
  `127.0.0.1` и `start-chrome.ps1` (см. `C:\Users\oleg\browser-mediators\AGENTS.md`).

## 3. Задача 2 — релиз 2.4.5

После PASS live:

1. `CHANGELOG.md` — заполнить секцию `[2.4.5]` (P2-1…P2-6; для пользователя:
   без изменений поведения, внутренняя централизация/тесты/упаковка).
2. Коммит `chore(release): bump to 2.4.5` (или отдельно docs + bump).
3. `git push origin main` — **push делает владелец**.
4. GitHub Release `v2.4.5` (tag с `main`). Workflow `Release ZIP` соберёт
   **4 ассета автоматически**:
   - `ai-context-monitor-v2.4.5.zip`
   - `ai-context-monitor-firefox-v2.4.5.zip`
   - `source-code-2.4.5.zip`
   - `SHA256SUMS.txt`
   Проверить: Lint success, Release ZIP success, `sha256sum -c` на скачанных.
5. AMO: загрузить firefox ZIP + source ZIP (source теперь содержит актуальный
   `BUILD_INSTRUCTIONS.md`, воспроизводящий пакет командой
   `node tools/package-firefox.mjs --dist dist-firefox`). Дождаться ревью.
6. Desktop apps после релиза:
   ```powershell
   npm run build:prod
   npm run desktop:check			# ожидаем drift до sync
   node tools/sync-desktop-apps.mjs
   node tools/sync-desktop-apps.mjs --msi
   ```
   Затем в каждом app-репозитории: bump app-версии + CHANGELOG + push
   **из его собственной папки**:
   ```powershell
   cd C:\Users\oleg\Desktop\~AI~\ai-desktop-app; git push origin main
   cd C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app; git push origin main
   ```
   В `ai-desktop-app` уже есть локальный коммит `29484a3`
   (удалён stale `pake-bundle.js`) — **не запушен**, push за владельцем.

## 4. Известные хвосты

- **P2-2 tail** (`doAutoExportDownload` 402, `applyHistoryPayload` 280,
  `processAndSend` 397) — цифры подозрительны (brace-скан), планировать только
  после рекалибровки.
- **Границы импорта каталогов**: `adapters/*`, runtime-registered classic-копии
  (`aistudio/deepseek-*/gemini-*`), `base-handler.ts`, `export-manager.ts`,
  `content-byok.ts` остаются на литералах — их проверяет membership-режим
  `events-catalog`, а не strict.
- **Desktop drift** на момент handoff: `dist` содержит P2-1/P2-3, приложения —
  релиз 2.4.4; `desktop:check` покажет 8 changed файлов. Это нормально до sync.
- **tsconfig.chrome.json / tsconfig.strict.json** — исторические, в CI не
  используются; актуальны `tsconfig.json` + `tsconfig.lint.json`.
- README/CHANGELOG версии не трогались с 2.4.4 — bump обновит.

## 5. Команды

```powershell
cd C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean
git status --short
npx jest --silent
npx tsc --noEmit
npm run lint:unused
npx eslint . --max-warnings 0
npx jest tests/catch-hygiene.test.js
npm run lint:arch
npm run build
npm run build:prod
npm run desktop:check
node tools/sync-desktop-apps.mjs --check
```

## 6. Сжатие

Новая сессия: `STATE.md` + этот файл; evidence — рядом с репозиторием:
`C:\Users\oleg\Desktop\Prompts\acceptance\`.
Контекст текущей сессии ~80 %; всё инженерное закоммичено и запушено.
