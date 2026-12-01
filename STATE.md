# STATE — ai-context-monitor

Правило: только проверяемые значения. Неизвестно → `?`.
Обновлено 2026-11-30.

## 1. Репозиторий

- workspace: `ai-context-monitor-clean`
- branch: `feature/2.2`; HEAD — **`526e4e0`** (Stage 14) + docs-коммит
  сверху; `origin/feature/2.2` = `2431f88`; ahead 11 до docs-коммита
  (после — 12), behind 0
- `main` = `origin/main` = **`2431f88`**
- version: `2.4.1` (`manifest.json`, `package.json`, `package-lock.json`)
- релиз **`v2.4.1`** опубликован 2026-11-30:
  GitHub Release `v2.4.1` (3 ассета) + AMO 2.4.1 одобрена (0 errors,
  5 warnings); `v2.4.0` — 2026-11-27, AMO 2.4.0 одобрена
- теги: `v2.4.1` → `718bc1e`; `v2.4.0` → `f8c2a33`; `v2.4.0-bug25` →
  `e85e063`; `v2.2.1` → `231a3fb`; `v2.2.0` → `ab9e7b7`
- CI: Lint **#578 на `856dc9d` — success**. #576/#577 были красными только
  на 4 jsdom-проверках `toLocaleString` (Node 20/en vs Node 24/ru); продукт
  и артефакты не затронуты, исправлено тестом в `856dc9d`

## 2. Метрики (2026-11-30, HEAD `718bc1e`)

- `content.ts`: **3 198** строк (цель ≤3 200 — выполнено: Stage 10 вынес
  отрисовку бейджа в `core/widget.ts`)
- `processAndSend`: **397** строк (цель ≤400 — выполнено тем же выносом)
- TS Stage 11 (2026-11-30): шесть classic content-модулей переведены на TS
  (`content-archive`, `content-publish`, `content-tape-restore`,
  `content-observer`, `content-process-prelude`, `content-metric-diag`);
  `core/content-*.js` больше нет. Live smoke Firefox: journal save → F5 →
  restore PASS (evidence `acceptance/BIG-2026-11/2.4/live/ts-group1-2026-11-30/`)
- TS Stage 12 (2026-11-30): `options/options.ts`, `options/i18n-apply.ts`,
  `print/print.ts`; HTML ссылается на `.ts`, build выдаёт прежние
  `dist/options.js`/`dist/print.js`/`dist/shared-i18n.js`. Live options/popup
  Firefox PASS (evidence `acceptance/BIG-2026-11/2.4/live/ts-stage12-2026-11-30/`)
- TS Stage 13 (2026-11-30): `parser/pdf-text.ts`, `parser/pdf-host.ts`,
  `parser/offscreen.ts`; build снимает типы esbuild'ом и кладёт classic
  `dist/parser/*.js` (offscreen.html и Firefox background.scripts не менялись).
  Live PDF в Firefox: `parsePdf` реального PDF → `"Hello PDF Stage 13"` PASS
  (evidence `acceptance/BIG-2026-11/2.4/live/ts-stage13-2026-11-30/`)
- TS Stage 14 (2026-12-01): `core/pdf-bytes.ts`, `core/pdf-parser.ts`;
  PDF-тема закрыта полностью. Live: `AiCmPdf.fromBytes` на Qwen →
  `"Hello PDF Stage 13"`; `AiCmPdfBroker` в Firefox background —
  `hasFirefoxHost=true`, `hasOffscreenHost=false` (evidence
  `acceptance/BIG-2026-11/2.4/live/ts-stage14-2026-12-01/`)
- tests: **317 suites / 4831 passed / 7 skipped / 0 failed**
- eslint: **0 errors / 0 warnings** (`lint:baseline`)
- catch-hygiene: **13/13**, 422 записи
- architecture-lint: **0** (222 файла)
- `build` / `build:prod`: exit 0
- `tsc --noEmit`: **0**
- `web-ext lint` (dist-firefox): **0 errors**, 5 warnings (3× PDF.js
  dynamic import локальных модулей, `service_worker` для Chrome,
  desktop-only Android)

## 3. Текущая задача

2.4.1 выпущен и одобрен AMO. P1 (BUG-28 live), P2 (метрика Qwen),
P3 (коммит/тег/Release/AMO ZIP) закрыты.

**P5 выполнен 2026-11-30:** владелец удалил тестовые ходы
`PROBE-USAGE-1/2/3` и тестовые чаты `MARKER-*` из аккаунта Qwen.

Осталось (не блокеры 2.4.1): нет — Firefox live-tail/opt-out подтверждён
2026-11-30 (PASS 5/5), см. §4. Дополнительно после релиза закрыто:
сброс `aiCmQwenStaleDomSince` на chat-change (BUG-28), Stage 10 —
отрисовка бейджа вынесена в `core/widget.ts` (`content.ts` 3 198,
`processAndSend` 397), Stage 11 — шесть `content-*` модулей переведены
на TS (live smoke PASS), Stage 12 — options/print/i18n переведены на TS
(live options/popup PASS), Stage 13 — parser/pdf переведён на TS
(live PDF `parsePdf` PASS), Stage 14 — `pdf-bytes`/`pdf-parser` переведены
на TS (live `fromBytes` + broker PASS); PDF-тема закрыта.

Desktop apps обновлены и выпущены 2026-11-30:
`DeepSeek-Monitor 1.3.1` (встроенное расширение 2.4.1) и
`Google-AI-Monitor 1.2.1` (2.4.1), MSI + GitHub Releases.

Артефакты 2.4.1: `acceptance/BIG-2026-11/2.4/release-2.4.1/`
(`ai-context-monitor-v2.4.1.zip`, `ai-context-monitor-firefox-2.4.1.zip`,
`source-code-2.4.1.zip`); GitHub Release:
`https://github.com/shtakan/ai-context-monitor/releases/tag/v2.4.1`.

## 4. Живая приёмка

- 2.3: 8 площадок PASS.
- 2.4 smoke: Gemini, ChatGPT, Qwen, AI Studio, Claude, Perplexity, GSA — PASS.
- PDF Chrome: PASS; PDF Firefox: PASS (pdf.js local fallback на Qwen после F5).
- BUG-25 Chrome live: pending → F5 → auto restore → merge; opt-out
  off/on проверен end-to-end 2026-11-28.
- BUG-25 Firefox live 2026-11-30: **PASS (5/5)** — journal on
  `restored=["FF-BASELINE"]`; после F5 `tailPending=false`,
  `recoveredLiveTail=true`, `recoveredFrom='live-tail'`; opt-out off
  `enabled=false`, `keys=[]`, `restored=[]`; opt-out on
  `restored=["FF-REENABLED"]`. Evidence:
  `acceptance/BIG-2026-11/2.4/live-bug25/firefox-2026-11-30/`.
- TS Stage 12 live 2026-11-30: options/popup Firefox **PASS** (v2.4.1,
  все контролы, chrome.storage/i18n, toggle `aiCmDebugLogs` пишет/возвращает);
  evidence `acceptance/BIG-2026-11/2.4/live/ts-stage12-2026-11-30/`.
- TS Stage 13 live 2026-11-30: parser/pdf Firefox **PASS** — `pdf.js`
  dynamic import, `AiCmPdfText.collectPages`, `AiCmPdfHost.parsePdf`
  реального PDF → `"Hello PDF Stage 13"`; evidence
  `acceptance/BIG-2026-11/2.4/live/ts-stage13-2026-11-30/`.
- TS Stage 14 live 2026-12-01: pdf-bytes/pdf-parser Firefox **PASS** —
  `AiCmPdf.fromBytes` на Qwen → `"Hello PDF Stage 13"` (локальный путь),
  `AiCmPdfBroker` в background: `hasFirefoxHost=true`,
  `hasOffscreenHost=false`; evidence
  `acceptance/BIG-2026-11/2.4/live/ts-stage14-2026-12-01/`.
- BUG-27 live: нормализованные MD↔TXT и JSON↔JSON — 268/268, diff 0.
- BUG-28 Firefox live 2026-11-29 15:55: PASS — A 118.6 %, B 25 %,
  cache-replay ×3, бейдж за 0.7–1.1 с, один max-hold 10.4 с; вечного
  hold/spa-suppress нет.
- P2 Qwen metric live 2026-11-29/30 (Chrome + Firefox):
  переписка 190 608 (19.1 %), в модель 20 525 (2.1 %), архив
  1 186 585 (118.7 %), сжатие ×9.3 → 11 %, кольцо оранжевое;
  состояния загрузки «…» → `~0.3 %` (частичный архив 3 224) → 19.1 %.
- BYOK exact-off AI Studio / exact-on Gemini: PASS.
- Диагностика AI Studio: PASS.

## 5. Инфраструктура

- Browser: `bsk` по умолчанию; CDP — `C:\Users\oleg\browser-mediators`
  (`start-chrome.ps1`, `cdp-eval.mjs`, `cdp-shot.mjs`); глобальная
  инструкция `browser-mediators/GLOBAL.md` подключена.
- Firefox live: запускать БЕЗ `-marionette` (иначе `navigator.webdriver=true`,
  Google блокирует вход, Qwen не обновляет токен); рабочий профиль —
  `hJ2udkW2.Профиль 1` (default в `profiles.ini`), лишний пустой
  `hJ2udkW2.Профиль` можно удалить.
- Документация: `docs/README.md`, `PROJECT_HANDOFF.md`.
- Acceptance 2.4: `acceptance/BIG-2026-11/2.4/`.
- Desktop apps (2026-11-30): `~AI~\ai-desktop-app` — DeepSeek-Monitor
  **1.3.1** (repo `shtakan/deepseek-monitor-desktop`); `~AI~\google-ai-desktop-app`
  — Google-AI-Monitor **1.2.1** (repo `shtakan/google-ai-monitor`). Встроенное
  расширение 2.4.1; обновление — `dist` → `ai-context-monitor/`, сохранить
  `polyfill.js`/`manifest.json`, `node build-pake-bundle.js`, `pake ... --app-version`,
  `node scripts/check-version-sync.mjs`; MSI в GitHub Releases.

## 6. Известные ограничения

- Qwen history endpoint на чате 4 МБ отвечает ~60 с; бейдж показывает «…»,
  затем (после 20 с) частичную оценку с «~» — это провайдерская задержка,
  не виджет.
- Qwen сжимает контекст; политика сжатия не публикуется. «В модель ушло»
  известно только после SSE-ответа в ЭТОМ браузере (history API `usage`
  не содержит); число хранится per-conv 24 ч.
- BUG-27: основной бейдж считает переписку без веб-панелей; архив с
  панелями — отдельная строка тултипа; файл — только переписка.
- PDF Firefox: temporary add-on; профиль-копия `C:\Temp\firefox-aicm`.
- Firefox: автоматический live-tail restore и opt-out live ещё не проверены
  (unit-тесты и Chrome live есть).
- Dependabot: все 5 обновлений в дереве — eslint 10.15.0, globals 17.14.0,
  jsdom 30.5.2, TS 7.0.2, pdfjs 6.5.438.
