# SESSION HANDOFF — 2026-12-02 — P1 Qwen закрыт (Firefox + Chrome + P1b)

**Читать первым:** `STATE.md` (метрики, коммиты, ограничения).
**Репозиторий:** `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean`.
**Ветка:** `main`, HEAD `2a3862e` (P1 `2a10bb2`…`1d6042b` + Claude/desktop `2a3862e`),
CI Lint #605 success; `2a3862e` — на пуш.

## 1. Состояние

- Версия **2.4.3** (не менялась); релиз `v2.4.3` = `5166862`.
- Гейты: Jest **321 / 4870 / 7 skipped**, tsc 0, eslint 0, catch-hygiene 13/13 (422),
  architecture-lint 0 (228), build 53 `.js`.
- Рабочее дерево после docs-коммита чистое; push — шаг владельца.

## 2. Что закрыто (P1, чат 376 сообщений / 4.1 МБ)

Firefox: снимок `qwen-payload-shape → qwen-history emit`: **12 943 → 3 482 мс**.
Обходов DOM на снимок: **3–4 → 1**. Токенизация 4 МБ: **229 → 32 мс**.
Chrome (live, HEAD `0825268`): снимок **3 809 → 1 337 мс**, обходов **4 → 1**,
токенизация **208 → 27 мс**.

- `2a10bb2`, `1753100` — диагностика: гейт `aiCmPerf` (sessionStorage), `steps=` внутри
  `extractMessages` (readable/detach/restore/reasoning), разбор профиля.
- `c0bfe34` — prelude больше не извлекает DOM: `countMessageNodes()` (счётчик узлов).
- `5e0f06f` — один снимок DOM на task (`aiCmAdapterPassGet/Text`, микрозадача чистит).
- `88eda4e` — бейдж перерисовывается на границе окна «Загрузка полной истории…» (20 с):
  раньше «…» висел до следующего прохода, после ускорения проходов — вечно.
- `141b660` — canonical и `tryInit` делят снимок прохода.
- `d5b3b42` — токенизатор на `charCodeAt` (×7–10), эквивалентность против regex-оракула.
- `b8e21b9` — `qwen-dom-diag` собирает данные только под `aiCmDebug` (было 38 мс FF /
  242 мс Chrome на каждый emit); `6b58198`, `0825268` — фиксация в docs.
- `9c42229` — P1b: снимок Qwen живёт между task'ами (ключ `site|convId|DOM-revision|
  countMessageNodes`, TTL 10 с; observer двигает ревизию на `hasNewText`). В
  `ff-run-j1.log` тяжёлых обходов **3 вместо 4** (9.4 с вместо 13.2), бюджет **3 401 мс**,
  один проход — cache-hit; 10 behavior-тестов `adapter-pass-cache-freshness`.
- `1d6042b` — полнота истории Qwen: HTTP 200 с `success:false` (`code=Not_Found`) больше
  не помечается `fh=done`; конверт проверяется до записи состояния, ошибка/пустой документ
  уходят в fallback на базовую страницу. `complete=true` — только при
  `has_more_older=false` базы. Live `ff-run-k1.log`: `baseComplete=1`, бейдж 22.2 % без
  «~», файл без `[LOW CONFIDENCE]`; тело экспорта побайтово равно прежнему.

Evidence: `acceptance/02.12.26/qwen-perf/` (`PLAN.md`, `summary.md`, логи `c1…h1`, `j1`,
`k1`, `chrome-run-a1.json`, `chrome-qwen-p1-2026-12-02.png`, `perf-report.mjs`,
`profile-report.js`, `Firefox 2026-12-02 15.43 profile.json.gz`).

## 3. Что осталось

1. **P1b-кандидат (не задача):** второй пред-исторический обход инвалидируется новым текстом,
   хотя структура снимка та же; уточнение — ключ по `aiCmDomTextSig` вместо сырой ревизии.
   Риск: слепое пятно на правках той же длины.
2. **`qwen-dom-diag`** — закрыто `b8e21b9`; **кэш между task'ами** — закрыто `9c42229`;
   **полнота истории** — закрыто `1d6042b`.
3. **Desktop auto-sync** — закрыто `tools/sync-desktop-apps.mjs` (`docs/DESKTOP-SYNC.md`):
   `--dry-run` / `--msi`, app-версия — отдельный релизный шаг. **Claude paste-queue** —
   закрыто `9a028da` (single-blob fallback для `attachments[]`; `files[]` — exact/preview).
4. **AI Studio `kind=count`** — принято как ограничение 2026-12-02: native header
   (`aiCmAistudioNativePromptTokens`) — авторитетный numerator, `kind=count` — cross-check.
   **`aiCmPerf`** — оставлен под гейтом, по умолчанию выключен (решение 2026-12-02).

## 4. Окружение/команды

- Гейты: `npx jest --silent`, `npx tsc --noEmit`, `npx eslint . --max-warnings 0`,
  `npm run lint:arch`, `npm run build:prod`, `npx web-ext lint --source-dir dist-firefox`.
- Firefox live — **без** `-marionette`; профиль `hJ2udkW2.Профиль 1`; сборка `npm run build`
  (неминифицированная — имена функций читаемы).
- Замеры: `sessionStorage.setItem('aiCmPerf','1')` + `aiCmDebug` по необходимости; разбор
  лога — `node acceptance/02.12.26/qwen-perf/perf-report.mjs <log>`.
