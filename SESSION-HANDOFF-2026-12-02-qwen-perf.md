# SESSION HANDOFF — 2026-12-02 — P1 Qwen/Firefox закрыт

**Читать первым:** `STATE.md` (метрики, коммиты, ограничения).
**Репозиторий:** `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean`.
**Ветка:** `main`, HEAD `d5b3b42` (7 коммитов серии P1), CI Lint #600 success.

## 1. Состояние

- Версия **2.4.3** (не менялась); релиз `v2.4.3` = `5166862`.
- Гейты: Jest **319 / 4841 / 7 skipped**, tsc 0, eslint 0, catch-hygiene 13/13 (422),
  architecture-lint 0 (228), build 53 `.js`.
- Рабочее дерево после docs-коммита чистое; push — шаг владельца.

## 2. Что закрыто (P1, чат 376 сообщений / 4.1 МБ, Firefox)

Снимок `qwen-payload-shape → qwen-history emit`: **12 943 → 3 482 мс**.
Обходов DOM на снимок: **3–4 → 1**. Токенизация 4 МБ: **229 → 32 мс**.

- `2a10bb2`, `1753100` — диагностика: гейт `aiCmPerf` (sessionStorage), `steps=` внутри
  `extractMessages` (readable/detach/restore/reasoning), разбор профиля.
- `c0bfe34` — prelude больше не извлекает DOM: `countMessageNodes()` (счётчик узлов).
- `5e0f06f` — один снимок DOM на task (`aiCmAdapterPassGet/Text`, микрозадача чистит).
- `88eda4e` — бейдж перерисовывается на границе окна «Загрузка полной истории…» (20 с):
  раньше «…» висел до следующего прохода, после ускорения проходов — вечно.
- `141b660` — canonical и `tryInit` делят снимок прохода.
- `d5b3b42` — токенизатор на `charCodeAt` (×7–10), эквивалентность против regex-оракула.

Evidence: `acceptance/02.12.26/qwen-perf/` (`PLAN.md`, `summary.md`, логи `c1…h1`,
`perf-report.mjs`, `profile-report.js`, `Firefox 2026-12-02 15.43 profile.json.gz`).

## 3. Что осталось

1. **Кэш снимка между task'ами** для окна ожидания истории (~30 с у провайдера): сейчас
   каждый timer-проход (`staleTimer`, повторный `processAndSend`) снова снимает DOM
   (~3 с). Нужна инвалидация по счётчику мутаций наблюдателя — отдельная задача с тестами.
2. **Полнота истории Qwen** (найдено 2026-12-02): пустой ответ полной истории трактуется как
   `skip no-messages`, снимок остаётся `baseComplete=false` → «~» на бейдже и префикс
   `[LOW CONFIDENCE]` в файле, хотя содержимое совпадает с чатом. Пока оставлено
   консервативно; отдельная задача — доказывать «корень» по `has_more_older=false` и
   валидному 200. Детали — `STATE.md`, §3.
3. **`qwen-dom-diag`** — закрыто `b8e21b9`.
4. P2 backlog: автоапдейтер встроенного расширения desktop apps;
   Claude paste-queue matching (дормантен на текущем формате).
5. `aiCmPerf`-диагностика осталась в коде (выключена по умолчанию; один
   `sessionStorage.getItem` на вызов) — решить, оставлять ли в релизе.

## 4. Окружение/команды

- Гейты: `npx jest --silent`, `npx tsc --noEmit`, `npx eslint . --max-warnings 0`,
  `npm run lint:arch`, `npm run build:prod`, `npx web-ext lint --source-dir dist-firefox`.
- Firefox live — **без** `-marionette`; профиль `hJ2udkW2.Профиль 1`; сборка `npm run build`
  (неминифицированная — имена функций читаемы).
- Замеры: `sessionStorage.setItem('aiCmPerf','1')` + `aiCmDebug` по необходимости; разбор
  лога — `node acceptance/02.12.26/qwen-perf/perf-report.mjs <log>`.
