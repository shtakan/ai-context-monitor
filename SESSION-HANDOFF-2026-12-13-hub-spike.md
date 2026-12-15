# Session handoff — hub spike and paused distribution (2026-12-13)

Статус: **релиз 2.5.2 опубликован и AMO 2.5.2 одобрена 2026-12-15; desktop
1.3.14 / 1.2.14 — предыдущие релизы (ждут sync 2.5.2 и drag-drop); growth P0
сделан; публичные запуски на паузе по решению владельца. Hub переведён на child
webviews и четыре сайта (ChatGPT, Claude, Gemini, DeepSeek) с ленивым
созданием; входы выполнены вручную, badge-фиксы подтверждены. Gemini
in-page виджет восстановлен (Trusted Types + ensure-loop), ChatGPT adapter
игнорирует скрытые узлы прошлого чата. Память четырёх реальных чатов
замерена; неактивные вкладки переведены на WebView2 **Low** memory target.
Расхождение Gemini badge с браузером (4×) исправлено: битая или раздутая
сетевая база заменяется DOM-адаптером. Claude `isInitialized` и первый
ChatGPT badge исправлены. Health check, refresh-bundle и тестер-гайд готовы;
собственный E2E четырёх сайтов — PASS. Набор 5–10 пользователей заменён
self-test, субъективное удобство ещё не проверено. По токенам Gemini
принято решение A: hub остаётся на эвристике, API key не хранит. Usability-
тест (один тестер) выиграл hub, но для ежедневного использования нужны
панель настроек и автообновление. **Панель настроек hub сделана 2026-12-14:**
модель по сайтам, лимит, зоны badge, показ виджета, тариф Gemini; локальный
`settings.json`, без API-ключей. На проверке настроек найден **Gemini
partial base**: первый SPA-вход давал 3.2 %; после floor-repair/parser-preserve
база 120 / 122 908 (29.9 %), исторические 101 сообщение / 31.6 % больше не
предел. Drag-and-drop в desktop исправлен одной строкой и подтверждён
на тестовой сборке DeepSeek. Панель настроек перепроверена 2026-12-14 на
четырёх stub-origin без логинов (сохранение/рестарт, live-обновление, зоны
badge, виджет) — PASS. Floor-repair (`64037ff`) и parser-preserve (`7796417`)
для Gemini сделаны: корень 5.0 % был в затёртом MAIN-парсере (assistant-only
база `60 / 431 586`). После фикса длинный чат: **120 / 122 908**, 60 user +
60 assistant, **29.9 %**, пол `120 / 123 068`, reload — `data-complete`.
Браузерное расширение: на `e292…` — **37.9 % / 48 524**, hub совпадает; на
`198…` — **29.9 % / 38 295** против hub 29.9 % / 38 254 (+41 токен); оба
стабильны. Tape-инвалидация при `reachedStart` + restored-only ходах
сработала, лента 198 пересобрана из сети. Badge float исправлен: разморозка
лоадера пересчитывает по текущей базе. **Usability 3–8 панели настроек
пройдена на реальном Gemini 2026-12-14 (hub `c1ebbfe`, `d22e9af`):** лимит
90/Auto, зоны 55/85 на badge и кольце, live-смена зон, виджет off/on, тариф
Gemini, модель, reload/рестарт, ключи на реальных ChatGPT/Claude/DeepSeek,
секретов нет; функциональных дефектов настроек нет, исправлены подсказки
формы и окно 640×860 (`scrollHeight` 922 → 860). Следующее — этап B
(автообновление hub) — **выполнен 2026-12-14**, а 2026-12-15 production-канал
подготовлен и опубликован: публичный репозиторий `shtakan/ai-context-hub`,
production-ключ `09D0D3145E5E52B3` (private вне репо/секретов), endpoint
GitHub Releases, релиз `v0.1.0` с установщиком и `latest.json`, локальный и
живой E2E — PASS (hub `4edaae4`, tag `v0.1.0`). Публичные запуски
расширения/desktop по-прежнему на паузе.**
Этот файл — источник истины для новой сессии после компактизации.

## 1. Снимок состояния

| Объект | Ветка | HEAD / тег | Версия |
|---|---|---|---|
| `ai-context-monitor-clean` | `main` | `923e0a7` + docs (AMO 2.5.2), tag `v2.5.2` → `923e0a7` | **2.5.2** |
| DeepSeek-Monitor | `main` | `d727a34`, tag `v1.3.14` | **1.3.14** |
| Google-AI-Monitor | `master` | `56aa38c`, tag `v1.2.14` | **1.2.14** |
| `ai-context-hub` (spike) | `main` | `e8d51b6`, tag `v0.1.0` → `4edaae4`, `origin` = `shtakan/ai-context-hub` | **0.1.0** |

- Extension GitHub Release `v2.5.2` (2026-12-15): tag `v2.5.2` → `923e0a7`,
  Release ZIP #66 success, 4 ассета + 2 auto source archive; Chrome
  `ai-context-monitor-v2.5.2.zip` 3 502 253 B / SHA-256 `1107b8bf…927d8`,
  Firefox `ai-context-monitor-firefox-v2.5.2.zip` 3 502 339 B /
  `73a0a6cd…be3f0`, source `source-code-2.5.2.zip` 3 793 618 B /
  `2e88f429…5a40e`, `SHA256SUMS.txt` 288 B; сверено — PASS. AMO 2.5.2 —
  **одобрена и опубликована** 2026-12-15 (0 ошибок, 5 предупреждений).
  Lint #818 (`923e0a7`) — success. Подробности — §8.D.
- Hub GitHub Release `v0.1.0` (2026-12-15): 2 ассета —
  `AI.Context.Hub_0.1.0_x64-setup.exe` 2 136 158 B / SHA-256
  `0A6EB1EE…0CB13D`, `latest.json` 1 359 B; endpoint канала
  `https://github.com/shtakan/ai-context-hub/releases/latest/download/latest.json`;
  draft=false, prerelease=false.

- GitHub Release `v2.5.1`: 4 ассета; Chrome 3 435 858 B /
  `febc0b51…b6de`, Firefox 3 435 944 B / `5ee00215…107e`, source
  3 727 381 B / `da192330…bfae`; Release ZIP #65 success.
- AMO 2.5.1 — **опубликована** 2026-12-13, карточка обновлена: EN/RU Summary
  и Description, категории `privacy-security` + `search-tools`, теги
  `chat, privacy, search, security`, privacy policy, homepage — лендинг,
  лицензия MIT, 5 скриншотов с подписями. Публичная статистика на 13.12:
  **6 DAU, 0 отзывов** — ожидаемо. AMO 2.5.2 — **одобрена и опубликована**
  15.12.2026 (0 ошибок, 5 предупреждений).
- Desktop MSI: DeepSeek 1.3.14 / `e0f215cc…`, Google 1.2.14 /
  `ffa006f9…`; rollout **100 %**, `latest.json` disabled=false.
- CI: Lint #786 (`288e53b`) — success; `Deploy site #1/#2` — success.

Гейты расширения:

```text
Jest        357 suites / 5300 passed / 7 skipped
coverage    88,59 % statements / 77,34 % branches / 93,75 % functions (2026-12-15)
tsc         default / strict / strict-core / unused — 0
eslint      0
arch        8 / 255 / 0
content     406 866 / 412 000
background   37 138 / 63 000
options      75 659 / 78 000
```

## 2. Что уже сделано

- Релизы 2.5.0/2.5.1; desktop 1.3.13/1.2.13 и 1.3.14/1.2.14.
- Технический аудит и Волны 1–4 закрыты:
  `docs/audits/2026-12-12-project-audit.md`,
  `docs/decisions/2026-12-12-wave{1,2,3,4}-*.md`.
- Growth-аудит: `docs/audits/2026-12-13-growth-strategy.md`.
- P0 growth:
  - README RU/EN переписаны вокруг «Never lose a long AI chat»;
  - технические детали вынесены в `docs/ARCHITECTURE.md`, `docs/QWEN.md`;
  - лендинг `site/` опубликован: <https://shtakan.github.io/ai-context-monitor/>;
  - GitHub Pages включён, workflow `.github/workflows/pages.yml`;
  - демо `site/assets/demo.gif` / `.mp4` (23 секунды, 5 платформ);
  - AMO-карточка: `docs/amo-listing.md`;
  - launch kit: `docs/launch-kit.md`;
  - черновик статьи для Хабра: `docs/habr-article.md`.
- Hub settings panel (2026-12-14): отдельное окно `hubsettings`, четыре
  селекта модели по сайтам, лимит (% от автоматического предела), зоны badge warning/critical
  (дефолт 50/80), показ in-page виджета, тариф Gemini. Хранение —
  `settings.json` в профиле hub; без API-ключей и секретов. Повторно
  проверена 2026-12-14 на четырёх stub-origin (без логинов) — PASS. Затем
  usability 3–8 пройдена на реальном Gemini-чате 2026-12-14 (hub `c1ebbfe`,
  `d22e9af`): лимит 90/Auto, зоны 55/85, live-смена зон, виджет off/on,
  тариф Gemini (free/ai-plus/ai-pro/ultra/auto), модель, reload/рестарт,
  ключи на реальных ChatGPT/Claude/DeepSeek, секретов нет; исправлены
  подсказки формы и окно 640×860 (`scrollHeight` 922 → 860). См.
  `C:\Users\oleg\Desktop\~AI~\ai-context-hub\docs\SETTINGS-2026-12-14.md`,
  `docs/VERIFY-SETTINGS-2026-12-14.md`,
  `C:\Users\oleg\Desktop\~AI~\ai-context-hub\docs\USABILITY-SETTINGS-2026-12-14.md`.
- Hub auto-update, этап B (2026-12-14): `tauri-plugin-updater` 2.14.1 в
  Rust, команды `hub_check_update` / `hub_download_install_update`,
  NSIS + `createUpdaterArtifacts`, `requireSignedVersion`, кнопка/статус в
  верхней панели, `tools/make-latest-json.mjs`. Первый локальный E2E — с
  dev/test-ключом (удалён); см. `docs/VERIFY-AUTO-UPDATE-2026-12-14.md`.
- Hub production-канал (2026-12-15): публичный репозиторий
  `https://github.com/shtakan/ai-context-hub`, production-ключ
  `09D0D3145E5E52B3` (private и пароль вне репо; в git только pubkey),
  endpoint GitHub Releases; коммиты `9000ed5` (pubkey), `d6a12a1` (endpoint),
  `4edaae4` (docs), tag/релиз `v0.1.0`. Установщик 0.1.0 — 2 136 158 B,
  `.sig` `version:0.1.0`, key id совпадает. Локальный E2E с production-ключом
  (0.1.0 → 0.1.1, подмена версии/подписи, полная установка/удаление) — PASS;
  живой endpoint: auto-check `Update v0.1.0` на 0.0.9, dry-run
  `{bytes:2136158, signatureVerified:true}`, 0.1.0 → `available:false`. См.
  `C:\Users\oleg\Desktop\~AI~\ai-context-hub\docs\AUTO-UPDATE-2026-12-14.md`,
  `docs/VERIFY-AUTO-UPDATE-2026-12-15.md`.
- Gemini partial base (2026-12-14): first SPA entry showed 3.2 % on a long
  chat. Hub-only loader flag forces the visible-scroll fallback; the top bar
  marks a tiny base `…` and a partial base `~12–15.7 %`; the extension
  ignores a shrunken network snapshot for the same chat. The 3.2 % root
  cause was the clobbered MAIN parser (see parser preserve below); after the
  fix the same chat is `120 / 122 908 / 29.9 %`, browser parity. See
  `C:\Users\oleg\Desktop\~AI~\ai-context-hub\docs\GEMINI-PARTIAL-BASE-2026-12-14.md`.
- Gemini floor repair (2026-12-14): `floorContradictionVerdict` +
  `writeRepairedFloor` заменяют пол, который описывает меньше ходов при
  вдвое большем тексте, чем база; оракул не подтверждает полноту по такому
  полу. ADR: `docs/decisions/2026-12-14-gemini-floor-repair.md`. На живом
  чате пол `60 / 431 586` был репарирован до `80 / 81 731`, затем `120 /
  123 068`.
- Gemini parser preserve (2026-12-14): корень 5.0 % — `content.js` в
  single-world hub затирал полный `GeminiBatchexecuteParser` двухполевой
  заглушкой, ingest падал в `collectContent` и строил assistant-only базу
  `60 / 431 586`. `pickGeminiParserApi` сохраняет MAIN-парсер, stub остаётся
  только для ISOLATED-мира расширения. ADR:
  `docs/decisions/2026-12-14-gemini-hub-parser-preserve.md`. После фикса
  длинный чат: **120 / 122 908**, 60 user + 60 assistant, **29.9 %**,
  reload `data-complete`, откат после `vf5` не воспроизводится. Браузерное
  расширение на том же чате: **29.9 % / 38 280 токенов**, модель
  `3.6 Flash`, предел `Авто 128K`, окно `1 048 576`, источник
  `live (сеть/DOM)`, вложения ≈ 2 580; паритет, 38.8 % было другое
  состояние/ветвь, exact/BYOK не используется.

## 3. Дистрибуция — пауза

Владелец поставил дистрибуцию на паузу: публичные запуски даются тяжело.
**Не публиковать ничего без прямой команды.**

Что уже проверено:

- **HN:** Show HN временно ограничен для новых аккаунтов; пост не создан.
  Обходы не использовались.
- **Reddit r/ChatGPT:** требует comment karma > 0; у аккаунта 0.
- **Reddit r/SideProject:** пост опубликован, но удалён **site-wide
  фильтрами Reddit**, не модераторами. Ссылка непубличная. Не перепубликовать
  сразу, не использовать alt-аккаунты и накрутку.
- **Habr:** владелец зарегистрирован/вошёл как `Shtakan`; статья сохранена
  как черновик в редакторе (backup на 21:13) и в `docs/habr-article.md`.
  **Не опубликована.** Причина: низкая уверенность и шероховатости текста.
  Публикация — только по отдельной команде.
- Следующие каналы, если владелец вернётся: Product Hunt, Habr, VC.ru,
  dev.to; Reddit — позже, после истории аккаунта.

## 4. Hub spike: четыре сайта и ленивые webviews (2026-12-13/14)

Путь: `C:\Users\oleg\Desktop\~AI~\ai-context-hub`
GitHub: `https://github.com/shtakan/ai-context-hub` (публичный), `origin/main`
= HEAD `4edaae4`, tag `v0.1.0` → `4edaae4` (child webviews — `c6f1097`, docs —
`478a340`, Claude/Gemini + lazy — `035f935`, badge fixes — `90f3a1e`,
drag-drop — `3b5762f`, Gemini widget — `07e131d`, ChatGPT hidden nodes —
`b5c5cfc`, low memory + SPA init — `4bb6fe8`, health/refresh/tester guide —
`edf0e55`, self-test + Gemini DOM parity — `139e3ae`, Claude/ChatGPT first
badge — `a024d67`, heuristic decision — `c5a4734`, ChatGPT full history —
`0e43b62`, usability docs — `09123eb`, settings panel — `e3e8c47`,
settings docs — `cf7f028`, Gemini partial fix — `47262e7`, Gemini docs —
`89f8c38`, partial usability — `2dd5d3e`, Gemini timebox — `5527b7e`,
settings verify — `c055896`, settings UX fix — `c1ebbfe`, usability 3–8
docs — `d22e9af`, auto-update feature — `19d277f`, auto-update docs —
`987e6d2`, production pubkey — `9000ed5`, GitHub endpoint — `d6a12a1`,
production docs — `4edaae4`).
Опубликован: GitHub Release `v0.1.0` (2026-12-15), публичный канал
автообновления — `releases/latest/download/latest.json`.

### Что сделано и проверено

- Базовое `tauri::window::WindowBuilder` + локальный webview `hubbar` +
  content webviews для ChatGPT, Claude, Gemini и DeepSeek.
- **Ленивое создание:** при старте создаётся только активный сайт; остальные
  webview создаются через `window.add_child` при первом клике по вкладке.
- Переключение вкладок — show/hide webview, без навигации.
  **Проверено:** текст `persist test 123`, введённый в ChatGPT, пережил
  переход на DeepSeek и обратно.
- Верхняя панель: четыре вкладки, активная вкладка, badge, reload. Заголовок
  окна меняется на `AI Context Hub — <site>`.
- Badge: Rust-поток каждые 800 мс читает
  `#ai-context-widget .ai-widget-text` через `eval_with_callback` и
  отправляет `hub-state` в `hubbar`. **Проверено** на локальной тестовой
  странице: 12% → 55% → 91%, цвет точки и badge меняются; работает и для
  неактивной вкладки.
- **ChatGPT SPA:** hub-only `hub/spa-watch.js` на смене URL отправляет
  `ai-cm-conversation-changed`. **Проверено:** чат 1 `0.9%` → чат 2
  `—` (reset) → `1.7%`. На новом чате `/` верхний badge показывает `—`,
  старый плавающий виджет скрывается.
- **Gemini fallback:** если плавающего виджета нет, верхняя панель берёт
  `AiCmState.lastPercentage`. Fallback остаётся страховкой; после фикса
  Gemini-чат показывает `0.4%` и в верхней панели, и в in-page виджете.
- **Gemini widget lifecycle (extension-level):** `createWidget` теперь
  создаёт Trusted Types policy для разметки (Gemini блокирует
  `DOMParser.parseFromString(string)`), а ensure-loop раз в 1.5 с
  пересоздаёт виджет после замены `document.body`. Флаг `showWidget=false`
  уважается. **Проверено:** в Gemini-чате in-page виджет существует и
  показывает `0.4%`. Коммит расширения `a090d9b`.
- **ChatGPT adapter (extension-level):** скрытые/`aria-hidden` узлы прошлого
  чата и легаси-слой на `/` больше не читаются. **Проверено:** пустой
  новый чат остаётся `—` (не наследует 1.7%/0.1%), реальный чат снова
  отдаёт процент. Коммит расширения `faf1c8a`.
- **ChatGPT SPA init (extension-level):** после `ai-cm-conversation-changed`
  observer повторяет проверку через 500/1500/3000 мс и сразу зовёт
  `tryInit`, если ходы уже в DOM. **Проверено:** чат, открытый из recents
  позже 7.5 с после загрузки `/`, инициализируется и показывает `0.9%`.
  Коммит расширения `3964bd8`.
- **Low memory для неактивных вкладок:** `hub_switch` прячет вкладку и
  вызывает `ICoreWebView2_19::SetMemoryUsageTargetLevel(Low)`; активная
  возвращается в `Normal`. SPA-состояние сохраняется. **Проверено:**
  пути и badge Claude/Gemini/DeepSeek после возврата не изменились.
- **Gemini base parity (extension-level):** content подменяет сетевую базу
  DOM-адаптером, если (а) в ней нет ни одного user-хода или (б) число
  сообщений совпадает с DOM, а текста больше в 1.5×. Повторы 600/1800/4000/
  8000 мс ловят поздний DOM; флаг `__aiCmGeminiDomPreferredConv` не даёт
  поздним сетевым эмитам перезаписать DOM-базу. **Проверено:** hub `0.1%`
  (98 токенов) и браузер `0.1%` (186 exact) вместо `0.4%`; после
  переключения остаётся `0.1%`. Коммиты `f409b57`, `bbd768a`.
  Остаточное расхождение сырых токенов — эвристика против BYOK exact count.
- **ChatGPT full history (hub-level):** в `pake-bundle.hub.js` добавлен
  MAIN-world `core/page-intercept.js` для `chatgpt.com`. **Проверено** на
  длинном чате: 85 сообщений / 73 149 токенов / 221 238 символов, badge
  `100.0%`, баннер «Контекстное окно заполнено» даёт
  `saturated=chatgpt-context-full`; новый чат `/` остаётся `—`. До фикса hub
  показывал `0.7%` по видимому DOM. Коммит hub `0e43b62`.
- **Health check / refresh:** `npm run health`, `npm run health:live`,
  `npm run refresh:bundle` (`--check`, `--source`). Live-режим читает только
  метаданные badge/token/limit через CDP, без текста чатов. **Проверено:**
  Gemini PASS `0.1%`, bundle/hash/profile/binary PASS.
- **Тестер-гайд:** `docs/TESTER-GUIDE.md` — сценарий, таблица, приватность,
  текст личного приглашения. Публиковать приглашение нельзя без команды.
- **Self-test (2026-12-14):** `docs/SELF-TEST-2026-12-14.md`. Hub E2E:
  ChatGPT `0.9%`, Claude `0.0%`, Gemini `0.1%`, DeepSeek `0.4%`; пути после
  переключения совпадают, черновик ChatGPT пережил переход, reload — PASS.
  Gemini в браузере — тоже `0.1%`. **Исправлено после self-test:** Claude
  поднимает `isInitialized=true` на первой сетевой базе; ChatGPT показывает
  widget `0.9%` на 2-й секунде, без 10-секундного badge-hold. Длинный
  ChatGPT-чат после page-intercept: `100.0%` / 73 149 токенов вместо `0.7%`.
  По сырым
  токенам Gemini (98 эвристика vs 186 BYOK exact) принято **решение A**:
  hub остаётся на эвристике, API key не хранит; health:live показывает
  источник `heuristic`/`exact`. См.
  `docs/decisions/2026-12-14-gemini-heuristic-tokens.md`. Субъективное
  удобство ещё не проверено — нужен один человек.
- **Решение по токенам Gemini (2026-12-14):** вариант A — hub использует
  `Tokenizer v3`, не читает и не хранит Gemini API key, exact count не
  включает. `health:live` показывает `tokens=98 (src=net, heuristic)`.
  ADR: `docs/decisions/2026-12-14-gemini-heuristic-tokens.md`.
- **Usability (2026-12-14):** `docs/USABILITY-2026-12-14.md`. Один тестер:
  hub удобнее четырёх вкладок (единое окно, эстетика). Не хватает панели
  настроек (модель/порог/«Авто») и автообновления; оба одинаково важны,
  ежедневное использование — только после них. Во время теста найден и
  исправлен длинный ChatGPT (`0.7%` → `100.0%`, page-intercept).
- **Диагностика:** `AI_CM_HUB_DIAG=1` пишет метаданные (path, widget,
  `lastPct`, `baseSeen`, `baseComplete`, `suppressed`, `stale`, `msgs`) в
  `AI_CM_HUB_DIAG_FILE`; содержимое чатов не пишется.
- **Drag-drop:** content webviews вызывают `.disable_drag_drop_handler()`;
  тот же вызов подтверждён на тестовой сборке DeepSeek-Monitor (файл
  прикрепился). В hub ручной drop-тест ещё не проводился.
- Reload: `hub_reload` перезагружает активный webview, в том числе созданный
  лениво. **Проверено** на тестовой странице (обновилась метка `loaded: ...`).
- Изменение размера окна 1000×700 — панель и контент пересчитываются.
- Remote-страницы не получают Tauri IPC: capability
  `src-tauri/capabilities/hub-bar.json` только для webview `hubbar`,
  разрешение `core:event:default`. Команды `hub_get_state`, `hub_switch`,
  `hub_reload` доступны локальной панели.
- **Claude:** вход выполнен вручную после Cloudflare CAPTCHA; badge
  работает. CAPTCHA может повторяться при новой сессии; автоматизировать
  её нельзя.
- **Gemini:** вход выполнен вручную через Google/2FA; верхний badge
  работает, in-page виджет восстановлен и показывает `0.1%` на проверочном
  чате (Trusted Types + ensure-loop + DOM-base fallback).
- **DeepSeek:** badge работает; показывается предупреждение «Нестандартная
  среда использования», закрывается, форма пароля работает.
- `npm run check` — OK; `cargo check` — OK; `cargo fmt` выполнен.
- Скриншот обновлён: `docs/spike-deepseek.png` (четыре вкладки, ChatGPT).

### Замер памяти (2026-12-14)

Методика: сумма `WorkingSet64` и `PrivateMemorySize64` у
`msedgewebview2.exe` — потомков `ai-context-hub.exe`, плюс сам процесс.
Профиль `C:\Temp\ai-context-hub-login-2026-12-13`, WebView2
158.0.4370.61, все четыре сайта с реальными чатами.

| Состояние | Working set | Private commit |
|---|---|---|
| Ленивый старт, ChatGPT `/` | **~947 MB** | — |
| 4 реальных чата, без Low | **~1.71 GB** | **~1.27 GB** |
| 4 реальных чата, неактивные `Low` | **~1.09 GB** | **~1.22 GB** |

- Low снижает физическую память примерно на **600 MB** (35%), но почти не
  освобождает commit: неактивные renderer'ы выгружаются в pagefile. Это
  компромисс, а не бесплатная экономия.
- Прежние 353/574 MB не воспроизвелись на текущей сборке/рантайме; по той же
  формуле ленивый старт сейчас ~947 MB. Сравнивать эти числа напрямую нельзя.
- Приложение ~34 MB. Без Low закрытие неактивных вкладок освободило бы
  commit, но потеряло бы SPA-состояние; поэтому выбран Low.

### Панель настроек (2026-12-14)

Коммиты hub `e3e8c47` (feature), `cf7f028` (docs), `c055896` (verify),
`c1ebbfe` (UX-подсказки + вписывание окна 640×860) и `d22e9af` (usability
3–8 docs), HEAD `d22e9af`.

- Кнопка ⚙ в верхней панели открывает отдельное локальное окно `hubsettings`
  (`ui/settings.html`, 640×860). Новый capability
  `src-tauri/capabilities/hub-settings.json` разрешён только этому webview;
  remote-страницам app-команды недоступны (объект `__TAURI__` присутствует,
  но вызов `hub_get_state` отклоняется).
- Поля: модель (четыре селекта, по сайту; `Auto` по умолчанию), context limit
  (1–100 % от окна, пусто = Авто), зоны badge warning/critical (дефолт
  50/80), показ in-page виджета, тариф Gemini (`auto/free/ai-plus/ai-pro/ultra`).
- Список моделей — снимок `utils/model-config.ts`, генерируется
  `tools/gen-models.mjs` в `ui/models.js` (61 запись; ChatGPT 18, Claude 18,
  Gemini 9, DeepSeek 5 после дедупликации/исключений). После изменений
  каталога — `npm run models`; дрейф ловит `npm run models:check`.
- Хранение — `settings.json` в профиле hub (`%APPDATA%\AI-Context-Hub` или
  `AI_CM_HUB_PROFILE_DIR`), атомарная запись, `version: 1`. Только model id,
  проценты, bool и plan; никаких API-ключей, cookies или текста чатов.
- Применение — при `PageLoad::Finished` и сразу после Save: в каждый origin
  пишутся `ai_cm_*` в localStorage, затем hub-only
  `__aiCmHubNotifyStorage(changes, 'sync'|'local')`. `showWidget`,
  `selectedModel`, `customLimit`, `ai_cm_safe_pct_*`, `aiCmGeminiPlan` идут
  как `sync`; `aiCmProactiveThresholds` — как `local`.
  `aiCmProactiveThresholds = [warning, medium, critical]`, `medium` —
  производная середина. Верхний badge получает `warnPct`/`criticalPct` в
  `hub-state` и красится по тем же границам, что кольцо виджета.
- **Проверено:** `cargo test --lib` — 6 passed; `cargo fmt --check`,
  `cargo check`, `npm run check`, `npm run models:check` — OK. Smoke на
  четырёх локальных origin (127.0.0.1:8781–8784, CDP 9333): форма 19/19/10/6
  опций, Save сохранил разные модели по сайтам, limit 90, зоны 55/85, widget
  off, plan ai-plus; все четыре origin получили свои ключи, `settings.json`
  совпал, `hub_get_state` вернул 55/85; верхний badge на подставном
  `hub-state`: 50 % → ok, 60 % → warn, 90 % → danger. На реальной Gemini-
  странице (копия login-профиля, без чтения текста чата) live `showWidget`
  off/on убирает и пересоздаёт виджет; `AiCmWidget.aiCmRingBounds()` →
  `[55,85]`, `zoneColor(50/70/90)` → зелёный/жёлтый/красный. Скриншот
  `docs/settings-panel.png` — только настройки.
- **Повторная проверка (2026-12-14, `c055896`):** debug-сборка, только
  локальные заглушки `127.0.0.1:8781–8784`, окно открыто кликом по ⚙,
  логины не использовались. Подтверждено: 19/19/10/6 опций; отказ при
  limit 101 и зонах 85/55 или 55/56 без записи файла; `settings.json` 274 B,
  ровно 7 полей, модели по сайтам, 90/55/85/off/`ai-plus`; `sync`/`local`
  hook; виджет off/on; ленивый Claude получил свой model id; после reload
  затёртые ключи восстановлены; зоны badge end-to-end 54→ok, 55/60→warn,
  85/90→danger; live-обновление плана на двух открытых webview; после
  рестарта окно и страница показывают сохранённые значения; `Close` и
  `Defaults` ведут себя как заявлено; remote-страница не может вызвать
  app-команду. `cargo test --lib` — 6 passed; `npm run check`,
  `npm run models:check` — OK. См.
  `docs/VERIFY-SETTINGS-2026-12-14.md`.
- **Usability 3–8 на реальном Gemini (2026-12-14, `c1ebbfe`/`d22e9af`):**
  debug-hub на копии login-профиля, чат `e292…` (37.9 %, 48 532 токена,
  лимит 128 000, окно 1 048 576), только метаданные, без текста чатов и
  скриншотов аккаунта. Проверено: лимит 90 → 42.1 % (115 200) и Auto → 37.9 %
  live; зоны 55/85 и свип лимитом 70/69/60/45/44/40 → 54.2 ok / 55.0 warn /
  63.2 warn / 84.3 warn / 86.2 danger / 94.8 danger, цвета badge и кольца
  совпадают; live-смена warning 56→55 при 55.0 % перекрашивает кольцо и
  badge; `showWidget=false` убирает виджет, верхняя панель держит 55 % warn,
  `true` пересоздаёт виджет с границами [55,85]; тариф Gemini: free 32 768 →
  148.1 % danger, ai-plus 128 000 → 37.9 %, ai-pro/ultra 1 048 576 → 4.6 %,
  auto → 37.9 % с `plan-unknown`/`account-limit-unknown`; free + лимит 90 →
  displayLimit 29 491, 164.6 %; модель `gemini-3.6-flash` → tooltip
  «Gemini 3.6 Flash», badge не меняется (тот же предел); `settings.json` —
  7 полей без секретов; рестарт hub → форма и Gemini показывают 69/55/85/off/
  ai-plus/gemini-3.6-flash, 55 % warn, лимит 88 320, виджет скрыт; reload с
  затёртыми `localStorage`-ключами восстанавливает их из `settings.json`;
  `settings.json`/localStorage без API-ключей и секретов; remote-страница
  Gemini не может вызвать `hub_get_settings`/`hub_get_state`; реальные
  ChatGPT (`/`), Claude (`/new`), DeepSeek (`/`) загрузились, получили свои
  model id и `safe_pct_<site>`, после `Defaults`+Save обновились live;
  `Close`/повторное ⚙/`Defaults`/валидация 101, 85/55, 55/56, пустой warn —
  OK. Исправлено: подсказки (модель может не менять badge при равном лимите;
  лимит — % от автоматического предела, а не окна модели; зоны красят и
  верхний badge; тариф — реальные пределы), окно 640×860 без прокрутки
  (`scrollHeight` 922 → 860), скриншот `docs/settings-panel.png` обновлён.
  Ограничение: на ChatGPT/Claude/DeepSeek проверены загрузка, доставка
  ключей и live-обновление на новых чатах; живые диалоги там не открывались.
  Подробности: `C:\Users\oleg\Desktop\~AI~\ai-context-hub\docs\USABILITY-SETTINGS-2026-12-14.md`.
- **Шум генератора:** `npm run check` пишет bundle с LF, в репозитории файл
  хранится с CRLF — `git diff` пуст, но `git status` показывает файл
  изменённым; перед коммитом `git checkout -- ai-context-monitor/pake-bundle.hub.js`.
  `.gitattributes` без renormalize не помогает, поэтому не добавлен.
- **Ограничения:** модель per-site — hub-only (в расширении `selectedModel`
  один глобальный); hub — источник истины для лимита и зон, ручная правка
  порога в in-page виджете перезапишется при следующей загрузке/Save;
  `medium` в hub ни на что не влияет (нет уведомлений/автоэкспорта); на
  медленной странице первый badge может кратко использовать дефолты до
  `Finished`/`sync`; автообновления по-прежнему нет.

### Gemini partial base (2026-12-14)

Коммиты: main `70b75b8` (extension guard), hub `47262e7` (fix),
`89f8c38` (docs).

- **Находка:** длинный Gemini-чат в вебе — **38.8 % / 48 499 токенов**; hub
  при первом входе из сайдбара — **3.2 % / 4 140 токенов** (20 сообщений /
  6 154 символа). Reload иногда показывает промежуточную **10 / 50 059**,
  затем снова 20 / 6 154; полное холодное состояние — **101 / 142 440 /
  31.6 %**.
- **Причина:** лог загрузчика `visible-scroll-skipped reason=not-hidden` ×30 →
  `done reason=not-hidden-wait-cap msgs=66 pendingCursor=1`; порог скрытия
  `LOADER_HIDE_MIN_H=8000` не достигается на чате ~6 832 px, видимый scroll
  пропускается. Затем меньшая сетевая база перезаписывает базу загрузчика.
- **Исправлено:**
  - hub-only флаг `window.__aiCmHubAllowVisibleScroll` из `hub/spa-watch.js`:
    загрузчик после 3 ожиданий поднимает overlay и использует штатный
    `fallback-real-scroll`;
  - верхняя панель: Gemini < 10 000 токенов → `…`, 10 000–30 000 → `~12.0 %`
    / `~15.7 %`; при `loaded=false` тоже `…`;
  - extension guard `core/content.ts`: для того же Gemini-чата входящий
    снимок, который меньше текущей базы более чем в 1.5×, игнорируется;
    больший снимок принимается.
  - Автоматический reload-триггер тестировался и **убран**: он ухудшал
    результат (15.7 % → 12.0 %); reload остаётся ручным.
- **Проверено:** first entry теперь `…` → `~12.0 %` (36 / 48 671 / 15 397)
  или `~15.7 %` (51 / 66 396 / 20 082) вместо 3.2 %; загрузчик показывает
  fallback-real-scroll; полное 101 / 31.6 % воспроизводилось.
  `cargo test --lib` — 6 passed; `npm run check`/`models:check`/`health` OK;
  extension Jest — 353 suites / 5 264 passed / 7 skipped.
- **Остаётся:** 101 сообщение / 31.6 % не гарантированы при первом входе;
  загрузчик может остановиться на 36–51 с `pendingCursor` /
  `base-complete-stall`. Разрыв 12–15.7 % против веб-38.8 % может быть
  большей базой веба и/или exact/BYOK; не закрыто. `~` показывается только
  в верхней панели, in-page виджет — без маркера.
- **Повторная usability (частично):** шаг 1 пройден (⚙ замечена сразу, окно
  помещается, поля понятны); шаг 2 — модель сохраняется, название в виджете
  меняется, badge не меняется при одинаковом пределе 128K. Шаги 3–8
  (лимит, пороги, виджет, тариф, персистентность) приостановлены до решения
  по точности badge. См.
  `C:\Users\oleg\Desktop\~AI~\ai-context-hub\docs\USABILITY-SETTINGS-2026-12-14.md`.
- **Timebox full history (2026-12-14):** `base-complete-stall` срабатывает
  без проверки живого `pendingCursor`; если убрать только это условие —
  90 `stall-retry` на том же stale-курсоре без роста. В localStorage лежит
  раздутый пол `66 / 541 094`; чистый пол `101 / 142 440` даёт пагинацию
  **113 / 153 142 / 43 277 токенов / 33.8 %** (веб 38.8 / 48 499). При 113
  `baseComplete=false`, поэтому чистый пол не сохраняется. Первичная причина
  — порча floor HWM + stale cursor; следующий фикс — repair/validation пола,
  а не снятие stall-guard. exact/BYOK в браузере не проверен. Код timebox
  не оставлен; на момент timebox деревья были на `5527b7e` (hub) /
  `7b7394e` (main); текущие HEAD — см. §1.
- **Floor repair (2026-12-14, main `64037ff`, hub `5e72fd6`):**
  `floorContradictionVerdict` (противоречие — `baseCount` строго больше
  `floorCount` и `baseLen` меньше половины `effectiveLen`) и отдельная точка
  записи `writeRepairedFloor`; ingest заменяет запись текущей базой до
  `resolveFloor`, оракул не подтверждает полноту по противоречивому полу
  (`floor-confirm`, `loader-stable-stop`). Stall-guard, `saveFloor`/HWM и
  self-heal не менялись. ADR
  `docs/decisions/2026-12-14-gemini-floor-repair.md`; hub-бандл
  синхронизирован с runtime расширения, hub-only флаг загрузчика сохранён.
  Новые тесты — 16; Jest 354 / 5 280 / 7 skipped; `lint:strict`,
  `lint:arch` — OK.
- **Живой прогон floor repair (2026-12-14):** debug hub, копия login-профиля,
  длинный чат `198…`, только метаданные. Пол `60 / 431 586`; пагинация дошла
  до `60 / 431 586`, `early-stop reason=clean-end-unscrollable`,
  `oracle=clean-end-stable`, затем состояние упало до `20 / 13 424` с
  `baseComplete=true` — **5.0 %** против веб-38.8 %. Вердикт не сработал:
  count базы равен count пола.
- **Parser preserve (2026-12-14, main `7796417`, hub `d776b68`):** корень
  найден — `content.js` в single-world hub затирал полный
  `GeminiBatchexecuteParser` двухполевой заглушкой; `splitTurnMessages`
  исчезал, ingest уходил в `collectContent` и строил assistant-only базу
  (60 assistant / 431 586, 0 user). Content подменял её DOM-базой 20 ходов,
  но `baseComplete=true` от сети оставался — отсюда 5.0 % и откат после
  `vf5`. `utils/gemini-parser-api.ts::pickGeminiParserApi` сохраняет полный
  MAIN-парсер; stub создаётся только в ISOLATED-мире расширения. ADR
  `docs/decisions/2026-12-14-gemini-hub-parser-preserve.md`; 7 новых тестов,
  Jest 355 / 5 287 / 7 skipped, `content.js` 405 048 / 412 000 B.
- **Живой прогон после parser preserve:** база **120 / 122 908**, роли
  **60 user + 60 assistant**, badge **29.9 %** (панель `29.9%`/`ok`), пол
  репарирован `60 / 431 586` → `80 / 81 731` → `120 / 123 068`. Reload —
  `done reason=data-complete`, `pendingCursor=0`, те же 120/123K; откат
  после `vf5` не воспроизводится.
- **Паритет с браузером (2026-12-14):** расширение в Chrome на том же чате
  показывает **29.9 % / 38 280 токенов**, модель `Gemini 3.6 Flash`, предел
  `Авто = 128 000`, окно `1 048 576`, источник `live (сеть/DOM)`, вложения
  ≈ 2 580 (5 картинок). Hub — те же 29.9 % (38 280 / 128 000). Прежние
  38.8 % на `198…` — другое состояние/ветвь; на `e292…` — см. ниже.
- **Badge float (2026-12-14, `e292103e4b521dae`) — исправлен:** бейдж плавал
  **38.9 % → 37.9 % → 38.8 %**. Причина: во время скрытой загрузки база
  схлопывалась `164 648 → 161 771` (38.8 → 37.9), а `badge-unfreeze` рисовал
  **замороженный pre-freeze снимок** 49 641 (38.8) вместо текущего 48 466.
  Проверка ключа: `[byok] exactCount=false, key=(пусто)` — ключа и exact нет;
  гипотеза exact/BYOK опровергнута. Фикс `core/content.ts`: на разморозке
  `processAndSend()` пересчитывает по текущей базе, старый снимок — только
  fallback. Новый тест 3/3, полный Jest 356 / 5 290 / 7 skipped.
  Живой прогон после reload: `e292…` — **37.9 % / 48 524**, `198…` —
  **29.9 % / 38 295** (hub 29.9 % / 38 254, +41 токен); оба стабильны.
  Для 198: tape-гарды + `shouldInvalidateTape`/`checkTapeInvalidate`
  (вызов из `emitBaseSnapshot` и по завершении лоадера) удалили ленту с 16
  restored-only ходами; следующая загрузка собрала 120 ходов из сети.
  Тесты: `gemini-tape-restore-complete` (7), `events-catalog`, line-pins;
  Jest 357 / 5 300 / 7 skipped; `content.js` 406 866 / 412 000 B.
  Подробности: `docs/BADGE-FLOAT-2026-12-14.md`.

### Ограничения

- Claude CAPTCHA может повторяться; автоматизировать её нельзя.
- Desktop-приложения содержат старую копию extension bundle (без Gemini
  widget, ChatGPT hidden-node/SPA-init и Gemini base-parity фиксов);
  синхронизировать при следующем релизе, не сейчас.
- `eval_with_callback` и `add_child` — `unstable` API Tauri.
- Updater (Tauri plugin 2.14.1, NSIS): production pubkey `09D0D3145E5E52B3`
  и GitHub Releases endpoint настроены; GitHub Release `v0.1.0` опубликован
  2026-12-15, живой E2E — PASS. Приватный ключ и пароль — вне репозитория.
  MSI/Authenticode/code signing нет. E2E-автотестов нет; `cargo test --lib` —
  11 unit-тестов (настройки + updater).
- `content.js` и Gemini runtime (`utils/gemini-*`, `core/gemini/*`) в hub
  собраны из main-репозитория; остальные файлы — из desktop bundle.
- Hub инжектит все модули в один MAIN-мир, расширение разделяет MAIN/ISOLATED;
  parser-preserve — следствие этого различия, в расширении поведение прежнее.
- Локальная панель использует `core:event:default` (listen + emit); для
  продукта сузить до listen.
- Low memory — Windows-only WebView2 API; на других платформах helper
  ничего не делает. Commit четырёх реальных чатов остаётся ~1.2 GB.
- **Приватность:** страницы входа Google/Claude могут показать личный
  аккаунт. Не сохранять и не публиковать такие скриншоты; не автоматизировать
  CAPTCHA/2FA. Тестовый профиль с логинами:
  `C:\Temp\ai-context-hub-login-2026-12-13` — локальный, не коммитить и не
  публиковать.

### Следующие шаги

1. ~~Панель настроек hub~~ — сделана 2026-12-14 и перепроверена
   (`c055896`, см. выше); блокеров нет.
2. Gemini full history: **закрыт** — parser preserve; после tape-инвалидации
   `198…` — 29.9 % / 38 295 (hub 29.9 % / 38 254), `e292…` — 37.9 % /
   48 524 (hub 37.9 %), оба стабильны; пол репарирован, reload
   `data-complete`, откат после `vf5` не воспроизводится.
3. ~~Badge float в расширении~~ — исправлен 2026-12-14: `badge-unfreeze`
   пересчитывает по текущей базе, а не рисует замороженный снимок;
   `e292…` стабильно 37.9 % / 48 466. См. `docs/BADGE-FLOAT-2026-12-14.md`.
   ~~Usability 3–8~~ — пройдена 2026-12-14 на реальном Gemini
   (`c1ebbfe`/`d22e9af`); см.
   `C:\Users\oleg\Desktop\~AI~\ai-context-hub\docs\USABILITY-SETTINGS-2026-12-14.md`.
4. ~~Автообновление hub~~ — **реализовано 2026-12-14 и production-канал
   опубликован 2026-12-15**: репозиторий `shtakan/ai-context-hub`, production
   ключ `09D0D3145E5E52B3`, GitHub Release `v0.1.0`, локальный и живой E2E —
   PASS (hub `e8d51b6`; docs обновлены; см. §8.B–C). Осталось: решение по
   Authenticode.
5. ~~Релиз 2.5.2 / AMO 2.5.2~~ — **опубликовано и одобрено 2026-12-15**
   (см. §8.D). Следующее: desktop-приложения — смержить drag-drop ветки,
   синхронизировать extension 2.5.2, выпустить новые версии; затем
   growth/дистрибуция — только по прямой команде.

## 5. Drag and drop в desktop: фикс подтверждён (2026-12-14)

Владелец заметил: в **DeepSeek-Monitor** и **Google-AI-Monitor** не работает
drag and drop файлов/изображений в чат; в браузере работает.

Фикс: добавить `.disable_drag_drop_handler()` в цепочку
`WebviewWindowBuilder` после `.initialization_script(EXTENSION_BUNDLE)`.
Документация Tauri 2.12.7:
без этого Tauri заменяет обработчик WebView2 и HTML5 drop не доходит до
страницы.

Пути:

- `C:\Users\oleg\Desktop\~AI~\ai-desktop-app` — DeepSeek-Monitor 1.3.14,
  ветка `exp/drag-drop-disable-handler`, коммит `809a7ab`;
- `C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app` — Google-AI-Monitor
  1.2.14, ветка `exp/drag-drop-disable-handler`, коммит `1bf8ded`.

### Проверено

- **DeepSeek-Monitor:** release-сборка с одной строкой, запуск из
  `%LOCALAPPDATA%\Programs\DeepSeek-Monitor-DragTest`; файл
  `dragdrop-test.txt` **прикрепился** в поле чата (подтвердил владелец).
- **Google-AI-Monitor:** та же строка, `cargo check` — OK; ручной
  drop-тест ещё не проводился.

### Важно для тестовых сборок

- Запуск `target\release\pake-deepseekmonitor.exe` падает на создании
  WebView2 с `0x800700AA` («Требуемый ресурс занят»). Это не связано с
  фиксом: минимальное приложение без плагинов падает так же.
- Тот же бинарник, запущенный из `%LOCALAPPDATA%\Programs\...`, работает.
  Похоже на локальную path/EDR-политику; для будущих тестов запускать
  тестовую сборку из user-local Programs.
- Установленное приложение из `C:\Program Files\DeepSeek-Monitor`
  работает.

### Ограничения / перед релизом

- Релизные `main`/`master` не тронуты; версии не менялись.
- Перед релизом: ручной drop-тест Google-AI-Monitor, regression
  (загрузка файлов кнопкой, updater, login), затем bump/tag/релиз — только
  по прямой команде владельца.
- Тестовые профили и копия установки удалены; релизные приложения не
  изменялись.

## 6. Правила

- Релизы, bump, теги и внешние публикации — только по прямой команде.
- Ответы по-русски; evidence — на синтетических данных, без личных данных.
- Браузер — через `bsk`; сначала `bsk status`/`doctor`.
- Не делать force-push тегов; после тега — только новый patch.
- Не использовать alt-аккаунты, накрутку и обходы блокировок.
- Не автоматизировать CAPTCHA/2FA и не сохранять скриншоты с личным
  аккаунтом, email или паролем.
- Большие задачи дробить; hub — bounded spike, не бесконечный продукт.
- Перед следующей компактизацией снова обновить этот handoff.

## 7. Файлы

- `STATE.md` — проверяемое состояние и метрики.
- `docs/audits/2026-12-13-growth-strategy.md` — growth-аудит.
- `docs/launch-kit.md` — черновики запусков и статус каналов.
- `docs/amo-listing.md` — AMO-карточка.
- `docs/habr-article.md` — черновик статьи для Хабра.
- `docs/decisions/2026-12-14-gemini-floor-repair.md` — floor-repair ADR.
- `docs/decisions/2026-12-14-gemini-hub-parser-preserve.md` — parser-preserve
  ADR (single-world hub).
- `docs/BADGE-FLOAT-2026-12-14.md` — floating badge / exact vs heuristic task.
- `site/README.md` — лендинг и деплой.
- `C:\Users\oleg\Desktop\~AI~\ai-context-hub` — desktop-hub spike:
  `src-tauri/src/lib.rs` (child webviews, badge poller, settings store,
  updater commands), `src-tauri/tauri.conf.json` (NSIS + updater, production
  pubkey `09D0D3145E5E52B3`, GitHub Releases endpoint),
  `src-tauri/tauri.updater-test.conf.json` (локальный
  overlay), `src-tauri/capabilities/hub-bar.json` (bar),
  `src-tauri/capabilities/hub-settings.json` (settings window),
  `ui/index.html` (таб-бар + кнопка/статус обновления), `ui/settings.html`
  (панель настроек), `ui/models.js` (generated),
  `tools/build-hub-bundle.mjs`, `tools/gen-models.mjs`,
  `tools/make-latest-json.mjs`, `docs/SETTINGS-2026-12-14.md`,
  `docs/VERIFY-SETTINGS-2026-12-14.md`,
  `docs/AUTO-UPDATE-2026-12-14.md`,
  `docs/VERIFY-AUTO-UPDATE-2026-12-14.md`,
  `docs/VERIFY-AUTO-UPDATE-2026-12-15.md`,
  `docs/settings-panel.png`, `docs/GEMINI-PARTIAL-BASE-2026-12-14.md`,
  `docs/USABILITY-SETTINGS-2026-12-14.md`.
- `C:\Users\oleg\Desktop\~AI~\ai-desktop-app`,
  `C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app` — релизные desktop-приложения;
  drag-and-drop фикс в отдельных ветках, см. §5.

## 8. Следующая фаза: usability 3–8 (выполнено) и автообновление (2026-12-14)

Команда владельца: реализовать обе задачи. Дистрибуция/публикация релизов
по-прежнему только по прямой команде; секреты (ключи подписи updater) не
коммитить.

### A. Usability 3–8 панели настроек hub — ВЫПОЛНЕНО (2026-12-14)

Статус: шаги 3–8 пройдены на реальном Gemini-чате (копия login-профиля,
только метаданные), функциональных дефектов настроек нет; исправлены
подсказки формы и вписывание окна 640×860. Коммиты hub `c1ebbfe`
(UI-фикс + скриншот) и `d22e9af` (docs/README). Отчёт:
`C:\Users\oleg\Desktop\~AI~\ai-context-hub\docs\USABILITY-SETTINGS-2026-12-14.md`.
Гейты hub: `npm run check`, `models:check`, `health`, `cargo test --lib`
(6 passed), `cargo fmt --check`. Временный профиль удалён; расширение main
не менялось. Ниже — исходный чек-лист этапа A:

1. лимит (90 % / Авто) на реальном Gemini;
2. зоны badge 55/85 — цвет верхнего badge и кольца;
3. показ in-page виджета off/on;
4. тариф Gemini (free/ai-plus/ai-pro/ultra/auto) — лимит/окно;
5. персистентность: Save → рестарт hub → значения и применение;
6. регрессия: ChatGPT/Claude/DeepSeek не сломаны, 4 origin получают ключи.

Профиль с логином: `C:\Temp\ai-context-hub-login-2026-12-13` (уже вошёл;
копировать перед тестом, не коммитить). Открывать hub с `AI_CM_HUB_*`,
CDP 9334. Без чтения текста чатов и без скриншотов аккаунта.

### B. Автообновление hub — ВЫПОЛНЕНО (2026-12-14), production-канал — 2026-12-15

Статус: реализовано и проверено локально 2026-12-14; production-канал
подготовлен, опубликован и проверен 2026-12-15 (см. §8.C). Коммиты hub:
`19d277f` (feat: signed Tauri updates), `987e6d2` (docs). Версия hub осталась
**0.1.0**; tag/релиз `v0.1.0` опубликован 2026-12-15.

- **Rust:** `tauri-plugin-updater = "=2.14.1"` (совместим с `tauri = "=2.12.7"`;
  требует Rust ≥ 1.90 — `rust-version` в `Cargo.toml` поднят 1.85 → 1.90,
  в системе 1.100), плагин зарегистрирован в `run()`. Команды
  `hub_check_update` (таймаут 15 с) и `hub_download_install_update` (таймаут
  загрузки 120 с, опциональный `dryRun` для диагностики) через `UpdaterExt`;
  pending `Update` хранится в `UpdateState`; прогресс
  `hub-update-progress` шлётся в `hubbar`; обе команды принимают только
  `hubbar`/`hubsettings` (`ensure_local_update_caller`). Capability-файлы не
  менялись, `updater:*` никому не выдан; remote-страница получает ACL-отказ
  (`Command hub_check_update not allowed by ACL`).
- **Конфиг:** основной `src-tauri/tauri.conf.json`: `bundle.active=true`,
  `targets:["nsis"]`, `createUpdaterArtifacts:true`,
  `windows.nsis.installMode:"currentUser"`, `plugins.updater` — production
  `pubkey` (`09D0D3145E5E52B3`), endpoint
  `https://github.com/shtakan/ai-context-hub/releases/latest/download/latest.json`,
  `requireSignedVersion:true`; dangerous-флагов и `http://` нет (до 2026-12-15
  в конфиге были dev/test pubkey и заглушка `updates.example.invalid`).
  Отдельный `src-tauri/tauri.updater-test.conf.json` (только через
  `tauri build --config`): `http://127.0.0.1:8790/latest.json`,
  `dangerousInsecureTransportProtocol:true`, тот же production pubkey,
  `windows.installMode:"passive"`,
  `installerArgs:["/NS","/D=C:\\Temp\\hub-updater-install-test"]`.
- **Ключи:** временный dev/test-ключ без пароля (2026-12-14) удалён после
  теста; с 2026-12-15 используется production-ключ владельца
  (`09D0D3145E5E52B3`, пароль, private вне репозитория), см. §8.C.
  `.gitignore` дополнен `*.key`, `*.key.pub`, `*.pem`. Публичных сборок с
  dev-ключом не было; первый production-релиз ставится вручную.
- **UI:** в верхней панели кнопка `⤓` и chip `#update-status`; автопроверка
  через 2.5 с после старта (молча при ошибке), ручная проверка, статусы
  `Checking…` / `Update vX` / `Up to date` / `Update failed` (ошибка в
  `title`) / `Downloading… N%` / `Installing…`; установка в два клика
  (`Update vX` → `Install vX?`, отмена через 10 с), без блокирующего
  `confirm()`. Окно настроек этапа A не менялось.
- **Инструмент:** `tools/make-latest-json.mjs` собирает статический
  `latest.json` (`windows-x86_64-nsis` + `windows-x86_64`), требует https
  (http только 127.0.0.1/localhost с `--allow-local-http`).
- **Проверено локально (CDP 9335, только временный профиль/заглушки):**
  установщик 0.1.1 — 2 136 886 B + `.sig` 444 символа (trusted comment
  `version:0.1.1`); baseline 0.1.0 из `C:\Temp\...\run` видит
  `Update v0.1.1`; dry-run загрузка →
  `{version:"0.1.1", bytes:2136886, signatureVerified:true}`; подмена 1 байта
  → `The signature verification failed`; версия 0.1.2 с подписью 0.1.1 →
  отказ signed-version; версия 0.1.0 → `available:false`; remote stub →
  ACL-отказ; офлайн (сервер остановлен) — автопроверка молчит, ручная
  `Update failed`, приложение работает (`pct=12%`); полная установка из UI в
  `C:\Temp\hub-updater-install-test` (`/NS /D=...`, без ярлыков и Program
  Files) → перезапуск процесса 0.1.1 (`ProductVersion 0.1.1`,
  `hub_check_update` → `currentVersion:"0.1.1", available:false`, ручная
  проверка `Up to date`), затем `uninstall.exe /S` очистил каталог и запись
  Uninstall; тестовый ключ, профиль и временные каталоги удалены. Основной
  конфиг без overlay также собрался в NSIS 0.1.0 (2 136 393 B) + `.sig`.
- **Гейты:** `cargo fmt --check` OK; `cargo check` OK; `cargo test --lib` —
  11 passed; `npm run check` OK; `npm run models:check` — 61;
  `npm run health` — `failures=0, warnings=1` (только `profile login`);
  inline JS `ui/index.html` — syntax OK; `tools/make-latest-json.mjs` —
  syntax OK и отклоняет небезопасный `http://`.
- **Ограничения:** Windows/NSIS-only; Authenticode/MSI/ARM64 нет; автопроверка
  один раз при старте + вручную; E2E-автотестов в репозитории нет (ручной
  CDP-протокол в docs). Production-канал использует GitHub Releases
  (`shtakan/ai-context-hub`), версия `0.1.0`; первый релиз ставится вручную
  (публичных сборок с dev-ключом не было); формат ассета GitHub нормализовал
  имя установщика в `AI.Context.Hub_0.1.0_x64-setup.exe`.
- **Документы hub:** `docs/AUTO-UPDATE-2026-12-14.md`,
  `docs/VERIFY-AUTO-UPDATE-2026-12-14.md`,
  `docs/VERIFY-AUTO-UPDATE-2026-12-15.md`; README обновлён (сборка NSIS +
  updater, ключи, ограничения). В README/`AUTO-UPDATE` на момент публикации
  ещё написано «канал не опубликован» — обновить документацию hub после
  публикации (отдельной прямой командой).

### C. Production-канал автообновления hub — ВЫПОЛНЕНО (2026-12-15)

По прямой команде владельца (вариант A): создан публичный репозиторий
`https://github.com/shtakan/ai-context-hub` (через `bsk`, GitHub UI; `gh` CLI
на машине нет), production-keypair создан владельцем вне репозитория с
паролем (key id `09D0D3145E5E52B3`; private key и пароль — только в
защищённом хранилище владельца, не печатались и не коммитились; бэкап сделан
владельцем). Pubkey в `tauri.conf.json` и `tauri.updater-test.conf.json`
(коммит `9000ed5`), endpoint
`https://github.com/shtakan/ai-context-hub/releases/latest/download/latest.json`
(коммит `d6a12a1`), docs `4edaae4`.

- **Локальный E2E с production-ключом (2026-12-15):** установщик 0.1.1
  (`2 136 933 B`, `.sig` `version:0.1.1`, key id совпадает) + baseline 0.1.0
  с test overlay; auto-check `Update v0.1.1`; dry-run
  `{bytes:2136933, signatureVerified:true}`; подмена версии отклонена
  (`signed for version 0.1.1 … announced 0.1.2`), подмена байта подписи
  отклонена (`The signature verification failed`); полная установка в
  `C:\Temp\hub-updater-install-test` → перезапуск 0.1.1 → `available:false` →
  `uninstall.exe /S`. Временные файлы удалены. См.
  `C:\Users\oleg\Desktop\~AI~\ai-context-hub\docs\VERIFY-AUTO-UPDATE-2026-12-15.md`.
- **Публикация `v0.1.0` (2026-12-15):** production-сборка основного конфига
  владельцем (пароль введён интерактивно): `AI Context Hub_0.1.0_x64-setup.exe`
  2 136 158 B, SHA-256
  `0A6EB1EE646DD4336F1210AB8243101F597521BA7528AB52188C1FAA1F0CB13D`,
  `.sig` 444 B с `version:0.1.0`; тег `v0.1.0` → `4edaae4` (annotated),
  GitHub Release `v0.1.0` (draft=false, prerelease=false) с ассетами
  `AI.Context.Hub_0.1.0_x64-setup.exe` (GitHub нормализовал пробелы в точки;
  2 136 158 B) и `latest.json` 1 359 B (URL ассета с точками).
- **Живая проверка endpoint (2026-12-15):** `releases/latest/download/latest.json`
  → 200, version `0.1.0`, URL ассета доступен, скачанный установщик совпал по
  SHA-256 с локальным (`0A6EB1EE…0CB13D`); временный baseline 0.0.9 (main
  config + временный overlay версии, без установки): auto-check
  `Update v0.1.0`, `hub_check_update` → `{currentVersion:"0.0.9",
  available:true, version:"0.1.0"}`, dry-run
  `{version:"0.1.0", bytes:2136158, signatureVerified:true}`; сборка 0.1.0 →
  `{currentVersion:"0.1.0", available:false}`. Временные каталоги/процессы
  удалены, `target/release/ai-context-hub.exe` пересобран как 0.1.0.
- **Docs:** hub README/`AUTO-UPDATE`/`VERIFY-AUTO-UPDATE-2026-12-15.md`
  обновлены на факт публикации и запушены (`e8d51b6`).
- **Осталось:** решить по Authenticode; публикация обновлений — только по
  прямой команде владельца.

### D. Релиз 2.5.2 и AMO (2026-12-15)

- **Issue #22 (npm audit):** `npm audit fix` обновил dev-lockfile
  (`cross-spawn` 7.0.6 → 7.1.2, `minimatch` 11.0.9 → 11.0.13,
  `babel-plugin-istanbul` 8.0.0 → 8.0.2); high/critical = 0 (осталось 18
  moderate в Jest-цепочке); коммит `60e1b7f`; Audit #4 success, issue #22
  автоматически закрыт. PR #21 (`@babel/parser` 7.29.18) смержен
  squash-коммитом `4f26a70`.
- **Блокер Lint #815:** strict `tsc --noEmit` падал на
  `GeminiTapeStore.remove` — метод добавлен в `types/core-globals.d.ts`
  (`381c28e`), Lint #816 success.
- **Bump/release:** `bump-version 2.5.2 --date 2026-12-15` + заполнен
  CHANGELOG (Gemini floor repair/parser preserve/DOM-base/tape/badge-unfreeze/
  widget lifecycle, ChatGPT hidden nodes/SPA-init, Claude/ChatGPT first badge,
  tooling); коммит `923e0a7`, tag `v2.5.2`; GitHub Release `v2.5.2`
  (Release ZIP #66 success); Lint #818 success. Coverage 88,59 / 77,34 /
  93,75; Jest 357/5300/7.
- **Ассеты:** Chrome `ai-context-monitor-v2.5.2.zip` 3 502 253 B /
  `1107b8bf…927d8`; Firefox `ai-context-monitor-firefox-v2.5.2.zip`
  3 502 339 B / `73a0a6cd…be3f0`; source `source-code-2.5.2.zip`
  3 793 618 B / `2e88f429…5a40e`; `SHA256SUMS.txt` 288 B; скачано и
  сверено — PASS; копии в `C:\Temp\opencode\release-2.5.2\`.
- **AMO 2.5.2:** загружено владельцем с reviewer notes; **одобрена и
  опубликована** 15.12.2026 (0 ошибок, 5 предупреждений; видима).
- **BSK 0.7.0:** проверено 2026-12-15 — daemon 0.7.0/protocol 2.1, Chrome 158
  + Firefox 162 (EXT 0.7.0, Firefox enhanced/BiDi yes), open/click/evaluate в
  Firefox работают.
