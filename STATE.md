# STATE — ai-context-monitor

Правило: только проверяемые значения. Неизвестно → `?`.
Обновлено 2026-12-19 (hub v0.1.1 с новой иконкой опубликован и проверен живьём; 2026-12-15: AMO 2.5.2 одобрена; desktop 1.3.15/1.2.15 rollout 100; hub v0.1.0 был первым production-релизом).

> **2026-12-10: история переписана** (`git filter-repo`, удалён `docs/videos/*.mp4`).
> SHA коммитов/тегов в старых записях ниже — из прежней истории и недействительны.
> `main` после перезаписи = `d46966f` (docs-коммиты сверху; фактический tip —
> `git log -1`), `v2.4.6` = `d1bc5a9`, `v2.4.5` = `551734f`,
> `v2.4.4` = `bde4d1f`, `v2.4.3` = `5771c28`. Полная карта:
> `docs/HISTORY-REWRITE-2026-12-10.md`; бэкапы —
> `D:\ai-context-monitor-backups\2026-12-10\`. Старые клоны нужно переклонировать.

## 1. Репозиторий

- **Hub v0.1.1 (2026-12-19):** новая иконка приложения/установщика
  (`icon-source.png` + `npx tauri icon`; коммиты `b47e446`, `5c5ccf8`,
  `c7355f5`, `installerIcon`/`uninstallerIcon`), bump `0.1.0 → 0.1.1`
  (`621c60d`). Подписанная сборка владельцем с production-ключом:
  `AI Context Hub_0.1.1_x64-setup.exe` 2 180 434 B / SHA-256
  `5FA50AF17655C8BF396A25C68CD400655345EFE31972E96C0E9DB4A1468C8C4E`, `.sig`
  444 B (`version:0.1.1`, key id `09D0D3145E5E52B3`, подписи valid).
  GitHub Release `v0.1.1` (tag → `621c60d`, latest): exe + `latest.json`
  1 423 B; живой endpoint HTTP 200, version `0.1.1`, подпись и SHA-256
  совпали; docs hub — `e488dd7` (`docs/VERIFY-AUTO-UPDATE-2026-12-19.md`).
  Живой E2E автообновления 0.1.0→0.1.1 не выполнялся.
- **2026-12-15 (после релиза 2.5.2):** UI-аудит #16 закрыт (шаг 3 —
  панель и тултип на шкале токенов, пины обновлены синхронно; коммит
  `48797f2`; Jest 357/5300/7, content 406 855/412 000). UI-аудит #14 закрыт
  без кода (живой замер Chrome 158 / Firefox 162: fixed `right: 24px` даёт
  зазор 24 px до скроллбара; `docs/VERIFY-UI-AUDIT-14-2026-12-15.md`).
  Замечание Chrome про шесть `<label>` без `for` в `options/options.html`
  закрыто (`label` лимита → `for="custom-limit"`, 5 заголовков → `div.label`,
  пин в `tests/a11y-options.test.js`; Jest 357/5303/7).
  Privacy-gated skipped-тесты закрыты: убраны дублирующие live-блоки
  ChatGPT (1) и Gemini (2, покрыты `gemini-head-sample.min.txt`), AI Studio
  placeholder заменён синтетическим тестом вложенной формы DriveResource,
  Perplexity REST (3) переведены на синтетическую
  `tests/fixtures/perplexity-thread-rest.json`; локальный полный Jest —
  **357 suites / 5307 passed / 0 skipped**. Qwen native-chain (268/134/134 +
  10 off-chain, `tests/native-chain-stage6.test.js`) и BUG-25 tail-pending
  (56 узлов, `done=false`, `tests/qwen-bug25-tail-pending.test.js`) переведены
  на синтетические payload'ы без приватной фикстуры вне репо. Инвентаризация
  чистого checkout без gitignored-артефактов: **39 skipped**, все намеренно
  local-only evidence-сьюты (`contract-chatgpt` 10, `contract-google-search` 9,
  `contract-qwen` 7, `contract-deepseek` 6, `contract-gemini-net` 6,
  `qwen-adapter` P5 1); см. `docs/TESTS.md`. Size-аудит `content.js` проведён
  (`docs/audits/2026-12-15-content-size-audit.md`): 406 855 B, headroom 5 145 B
  при прежнем лимите 412 000; **решение владельца — бюджет явно поднят
  412 000 → 420 000 B (+8 000)** отдельным коммитом `be0bdab` с обоснованием
  в `tools/check-bundle-size.mjs` (`check:size`: headroom 13 145 B; background
  37 138 / 63 000, options 75 659 / 78 000). Триггер пересмотра — headroom
  < ~1 КБ или фича больше остатка запаса (тогда lazy-split GSA или новый
  пересмотр бюджета).
  Решения владельца:
  Authenticode не реализуем (из РФ); мониторинг AMO — без действий; growth
  на паузе. Дополнение — в `SESSION-HANDOFF-2026-12-15.md`.
- workspace: `ai-context-monitor-clean`
- branch: `main` (release/updater docs; см. `git log`); release 2.4.6 =
  `d1bc5a9`; release 2.4.5 = `551734f`; release 2.4.4 = `bde4d1f`;
  previous 2.4.3 = merge `5771c28` (post-rewrite SHA)
- version: **`2.5.2`** (`manifest.json`, `package.json`, `package-lock.json`)
- release **2.5.2** published 2026-12-15: tag `v2.5.2` → **`923e0a7`**;
  GitHub Release `v2.5.2` (Release ZIP #66 **success**) — 4 assets + 2 auto
  source archives: Chrome `ai-context-monitor-v2.5.2.zip` 3 502 253 B /
  `1107b8bf…927d8`, Firefox `ai-context-monitor-firefox-v2.5.2.zip`
  3 502 339 B / `73a0a6cd…be3f0`, source `source-code-2.5.2.zip`
  3 793 618 B / `2e88f429…5a40e`, `SHA256SUMS.txt` 288 B; скачанные ассеты
  сверены с `SHA256SUMS.txt` — PASS; `manifest.version` = 2.5.2; Lint #818
  (`923e0a7`) **success**. **AMO 2.5.2 — одобрена и опубликована**
  2026-12-15 (0 ошибок, 5 предупреждений). Гейты: Jest **357/5300/7**,
  coverage **88,59 / 77,34 / 93,75**, tsc 0, eslint 0, `check:permissions`,
  `lint:arch`, `gen:check`, `check:size`, `catch:repin` — OK; content
  406 866 / 412 000, background 37 138 / 63 000, options 75 659 / 78 000.
  В релиз вошли: Gemini floor repair / parser preserve / DOM-base /
  tape-инвалидация / badge-unfreeze / widget lifecycle; ChatGPT hidden
  nodes и SPA-init; Claude/ChatGPT первый badge; фикс типов
  `GeminiTapeStore.remove` (блокер Lint #815), issue #22 npm audit
  (dev-lockfile: cross-spawn 7.1.2 и др.), PR #21 (@babel/parser 7.29.18).
- Desktop **1.3.15 / 1.2.15** published 2026-12-15: DeepSeek `3c61c38`
  (tag `v1.3.15`), Google `78cee79` (tag `v1.2.15`); drag-drop fix
  (`809a7ab` / `1bf8ded`) влит в `main`/`master`, extension **2.5.2**
  синхронизировано в оба приложения (`desktop:check` OK, 0 drift);
  MSI DeepSeek 2 842 624 B / `eb79977b…a725cdd`, Google 2 826 240 B /
  `e2e6ae4e…6543bee`; `.sig`, trusted comment (`version:1.3.15`/`1.2.15`),
  ProductVersion и SHA-256 сверены с production pubkey — PASS. Rollout:
  5 % (Release #19) → 25 % (Rollout #4) → **100 %** (Rollout #5);
  `latest.json` `rollout=100`, channel stable. **Оба приложения
  обновились автообновлением у владельца 2026-12-15** (cohort 95 Google
  и 51 DeepSeek попадают только в волну 100 %). Google drag-drop
  подтверждён вручную на тестовой 1.2.15 (PDF и изображение).
- release **2.5.1** published 2026-12-13: tag `v2.5.1` → **`0312d7e`**;
  GitHub Release + 4 assets: Chrome 3 435 858 B / `febc0b51…b6de`,
  Firefox 3 435 944 B / `5ee00215…107e`, source 3 727 381 B /
  `da192330…bfae`; скачанные Firefox/source сверены с `SHA256SUMS.txt` — PASS.
  CI: Release ZIP #65 **success**. AMO 2.5.1 — **опубликована** 2026-12-13
  (карточка обновлена; файлы в `C:\Temp\opencode\release-2.5.1\`).
  Гейты: Jest **350/5248/7**, coverage 88,6/77,32/94,03, tsc 0, eslint 0,
  arch **8/255/0**; content 399 177/412 000, background 37 138/63 000,
  options 75 659/78 000.
  Desktop: DeepSeek **1.3.14** `d727a34` (tag `v1.3.14`), Google **1.2.14**
  `56aa38c` (tag `v1.2.14`) — extension 2.5.1, `desktop:check` OK
  (72 files, 0 drift), cargo 8/8. MSI: DeepSeek 2 838 528 B /
  `e0f215cc…`, Google 2 826 240 B / `ffa006f9…`; sha256 сверен с
  `latest.json` и `SHA256SUMS.txt`, signature совпадает с `.sig` — PASS.
  Rollout: 5 % (tag push) → 25 % (Rollout #2) → 100 % (Rollout #3),
  `latest.json` 100 %, `disabled=false`.
- **Growth-аудит проведён:** `docs/audits/2026-12-13-growth-strategy.md` —
  позиционирование, каналы, монетизация, desktop, roadmap и метрики.
  Следующий шаг — решения владельца по трём вопросам: цель 90 дней,
  перепозиционирование на «archive + context safety», проверка бесплатных
  магазинов Edge/Opera/Yandex.
- **P0 growth (2026-12-13):** README переписан вокруг «Never lose a long AI
  chat»; AMO-карточка подготовлена (`docs/amo-listing.md`); лендинг
  `site/` опубликован на GitHub Pages (`Deploy site #1` success);
  демо `site/assets/demo.gif` / `.mp4`; Pages включён, workflow
  `.github/workflows/pages.yml`; черновики запуска — `docs/launch-kit.md`.
- **Launch (2026-12-13):** HN временно ограничил Show HN для новых аккаунтов;
  пост не создан, обход не использовался. r/ChatGPT требует comment karma > 0;
  r/SideProject-пост удалён **фильтрами Reddit** (не модераторами), ссылка
  непубличная. Следующие каналы — Product Hunt / Habr / VC.ru / dev.to;
  Reddit — позже, после истории аккаунта. Без alt-аккаунтов и накрутки.
  Для Хабра подготовлен полный черновик `docs/habr-article.md`.
- **Дистрибуция на паузе** по решению владельца (2026-12-13): публичные
  запуски даются тяжело; ничего не публиковать без прямой команды.
  Handoff для следующей сессии — `SESSION-HANDOFF-2026-12-15.md`
  (актуальный краткий; `SESSION-HANDOFF-2026-12-13-hub-spike.md` оставлен
  как история).
- **Desktop hub spike (2026-12-13/14):**
  `C:\Users\oleg\Desktop\~AI~\ai-context-hub`
  — base Window + локальная панель `hubbar` + child webviews ChatGPT/Claude/
  Gemini/DeepSeek с ленивым созданием. Переключение вкладок не теряет
  SPA-состояние (**проверено**: введённый текст пережил переход; пути и badge
  после Low memory не изменились), badge читается Rust-поллером каждые
  800 мс, reload проверен, remote-страницам app-команды недоступны (объект
  `__TAURI__` есть, вызов отклоняется). Память четырёх
  реальных чатов: **~1.71 GB** working set / **~1.27 GB** private без Low;
  с неактивными вкладками в **Low** — **~1.09 GB** / **~1.22 GB**. Low
  снижает физическую память, но не commit. Коммит `0e43b62` (+ drag-drop,
  Gemini widget lifecycle, ChatGPT hidden nodes, Low memory, ChatGPT SPA
  init, Gemini base parity, health/refresh scripts, tester guide, self-test,
  Claude init, ChatGPT first badge). Входы выполнены вручную (Claude после
  Cloudflare, Gemini после Google/2FA); badge работает на
  Claude/DeepSeek/Gemini/ChatGPT, ChatGPT сбрасывается на SPA-переходах, не
  наследует скрытый чат на `/` и показывает `0.9%` на 2-й секунде; длинный
  ChatGPT-чат после page-intercept — `100.0%` / 73 149 токенов вместо `0.7%`;
  Gemini на проверочном чате — `0.1%` и в hub, и в браузере (было `0.4%` из-за
  раздутой сетевой базы). Self-test `docs/SELF-TEST-2026-12-14.md`: все
  четыре сайта, переключение, черновик и reload — PASS; Claude init и первый
  ChatGPT badge закрыты. По сырым токенам Gemini (98 эвристика vs 186 BYOK
  exact) принято решение A: hub остаётся на эвристике и не хранит API key;
  `health:live` показывает источник `heuristic`/`exact`. Usability-тест
  `docs/USABILITY-2026-12-14.md`: hub удобнее вкладок (единое окно,
  эстетика), но для ежедневного использования нужны панель настроек и
  автообновление — оба одинаково важны. Панель настроек сделана (`e3e8c47`)
  и перепроверена 2026-12-14 (`c055896`): stub-origin, без логинов,
  сохранение/рестарт, live-обновление, зоны badge и виджет — PASS;
  `docs/VERIFY-SETTINGS-2026-12-14.md`. Gemini floor repair (`64037ff`):
  противоречивый пол (меньше ходов при вдвое большем тексте) заменяется базой,
  оракул по нему полноту не подтверждает; ADR
  `docs/decisions/2026-12-14-gemini-floor-repair.md`. Корень 5.0% найден и
  исправлен (`7796417`): в single-world hub `content.js` затирал полный
  MAIN-парсер, база была assistant-only; `pickGeminiParserApi` сохраняет
  полный API. Живой длинный чат теперь `29.9%` (120 / 122 908, 60 user +
  60 assistant), пол `120 / 123 068`, reload `data-complete`, откат после
  `vf5` не воспроизводится; ADR
  `docs/decisions/2026-12-14-gemini-hub-parser-preserve.md`. Браузерное
  расширение: `198…` — `29.9%` / 38 295 (hub `29.9%` / 38 254, +41 токен),
  `e292…` — `37.9%` / 48 524 (hub 37.9%), оба стабильны. Для 198:
  tape-гарды (`skip reason=base-complete`, `restored-overridden-by-net`) +
  `shouldInvalidateTape`/`checkTapeInvalidate` (из `emitBaseSnapshot` и по
  завершении лоадера) удалили ленту с 16 restored-only ходами; следующая
  загрузка собрала 120 ходов из сети. Причина плавания e292:
  `badge-unfreeze` рисовал замороженный pre-freeze снимок 49 641 (38.8%)
  вместо текущей базы (37.9%); исправлено пересчётом `processAndSend()` на
  разморозке. Проверка ключа: `[byok] exactCount=false, key=(пусто)` —
  ключа и exact нет; гипотеза exact/BYOK опровергнута.
  См. `docs/BADGE-FLOAT-2026-12-14.md`.
  Health: `npm run health` / `health:live`; refresh: `npm run refresh:bundle`.
  Extension gates: 357 suites / 5300 passed / 7 skipped;
  content 406 866 / 412 000 B; coverage 88,59 / 77,34 / 93,75 (пересчитан
  2026-12-15).
  Автообновление hub (2026-12-14): `tauri-plugin-updater` 2.14.1, NSIS,
  подпись/подмена/установка/удаление проверены локально. **Production-канал
  (2026-12-15):** публичный репозиторий `https://github.com/shtakan/ai-context-hub`
  (hub HEAD `4edaae4`, tag `v0.1.0` → `4edaae4`), production pubkey
  `09D0D3145E5E52B3` (private и пароль вне репозитория), endpoint
  `https://github.com/shtakan/ai-context-hub/releases/latest/download/latest.json`,
  GitHub Release `v0.1.0` (draft=false, prerelease=false):
  `AI.Context.Hub_0.1.0_x64-setup.exe` 2 136 158 B / SHA-256 `0A6EB1EE…0CB13D`,
  `latest.json` 1 359 B. Локальный E2E с production-ключом — PASS; живой
  endpoint: baseline 0.0.9 → auto-check `Update v0.1.0`, dry-run
  `{bytes:2136158, signatureVerified:true}`, сборка 0.1.0 → `available:false`.
  Документы hub обновлены и запушены (`e8d51b6`, `docs: record published
  v0.1.0 update channel`; см. `docs/VERIFY-AUTO-UPDATE-2026-12-15.md`).
  Handoff: `SESSION-HANDOFF-2026-12-13-hub-spike.md` (§8.C).
- **Drag and drop (2026-12-14):** фикс `.disable_drag_drop_handler()`
  подтверждён на тестовой release-сборке DeepSeek-Monitor — файл
  прикрепился в чат. Ветки `exp/drag-drop-disable-handler`:
  DeepSeek `809a7ab`, Google `1bf8ded` (`cargo check` OK, ручной тест
  Google ещё нужен). Релизные `main`/`master` не тронуты, версии не
  менялись. Тестовая сборка из `target\release` падает WebView2
  `0x800700AA`; запуск из `%LOCALAPPDATA%\Programs` работает.
- release **2.5.0** published 2026-12-12: tag `v2.5.0` → **`3e1505c`**;
  GitHub Release + 4 assets from workflow: Chrome ZIP 3 446 406 B /
  `adb2fba7…8304`, Firefox 3 446 491 B / `72156cce…4fab`, source 3 717 958 B /
  `dd7bafcc…77c3`, `SHA256SUMS.txt` 288 B; скачанные ассеты сверены с
  опубликованным `SHA256SUMS.txt` — PASS. CI: Lint (3e1505c) **success**,
  Release ZIP #64 **success**. AMO 2.5.0 — **одобрена и опубликована**
  2026-12-12 (0 errors / 5 warnings), версия видна в AMO.
  Гейты: Jest **347/5199/7**, tsc 0, eslint 0, arch **8/261/0**, build:prod OK,
  size content 410 045/412 000, background 62 224/63 000, permissions 4 + 10.
  Desktop: DeepSeek **1.3.13** `bf82080` (tag `v1.3.13`), Google **1.2.13**
  `a246a56` (tag `v1.2.13`) — extension 2.5.0, `desktop:check` OK (72 files,
  0 drift), cargo 8/8. MSI-релизы опубликованы, rollout **100 %**:
  DeepSeek MSI 2 838 528 B / `55c5e2c6…f60b`, Google 2 826 240 B /
  `ec5c6efa…5c69`; sha256 сверен с `latest.json` и `SHA256SUMS.txt`,
  signature в `latest.json` совпадает с `.sig` — PASS. Canary:
  5 % (tag push) → 25 % (Release #16) → 100 % (Release #17), все success.
  Обновление установлено: DeepSeek 1.3.13 / Google 1.2.13 (DisplayVersion,
  2026-12-12).
  Пост-релиз: лёгкий промоушен `Rollout` (`tools/promote-rollout.mjs`,
  workflow `.github/workflows/rollout.yml`) — DeepSeek `d284eff`, Google
  `7469242`, теги не двигались; проверено на v1.3.13 / v1.2.13: `latest.json`
  меняется без пересборки MSI, sha/подпись сохраняются.
- **Wave 1 P0 (post-2.5.0, 2026-12-12):** `6c3e3b9` (lock bump + release
  gates), `6dda06b` (file-queue site scoping), `2fbd6e1` (BYOK TTL, archive
  quota errors, prune throttle), `0662ace` (desktop PDF symbol gate),
  `e55f0cb` (GSA fake timers); app DeepSeek `7b1305b` (pdf-bytes в Pake).
  Детали — `docs/decisions/2026-12-12-wave1-p0-fixes.md`.
  `desktop:check` сейчас красный намеренно: `dist/` новее опубликованного
  2.5.0, sync — со следующим релизом расширения.
- **Wave 3 (2026-12-12):** quota-aware `aiCmStorageSet` (22 сайта),
  обязательный конверт fullHistory, widget teardown, strict-core,
  coverage на PR, docs/CI/зависимости. Детали —
  `docs/decisions/2026-12-12-wave3-hardening.md`.
- **Wave 4 (2026-12-12/13):** `95b780e` — общие retry/stream-хелперы
  Claude/Perplexity; `6a8f580` — `aiCmArchiveIndex` вместо `get(null)` в
  списке архивов; `43a335c` — coverage-полы для 6 core-файлов и игнор
  мажорных Dependabot-обновлений. Пост-фикс: options budget 78 000,
  `content-threshold-policy` на ESM, stage-тесты на реальном импорте,
  +2 coverage-пола; worker-warning признан non-actionable. Детали —
  `docs/decisions/2026-12-12-wave4-leftovers.md`.
- **Wave 2 (2026-12-12):** `1f1b87c` — proactive-политика вынесена в
  `utils/proactive.ts` (SW −26 081 B) и parser-зеркала в `*-publish.ts`
  (content −12 338 B); `3c45e69` — desktop `pake-main-world.json` из registry,
  apps `b7a379d` / `d19a581`. Retry/stream-скелет отложен до behavior-теста.
  Детали — `docs/decisions/2026-12-12-wave2-bundle-and-registry.md`.
- release **2.4.7** published 2026-12-10: tag `v2.4.7` → **`39d08ff`**;
  GitHub Release + 4 assets from workflow (`ai-context-monitor-v2.4.7.zip`,
  `ai-context-monitor-firefox-v2.4.7.zip`, `source-code-2.4.7.zip`,
  `SHA256SUMS.txt`); Chrome ZIP 3 439 698 B / `299fe51b…7438`, Firefox
  3 439 784 B / `645d2510…e4e6`, source 3 706 219 B / `8b2339ad…9980`;
  `SHA256SUMS.txt` сверен с скачанными ассетами — PASS. CI: Lint #689
  **success**, Release ZIP #63 **success**. AMO 2.4.7 — **одобрена и
  опубликована** 2026-12-10 (0 errors / 5 warnings), версия видна на AMO.
  Гейты: Jest **340/5109/7**, tsc 0,
  eslint 0/0, catch 13/13 (51/422), arch 7/**240**/0, build:prod 53 `.js`,
  size budget content 407 858/412 000, permissions 4 + 10.
- release **2.4.6** published 2026-12-06: tag `v2.4.6` → **`d1bc5a9`**;
  GitHub Release + 4 assets from workflow (`ai-context-monitor-v2.4.6.zip`,
  `ai-context-monitor-firefox-v2.4.6.zip`, `source-code-2.4.6.zip`,
  `SHA256SUMS.txt`); Chrome ZIP 3 439 298 B / `320c7b05…939a`, Firefox
  3 439 384 B / `37e3b0e1…6d35`, source 3 704 349 B / `7225409d…3857`;
  AMO 2.4.6 public; CWS/Edge недоступны. Гейты: Jest
  331/4973/7, tsc 0, eslint 0, catch 13/13, arch 7/239/0, build:prod
  53 `.js`, web-ext 0 errors/5 warnings. Evidence:
  `acceptance/04.12.26/release-2.4.6/`.
- release **2.4.5** published 2026-12-04: tag `v2.4.5` → **`551734f`**;
  GitHub Release + 4 assets from workflow (`ai-context-monitor-v2.4.5.zip`,
  `ai-context-monitor-firefox-v2.4.5.zip`, `source-code-2.4.5.zip`,
  `SHA256SUMS.txt`); AMO 2.4.5 **одобрена и опубликована** 2026-12-04
  (0 errors, 5 warnings); Chrome 8/8 + Firefox 3/3 live PASS; Qwen-экспорт
  678 167 B / тело 594 645 / SHA-256 `3a08eada…` совпал. Evidence:
  `acceptance/04.12.26/release-2.4.5/`.
- Desktop apps (2026-12-10): DeepSeek-Monitor **1.3.12** (main `4eda5c2`,
  tag `v1.3.12`), Google-AI-Monitor **1.2.12** (master `0e6146a`,
  tag `v1.2.12`); встроенное расширение **2.4.7**. GitHub Releases
  опубликованы workflow: MSI + `.sig` + `latest.json` + `SHA256SUMS.txt`;
  MSI 2 834 432 B / `cede76ca…91e6` (DS) и 2 826 240 B /
  `1fce9dbb…cc63` (Google); `.sig` проверена production pubkey
  (minisign `ED`, keyid `346ae2c8…` / `1368c10a…`), SHA256SUMS совпал,
  MSI properties (`ProductVersion`, `UpgradeCode`, `ALLUSERS=1`) — PASS.
  Canary 5 → 25 → 100: `latest.json` в релизе — rollout **100** (проверено
  version+sha через endpoint), repo variable `UPDATER_ROLLOUT` возвращён
  в **5** для следующего релиза. Инцидент: параллельный canary-100 для DS
  прочитал общий temp-манифест Google (в релизе DS оказался version 1.2.12) —
  исправлено повторной загрузкой DS-манифеста и проверкой endpoint.
  **E2E 2026-12-10 PASS:** DS 1.3.11 → 1.3.12 и Google 1.2.11 → 1.2.12
  установлены (registry `DisplayVersion`, `updater.log`: update available →
  signature verified → installing); встроенное расширение 2.4.7.
- **2026-12-10 desktop CI:** workflow `Build` был красным на `cargo fmt --check`
  (один перенос строки в `src-tauri/src/updater.rs`); rustfmt применён в обоих
  репозиториях — DS `6f746f0`, Google `7b3ae4e`; `Build` #19 и `Lint` #74/#43
  **success**, cargo 8/8 в каждом.
- Desktop apps (2026-12-06): DeepSeek-Monitor **1.3.9** (main `0431cd7`,
  tag `v1.3.9` → `0431cd7`), Google-AI-Monitor **1.2.9** (master `d8c2960`,
  tag `v1.2.9` → `d8c2960`); встроенное расширение **2.4.6**; MSI SHA-256
  `67549b8c…87df` / `9acdb88d…8ef1`. GitHub Releases опубликованы, assets:
  MSI + `.sig` + `latest.json` + `SHA256SUMS.txt`; `latest.json` 1.3.9/1.2.9,
  stable, rollout 100; repository variable `UPDATER_ROLLOUT=5` для следующего
  релиза. Release notes чистые (без строки даты).
- **Распространение (2026-12-09):** Firefox AMO — единственный магазин,
  2.4.6 **public** (review 2026-12-07). Chrome Web Store недоступен
  (регистрационный сбор 5 USD нельзя оплатить из РФ), Microsoft Edge Add-ons
  — страновой блок. Chrome/Edge устанавливаются из GitHub Releases (ZIP) или
  через desktop-приложения; подробности — `docs/DISTRIBUTION.md`.
- **2026-12-09 updater UX fix (released):** перед установкой пишется
  `install-pending.json`; если версия не изменилась (UAC-cancel, нехватка
  места), следующий старт показывает фазу `install_failed` с объяснением и
  кнопками повторной проверки/ручной загрузки. Коммиты `da00d50` (main) /
  `08463b5` (master). Patch-релизы **1.3.10/1.2.10** (`7337b40`/`daddf30`),
  затем **1.3.11/1.2.11** (`c26348b`/`4ad8004`): стартовая проверка больше не
  перезаписывает окно ошибки через 20 с. Tags `v1.3.11`/`v1.2.11`, canary
  5 → 25 → 100, CI зелёный. Marker-тест на 1.3.11: окно «Обновление не
  установлено» остаётся после 20 с, маркер удаляется.
- **2026-12-10 Qwen audit backlog:** план утверждён —
  `docs/decisions/2026-12-qwen-audit-backlog.md` (порядок: coverage →
  DOM-фикстуры → профайлер base-adapter → политика `core/`). Фаза 1 закрыта:
  `coverage.yml` — ratchet с issue и step summary, `tools/coverage-summary.mjs`,
  baseline **86,10 / 73,96 / 93,19** зафиксирован в `docs/TESTS.md`
  (`npm run test:coverage` — зелёный, 341 suite / 5122 passed). Workflow
  проверен `workflow_dispatch`: Coverage #2 — **success** (`9cf5b6a`);
  инструмент был в gitignore (`tools/*`) — добавлен negation и `git add -f`
  (`e808e4c` → `9cf5b6a`).
- **2026-12-10 Qwen audit, фаза 2 (DOM-фикстуры):** корпус
  `tests/fixtures/dom/` — 4 кейса Qwen + 3 кейса Gemini (collector-формат,
  synthetic, ~12 КБ); `tools/dom-replay.mjs` (jsdom + direct-import адаптеры +
  реальный `AiCmExportBuilders`) с golden K1/K2 и отчётом
  `dom-replay-report.json`; PR-гейт `tests/dom-replay.test.js`; weekly
  `.github/workflows/dom-fixtures.yml` (Mon 06:30 UTC) с artifact и issue при
  drift. Гейты: Jest **342/5124/7**, tsc 0, eslint 0/0, arch 7/240/0,
  build:prod 53 `.js`, size OK, coverage 86,10 / 73,96 / 93,19.
- **2026-12-10 Qwen audit, фаза 3 (профайлер base-adapter):** `tools/adapter-profile.mjs`
  — jsdom-лента 50 сообщений, 8 адаптеров, 25 замеров + instrumented-доли
  (`countMessages`/`getFullDialogText`/текстовые шаги). Решение **no-go**:
  base-хелперы почти не используются (`_getTextContent` 0, `_safeQuerySelector` 0,
  `_safeQuerySelectorAll` только Qwen 2,68 %); `_cleanText` 2 активных адаптера
  (4,09 / 13,51 %); текстовое извлечение ≥30 % только у ChatGPT (70,20 %) и
  DeepSeek (53,18 %), реализации разные. Код не менялся; audit:
  `docs/audits/2026-12-base-adapter-profile.md`. Гейты: Jest **343/5125/7**,
  tsc 0, eslint 0/0, arch 7/240/0, build:prod 53 `.js`, size OK,
  coverage 86,10 / 73,96 / 93,19.
- **2026-12-10 Qwen audit, фаза 4 (группировка `core/`):** политика
  `core/<platform>/` зафиксирована в `ARCHITECTURE_STANDARDS.md`; новые
  платформенные файлы — только в подкаталоге, на момент фазы 4 было 38 плоских
  путей (Qwen-4 сняты в Clean core Phase 1). Guard: правило arch-lint
  `core-platform-subdir` (+3 теста); big-bang не делали. Гейты: Jest
  **343/5128/7**, tsc 0, eslint 0/0, arch **8/240/0**, build:prod 53 `.js`,
  size OK, coverage 86,10 / 73,96 / 93,19.
- **2026-12-10 Clean core, Phase 1 (Qwen move-only):** `qwen-intercept.ts`,
  `qwen-files.ts`, `qwen-pagination.ts`, `qwen-dualrun.ts` → `core/qwen/`;
  обновлены импорты, `build.mjs`, `tsconfig`, eslint, arch-lint allow-list/regex,
  тесты и catch/console-пины; регистрация Qwen — `ai-cm-qwen-intercept-v5`
  (снятие v1..v4). Поведение не менялось; Qwen goldens 4/4. Гейты: Jest
  **343/5128/7**, tsc 0, eslint 0/0, arch **8/240/0**, build:prod 53 `.js`,
  size OK (background 61 510/63 000), coverage 86,10 / 73,96 / 93,19; Qwen
  profile 13,23 / 0,22 / 12,21 ms, base 2,62 %.
- **2026-12-10 Clean core, Phase 2 (registry-driven проводка):**
  `core/platforms/registry.json` — SSOT; `registry.ts` — generated снимок;
  `core/background.ts` регистрирует платформы циклом по registry, `build.mjs`
  выводит `MAIN_INTERCEPTS`/runtime-файлы; `tsconfig`/eslint — wildcard-пути;
  `npm run gen:check` в lint.yml. Qwen-блок в background удалён; поведение и
  goldens не менялись. Гейты: Jest **344/5130/7**, tsc 0, eslint 0/0,
  arch **8/241/0**, build:prod 53 `.js`, background 61 642/63 000,
  coverage 86,10 / 73,96 / 93,19.
- **2026-12-10 Clean core, Phase 3 (типизированный контракт):**
  `core/platforms/runtime.ts` — `PlatformRegistration`/`PlatformRuntime` и
  чистый descriptor → registration маппинг; `core/background.ts` использует
  `platformRuntimes(PLATFORM_REGISTRY)`, `registerSafe` типизирован
  `PlatformRegistration`, ручной `js[]`-литерал удалён. Контрактные тесты
  descriptor/runtime; Qwen goldens 4/4. Гейты: Jest **344/5131/7**, tsc 0,
  eslint 0/0, arch **8/242/0**, build:prod 53 `.js`,
  background 61 799/63 000, coverage 86,10 / 73,96 / 93,19.
- **2026-12-10 Clean core, Phase 4 (Qwen snapshot spike):** **no-go**.
  `tools/qwen-snapshot-spike.mjs` на 50/200/500: существующий
  `aiCmAdapterPassGet/Text` уже даёт 1,99–2,24× против legacy; отдельный
  adapter snapshot — только 1,04–1,08× и меняет семантику `countMessages`.
  Продуктовый код не менялся; audit:
  `docs/audits/2026-12-qwen-snapshot-spike.md`.
- **2026-12-10 Clean core, Phase 5 (подготовка приёмки Qwen):**
  `docs/acceptance/QWEN-PILOT-SMOKE.md` — P0–P10, evidence, stop-условия;
  `tools/qwen-pilot-probe.js` (page) и `tools/qwen-pilot-sw-probe.js` (SW).
  Ручной Chrome smoke ещё не выполнен; расширение на Gemini не начинать до
  PASS.
- **2026-12-10 console-hygiene (unreleased):** новый страж
  `tests/no-bare-console-log.test.js` + `tests/fixtures/console-log-allow.json`
  (51 запись: logger-definition, always-visible, gated-printer, diag-zone,
  test-fallback). SW/ISOLATED: 24 bare `console.log` переведены на
  `debugLog('log', …)` (background 13, content-byok 6, content 1,
  content-model 1, google-search-adapter 3). MAIN-мир: 78 точек в 15 файлах
  переведены на локальные alias-гейты `aiCm*Log` → `aiCmPageLog`
  (utils/debug.js в MAIN, гейт aiCmDebug/«Подробные логи»; в песочницах
  тестов — прежний console.log). Страж сканирует и MAIN. Гейты:
  341 suite / 5122 passed / 7 skipped, tsc 0, eslint 0/0, arch 7/240/0,
  build 53 `.js`, size content 407 814/412 000, background 61 446/63 000.
- **Состояние 2026-12-10 (после сессии):** задача A закрыта — direct-import
  coverage для всех `adapters/*.ts`, общий coverage **86,10 % st / 73,96 % br**,
  per-file ratchet для 9 файлов. Задача B закрыта — `git filter-repo`, `main`
  после перезаписи `d46966f`, 63 тега, Releases 59/73 без изменений, CI #682
  green. Остаточные пункты: (1) `refs/pull/1..12` на GitHub — только запрос в
  GitHub Support на purge; (2) CWS/Edge Add-ons недоступны (внешний блок);
  (3) Windows 11 E2E для desktop updater не в матрице (не блокер);
  (4) молчаливый откат установки при нехватке места — известное замечание
  stress-теста. Активные дефекты: **0**; P0/P1: **0**.
- **2026-12-12 Clean core Phase 6 — завершён:** все 7 платформ на
  `core/platforms/registry.json` и в `core/<platform>/` (Qwen, Gemini,
  DeepSeek, AI Studio, Claude, Perplexity, Google Search AI). Ручные блоки
  регистрации из `core/background.ts` удалены; `PLATFORM_FLAT_GRANDFATHERED`
  пуст. Registration id подняты: Claude `-v2` (`f0d58c2`), Perplexity `-v2`,
  GSA `-v2`; старые снимаются `unregisterIds`. Найдены и исправлены D4
  (AI Studio model flap), D5 (resync помечал ключ, не записав историю),
  D6 (снимок до `isInitialized` — observer + поздний `tryInit`); D5/D6 —
  общие, не платформенные. Smoke: Gemini/DeepSeek/Claude/Perplexity PASS,
  GSA PASS (все гейты, G6/G9 — user-assisted), AI Studio PASS (G2/G7 live
  2026-12-12; G3–G5 N/A — reasoning-текст не отдаётся, Drive-файла нет). Evidence — `docs/acceptance/2026-12-1*`,
  аудиты — `docs/audits/2026-12-1*`. Гейты: Jest **347/5199/7**,
  tsc 0, eslint 0/0, arch **8/261/0**, build:prod OK, size content 410 045/412 000, background 62 224/63 000. CI #748 green.
  ESLint ESM-список платформенных перехватчиков выводится из registry (2026-12-12).
  Manifest: `host_permissions` и `content_scripts[0].matches` генерируются из registry
  (`tools/gen-manifest.mjs`, шаг 1 roadmap); `gen:check` ловит drift обоих артефактов.
  Регистрации платформ сверяются идемпотентно (`core/platforms/reconcile.ts`, шаг 2):
  изменение `js[]`/`matches` перерегистрирует платформу на месте, старые id снимаются
  автоматически — ручной бамп `registrationId` больше не обязателен.
  Catch/console whitelists — AST-ключи `<scope>#<kind>#<ordinal>` (шаг 3,
  `tools/ast-sites.cjs`): сдвиг строк больше не двигает whitelist; семантический
  drift по-прежнему валит гейт.
  Content ESM pilot (шаг 4): `content-diag` и `content-snapshot-policy` на явных
  импортах, UMD-мост снят; content 409 574/412 000 (−92, headroom 2 426).
  `content-threshold-policy` — no-go: импорт в classic `widget.ts` ломает
  глобальные объявления. `content-metric-diag` — no-go (+163 байта, глобальное
  состояние). DI-spike `content-observer` — no-go на полный перенос без
  behavior-теста и каскада prelude/qwen. №5 (lazy-платформы) — spike no-go:
  headroom 2,4 КБ, экономия ~100–150 КБ ценой каскадной перестройки.
  №6: fullHistory contract — runtime-гейт конверта (только под debug, один раз
  за сессию) + полная схема в тестах (`utils/event-contracts.ts`,
  `tests/event-contracts.test.js`); content 410 045/412 000 (+471),
  headroom 1 955. Остальные события/SW — по мере дрейфа. Roadmap закрыт
  по доступным данным; релиз 2.5.0 — по команде.
  Дальнейшее укрепление архитектуры — `docs/decisions/2026-12-architecture-hardening-roadmap.md`
  (шаги №1–6: manifest из registry, reconciliation регистраций, AST-гейты, content ESM,
  lazy-платформы, схемы сообщений). Контекст-перенос сессии —
  `SESSION-HANDOFF-2026-12-12-phase6.md`; релизный перенос —
  `SESSION-HANDOFF-2026-12-12-release-2.5.0.md`.
- **Handoff 2026-12-10:** direct-import coverage и `git filter-repo` выполнены;
  детали и карта SHA — `docs/HISTORY-REWRITE-2026-12-10.md`,
  `docs/audits/2026-12-10-adapters-coverage.md`.
- **Production E2E 2026-12-06 PASS (два цикла):** 1.3.6 → 1.3.7 и
  1.2.6 → 1.2.7; затем 1.3.7 → 1.3.8 и 1.2.7 → 1.2.8: Ctrl+Alt+U/стартовая
  проверка → «Доступно обновление» → download → minisign verified →
  «Перезапустить и установить» → passive MSI → UAC → автозапуск; вход,
  история, настройки и бейджи сохранились. `install-id` cohort 51 / 95;
  canary 1.3.8/1.2.8: 5 % (paused для обоих) → 25 % (paused) → 100 %
  (установлено). canary 1.3.9/1.2.9: 5 % → 25 % → 100 % (на 5/25 paused
  для cohort 51/95; на 100 — доступно). E2E 1.3.9/1.2.9 не повторялся:
  изменилось только встроенное расширение 2.4.6. UAC на машине владельца
  не появился (elevated shell/политика).
- **Zombie-баг (исправлен и проверен в 1.3.8/1.2.8):** закрытие главного
  окна оставляло скрытое updater-окно, процесс жил, а single-instance при
  повторном запуске не находил `pake`. Фикс: `CloseRequested` главного
  окна → `app.exit(0)`; `focus_main` при отсутствии окна пересоздаёт его.
  Проверено: закрытие главного окна завершает процесс, повторный запуск
  открывает окно. Коммиты DeepSeek `7bdd03e`, Google `8196871`; входят в
  1.3.8/1.2.8.
- **Release-workflow баг (исправлен в 1.3.8/1.2.8):**
  `if (gh release view ... *> $null)` в PowerShell всегда ложно, поэтому
  `workflow_dispatch` для существующего тега падал в `gh release create`.
  Фикс — `$LASTEXITCODE` (коммиты `5bda6bb` / `903e235`). Для 1.3.7/1.2.7
  rollout менялся заменой `latest.json` asset; для 1.3.8/1.2.8 canary
  25/100 — так же (MSI/подпись не менялись). После замены
  `releases/latest/download` может отдавать старый манифест ~3 минуты
  (CDN).
- **Desktop free-mode updater (2026-12-06, released):** оба app-репозитория
  на собственном Tauri 2.12.7 shell + `tauri-plugin-updater` (minisign,
  HTTPS GitHub Releases, passive MSI). Production keys и GitHub secrets
  созданы; `check:updater:release` — PASS. Проверены опубликованные MSI
  1.3.6/1.3.7/1.3.8/1.3.9 и 1.2.6/1.2.7/1.2.8/1.2.9: SHA-256/`SHA256SUMS.txt`,
  `latest.json` signature/size, minisign с production pubkey (`version`
  совпала), MSI properties (`ProductVersion`, `UpgradeCode`, `ALLUSERS=1`) —
  PASS. Машина владельца — **Windows 10 Pro 19045**; Windows 10 x64 E2E
  PASS; Windows 11 не проверялся (вне матрицы, не блокер). Ручная матрица
  закрыта 2026-12-09: UAC-cancel, диск полон, AV/SmartScreen, обрыв загрузки —
  PASS (stress-2026-12-09.md); замечание — молчаливый откат установки при
  нехватке места. ADR:
  `docs/decisions/desktop-free-mode-updater.md`; evidence:
  `acceptance/04.12.26/desktop-updater/REPORT.md`; handoff
  `SESSION-HANDOFF-2026-12-06-desktop-updater.md`.
- handoff следующей сессии (desktop updater):
  `SESSION-HANDOFF-2026-12-06-desktop-updater.md`
- **2026-12-06 process fixes:** `check-version-sync` принимает app-версию
  `X.Y.Z` и `X.Y.Z-beta.N` (версия расширения остаётся plain `X.Y.Z`);
  `release.yml` при `workflow_dispatch` по умолчанию ставит rollout 5,
  fallback при отсутствии `UPDATER_ROLLOUT` — тоже 5 (fail-closed).
  Проверено: stable 1.3.8/1.2.8 и beta 1.3.9-beta.1/1.2.9-beta.1 проходят
  sync; коммиты `052b46d` / `ee1fe6a`.
- **2026-12-06 deps:** Dependabot #9–#12 merged — globals 17.15.0,
  @types/chrome 0.3.9, eslint 10.16.0, jest 30.5.2; полный Jest
  330/4952/7, lint/build PASS, extension main `450fb98`.
- release **2.4.4** published 2026-12-02: tag `v2.4.4` → **`bde4d1f`**;
  GitHub Release + 3 assets (`ai-context-monitor-v2.4.4.zip` from workflow,
  firefox/source ZIPs uploaded manually, `SHA256SUMS.txt`); AMO 2.4.4
  **одобрена и опубликована** 2026-12-02 (0 errors, 5 warnings);
  Chrome 8/8 + Firefox 3/3 live PASS
- release **2.4.3** published 2026-12-02: tag `v2.4.3` → **`5771c28`**
  (merge PR #8); GitHub Release + 3 assets; AMO 2.4.3
  **одобрена и опубликована** 2026-12-02 (0 errors, 5 warnings)
- релиз **`v2.4.2`** опубликован 2026-12-01: тег `v2.4.2` → **`db98da0`**;
  GitHub Release + asset `ai-context-monitor-v2.4.2.zip`; AMO 2.4.2 **одобрена
  и опубликована** 2026-12-01 (0 errors, 5 warnings)
- предыдущий релиз **`v2.4.1`** опубликован 2026-11-30:
  GitHub Release `v2.4.1` (3 ассета) + AMO 2.4.1 одобрена (0 errors,
  5 warnings); `v2.4.0` — 2026-11-27, AMO 2.4.0 одобрена
- теги (post-rewrite): `v2.4.5` → `551734f`; `v2.4.4` → `bde4d1f`; `v2.4.3` → `5771c28`; `v2.4.2` → `db98da0`;
  `v2.4.1` → `f49554c`; `v2.4.0` → `285f573`; `v2.4.0-bug25` → `c7b526a`;
  `v2.2.1` → `e174b20`; `v2.2.0` → `087128f`
- CI: 2.4.5 Lint #628 **success** (`ef4f70d`); 2.4.4 Lint #607 **success** (`1ec1e8d`); Release ZIP #60 **success**;
  2.4.3 PR #8 Lint **success**; main Lint **success** (`5166862`)
- P1 Qwen (2026-12-02): серия `2a10bb2`…`1d6042b` в `main` (HEAD `1d6042b`),
  Chrome live PASS; Lint #597–#603 **success** (`1d6042b` — на пуш); дерево чистое
- P2 Claude paste-queue (2026-12-02): `9a028da` — узкий single-blob fallback;
  точный size-match остаётся дормантным (blob size ≠ text); live-путь с inline не менялся
- рабочее дерево чистое; push — шаг владельца, не делать без запроса

## 2. Метрики (2026-12-13, release 2.5.1)

- **350 suites / 5 248 passed / 7 skipped / 0 failed**; coverage
  88,6 % statements / 77,32 % branches / 94,03 % functions; tsc 0
  (default/strict/strict-core/unused); eslint 0; arch 8/**255**/0;
  content **399 177** / 412 000, background **37 138** / 63 000,
  options **75 659** / 78 000.
- Desktop 1.3.14 / 1.2.14: `desktop:check` OK, cargo 8/8, MSI и подписи
  сверены, rollout 100 %.

## 2. Метрики (2026-12-12/13, post-release Wave 4)

- **350 suites / 5 248 passed / 7 skipped / 0 failed**; coverage
  88,6 % statements / 77,32 % branches / 94,03 % functions; tsc 0
  (default/strict/strict-core/unused); eslint 0; arch 8/**255**/0;
  content **399 177** / 412 000 (headroom 12 823), background
  **37 138** / 63 000 (headroom 25 862), options **75 659** / 78 000
  (headroom 2 341).
- Retry/stream: общие `createRetryBackoff`/`consumeStream` в
  `utils/intercept-common.ts`; Claude/Perplexity переведены, поведение
  сохранено.
- Архивы: `aiCmArchiveIndex`; fallback `get(null)` только при миграции.
- `content-threshold-policy.ts` — ESM; stage-тесты `threshold/snapshot`
  импортируют реальные модули; +2 coverage-пола.
- Dependabot игнорирует semver-major для npm и github-actions.
- Worker-warning: `--detectOpenHandles` чист, признан teardown-шумом Jest.

## 2. Метрики (2026-12-12, post-release Wave 3)

- **350 suites / 5 220 passed / 7 skipped / 0 failed**; coverage
  statements 86,22 %, functions 93,26 % (floors pass); tsc 0
  (default/strict/strict-core/unused); eslint 0; arch 8/**255**/0;
  content **399 415** / 412 000 (headroom 12 585), background
  **37 138** / 63 000 (headroom 25 862), options **75 406** / 76 000
  (headroom 594).
- Coverage теперь проверяется на каждом PR/push (`test:coverage` в lint),
  weekly остаётся отчётом.
- `desktop:check` красный на 9 changed до следующего sync (dist новее 2.5.0).

## 2. Метрики (2026-12-12, post-release Wave 2)

- **348 suites / 5 209 passed / 7 skipped / 0 failed**; tsc 0
  (default/strict/unused); eslint 0; arch 8/**254**/0; content
  **398 206** / 412 000 (headroom 13 794), background **36 208** / 63 000
  (headroom 26 792), options 74 772 / 76 000. Catch-whitelist 418 entries.
- Desktop `pake-main-world.json` генерируется из registry и проверяется
  `--check`; приложения читают его в build-pake-bundle.
- `desktop:check` красный на 9 changed до следующего sync (dist новее 2.5.0).

## 2. Метрики (2026-12-12, post-release Wave 1)

- **348 suites / 5 207 passed / 7 skipped / 0 failed**; `tsc` 0
  (default/strict/unused); eslint 0; whitelists 51/419 и 19/51 + 5/12
  без сдвига; architecture-lint 8/**251**/0 (минус 10 gitignored-скретчей
  в `tools/`); content **410 544** / 412 000 (headroom 1 456), background
  **62 289** / 63 000, options **74 772** / 76 000.
- `desktop:check` красный до следующего sync: 7 changed-файлов, потому что
  `dist/` содержит post-2.5.0 код. В приложения нерелизный код не заливался.
- DeepSeek Pake-бандл: `window.AiCmPdf` присутствует, `--check` проверяет
  символ; app-коммит `7b1305b`.

## 2. Метрики (2026-12-12, release `2.5.0`)

- release 2.5.0: **347 suites / 5 199 passed / 7 skipped / 0 failed**;
  `tsc --noEmit` 0; `lint:strict` 0; `lint:unused` 0; eslint 0/0;
  catch 13/13 (51/422); architecture-lint 8/**261**/0; `build:prod` 53 `.js`;
  content 410 045 B (бюджет 412 000), background 62 224 B, options 73 994 B.
- локальные ZIP 2.5.0: Chrome 3 446 419 B / Firefox 3 446 504 B / source
  3 717 971 B — ровно +13 B к CI-ассетам из-за CRLF `LICENSE` (CI: 3 446 406 /
  3 446 491 / 3 717 958 B); остальные файлы совпадают.
- desktop 1.3.13 / 1.2.13: `desktop:check` OK (72 files, 0 drift),
  `cargo test --lib` 8/8 в каждом. MSI: DeepSeek 2 838 528 B /
  `55c5e2c6…f60b`, Google 2 826 240 B / `ec5c6efa…5c69`; rollout 100 %;
  хэши и подписи сверены с релизными `latest.json` / `SHA256SUMS.txt`.

## 2. Метрики (2026-12-10, release `2.4.7`)

- release 2.4.7: **340 suites / 5 109 passed / 7 skipped / 0 failed**;
  `tsc --noEmit` 0; `lint:strict` 0; eslint 0/0; catch 13/13 (51/422);
  architecture-lint 7/**240**/0; `build:prod` 53 `.js`; content
  407 858 B (бюджет 412 000), background 61 498 B, options 73 790 B.
- coverage (direct-import adapters, 2026-12-10): **86,10 % st / 73,96 % br**,
  per-file ratchet 9 файлов.
- локальный Chrome ZIP 2.4.7: 73 entries / 53 `.js` / 3 439 711 B (CRLF
  `LICENSE`; CI-ассет с LF — 3 439 698 B, остальные файлы совпадают).

## 2a. Метрики (2026-12-04, release `2.4.5`)

- `content.ts`: **2 964** строки (P2-2 tail вынес метрики/публикацию)
- `qwen-intercept.ts`: **2 375** строк (P2-2 tail вынес applyHistoryPayload)
- `content-qwen.ts`: **311** строк (P2-1, classic-модуль перед `content.ts`)
- `utils/events.ts`: **143** строки (P2-3: полный реестр, 49 имён)
- `utils/storage-keys.ts`: **48** строк (P2-3: 12 ключей хранилища)
- `processAndSend`: **50** строк (P2-2 tail; было 379)
- tests: **332 suites / 4959 passed / 7 skipped / 0 failed**
  (+6 `release-assets`, +2 `docs-hygiene` P2-4b; ранее +`desktop-sync-check`,
  +3 строгих теста `architecture-lint-events`, +`storage-keys`,
  +`claude-post-body-pasted`, `qwen-payload-text`,
  +`desktop-sync-tool`,
  +`claude-attachments-paste-queue` single-blob, +`qwen-pagination` O-58,
  +`adapter-pass-cache-freshness`, +`tokenizer-feature-equivalence`,
  +2 теста `countMessageNodes`)
- eslint: **0 errors / 0 warnings** (`lint:baseline`)
- catch-hygiene: **13/13**, 422 записи / 51 файл
- architecture-lint: **0** (**7** правил / **231** файл; P2-3 +`events-catalog`,
  +`utils/events.ts`, +`utils/storage-keys.ts`, `core/content-qwen.ts`,
  `types/aistudio-files.d.ts`, `types/claude-intercept.d.ts`,
  `types/qwen-intercept.d.ts`, `types/google-search-intercept.d.ts`)
- `tsc --noEmit`: **0**
- `build` / `build:prod`: exit 0; `dist/` verified 53 `.js`
- `web-ext lint` (dist-firefox): **0 errors**, 5 warnings (3× PDF.js
  dynamic import, `service_worker` для Chrome, desktop-only Android)

## 3. Текущая задача

MAIN-мир мигрирован на TypeScript в объёме, где типы дают эффект.
Stages 15–24 закрыты и закоммичены:

- **Stage 15** `7861007`: `core/aistudio-intercept.ts`. Chrome live PASS
  (история/модель/F5/парсер usage); Firefox отдельным live-логом не
  снимался — артефакт собран/проверен build-гейтом, runtime-текст
  байтово равен HEAD.
- **Stage 16** `42dbf54`: `core/gemini-payload.ts`,
  `core/qwen-pagination.ts`. Chrome live PASS; Firefox live PASS
  (Gemini 166 turns, Qwen 346 messages).
- **Stage 17** `7093883`: `core/gemini-parse.ts`, `core/gemini-rpc.ts`.
  Chrome + Firefox live PASS на 120-ходовом Gemini-чате
  (`baseComplete=true`, `inversions=0`).
- **Stage 18a** `672509c`: build-инфраструктура `.ts` MAIN-бандлов +
  `core/perplexity-intercept.ts`. Chrome + Firefox live PASS
  (8 сообщений, fetch/REST/vf5, бейдж 4.2 %/5 341).
- **Stage 18b** `e79ad51`: `core/page-intercept.ts`. Chrome live PASS
  (42 сообщения, F5, SPA-переключение 28 сообщений); Firefox базовый
  live PASS (4 сообщения), SPA-переход отдельным логом не снимался.
- **Stage 19** `4536929`: `utils/qwen-history-parser.ts` — `parseQwenHistory`
  + 23 helper'а + `PHASE_THINKING` вынесены из `core/qwen-intercept.js`
  (2916 → 2296 строк). Chrome live PASS: холодная загрузка (348 сообщений /
  362 узла, 174 хода, 49 reasonings) и F5 (350 / 364, `baseComplete=1`,
  снимок 348 сообщений / 174 хода), бейдж 21.1 % / 211 476, модель
  Qwen3.7-Plus. Firefox live PASS (лог владельца): 350 / 364, бейдж
  21.2 % / 212 010, SSE `serverTokens=30342` / `output=266` / `total=30608`.
  `reindexByChain` и `mergeRestoredLiveTail` осознанно оставлены в ядре
  (состояние `turns`/`pq` и live-tail).
- **Stage 20** `5e59f2c`: `core/qwen-files.ts`, `core/gemini-files.ts` —
  in-place TS (classic-IIFE и `js[]`-пути не менялись; build сам снимает типы
  в `dist/core/*.js`). Chrome live PASS: Gemini-чат `6fbcb956` — реальный
  `stage20-attach.txt` → `gemini-files-fetch-done chars=108`, `texts=1`,
  повтор после F5; Qwen-чат `56131c00` — `window.AiCmQwenFiles` 25 ключей,
  `qfStats()` работает, 352/366, бейдж 21.2 %/212 010, ошибок нет.
- **Stage 21** `ae15f72` (ветка `feature/2.3-ts-candidates`):
  `core/aistudio-files.ts` — in-place TS (classic-IIFE, `js[]`-путь
  `core/aistudio-files.js` не менялся; типы в ambient
  `types/aistudio-files.d.ts`). Type-stripped текст **байт-в-байт** равен
  прежнему `.js` (24 080 байт). Live отдельным логом не снимался:
  runtime-код не изменился, площадка — в общей live-матрице перед релизом.
  Гейты: tsc 0, eslint 0, arch 0 (225), Jest 317/4832/7, build:prod 53 `.js`,
  artifact smoke PASS. Evidence:
  `acceptance/BIG-2026-11/2.5/live/ts-stage21-2026-12-01/`.
- **Stage 22a** `3056964` (ветка `feature/2.3-ts-candidates`):
  `core/claude-intercept.ts` — in-place TS, границы 61 функции; ambient
  `types/claude-intercept.d.ts`; `MAIN_INTERCEPTS` → `.ts`, `js[]` не менялся.
  Type-stripped код совпадал с прежним `.js` строка-в-строку на момент
  type-only коммита (TODO-комментарий позже удалён фиксом). 42 catch-строки
  переставлены re-pin. Найден дефект: `applyMessageFiles` использовал
  необъявленный `ptext`; исправлен `ca20a8a` (`aptext`) + регресс-тест
  `tests/claude-attachments-paste-queue.test.js` (4 теста). Гейты после
  фикса: tsc 0, eslint 0, arch 0 (226), Jest **318/4836/7**, build:prod
  53 `.js`, load smoke PASS. Evidence:
  `acceptance/BIG-2026-11/2.5/live/ts-stage22a-2026-12-02/`.
- **Stage 22b** `534ca03`: углублены payload-типы Claude —
  `ClaudeSSEEvent`, `ClaudeSnapshotDetail`, `ClaudePasteEntry`, расширенные
  `ClaudeBlock`/`ClaudeFile`; 49 аннотаций состояния/локальных значений.
  Type-stripped исходник **байт-в-байт** равен состоянию до 22b (95 519 байт,
  sha256 `e39ce4d7…`). Гейты: tsc 0, eslint 0, arch 0 (226), Jest
  **318/4836/7**, build:prod 53 `.js`, load smoke PASS. Evidence:
  `acceptance/BIG-2026-11/2.5/live/ts-stage22b-2026-12-02/`.
- **Stage 23a** `e4a36d6`: `core/qwen-intercept.ts` — in-place TS, границы
  (11 точечных аннотаций), `MAIN_INTERCEPTS` → `.ts`, `js[]` не менялся.
  Type-strip **байт-в-байт** равен прежнему `.js` (116 155 байт); 20 catch-строк
  переставлены re-pin. 17 тест-файлов переведены на `.ts`/`readCore`.
  Гейты: tsc 0, eslint 0, arch 0 (226), Jest 318/4836/7, build:prod 53 `.js`.
  Evidence: `acceptance/BIG-2026-11/2.5/live/ts-stage23-2026-12-02/`.
- **Stage 23b** `33a6d96`: `types/qwen-intercept.d.ts` (`QwenTurn`,
  `QwenUserTurn`, `QwenHistoryMeta`, `QwenApplyResult`, `QwenSnapshotInput`,
  `QwenEmitDetail`), 53 аннотации состояния/сигнатур. Type-strip сохранил те
  же 116 155 байт; dist 57 438 байт отличается от 2.4.2 только именами
  minified-локалов. Гейты: tsc 0, eslint 0, arch 0 (227), Jest 318/4836/7.
  Live: см. общую матрицу перед релизом.
- **Stage 24** `112b8da`: `core/google-search-intercept.ts` — in-place TS
  (границы + типы в одном коммите). `types/google-search-intercept.d.ts`:
  `GsaTurn` (совместим с `FolwrTurn`), `GsaMessage`, `GsaDetail`,
  `GsaCacheEntry`; 61 аннотация состояния/сигнатур; 16 catch-строк re-pin;
  19 тест-файлов переведены на `readCore`/`.ts`. Type-strip 126 722 байта;
  код равен прежнему `.js` после удаления одного `@ts-expect-error`-комментария.
  Гейты: tsc 0, eslint 0, arch 0 (228), Jest 318/4836/7, build:prod 53 `.js`;
  dist 46 584 байта (только minified-имена). Live — в общей матрице.
  Evidence: `acceptance/BIG-2026-11/2.5/live/ts-stage24-2026-12-02/`.

**P1 Qwen — закрыт 2026-12-02** (серия `2a10bb2`…`1d6042b`, HEAD `1d6042b`). Профиль,
бюджет и логи: `acceptance/02.12.26/qwen-perf/` (`PLAN.md`, `summary.md`, `perf-report.mjs`,
`profile-report.js`, `ff-run-{c1,c2,d1,e1,f1,g1,h1,j1,k1}.log`, `chrome-run-a1.json`). Чат
376 сообщений / 4.1 МБ. Firefox: снимок `payload-shape → history emit`
**12 943 → 3 482 мс**; обходов DOM на снимок **3–4 → 1**; токенизация 4 МБ
**229 → 32 мс**; steady-state цикл «3 с каждые 4 с» (19 из 40 вызовов шли из
`aiCmProcessPrelude`) устранён. Chrome (live 2026-12-02, HEAD `0825268`, тот же чат):
снимок **3 809 → 1 337 мс**, обходов **4 → 1**, токенизация **208 → 27 мс**; до прихода
истории фоновые проходы попадают в пустой DOM, поэтому тяжёлый обход один. Фиксы:
`countMessageNodes` вместо извлечения в prelude; один снимок DOM на task
(`aiCmAdapterPassGet/Text`); canonical и `tryInit` на том же снимке; бейдж
перерисовывается на границе окна «Загрузка истории…» (20 с); токенизатор на
`charCodeAt`. `qwen-dom-diag` (`b8e21b9`) собирает данные только под `aiCmDebug`
(было 38 мс FF / 242 мс Chrome на каждый emit). P1b (`9c42229`): снимок Qwen живёт
**между** task'ами (ключ `site|convId|DOM-revision|countMessageNodes`, TTL 10 с,
ревизию двигает observer на `hasNewText`); в `ff-run-j1.log` тяжёлых обходов **3 вместо 4**
(9.4 с вместо 13.2), бюджет **3 401 мс**, один проход — cache-hit. Второй пред-исторический
проход инвалидирован новым текстом (оба снимка структурно совпали) — инвалидация осознанно
консервативная; возможное уточнение по `aiCmDomTextSig` — кандидат, не задача. Полнота
истории (`1d6042b`): full-history 200 с `success:false` больше не помечается `done`;
fallback на базовую страницу (`has_more_older=false`) → `baseComplete=1`, файл без
`[LOW CONFIDENCE]`, тело экспорта не изменилось.

**P1 Qwen evidence (2026-12-06):** evidence восстановлена в репозитории
(`acceptance/02.12.26/qwen-perf/`); полные экспорты чата и сырой
Firefox-профиль остаются вне git. Добавлена in-product метрика `applyMs`
(payload → `qwen-history event=emit`, `performance.now()`, только под
`aiCmDebug`) и тест в `tests/qwen-pagination.test.js`. Гейты: tsc 0,
eslint 0, catch 13/13 (51/422), arch 7/239/0, build 53 `.js`,
Jest 330/4952/7.

**P1-1 adapter gateway — код готов 2026-12-02 (`e9ee377`, docs `7c2c241`,
`21b4c6c`):** контракт `Adapter.countMessages()` (база — extract, Qwen —
`countMessageNodes`), gateway `aiCmAdapterCount()` в prelude, `GET_STATS`
(`baseSeen && baseCount` → gateway), `staleTimer`, терминал Qwen и диагностика
DeepSeek переведены на него; Gemini DOM-base и ChatGPT visible не тронуты. Новое
6-е правило architecture-lint `adapter-extract-via-gateway`. Гейты:
**324/4 895/7**, tsc 0, eslint 0, catch 13/13, arch 6/228/0, build 53 `.js`.
Live Chrome: Qwen `56131c00` — 376 сообщений, виджет 22.2 %, `baseCount=376`;
GET_STATS (service worker владельца) — `messageCount=376`, `percentage=22.2`,
новых `qwen.extract` после вызова нет; Gemini `6fbcb956` — 1.1 %. Экспорт
Qwen Chrome + Firefox — 678 167 B, тело 594 645, SHA-256 `3a08eada…` (**PASS**,
побайтово равны эталону). Отдельный фикс `0c8e82f`: Qwen добавлен в
chatless-сброс O-34 — на новом чате `/` попап больше не держит `aiCmState`
прошлого чата (live: `O-34`-сброс, виджет `—`). Push выполнен. Evidence:
`acceptance/02.12.26/p1-adapter-gateway/RESULT.md`.

**P1-3 release tooling — готово 2026-12-03 (`0ae3d6c`, docs `c077bf8`):** добавлены
`tools/bump-version.mjs` (manifest/package/lock, README/BUILD/docs, версионные
литералы тестов, CHANGELOG-скелет, pre-check + обязательный
`repin-catch-whitelist`, stale-check, `--dry-run`), идемпотентный
`tools/repin-catch-whitelist.mjs` (422 записи, без `git diff`, `--check`) и
`tools/package-chrome.mjs` (ZIP из `dist/`, map исключены, LICENSE, фикс.
timestamp). Скрипты: `release:bump`, `catch:repin`, `release:package`.
Гейты: **325/4 904/7**, tsc 0, eslint 0, catch 13/13, arch 6/228/0, build 53
`.js`; prod-ZIP 73 entries / 53 `.js` / 3 434 871 B, набор путей совпадает с
релизным 2.4.4. `release.yml` переключён на tool в P2-4 (`2fea243`). Evidence:
`acceptance/02.12.26/p1-3/REPORT.md`.

**P2-1 Qwen-runtime — закрыт 2026-12-03 (`e522827`):** `core/content-qwen.ts`
(311 строк) вынесен из `content.ts` (3200 → **2918**): SPA-реактивация
(`aiCmQwenSpaReshoot`), терминальный пересъём, hold-stale BUG-26/BUG-28, архив в
idle, Stop-детектор BIG-02 и их состояние. Модуль стоит в manifest непосредственно
перед `content.ts` (общий classic-скоуп, без импортов). Перенесено 282 строки;
построчное сопоставление 3200/3200 строк прежнего файла — без изменений кода.
Добавлены ambient `aiCmAdapterBaseCount`/`aiCmAdapterBaseSeen`; 12 catch-строк
переразмечены вручную (51 файл / 422 записи). Гейты: **327/4 932/7**, tsc 0,
eslint 0, catch 13/13, arch 6/**229**/0, build 53 `.js`, prod-ZIP 73/53/
3 434 885 B. Live не снимался (перезагрузка unpacked-расширения не выполнялась);
площадка — в общей live-матрице перед релизом. Evidence:
`acceptance/02.12.26/p2-1/REPORT.md`.

**P2-4b release assets — закрыто 2026-12-03 (`5b8bc99`):** Firefox ZIP, source ZIP
и `SHA256SUMS.txt` собираются тем же коммитом, что Chrome. `tools/package-firefox.mjs`
(`dist-firefox/`, проверка `background.scripts`, LICENSE, без `*.map`),
`tools/package-source.mjs` (`git ls-files` по белому списку: исходники + build +
docs/index.html + скриншоты; без tests/tools/.github/служебных md),
`tools/release-checksums.mjs` (формат `sha256sum -c`, порядок chrome→firefox→source).
`package-chrome.mjs` получил общий `buildTreeEntries`; ZIP-writer один на три
ассета (фиксированный timestamp). Workflow: шаги `Create Firefox and source ZIPs`
+ `Verify Firefox/source assets`, Upload публикует 4 файла. E2E-прогон:
chrome 73/3 438 835 B, firefox 73/**3 438 921 B**, source 165/**3 696 924 B**;
ручной firefox был 72 entry (без LICENSE), source — 162 (в репо появились
`events.ts`, `storage-keys.ts`, `content-qwen.ts`). `BUILD_INSTRUCTIONS.md`
ссылается на tool. Гейты: **332/4 959/7**, tsc 0, eslint 0, catch 13/13,
arch 7/231/0, lint:unused 0.

**P2-5 test-architecture / noUnused — закрыто 2026-12-03 (`5122fea`):**
`tsconfig.lint.json` — отдельный контур для ESM-модулей (`utils/**`, `adapters/**`,
`options`, `print`, `parser`) с `noUnusedLocals`/`noUnusedParameters`; `core/*`
намеренно вне контура: общий classic-скоуп даёт ложные срабатывания
(функции-глобалы «не читаются» в своём модуле). Первый прогон — 10 ошибок,
все разобраны: удалены мёртвые `isThoughtBlock`/`headIsThinking`/`fileOwnerKey`
(Gemini-парсер), `TAPE_ORDER_VERSION`, `isExtension` (model-config), лишние
type-импорты; параметры, оставленные ради API, переименованы в `_m`/`_rest`/
`_hasNetworkTexts`/`_prev`; `Api` в export-pipeline получил тип
`ExportPipelineApi`. `npm run lint:unused` + blocking-шаг в `lint.yml`. Гейты:
**331/4 951/7**, tsc 0, eslint 0, arch 7/231/0, prod-ZIP 73/53/**3 438 835 B**
(−47 B). В app-репозитории DeepSeek удалён stale `pake-bundle.js`
(`29484a3`, не запушен).

**P2-6 desktop drift — закрыто 2026-12-03 (`64c5433`):** у
`tools/sync-desktop-apps.mjs` появился `--check` — read-only аудит без записи и
сборки: SHA-256 `dist` ↔ `<app>/ai-context-monitor` (исключения — `polyfill.js`,
`pake-bundle.*.js`, `LICENSE`), manifest/polyfill/README-версии, `package.json` ↔
CHANGELOG (последняя запись обязана называть версию расширения), `node --check`
Pake-бандла и запуск общего `scripts/check-version-sync.mjs` (файл в обоих
приложениях байтово одинаков: SHA-256 `13AE83C2…`). Добавлен
`npm run desktop:check` и 7 behavior-тестов на временных деревьях. Живой прогон
на реальных приложениях: **drift ожидаемый** — 8 файлов (`background.js`,
`content.js`, `options.js`, 5 MAIN-перехватчиков) отличаются от релизной сборки
(в `dist` уже P2-1/P2-3), у DeepSeek найден stale `pake-bundle.js` (легаси
1.7 МБ, сборщик пишет только `pake-bundle.deepseek.js`). Гейты:
**331/4 951/7**, tsc 0, eslint 0, catch 13/13, arch 7/231/0.

**P2-3 events — строгий режим 2026-12-03 (`cad6a9d`):** `events-catalog`
ужесточён: файл, импортирующий `AI_CM_EVENTS`, обязан использовать константы —
литерал в call-позиции события даёт нарушение с подсказкой ключа
(`AI_CM_EVENTS.<key>`). Мигрированы последние 38 точек: `content.ts` (8),
`qwen-intercept.ts` (9), `content-diag.ts` (4), `content-archive.ts` (6),
`content-tape-restore.ts` (2), `claude-intercept.ts` (3), `google-search-intercept.ts` (3),
`page-intercept.ts` (1), `perplexity-intercept.ts` (1), `qwen-intercept` debug-logs.
`base-handler.ts` (15) и `export-manager.ts` (7) остаются на литералах: это
глобальные скрипты контент-бандла (импорт сделал бы их модулями и сломал бы
видимость для `content.ts`) — ровно та же граница, что у адаптеров.
Гейты: **330/4 944/7**, tsc 0, eslint 0, catch 13/13 (51/422), arch 7/231/0,
build 53 `.js`, prod-ZIP 73/53/**3 438 882 B**.

**P2-3 storage-keys 2026-12-03 (`759643b`, `5b7b7a6`):** `utils/storage-keys.ts`
(48 строк, 12 ключей) — `AI_ARCHIVE_PREFIX`, `AI_CONV_SOURCE_PREFIX`,
`AI_CM_LIVE_TAIL_PREFIX`, `AI_CM_PROVIDER_USAGE_PREFIX`,
`AI_CM_FIRED_SESSION_PREFIX`, `AI_CM_BYOK_SESSION_KEY`,
`AI_CM_LAST_SW_START_KEY`, `AI_CM_PROACTIVE_KEY/…_NOTIFY`,
`AI_CM_V2_KEY`, `AI_CM_V2_MESSAGES_KEY`, `AI_CM_V2_METRICS_KEY`. Убраны дубли: `content.ts` ↔
`archive-import.ts` (архив/источник), `content-archive.ts` ↔ `background.ts`
(live-tail, provider usage), `export-emit-pipeline.ts` (`aiCmFired:`),
`options.ts` (архив, live-tail, BYOK session). `aistudio-dualrun.ts`,
`metrics-dualrun.ts` и inline-ключи background
(`aiCmLastSwStart`, `aiCmProactive*`) переведены на константы. Граница:
`core/content-byok.ts` — classic-глобальный скрипт (импорт сломал бы видимость
`loadByok*`/`aiCmExactTokensFor`), ключ `ai-cm-byok-cache` остаётся литералом;
это записано в шапке каталога. Значения заморожены
`tests/storage-keys.test.js`. Гейты: **330/4 941/7**, tsc 0, eslint 0,
catch 13/13 (51/422, repin из-за сдвига строк), arch 7/**231**/0, build 53
`.js`, prod-ZIP 73/53/**3 438 854 B** (+174 B от guard-сборки).

**P2-3 events — guard 2026-12-03 (`fb3781d`):** седьмое правило
`events-catalog` в `tools/architecture-lint.mjs`: литерал `ai-cm-*` в
call-позиции события (`addEventListener`/`removeEventListener`/`dispatchEvent`/
`CustomEvent`/`emit`) обязан быть значением `AI_CM_EVENTS`. Каталог
`utils/events.ts` стал полным реестром: **49 имён** (48 проводных + Qwen
provider usage), сгруппированы по площадкам. Каталог для правила читается
AST'ом из `--root` (если там есть `utils/events.ts`), иначе из репозитория.
Новый `tests/architecture-lint-events.test.js` (5 тестов на временных
деревьях): известное имя, опечатка, `emit(...)`, не-событийные `ai-cm-*`
(ключи хранилища/ид), приоритет каталога из `--root`. Гейты: **329/4 939/7**,
tsc 0, eslint 0, catch 13/13 (51/422), arch **7**/230/0, build 53 `.js`,
prod-ZIP 73/53/**3 438 680 B** (+3 072 B — реестр вшит в 5 бандлов).

**P2-3 events — шаг 2 (PDF) 2026-12-03 (`3e9849c`):** в каталог добавлены
`pdfHello`, `pdfReady`, `pdfResult`, `pdfCancel`, `pdfLocalReady`,
`pdfLocalResult`; `core/content-pdf.ts` (6 точек) берёт их из `utils/events.ts`.
Границы: самопроверка `core/background.ts` передаёт `func` в
`executeScript` — функция сериализуется, ссылка на модульную константу в MAIN
не доедет, поэтому там литералы (пин `background-inject` проверяет
`func.toString()`). `core/pdf-bytes.ts` — runtime-registered classic-копия
(`js: ['core/pdf-bytes.js']`), import запрещён build'ом; его 10 точек остаются
литералами. Гейты: **328/4 934/7**, tsc 0, eslint 0, catch 13/13 (51/422),
arch 6/230/0, build 53 `.js`, prod-ZIP 73/53/**3 435 608 B**.

**P2-3 events — шаг 1b 2026-12-03 (`8c31217`):** те же три события доведены до
всех ESM-перехватчиков: `claude-intercept.ts` (3 точки), `page-intercept.ts` (2),
`perplexity-intercept.ts` (2), `google-search-intercept.ts` (1). Имя берётся из
`utils/events.ts`; в MAIN-бандл esbuild вшивает каталог, `dist/core/*.js`
проверены — литералы на месте, top-level import'ов нет. Тестовая обвязка:
новый `tests/helpers/ai-cm-events.js` (значения из настоящего каталога, не
копия), мост в `tests/helpers/main-intercept.js` (`var AI_CM_EVENTS = {...}`),
инъекция в песочницы `gsa-loop-sandbox`/локальные `with (ctx)` (gsa-o27/o31/o32,
claude-export-md-roles, o34). Гейты: **328/4 934/7**, tsc 0, eslint 0, catch
13/13 (51/422), arch 6/230/0, build 53 `.js`, prod-ZIP 73/53/**3 435 227 B**
(+229 B: каталог вшит в 4 отдельных MAIN-бандла).

**Граница P2-3 (зафиксировано):** каталог импортируют только бандл-модули.
`adapters/*.ts` — глобальные скрипты (импорт делает их модулями, `tsc` теряет
`ClaudeAdapter`/`PerplexityAdapter` в `content.ts`); runtime-registered classic
MAIN-копии (`core/aistudio-intercept.ts`, `core/deepseek-*.js`,
`core/gemini-*.js`) собираются type-strip копией и import запрещён build'ом.
В них остаются литералы (3 + 6 точек) — покроются lint-правилом, а не импортом.
Осталось в P2-3: остальные `ai-cm-*` по площадкам и `utils/storage-keys.ts`.
Evidence: `acceptance/02.12.26/p2-3/REPORT.md`.

**P2-3 events — первый срез 2026-12-03 (`b37d912`):** `utils/events.ts` —
каталог `AI_CM_EVENTS` (`conversationChanged`, `fullHistory`,
`qwenProviderUsage`) + тип detail. Литералы мигрированы в `content.ts`,
`qwen-intercept.ts`, `content-archive.ts`; `tests/events-catalog.test.js`
замораживает проводные строки. `content-archive.ts` стал ESM-модулем для `tsc`
(import), но в бандле по-прежнему конкатенируется в общий скоуп. Обновлены
source-маркеры 7 legacy-тестов, в песочницы добавлен `AI_CM_EVENTS`. Гейты:
**328/4 934/7**, tsc 0, eslint 0, catch 13/13 (51/422), arch 6/**230**/0,
build 53 `.js`, prod-ZIP 73/53/3 434 998 B. Осталось: остальные `ai-cm-*` по
площадкам и `utils/storage-keys.ts`. Evidence:
`acceptance/02.12.26/p2-3/REPORT.md`.

**P2-2 parsers — закрыт 2026-12-03 (`ef78647`), без extraction:** цифры
architecture-review «`processPostBody` 1685 / `qfTextFromBody` 484» — артефакт
наивного brace-скана до EOF (фактически **32** и **20** строк; 81 и 49 строк
всей цепочки). Claude-цепочка срослась с состоянием IIFE, Qwen-цепочка живёт в
classic `js[]` — вынос не даёт выигрыша. Добавлены behavior-only golden-фикстуры:
`tests/claude-post-body-pasted.test.js` (13) и `tests/qwen-payload-text.test.js`
(15), входы в `tests/fixtures/claude-pasted/` и `tests/fixtures/qwen-payload/`.
Ни один тест не читает `core/`; whitelist behavior-gate не менялся. Гейты:
**327/4 932/7**, tsc 0, eslint 0, catch 13/13 (repin no changes, 50/422),
arch 6/228/0, build 53 `.js`. Продуктовый код не менялся. Evidence:
`acceptance/02.12.26/p2-2/REPORT.md`.

**P2-4 packaging — закрыто 2026-12-03 (`2fea243`):** шаг `Create ZIP` в
`.github/workflows/release.yml` переведён с `git ls-files | grep | zip` на
`node tools/package-chrome.mjs --dist dist --out "ai-context-monitor-v${VERSION}.zip"`
(−114 строк shell). `Verify ZIP integrity`/`Verify ZIP contents` оставлены и
читают фактический архив. M-6 пины `tests/docs-hygiene.test.js` переписаны на
контракт tool + `dist` + `docs/index.html`; 4 legacy-пина «41 MAIN-world» в
DeepSeek/Gemini-адаптерах убраны (счётчик больше не дублируется в workflow).
ZIP-паритет: prod **73 entries / 53 `.js` / 3 434 871 B** (как 2.4.4), dev
73/53/3 559 127 B (5 map пропущено), `LICENSE` и `docs/index.html` на месте.
Гейты: **327/4 932/7**, tsc 0, eslint 0, catch 13/13, repin no changes (50/422),
arch 6/228/0, build 53 `.js`, YAML parse OK. Firefox ZIP / source ZIP /
`SHA256SUMS.txt` остаются ручными: workflow собирает только Chrome-пакет, а
сумма обязана покрывать все три ассета — автоматизировать их нужно вместе.
Evidence: `acceptance/02.12.26/p2-4/REPORT.md`.

**2.4.4 опубликован 2026-12-02:** release commit `1ec1e8d` (`chore(release): bump to 2.4.4`),
тег `v2.4.4`; CI Lint #607 **success**, Release ZIP #60 **success**. GitHub Release:
3 ассета + `SHA256SUMS.txt`:
`ai-context-monitor-v2.4.4.zip` (3 435 506 B, `4130f654…`),
`ai-context-monitor-firefox-v2.4.4.zip` (3 438 266 B, `8aa1d26f…`),
`source-code-2.4.4.zip` (3 693 751 B, `5e28d1b5…`). Live: Chrome 8/8,
Firefox 3/3; Qwen `baseComplete=1`, экспорт без `[LOW CONFIDENCE]`, тело
побайтово равно 2.4.3. AMO 2.4.4 **одобрена и опубликована** 2026-12-02
(0 errors, 5 warnings). Desktop apps **1.3.4 / 1.2.4** выпущены (tag
`v1.3.4` → `299bbb0`, `v1.2.4` → `c4bac8f`; MSI в GitHub Releases).
Evidence: `acceptance/02.12.26/release-2.4.4/`.

**2.4.3 опубликован 2026-12-02:** PR #8 смержен (`5166862`), тег `v2.4.3`,
GitHub Release + 3 ассета (Chrome ZIP от workflow, Firefox/source — вручную).
Desktop apps обновлены: DeepSeek-Monitor **1.3.3**, Google-AI-Monitor
**1.2.3** (встроенное расширение 2.4.3, MSI в GitHub Releases).
AMO 2.4.3 **одобрена и опубликована** 2026-12-02 (0 errors, 5 warnings).
Гейты: 318/4836/7, tsc 0,
eslint 0, arch 228, build 53 `.js`, web-ext 0 errors/5 warnings.

**Предыдущий релиз — 2.4.2.** PR #6 (`feature/2.2` → `main`)
прошёл CI (`Lint / syntax-check`, 1m) и смержен (`a8889ed`); тег `v2.4.2`
запушен; GitHub Release опубликован, release-workflow выложил
`ai-context-monitor-v2.4.2.zip`; AMO 2.4.2 одобрена и опубликована
2026-12-01 (0 errors, 5 warnings). Desktop apps обновлены 2026-12-01:
DeepSeek-Monitor **1.3.2** (`4d8e6aa`) и Google-AI-Monitor **1.2.2**
(`8b01c6c`), встроенное расширение **2.4.2**, бандлы и MSI пересобраны,
MSI опубликованы в GitHub Releases. Артефакты release-gate:
`acceptance/BIG-2026-11/2.4/release-2.4.2/`
(`ai-context-monitor-v2.4.2.zip`, `ai-context-monitor-firefox-v2.4.2.zip`,
`source-code-2.4.2.zip`, `SHA256SUMS.txt`).

**P2 desktop auto-sync — закрыт 2026-12-02:** `tools/sync-desktop-apps.mjs` копирует
`dist` в оба Pake-репозитория, обновляет `polyfill.js`/README bundled-версию, пересобирает
бандл и запускает `check-version-sync`; `--dry-run` — без записи, `--msi` — опциональная
Pake-сборка. App-версия не меняется (отдельный релизный шаг). Документация:
`docs/DESKTOP-SYNC.md`. Проверено на temp-фикстурах 2.4.2 → 2.4.3 (deepseek/google),
идемпотентность и dry-run; реальные app-репозитории не менялись.

**P2 Claude paste-queue — закрыт 2026-12-02 (`9a028da`):** live показал, что точный
`size_bytes`-матч дормантен: Claude отдаёт размер blob (113 563) против текста
(10 811/14 771), работает inline `extracted_content`. Добавлен узкий fallback для
`attachments[]`: ровно одна вставка в очереди + имя `pasted`/`pasted.txt` +
`file_kind=blob`. Несколько вставок или обычный файл — НЕ угадываем. Путь `files[]`
оставлен на exact/preview-fetch, чтобы не дублировать inline-текст. +5 тестов;
evidence: `acceptance/02.12.26/claude-live/`.

**P1-хвост, полнота истории Qwen — закрыт 2026-12-02 (`1d6042b`):** живой замер показал,
что `/api/v2/chats/<id>` без query отвечает HTTP 200 с `success:false, data.code=Not_Found`
(«диалог удалён»), а не пустым списком. Прежний код ставил `fh=done` до проверки конверта и
терял пагинацию. Теперь конверт проверяется до `fh=done`; ошибка/пустой документ уходят в
fallback на базовую страницу, `complete=true` — только при `has_more_older=false` базы.
Live `ff-run-k1.log`: `full-history-fail err=api Not_Found`, затем `baseComplete=1`, бейдж
22.2 % без «~», файл без префикса; тело экспорта побайтово равно прежнему (678 167 B,
тело 594 645 символов, hash совпал). Evidence: `ff-run-k1.log`,
`ai-context-monitor-qwen-Qwen3.7-Plus-2026-12-02-18-32.md`.

**P2-2 tail — `doAutoExportDownload` — закрыт 2026-12-04 (move-only):**
`core/export-manager.ts`: 402-строчная функция разложена на `aiCmAutoExportShouldDefer`
(78 строк), `aiCmAutoExportPrepareRun` (152), `aiCmWriteAutoExportFile` (98),
`aiCmAutoExportRunDownload` (114); `doAutoExportDownload` — 12-строчный оркестратор.
Хеши тел `tools/content-function-hash.mjs`: 104 функции до, 108 после; изменилась
только обёртка `doAutoExportDownload`, 4 новых хелпера, остальные 103 тела совпали.
Перенесённые блоки сверены построчно: defer 75/75, prepare 111/111 + 16/16,
snapshot 84/84 (+ возврат снимка), start download 96/96; storage-колбэк переведён
на `aiCmWriteAutoExportFile` → `aiCmAutoExportRunDownload` без изменения порядка.
Поведение, имена событий, формат файла, метрики и тексты не менялись. Гейты:
**332/4 959/7**, tsc 0, lint:unused 0, eslint 0/0, catch 13/13 (51/422),
arch 7/231/0, build:prod 53 `.js`. Chrome Qwen smoke: `baseComplete=1`,
376 сообщений, **22.2 %**, экспорт **678 167 B** / тело **594 645** /
SHA-256 **`3a08eada…c951c`**. Evidence: `acceptance/04.12.26/p2-2-tail/`.

**P2-2 tail — `applyHistoryPayload` + `processAndSend` — закрыт 2026-12-04 (move-only):**
`core/qwen-intercept.ts`: `applyHistoryPayload` (280) → `aiCmQwenPrepareHistoryPage`
(38), `aiCmQwenApplyParsedHistory` (148), `aiCmQwenEmitHistorySnapshot` (120),
оркестратор 6 строк. Nested-хеши: 64 функции до, 67 после; изменилась только
обёртка, 3 новых хелпера, остальные 63 тела совпали; guard/apply/emit-блоки
35/35, 137/137, 106/106.
`core/content.ts`: `processAndSend` (379) → `aiCmProcessCollectMetrics` (178) и
`aiCmProcessCommitAndPublish` (194), оркестратор 50 строк. Nested-хеши:
47 → 49; изменилась только обёртка, 2 новых хелпера, 46 тел совпали;
collect 155/155, commit 174/174. Early-return BUG-26 (`return null`) сохранён.
Гейты: **332/4 959/7**, tsc 0, lint:unused 0, eslint 0/0, catch 13/13 (51/422),
arch 7/231/0, build:prod 53 `.js`. Chrome Qwen smoke: `baseComplete=1`, 376,
**22.2 %**, 678 167 B / тело 594 645 / `3a08eada…c951c`.
Evidence: `acceptance/04.12.26/p2-2-tail/`. **P2-2 закрыт полностью**:
`doAutoExportDownload`, `applyHistoryPayload`, `processAndSend`.

## 4. Живая приёмка

- **Desktop 1.3.12/1.2.12 live 2026-12-10:** DeepSeek-Monitor 1.3.11 → 1.3.12,
  Google-AI-Monitor 1.2.11 → 1.2.12; «Доступно обновление» → download →
  minisign verified → «Перезапустить и установить» → UAC → версия в registry
  `DisplayVersion` 1.3.12 / 1.2.12. Встроенное расширение 2.4.7. Первый
  canary-100 для DS отдал google-манифест (race temp-файла); после перезалива
  DS-манифеста check нашёл 1.3.12. Disk-full сообщение отдельным прогоном
  не воспроизводилось (unit `friendly_errors_cover_disk_full` PASS).

- **2.4.5 live 2026-12-04:** Chrome **8/8 PASS** (ChatGPT 0.3 %, Gemini 28.3 %,
  DeepSeek 0.2 %, Claude 0.2 %, Perplexity 0.0 %, GSA 0.2 %, Qwen **22.2 %**,
  AI Studio 0.1 %) + Firefox **3/3 PASS** (Qwen **22.2 %**, Claude 11.0 %,
  Gemini 29.9 %). Qwen Chrome: `baseComplete=1`, 376 сообщений, без «~»;
  Qwen FF: `aiCmExportCurrent` 371 сообщение, `isLowConfidenceBase=false`;
  экспорт Chrome/FF — 678 167 B, тело 594 645, SHA-256 `3a08eada…` (**PASS**).
  Гейты: 332/4 959/7, tsc 0, eslint 0, catch 13/13, arch 7/231/0,
  prod-ZIP 73/53/3 438 836 B, web-ext 0 errors/5 warnings. Evidence:
  `acceptance/04.12.26/release-2.4.5/`.
- **P2-3 2026-12-03** — live не требуется: проводные строки событий не менялись,
  изменился только способ их записи. `events-catalog` замораживает значения;
  гейты 328/4 934/7. Evidence: `acceptance/02.12.26/p2-3/REPORT.md`.
- **P2-1 2026-12-03** — live не снимался: перезагрузка unpacked-расширения на
  новый `dist` в сессии не выполнялась. Компенсация: построчная эквивалентность
  3200/3200, Qwen SPA/terminal/hold юнит-сюиты PASS, prod-ZIP 73/53. Площадка —
  в общей live-матрице перед релизом. Evidence:
  `acceptance/02.12.26/p2-1/REPORT.md`.
- **P2-4 2026-12-03** — live не требуется: продуктовый код и `dist` не менялись,
  изменился только способ сборки ZIP в CI. Prod-ZIP от tool — 73 entries / 53
  `.js` / 3 434 871 B (паритет 2.4.4); гейты 327/4 932/7. Evidence:
  `acceptance/02.12.26/p2-4/REPORT.md`.
- **P2-2 2026-12-03** — live не требуется: продуктовый код и `dist` не менялись.
  Добавлены только behavior-only golden-фикстуры (28 тестов); гейты
  327/4 932/7. Evidence: `acceptance/02.12.26/p2-2/REPORT.md`.
- **2.4.4 live 2026-12-02:** Chrome **8/8 PASS** (ChatGPT, Gemini, DeepSeek, Claude,
  Perplexity, GSA, Qwen, AI Studio) + Firefox **3/3 PASS** (Qwen 22.2 %, Claude 11 %,
  Gemini 29.3 %). Qwen FF/Chrome: `baseComplete=1`, экспорт без `[LOW CONFIDENCE]`,
  тело побайтово равно 2.4.3 (594 645 символов, SHA-256 `3a08eada…`).
  Evidence: `acceptance/02.12.26/release-2.4.4/` (`LIVE-MATRIX.md`, `ff-*.log`).
- P1 Qwen/Firefox live 2026-12-02 (Firefox, `dist-firefox`, чат `56131c00`, 376 сообщений):
  PASS — бейдж оживает на 3–4-й секунде после истории, «Загрузка полной истории…» сменяется
  числом на 20-й секунде, steady-state без обходов DOM. Логи
  `ff-run-{c1,c2,d1,e1,f1,g1,h1}.log`. Evidence: `acceptance/02.12.26/qwen-perf/`.
- P1b Qwen/Firefox live 2026-12-02 (HEAD `9c42229`): PASS — cache-hit подтверждён
  (проход без строки `[perf]`), тяжёлых обходов 3 вместо 4, бюджет 3 401 мс. Лог
  `ff-run-j1.log`.
- Полнота истории Qwen live 2026-12-02 (HEAD `1d6042b`): PASS — `full-history-fail`
  `api Not_Found` → fallback → `baseComplete=1`, бейдж 22.2 % без «~», файл без
  `[LOW CONFIDENCE]`; тело экспорта побайтово равно прежнему. Лог `ff-run-k1.log`,
  файл `ai-context-monitor-qwen-Qwen3.7-Plus-2026-12-02-18-32.md`.
- P1 Qwen/Chrome live 2026-12-02 (Chrome 158, bsk Agent Window, unpacked `dist`, HEAD
  `0825268`, тот же чат): PASS — снимок 1 337 мс (было 3 809), один тяжёлый обход DOM,
  токенизация 27 мс, бейдж `~22.2%` перерисован на 20-й секунде без нового прохода.
  Лог `chrome-run-a1.json`, скриншот `chrome-qwen-p1-2026-12-02.png`.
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
- TS Stage 12 live 2026-11-30: options/popup Firefox **PASS**.
- TS Stage 13 live 2026-11-30: parser/pdf Firefox **PASS**.
- TS Stage 14 live 2026-12-01: pdf-bytes/pdf-parser Firefox **PASS**.
- TS Stage 15 live 2026-12-01: `aistudio-intercept` Chrome **PASS** —
  история/модель/SPA/F5, `parseUsageTokens` на реальном теле = 65,
  ручной `handleResponse` → `count/serverTokens=65`. Firefox отдельным
  логом не снимался.
- TS Stage 16 live 2026-12-01: Chrome **PASS** (Gemini payload/Qwen
  pagination API, реальные чаты); Firefox **PASS** — Gemini 166 turns
  за ~13 с (первая страница 2.2 с), Qwen 346 messages, бейдж 21.1 %.
- TS Stage 17 live 2026-12-01: Chrome + Firefox **PASS** — Gemini
  120 turns, `baseComplete=true`, `gemini-order inversions=0`,
  бейдж 29.9 %/38 248.
- TS Stage 18a live 2026-12-01: Chrome + Firefox **PASS** — Perplexity
  8 сообщений, fetch/REST/vf5, бейдж 4.2 %/5 341, model turbo.
- TS Stage 18b live 2026-12-01: Chrome **PASS** — ChatGPT 42 сообщения
  (F5), SPA-переход 28 сообщений/100 %, без JS-ошибок; Firefox базовый
  **PASS** — 4 сообщения, бейдж 0.1 %/145.
- TS Stage 19 live 2026-12-01: Chrome **PASS** — Qwen-чат `56131c00`,
  холодная загрузка 348 сообщений/362 узла/174 хода/49 reasonings,
  F5 350/364, `baseComplete=1`, снимок 348/174, бейдж 21.1 %/211 476,
  модель Qwen3.7-Plus, ошибок JS нет. Firefox **PASS** (лог владельца):
  350/364, бейдж 21.2 %/212 010, `baseComplete=1`, SSE
  `serverTokens=30342` / `output=266` / `total=30608`, live-tail restore.
  Chrome-попытка SSE — N/A (провайдер вернул «issue connecting»).
  Пагинация — N/A: history пришёл одним payload.
- TS Stage 20 live 2026-12-01: Chrome **PASS** — Gemini `6fbcb956`
  (`stage20-attach.txt` → `gemini-files-fetch-done chars=108`,
  `gfStats.texts=1`, повтор после F5); Qwen `56131c00` —
  `window.AiCmQwenFiles` 25 ключей, `qfStats()` работает, 352/366,
  бейдж 21.2 %/212 010, `baseComplete=1`, ошибок JS нет.
  Живая загрузка файла в Qwen не выполнялась (hidden file-input);
  путь покрыт 79 unit-тестами.
- TS Stage 21 (2026-12-01, `ae15f72`): type-strip **байт-в-байт** равен
  прежнему `core/aistudio-files.js` (24 080 байт); artifact smoke в vm
  (meta → media → `[FILE: a.md]`) PASS. Live не снимался — runtime-код
  не изменился; площадка в общей live-матрице перед релизом.
  Evidence: `acceptance/BIG-2026-11/2.5/live/ts-stage21-2026-12-01/`.
- TS Stage 22a (2026-12-02, `3056964`): type-strip совпал с прежним
  `core/claude-intercept.js` строка-в-строку (type-only коммит); load smoke
  в vm (guard, fetch hook, 5 listeners) PASS. Отдельный фикс `ca20a8a`:
  `ptext` → `aptext` (поведение ветки paste-queue) + 4 регресс-теста.
  Live: см. Claude live 2026-12-02 ниже.
  Evidence: `acceptance/BIG-2026-11/2.5/live/ts-stage22a-2026-12-02/`.
- TS Stage 22b (2026-12-02, `534ca03`): углублённые payload-типы Claude
  (SSE, snapshot detail, paste-entry, block/file); type-strip байт-в-байт
  равен pre-22b. Гейты 318/4836/7; live: см. Claude live 2026-12-02 ниже.
  Evidence: `acceptance/BIG-2026-11/2.5/live/ts-stage22b-2026-12-02/`.
- TS Stage 23a (2026-12-02, `e4a36d6`): `core/qwen-intercept.ts` — границы;
  type-strip байт-в-байт равен прежнему `.js` (116 155 байт); 20 catch-строк
  re-pin. Гейты 318/4836/7, arch 226. Live не снимался (runtime равен).
  Evidence: `acceptance/BIG-2026-11/2.5/live/ts-stage23-2026-12-02/`.
- TS Stage 23b (2026-12-02, `33a6d96`): типы состояния/payload Qwen
  (`QwenTurn`, `QwenHistoryMeta`, `QwenEmitDetail` и др.); type-strip те же
  116 155 байт; dist 57 438 байт (различие — имена minified-локалов).
  Гейты 318/4836/7, arch 227. Live не снимался; Qwen — в общей матрице
  перед релизом.
- TS Stage 24 (2026-12-02, `112b8da`): `core/google-search-intercept.ts` —
  границы + типы (`GsaTurn`/`GsaMessage`/`GsaDetail`/`GsaCacheEntry`),
  61 аннотация, 16 catch-строк re-pin; type-strip 126 722 байта, код равен
  прежнему `.js` кроме одного `@ts-expect-error`-комментария. Гейты
  318/4836/7, arch 228; dist 46 584 байта (только minified-имена).
  Live — в общей матрице. Evidence:
  `acceptance/BIG-2026-11/2.5/live/ts-stage24-2026-12-02/`.
- Claude live 2026-12-02 (Chrome, unpacked `dist`, коммит `534ca03` +
  `ca20a8a`): inline-ветка **PASS** — вставка 120 строк (10 811 символов)
  → экспорт `[File pasted]:` 120/120, без обрезки; `msgs=13`,
  `textLen=121952`, бейдж 6.8 %. Paste-queue ветка **не упражнялась**:
  Claude отдаёт `size_bytes=113563` (blob) против текста 10 811/14 771 →
  `paste-match miss`, `hist-attach source=inline`. Фикс корректен, но для
  текущего формата Claude дормантный; покрытие — unit-тест.
  Evidence: `acceptance/02.12.26/claude-live/`.
- Release 2.4.3 2026-12-02: PR #8 CI **PASS**, merge `5166862`, tag `v2.4.3`;
  GitHub Release + 3 assets; Release ZIP workflow success. Desktop apps:
  DeepSeek-Monitor 1.3.3 (`289bda2`), Google-AI-Monitor 1.2.3 (`719c4cc`),
  MSI в GitHub Releases. AMO 2.4.3 **одобрена и опубликована** 2026-12-02
  (0 errors, 5 warnings). Evidence:
  `acceptance/BIG-2026-11/2.4/release-2.4.3/`.
- Release 2.4.2 2026-12-01: PR #6 CI **PASS** (Lint 1m), merge
  `a8889ed`, tag `v2.4.2`, GitHub Release + asset
  `ai-context-monitor-v2.4.2.zip`; AMO 2.4.2 **одобрена и опубликована**
  (0 errors, 5 warnings).
- Evidence Stages 15–24:
  `acceptance/BIG-2026-11/2.4/live/ts-stage15-2026-12-01/`,
  `ts-stage16-2026-12-01/`, `ts-stage17-2026-12-01/`,
  `ts-stage18a-2026-12-01/`, `ts-stage18b-2026-12-01/`,
  `ts-stage19-2026-12-01/`, `ts-stage20-2026-12-01/`,
  `acceptance/BIG-2026-11/2.5/live/ts-stage21-2026-12-01/`,
  `ts-stage22a-2026-12-02/`, `ts-stage22b-2026-12-02/`,
  `ts-stage23-2026-12-02/`, `ts-stage24-2026-12-02/`,
  `acceptance/02.12.26/claude-live/`.
- BUG-27 live: нормализованные MD↔TXT и JSON↔JSON — 268/268, diff 0.
- BUG-28 Firefox live 2026-11-29 15:55: PASS — A 118.6 %, B 25 %,
  cache-replay ×3, бейдж за 0.7–1.1 с, один max-hold 10.4 с.
- P2 Qwen metric live 2026-11-29/30 (Chrome + Firefox):
  переписка 190 608 (19.1 %), в модель 20 525 (2.1 %), архив
  1 186 585 (118.7 %), сжатие ×9.3 → 11 %, кольцо оранжевое.
- BYOK exact-off AI Studio / exact-on Gemini: PASS.
- Диагностика AI Studio: PASS.

## 5. Инфраструктура

- Browser: `bsk` по умолчанию; CDP — `C:\Users\oleg\browser-mediators`
  (`start-chrome.ps1`, `cdp-eval.mjs`, `cdp-shot.mjs`); глобальная
  инструкция `browser-mediators/GLOBAL.md` подключена.
- Firefox live: запускать БЕЗ `-marionette`; рабочий профиль —
  `hJ2udkW2.Профиль 1`.
- Документация: `docs/README.md`, `PROJECT_HANDOFF.md`.
- Acceptance 2.4: `acceptance/BIG-2026-11/2.4/`.
- Desktop apps 2.4.5 released 2026-12-04: DeepSeek-Monitor **1.3.5**
  (`454f17f`, tag `v1.3.5`), Google-AI-Monitor **1.2.5** (`1918642`,
  tag `v1.2.5`), встроенное расширение **2.4.5**. MSI ProductVersion
  1.3.5 / 1.2.5; SHA256 MSI: `84efd6d5…` / `45dffdbd…`; GitHub Releases
  опубликованы (asset `DeepSeek-Monitor.msi` / `Google-AI-Monitor.msi`).
- Desktop apps 2.4.4 released 2026-12-02: DeepSeek-Monitor **1.3.4**
  (`299bbb0`, tag `v1.3.4`), Google-AI-Monitor **1.2.4** (`c4bac8f`,
  tag `v1.2.4`), встроенное расширение **2.4.4**. MSI ProductVersion
  1.3.4 / 1.2.4; установка/запуск/футер v2.4.4 проверены.
  SHA256 MSI: `68fed9ad…` / `fd1b38ca…`; GitHub Releases опубликованы.
  CI Lint: DeepSeek #43 **success** (`299bbb0`), Google #13 **success** (`c4bac8f`).
- Desktop apps (2026-12-02): DeepSeek-Monitor **1.3.3** (`289bda2`,
  tag `v1.3.3`), Google-AI-Monitor **1.2.3** (`719c4cc`, tag `v1.2.3`);
  встроенное расширение **2.4.3**. MSI: ProductVersion 1.3.3 / 1.2.3,
  опубликованы в GitHub Releases; Lint на обоих репозиториях — success.
  SHA256 MSI: `86ee6c9a…` / `124299fa…`.
- Desktop sync tool (2026-12-02): `node tools/sync-desktop-apps.mjs [--dry-run|--msi]`,
  документация `docs/DESKTOP-SYNC.md`; app-пути по умолчанию —
  `~/Desktop/~AI~/ai-desktop-app` и `~/Desktop/~AI~/google-ai-desktop-app`.

## 6. Известные ограничения

- **MAIN `with(D)`:** 16 файлов Gemini/DeepSeek-цепочек остаются classic.
  Внутри `with` типы не работают; это осознанное решение, не долг.
- **AI Studio Chrome (решение 2026-12-02):** автоматическое событие `kind=count` в live
  Chrome не наблюдается, но ручная подача реального GenerateContent-тела его эмитит
  (`serverTokens=65`, Stage 15) — парсер/хук рабочие. Бейдж берёт нативное число из
  шапки (`aiCmAistudioNativePromptTokens`), это авторитетный numerator; `kind=count` —
  необязательный cross-check. В Firefox событие приходит (`serverTokens=47018`).
  Продуктового дефекта нет; паритет принят как ограничение, код не менялся.
- **`aiCmPerf`-диагностика (решение 2026-12-04, подтверждено):** остаётся в коде
  под гейтом `sessionStorage.aiCmPerf`, по умолчанию выключена. Цена измерена:
  minified Qwen-адаптер 12 836 B с диагностикой против 11 170 B без неё
  (**+1 666 B**, ~0,41 % `dist/content.js`); на выключенном гейте — один
  `sessionStorage.getItem` на `extractMessages`. Считается диагностическим
  бюджетом, не продуктовой функцией; удалять только при появлении отдельного
  debug-билда/профилировщика. Решение:
  `docs/decisions/runtime-diagnostics.md`.
- **tsconfig-измерители (решение 2026-12-04):** `tsconfig.chrome.json` и
  `tsconfig.strict.json` удалены вместе с двумя pin-тестами: оба прогона
  исторические (сейчас дают десятки ошибок), в CI/package не входят. Актуальные
  контуры — `tsconfig.json`, `tsconfig.lint.json`, `npm run lint:unused`.
- **events-catalog boundaries (решение 2026-12-04):** литералы `ai-cm-*` в
  classic- и runtime-registered-файлах остаются по архитектурной причине;
  инвентаризация — `docs/decisions/events-catalog-boundaries.md`. Миграция
  только при смене архитектуры (ESM/инъекция констант в classic-копии).
- Qwen history endpoint на чате 4 МБ отвечает ~60 с; на 346 сообщениях
  в live — ~36 с. Это провайдерская задержка, не виджет.
- Qwen history не содержит usage (`hasUsage=0`): `serverTokens=0` до
  SSE нового ответа; бейдж на холодной истории эвристический.
- Qwen сжимает контекст; политика сжатия не публикуется. «В модель ушло»
  известно только после SSE-ответа в ЭТОМ браузере; число хранится
  per-conv 24 ч.
- BUG-27: основной бейдж считает переписку без веб-панелей; архив с
  панелями — отдельная строка тултипа; файл — только переписка.
- PDF Firefox: temporary add-on; профиль-копия `C:\Temp\firefox-aicm`.
- Stage 18b: Firefox SPA-переход не попал в присланный лог; SPA проверен
  в Chrome, runtime-текст байтово равен HEAD.
- Stage 19: Firefox live PASS (лог владельца). Один `Uncaught TypeError`
  на старте — код сайта Qwen (`configFYEx`), не перехватчик.
- P1 Qwen закрыт 2026-12-02: Firefox 12.9 → 3.5 с, Chrome 3.8 → 1.3 с, один обход DOM
  на снимок, steady-state без обходов (см. §3). Кэш между task'ами (`9c42229`) убрал
  повторные снимки в окне ожидания истории: 3 тяжёлых обхода вместо 4 (9.4 с вместо 13.2),
  бюджет 3 401 мс. Остаток: второй пред-исторический обход инвалидируется новым текстом
  (консервативно), плюс один честный обход ~0.8–3 с на 376 сообщениях после истории.
- Stage 19: 2026-12-01 Chrome-попытка SSE не дошла до провайдера
  («issue connecting to Qwen3.7-Plus»), SSE закрыт Firefox-логом.
- Stage 20: живая загрузка файла проверена на Gemini (txt), Qwen —
  только загрузка модуля/API: file-input скрыт, attach-кнопки в VOM нет.
  PDF/DOCX и Qwen-файлы покрыты unit/pdf-тестами (79 + 36).
- Dependabot: все 5 обновлений в дереве — eslint 10.15.0, globals
  17.14.0, jsdom 30.5.2, TS 7.0.2, pdfjs 6.5.438.
- Демо-видео (31 МБ) вынесено 2026-12-01 в ассет релиза `v2.0.13`
  (`ai-context-monitor-demo-v2.0.13.mp4`), README/README.en ссылаются на
  ассет; из HEAD файл удалён. Blob остаётся в истории (`a20fb59`), поэтому
  `git clone` по-прежнему тянет 31 МБ: полное облегчение требует rewrite
  истории (1061 коммит, все теги v2.0.15+), осознанно не делалось.
