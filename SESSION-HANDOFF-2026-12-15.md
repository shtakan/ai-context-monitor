# Session handoff — 2026-12-15

Статус: **все высокоприоритетные задачи закрыты.** Расширение 2.5.2
опубликовано и одобрено AMO; desktop-приложения 1.3.15 / 1.2.15 выпущены,
rollout 100 %, оба обновились автообновлением у владельца; production-канал
hub `v0.1.1` опубликован и проверен живьём (2026-12-19; ранее v0.1.0 —
2026-12-15); BSK проверен с Chrome и Firefox. Этот файл — источник истины
для новой сессии; старый
`SESSION-HANDOFF-2026-12-13-hub-spike.md` — история.

## Дополнение 2026-12-15 (сессия после передачи)

- **UI-аудит #16 закрыт** (шаг 3, коммит `48797f2`): `.ai-widget-panel`
  (`padding`/`radius`/`gap`/`font-size`) и `.ai-widget-tooltip`
  (`padding`/`radius`/`font-size`) переведены на шкалу `#ai-context-widget`
  (`--w-space-*`, `--w-radius-*`, `--w-type-*`), значения не изменились;
  пины обновлены синхронно в 5 тестах (`widget-token-scale`,
  `widget-minor-polish`, `tooltip-persist-reflow`, `panel-overflow-contrast`;
  `tooltip-shrink-regress` D#7 резолвит `var(--w-*)` из шкалы). Гейты:
  Jest **357/5300/7**, tsc/strict/eslint 0, arch 8/257/0,
  gen:check/catch:repin OK, build:prod OK; `content.js`
  **406 855 / 412 000** (было 406 866, −11 B). Детали —
  `docs/UI_AUDIT_QWEN_2026-09-28.md` («Статус на 2026-12-15»).
- **UI-аудит #14 закрыт без кода** (2026-12-15): живой замер в Chrome 158
  (`b34e2b84`) и Firefox 162 (`ad6999b7`) на странице с классическим
  вертикальным скроллбаром — fixed-probe `right: 24px` (64×64) даёт
  `rect.right = clientWidth − 24` (зазор до скроллбара 24 px; `innerWidth −
  rect.right` = 24 + ширина скроллбара, 39/38 px). `position: fixed`
  отсчитывается от layout viewport; `--acm-scrollbar-width` не нужен, код и
  пины root-строки не менялись. Evidence:
  `docs/VERIFY-UI-AUDIT-14-2026-12-15.md`, статус — в
  `docs/UI_AUDIT_QWEN_2026-09-28.md`.
- **Решения владельца:** Authenticode — **не реализуем** (владелец из РФ;
  ранее уже был отказ в ADR `desktop-free-mode-updater`); мониторинг AMO
  2.5.2 — без действий (отложено); growth на паузе.
- **Label cleanup в `options/options.html` закрыт** (2026-12-15): замечание
  Chrome Issues «No label associated with a form field» — `label` лимита
  получил `for="custom-limit"`, пять заголовков групп/секций переведены на
  `div.label` (класс/`id`/`data-i18n` сохранены). Пин: `tests/a11y-options.test.js`
  (+3 теста; Jest 357/5303/7, tsc/eslint 0, arch 8/257/0, build:prod OK,
  размеры бандлов без изменений).
- **Skipped live-fixture тесты закрыты** (2026-12-15): убраны дублирующие
  privacy-gated live-блоки ChatGPT (1 skipped, покрыт активными тестами
  `makeLiveSnapshot` 91 узла + санация PUA/entity) и Gemini (2 skipped,
  покрыты синтетическим `gemini-head-sample.min.txt`); AI Studio placeholder
  заменён активным синтетическим тестом вложенной формы ResolveDriveResource
  (6 реплик); Perplexity REST (3 skipped) переведены на синтетическую
  `tests/fixtures/perplexity-thread-rest.json` (2 хода, без blocks, ответы в
  FINAL `entry.text`). Полный Jest локально: **357 suites / 5307 passed /
  0 skipped / 0 failed**; tsc/eslint 0, arch 8/257/0, gen:check/catch:repin OK.
- **Qwen-фикстура закрыта** (2026-12-15): `tests/native-chain-stage6.test.js`
  и `tests/qwen-bug25-tail-pending.test.js` больше не зависят от приватных
  экспортов вне репо — детерминированная синтетика (134 user + 134 assistant +
  10 off-chain = 278 узлов; 56 узлов с `done=false` хвостом). В чистом
  checkout без gitignored-артефактов остаётся **39 намеренно local-only
  skipped** (contract-chatgpt 10, contract-google-search 9, contract-qwen 7,
  contract-deepseek 6, contract-gemini-net 6, qwen-adapter P5 1) — инвентарь
  в `docs/TESTS.md`.
- **Size-аудит `content.js` проведён** (2026-12-15,
  `docs/audits/2026-12-15-content-size-audit.md`): 406 855 B при прежнем
  бюджете 412 000 B (headroom 5 145 B, ~1,25 %); прод-бандл = 31 классическая
  секция + 35 ESM-модулей (131 868 B), крупнейшие кластеры — экспорт ~91 КБ,
  платформенный слой ~85–90 КБ, `content.ts` ~78 КБ, `widget.ts` ~41 КБ;
  литералы 115 301 B (28,3 %). **Решение владельца:** бюджет явно поднят
  **412 000 → 420 000 B (+8 000)** отдельным коммитом `be0bdab` с
  обоснованием в `tools/check-bundle-size.mjs` (как options 76 → 78 KB);
  `check:size`: content 406 855 / 420 000 (headroom 13 145), background
  37 138 / 63 000, options 75 659 / 78 000. Триггер пересмотра остаётся:
  headroom < ~1 КБ или фича больше остатка запаса (тогда lazy-split GSA
  ≈ 26,7 КБ или новый явный пересмотр бюджета).
- **Hub v0.1.1 опубликован и проверен (2026-12-19):** новая иконка приложения
  и установщика (`src-tauri/icons/icon-source.png` + `npx tauri icon`,
  `b47e446`, `5c5ccf8`, `c7355f5`, `installerIcon`/`uninstallerIcon`); bump
  0.1.0 → 0.1.1 (`621c60d`); подписанная сборка выполнена владельцем с
  production-ключом: `AI Context Hub_0.1.1_x64-setup.exe` 2 180 434 B /
  SHA-256 `5FA50A…8C4E`, `.sig` 444 B, key id `09D0D3145E5E52B3`,
  `version:0.1.1`, основная и global подписи valid. GitHub Release `v0.1.1`
  (tag → `621c60d`, latest) с exe и `latest.json` 1 423 B; живой endpoint
  HTTP 200, version 0.1.1, подпись и SHA-256 совпали; docs hub — `e488dd7`.
  Живой E2E 0.1.0→0.1.1 не выполнялся. GitHub-описания `google-ai-monitor` и
  `ai-context-hub` обновлены (EN+RU).
- Push и релизы — только по прямой команде.

## 1. Снимок состояния

| Объект | Ветка | HEAD / тег | Версия |
|---|---|---|---|
| `ai-context-monitor-clean` | `main` | `737d26a` + docs (этот handoff), tag `v2.5.2` → `923e0a7` | **2.5.2** |
| DeepSeek-Monitor (`ai-desktop-app`) | `main` | `3c61c38`, tag `v1.3.15` → `3c61c38` | **1.3.15** (ext 2.5.2) |
| Google-AI-Monitor (`google-ai-desktop-app`) | `master` | `78cee79`, tag `v1.2.15` → `78cee79` | **1.2.15** (ext 2.5.2) |
| `ai-context-hub` | `main` | `e488dd7` (docs поверх `621c60d`), tag `v0.1.1` → `621c60d`, `origin` = `shtakan/ai-context-hub` | **0.1.1** |

Все репозитории чистые после docs-коммита и синхронизированы с `origin`.

## 2. Что закрыто 2026-12-15

### Расширение 2.5.2
- GitHub Release `v2.5.2` (Release ZIP #66 success), Lint #818 success.
  Ассеты и SHA-256 сверены с `SHA256SUMS.txt` — PASS:
  - Chrome `ai-context-monitor-v2.5.2.zip` 3 502 253 B / `1107b8bf…927d8`;
  - Firefox `ai-context-monitor-firefox-v2.5.2.zip` 3 502 339 B / `73a0a6cd…be3f0`;
  - source `source-code-2.5.2.zip` 3 793 618 B / `2e88f429…5a40e`;
  - `SHA256SUMS.txt` 288 B. Копии: `C:\Temp\opencode\release-2.5.2\`.
- **AMO 2.5.2 одобрена и опубликована** 15.12.2026 (0 ошибок, 5 предупреждений).
- Содержимое: Gemini floor repair / parser preserve / DOM-base / tape-инвалидация /
  badge-unfreeze / widget lifecycle; ChatGPT hidden nodes и SPA-init;
  Claude/ChatGPT первый badge.
- Гейты: Jest **357 suites / 5300 passed / 7 skipped**; coverage
  **88,59 % statements / 77,34 % branches / 93,75 % functions**; `tsc --noEmit`,
  strict/strict-core/unused, eslint, arch, gen:check, check:size, catch:repin —
  OK; content 406 866 / 412 000, background 37 138 / 63 000, options 75 659 / 78 000.
- Issue #22 (`npm audit`): dev-lockfile обновлён (`cross-spawn` 7.1.2,
  `minimatch` 11.0.13, `babel-plugin-istanbul` 8.0.2), high/critical = 0
  (18 moderate в Jest-цепочке остаются); Audit #4 success, issue закрыт.
  PR #21 (`@babel/parser` 7.29.18) смержен squash-коммитом `4f26a70`.
- Блокер Lint #815: strict `tsc` падал на `GeminiTapeStore.remove` — метод
  добавлен в `types/core-globals.d.ts` (`381c28e`), Lint #816 success.
- `docs/amo-listing.md`, `STATE.md`, старый handoff обновлены (`737d26a`).

### Desktop 1.3.15 / 1.2.15
- Drag-drop fix влит fast-forward: DeepSeek `809a7ab`, Google `1bf8ded`
  (`.disable_drag_drop_handler()`).
- Extension 2.5.2 синхронизировано в оба приложения
  (`tools/sync-desktop-apps.mjs`, 73 файла, `desktop:check` OK, 0 drift);
  версии подняты: DeepSeek **1.3.15**, Google **1.2.15**.
- Проверки обоих: `check:version`, `check:bundle`, `npm test`, `lint`,
  `check:updater`, `check:updater:release`, `cargo test --lib` (8/8) — OK.
- Google drag-drop подтверждён владельцем на тестовой сборке 1.2.15
  (PDF и изображение прикрепляются); тестовая сборка удалена.
- Release workflow #19 — success в обоих репо; ассеты:
  - DeepSeek `DeepSeek-Monitor_1.3.15_x64_en-US.msi` 2 842 624 B /
    SHA-256 `eb79977b85e02219d45c6c079629429cec2b42a5a5e8eeccb46f9a4caa725cdd`;
  - Google `Google-AI-Monitor_1.2.15_x64_en-US.msi` 2 826 240 B /
    SHA-256 `e2e6ae4ebab4bbda7d16c275a811ff98656ff18bdedec181418d5c8026543bee`.
  `.sig`/trusted comment/ProductVersion/SHA256SUMS проверены, minisign с
  production pubkey — valid.
- Rollout: 5 % → 25 % (#4) → **100 %** (#5); оба `latest.json` отдают
  `rollout=100`, `channel=stable`, MSI/sha не менялись.
- **Оба приложения обновились автообновлением у владельца 2026-12-15**
  (cohort 95 Google / 51 DeepSeek допускаются только при rollout 100 %;
  при 5/25 % диалог штатно показывает «не входит в текущую волну»).

### Hub 0.1.0 (production-канал)
- Публичный репозиторий `https://github.com/shtakan/ai-context-hub`,
  main `e8d51b6`; production pubkey `09D0D3145E5E52B3`, endpoint
  `https://github.com/shtakan/ai-context-hub/releases/latest/download/latest.json`.
- GitHub Release `v0.1.0`: `AI.Context.Hub_0.1.0_x64-setup.exe` 2 136 158 B /
  SHA-256 `0A6EB1EE…0CB13D`, `latest.json` 1 359 B; живой E2E пройден
  (0.0.9 → auto-check `Update v0.1.0`, dry-run `signatureVerified:true`;
  0.1.0 → `available:false`). Локальный E2E с production-ключом — PASS.
- Ключи: `C:\Users\oleg\ai-context-hub-keys\ai-context-hub.key` (private,
  зашифрован паролем; пароль и бэкап — в защищённом хранилище владельца).
  Никогда не коммитить/не печатать private и пароль; в git только pubkey.
- Документы hub (`README.md`, `docs/AUTO-UPDATE-2026-12-14.md`,
  `docs/VERIFY-AUTO-UPDATE-2026-12-15.md`) обновлены и запушены (`e8d51b6`).

### BSK
- `bsk` 0.7.0, daemon 0.7.0/protocol 2.1; doctor — все ok, кроме
  `N/A: no agent skill installed` (не ошибка).
- Браузеры: Chrome 158 (`b34e2b84`, EXT 0.7.0) и Firefox 162 (`ad6999b7`,
  EXT 0.7.0, enhanced/BiDi yes). Проверено в Firefox: `bsk open/click/evaluate`
  работают; сессии закрыты. Для GitHub UI использовать
  `bsk open --browser b34e2b84 ...` (Chrome с логином), т.к. подключены два браузера.

## 3. Открытые задачи / что дальше

1. **Authenticode-подпись установщиков** — решение владельца: платный
   сертификат публичного CA (OV/EV); сейчас minisign есть, Authenticode нет
   (SmartScreen может предупреждать). Hub и desktop установщики не подписаны
   Authenticode.
2. **Дистрибуция/growth — на паузе по решению владельца** (2026-12-13):
   HN/Reddit ограничены, Habr-черновик не опубликован, Product Hunt/VC/dev.to
   не запускались; решения по growth-аудиту (цель 90 дней,
   перепозиционирование, проверка бесплатных магазинов Edge/Opera/Yandex) не
   приняты. Ничего не публиковать без прямой команды.
3. **Отложенный низкоприоритетный техдолг:** UI-аудит #6 (edge-режим),
   #14 (премиса про скроллбар), #16 (токенизация типографики); запас
   `content.js` 5 134 B (406 866/412 000); lazy-платформы и полный content
   ESM — no-go; 7 skipped Jest-тестов — условные live-fixture контракты.
4. **Мониторинг после релиза:** проверить AMO-статистику/отзывы и
   ошибки обновлений при необходимости (не проверялось после публикации).
5. Следующие релизы/бампы/теги/публикации — только по прямой команде
   владельца, по одной задаче за раз.

## 4. Правила

- Отвечать по-русски; сначала проверять факты (git/docs/команды), потом
  утверждать; неизвестное помечать как непроверенное.
- Не пушить, не публиковать, не делать теги/bump/релизы без прямой команды;
  одну задачу вести за раз, план подтверждать у владельца.
- Секреты/ключи/пароли — только вне репозитория; не печатать и не коммитить.
- Приватность: не читать/не публиковать текст чатов; не сохранять скриншоты
  с личным аккаунтом; CAPTCHA/2FA не автоматизировать.
- Браузер — `bsk` (`bsk status`/`doctor`; при двух браузерах `--browser`);
  hub — CDP только `127.0.0.1`; тестовые профили копировать, не коммитить.
- Перед следующей компактизацией/переносом обновить этот handoff.

## 5. Файлы-указатели

- `STATE.md` — проверяемое состояние и метрики.
- `docs/amo-listing.md` — карточка AMO 2.5.2 и reviewer notes.
- `C:\Users\oleg\Desktop\~AI~\ai-context-hub` — hub spike (docs:
  `docs/AUTO-UPDATE-2026-12-14.md`, `docs/VERIFY-AUTO-UPDATE-2026-12-15.md`).
- `C:\Users\oleg\Desktop\~AI~\ai-desktop-app` — DeepSeek-Monitor 1.3.15.
- `C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app` — Google-AI-Monitor 1.2.15.
- `C:\Temp\opencode\release-2.5.2\` — локальные копии ассетов расширения 2.5.2.
- `SESSION-HANDOFF-2026-12-13-hub-spike.md` — исторический подробный handoff.
