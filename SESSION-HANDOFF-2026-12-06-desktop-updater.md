# SESSION HANDOFF — 2026-12-06 — desktop free-mode updater

**Решение сессии:** context transfer (не compaction). Этот файл — полный
контекст для следующего ассистента. Читать вместе с `STATE.md`; при
расхождении верить git и файлам.

---

## 1. TL;DR

Free-mode auto-update для обоих desktop-приложений **реализован, выпущен и
проверен на машине владельца**.

- DeepSeek-Monitor **1.3.6**, Google-AI-Monitor **1.2.6**.
- Оба GitHub Release опубликованы, MSI подписаны production minisign-ключом.
- `latest.json` содержит `rollout: 5`, SHA-256 и minisign `.sig`.
- Владелец вручную установил 1.3.6 / 1.2.6 поверх Pake-версий 1.3.5 / 1.2.5:
  вход, история, настройки, бейджи и `Ctrl+Alt+U` работают.
- Canary-переменная `UPDATER_ROLLOUT=5` уже стоит в обоих репозиториях.
- Осталось: production-тест реального обновления 1.3.6 → 1.3.7
  (minisign + passive MSI), canary 5 → 25 → 100, ручная матрица
  UAC-cancel/Win10/диск/обрыв/AV.

**Не делать без отдельного указания:** push, новые релизы, смену версий,
перевыпуск 2.4.5.

---

## 2. Репозитории, ветки, HEAD

| Репозиторий | Рабочая ветка | HEAD | Тег релиза |
|---|---|---|---|
| `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean` | `main` | см. `git log -1` (docs updater) | 2.4.5 = `v2.4.5` → `ef4f70d` |
| `C:\Users\oleg\Desktop\~AI~\ai-desktop-app` | `main` | `15a322d` | `v1.3.6` → `91ecc48` |
| `C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app` | `master` | `2d28bf4` | `v1.2.6` → `1231994` |

Важно:

- у DeepSeek default branch — **`main`**;
- у Google default branch — **`master`** (не main);
- feature-ветки `feature/free-mode-updater` остались в обоих app-репозиториях,
  но релизы уже в `main`/`master`; feature-ветки можно не использовать;
- рабочие деревья всех трёх репозиториев чистые (на момент handoff).

Проверка:

```powershell
cd C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean
git status --short; git log --oneline -5

cd C:\Users\oleg\Desktop\~AI~\ai-desktop-app
git status --short; git log --oneline -5

cd C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app
git status --short; git log --oneline -5
```

---

## 3. Опубликованные релизы

### DeepSeek-Monitor 1.3.6

- Release: `https://github.com/shtakan/deepseek-monitor-desktop/releases/tag/v1.3.6`
- MSI: `DeepSeek-Monitor_1.3.6_x64_en-US.msi`, 2 830 336 B
- MSI SHA-256:
  `54d6689be26ff4447b4e52e82f94fbc36544928a16961c7cec5fd8bf20922e71`
- Assets: MSI, `.msi.sig`, `latest.json`, `SHA256SUMS.txt`
- `latest.json`: version 1.3.6, channel stable, `rollout: 5`,
  signature/SHA совпали с ассетами
- `releases/latest/download/latest.json` отдаёт 1.3.6

### Google-AI-Monitor 1.2.6

- Release: `https://github.com/shtakan/google-ai-monitor/releases/tag/v1.2.6`
- MSI: `Google-AI-Monitor_1.2.6_x64_en-US.msi`, 2 822 144 B
- MSI SHA-256:
  `19c7f29cb997e6c90ba9811342a78829aef57bc313feef9abb3c5b5c298b45a2`
- Assets: MSI, `.msi.sig`, `latest.json`, `SHA256SUMS.txt`
- `latest.json`: version 1.2.6, channel stable, `rollout: 5`,
  signature/SHA совпали с ассетами
- `releases/latest/download/latest.json` отдаёт 1.2.6

Оба `Release` workflow завершились успешно. Первые прогоны падали из-за
`node --test glob` и UTF-8 BOM; исправления в коммитах `e56e475` / `c3f1587`
и `91ecc48` / `1231994`; теги переставлены на эти коммиты.

---

## 4. Что установлено у владельца

- DeepSeek-Monitor **1.3.6**, установлен вручную поверх Pake 1.3.5.
  Проверено: вход DeepSeek, история, бейдж 8.1 %, настройки,
  `Ctrl+Alt+U` → «У вас последняя версия», канал stable.
- Google-AI-Monitor **1.2.6**, установлен вручную поверх Pake 1.2.5.
  Проверено: Google AI Mode, вход, бейдж 14.8 %, настройки,
  `Ctrl+Alt+U` → «У вас последняя версия», канал stable.
- UAC/«Неизвестный издатель» на машине владельца **не появился** —
  вероятно, PowerShell был elevated или так настроена политика UAC.
  Это **не** отменяет проверку UAC-cancel на чистой non-elevated машине.

Профили WebView2:

- `%APPDATA%\DeepSeek-Monitor`
- `%APPDATA%\Google-AI-Monitor`

Это те же пути, что использовал Pake; поэтому вход/настройки пережили
миграцию.

---

## 5. Архитектура

Оба приложения переведены с Pake CLI 3.21.0 на собственный минимальный
**Tauri 2.12.7** shell. Pake — референс поведения, не зависимость сборки.

Ключевые файлы (в каждом app-репозитории):

- `src-tauri/src/lib.rs`:
  - главное окно label `pake`;
  - профиль WebView2 `%APPDATA%\<ProductName>`;
  - initialization script с генерируемым бандлом расширения на
    `document_start`;
  - popups через `on_new_window` с сохранением `window.opener`;
  - reserved route `https://updates.ai-context-monitor.invalid/open`
    для ручной проверки обновлений;
  - single instance, window state (label `pake` читает состояние Pake).
- `src-tauri/src/download.rs`:
  - WebView2 download handler;
  - файлы в `Downloads`, без overwrite, штатный download UI.
- `src-tauri/src/updater.rs`:
  - `tauri-plugin-updater`;
  - minisign + SHA-256;
  - `rollout`, `disabled` kill-switch, no-downgrade,
    `requireSignedVersion=true`;
  - snooze 24 ч;
  - privacy log только версии/ошибки;
  - updater-окно создаётся на main thread, использует тот же
    WebView2 data dir/UA/browser args, что главное окно.
- `src-tauri/capabilities/updater.json`:
  - capability только для label `updater`;
  - удалённая страница не имеет IPC-доступа: проверено
    `Command updater_state not allowed by ACL`.
- `updater-ui/`:
  - локальное окно обновления;
  - release notes, «Скачать и установить»/«Позже», прогресс, ошибки,
    «Перезапустить и установить», manual fallback, SHA-256.
- `build-pake-bundle.js`:
  - генерирует `pake-bundle.deepseek.js` / `pake-bundle.google.js`;
  - добавлены кнопка «⟳ Обновления приложения» и `Ctrl+Alt+U`.
- `src-tauri/tauri.conf.json`:
  - MSI, per-machine, `ALLUSERS=1`, passive;
  - stable upgradeCode:
    - DeepSeek `{BE916D6F-40E7-5500-A0DD-3BA602C6984C}`
    - Google `{1C20C118-69EF-5D6B-B87E-72ECDC2A4AAA}`
  - `requireSignedVersion=true`, `allowDowngrades=false`;
  - stable updater endpoint GitHub Releases.
- `src-tauri/tauri-qa.example.json`:
  - шаблон QA-overlay; реальные `tauri.*.conf.json` gitignored.

`tauri-plugin-process` не используется: restart делает Rust `app.restart()`.

---

## 6. Ключи и GitHub Secrets

### Production minisign keys

Приватные ключи (в репозиторий не попадают):

- `C:\Users\oleg\.tauri\deepseek-monitor.key`
- `C:\Users\oleg\.tauri\google-ai-monitor.key`

Публичные ключи:

- `C:\Users\oleg\.tauri\deepseek-monitor.key.pub`
- `C:\Users\oleg\.tauri\google-ai-monitor.key.pub`

Публичные ключи уже вставлены в `src-tauri/tauri.conf.json` каждого
приложения. Ключи разные, не взаимозаменяемые.

Владелец сделал зашифрованные архивы ключей и вынес их в другое место;
пароли хранятся отдельно. **Никогда не коммитить `.key` и не печатать
пароль/ключ в чат.**

### GitHub Actions secrets

В обоих репозиториях добавлены:

- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`

Имена одинаковые, значения — от соответствующего приложения.

### Repository variable

В обоих репозиториях:

- `UPDATER_ROLLOUT = 5`

Это даёт canary 5 % в `latest.json` при следующем релизе.
Управление: GitHub → Settings → Secrets and variables → Actions → Variables.

### Если ключ потерян

Потеря приватного ключа/пароля = невозможность подписывать обновления.
Тогда нужен новый ключ, новый pubkey в конфиге и новый релиз; старые
установки с прежним pubkey новые обновления не примут. Поэтому backup
критичен.

---

## 7. Контракт обновлений

- SemVer; приложение версионируется отдельно от расширения.
- Каналы:
  - `stable` — `releases/latest/download/latest.json`;
  - `beta` — `releases/download/updater-beta/latest.json`.
- `latest.json` — Tauri static format:
  - `version`, `notes`, `pub_date`, `channel`, `rollout`, `disabled`;
  - `platforms.windows-x86_64`: `signature`, `url`, `sha256`, `size`.
- Проверка на старте через 20 с, неблокирующе.
- Установка только по кнопке; passive MSI; UAC; auto-restart.
- `requireSignedVersion=true` — подпись привязана к версии.
- No-downgrade: Tauri updater + MSI MajorUpgrade.
- Rollout cohort: `%APPDATA%\<Product>\updater\install-id`,
  первые 8 hex mod 100; `rollout=5` → cohort 0–4.
- «Позже»/закрытие окна — snooze 24 ч.
- Kill-switch: `rollout=0` или `disabled=true`.
- Откат: новый patch-релиз; старую версию как «обновление» не перезаливать.
- Retention: последние 10 stable + все beta; вручную.

Полный контракт: `docs/UPDATER.md` в каждом app-репозитории.

---

## 8. CI / release

В каждом app-репозитории:

- `.github/workflows/build.yml`:
  - Windows;
  - bundle, syntax, version sync, updater config, tool tests, ESLint,
    rustfmt, `cargo check --locked`.
  - DeepSeek: ветки `main`, `feature/**`.
  - Google: ветки `master`, `main`, `feature/**`.
- `.github/workflows/release.yml`:
  - триггер tags `v*` и `workflow_dispatch`;
  - проверка tag ↔ version;
  - `check:updater:release`;
  - `npx tauri build --bundles msi`;
  - MSI + `.sig` + `latest.json` + `SHA256SUMS.txt`;
  - GitHub Release;
  - beta: rolling release `updater-beta`.

Важные CI-исправления:

- `node --test tools/tests/*.test.mjs` на Windows npm не раскрывает glob →
  используется `node --test tools/tests/update-manifest.test.mjs`;
- UTF-8 BOM в `package.json`/YAML ломал `JSON.parse`/version-sync →
  BOM удалён;
- Google default branch `master` добавлен в build workflow.

Не менять `UpgradeCode`: иначе Windows будет считать приложение другим.

---

## 9. Что уже проверено (evidence)

DeepSeek pilot (QA-ключ, локальный endpoint):

- check 1.3.5 → 1.3.6: `available`;
- download: `ready`, minisign verified, SHA-256;
- битая подпись → отказ;
- неверный SHA-256 → отказ;
- downgrade → `uptodate`;
- `disabled:true`/`rollout:0` → `disabled`;
- rollout cohort 8: `rollout=1` → `paused`, `rollout=100` → `available`;
- offline → `error`, manual fallback;
- ACL remote page → `Command updater_state not allowed by ACL`;
- hotkeys, downloads, popups, single instance — PASS.

Google:

- shell compile/tests;
- settings nonce, badge/intercept, downloads, ACL;
- QA 1.2.5 → 1.2.6: `available` → `ready`, minisign verified;
- `requireSignedVersion=true` проверен live.

Production release verification:

- assets MSI/`.sig`/`latest.json`/`SHA256SUMS.txt` присутствуют;
- SHA-256 манифеста = SHA-256 MSI;
- signature в `latest.json` = содержимое `.sig`;
- `releases/latest/download/latest.json` отдаёт 1.3.6 / 1.2.6;
- rollout 5;
- владелец установил оба MSI, профиль/логин/настройки сохранились;
- update-окно показывает «последняя версия».

Evidence:

- `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean\acceptance\04.12.26\desktop-updater\REPORT.md`
- `docs/UPDATER-QA.md` в каждом app-репозитории;
- `docs/decisions/free-mode-updater.md` в каждом app-репозитории;
- общий ADR: `ai-context-monitor-clean/docs/decisions/desktop-free-mode-updater.md`.

---

## 10. Что осталось (в порядке)

### 10.1 Production E2E обновления 1.3.6 → 1.3.7

Это единственный ещё не проверенный production-путь целиком:
`latest.json` → minisign → passive MSI → UAC → restart.

Рекомендуемый план:

1. Сделать минимальный patch-релиз **1.3.7 / 1.2.7** (любое небольшое
   изменение; например, уже исправленный release-notes generator).
2. Для гарантированного теста на машине владельца временно поставить
   `UPDATER_ROLLOUT=100` в обоих репозиториях (или выпустить через
   `workflow_dispatch` с `rollout=100`). Иначе владелец может не попасть
   в 5 % cohort.
3. На установленной 1.3.6/1.2.6: `Ctrl+Alt+U` → должно появиться
   «Доступно обновление 1.3.7/1.2.7».
4. «Скачать и установить» → progress → «Перезапустить и установить» →
   UAC → passive MSI → приложение 1.3.7/1.2.7.
5. Проверить вход/историю/настройки/бейдж после обновления.
6. Вернуть `UPDATER_ROLLOUT=5` для следующего canary.

Не выпускать 1.3.7 только ради теста, если владелец не хочет лишний релиз;
можно отложить до первого реального изменения.

### 10.2 Canary

- Сейчас 5 %.
- Следующий релиз: 5 % → 25 % → 100 %.
- Менять `UPDATER_ROLLOUT` в repository variables.
- Для уже выпущенного тега можно `workflow_dispatch` с `rollout=25/100`;
  workflow пересоберёт и перезальёт `latest.json`.
- Kill-switch: `rollout=0` или `disabled=true` через dispatch.

### 10.3 Ручная QA-матрица

- UAC-cancel на **чистой non-elevated** Windows 10 x64;
- диск полон;
- обрыв загрузки;
- AV/SmartScreen;
- второй экземпляр;
- profile preservation после реального обновления.

Текущая машина: Windows 10 Pro 19045 x64, UAC не появился (вероятно, elevated).

### 10.4 GitHub Release notes

В body релизов `v1.3.6` / `v1.2.6` нет абзаца про разовую миграцию
(README/CHANGELOG уже обновлены). При желании добавить в Release → Edit:

> Это первый релиз с auto-update. Если установлена Pake-версия 1.3.5,
> установите MSI 1.3.6 вручную один раз. Профиль, вход и настройки
> сохраняются. Дальше обновления предлагаются внутри приложения.

Для Google — 1.2.5 → 1.2.6.

---

## 11. Границы и подводные камни

1. **Push/release** — только по явному указанию владельца.
2. **Версии** — только через release-flow: package.json,
   package-lock, tauri.conf, Cargo.toml, Cargo.lock, README, CHANGELOG,
   version-sync, tag.
3. **2.4.5 не перевыпускать** без отдельной задачи.
4. Не коммитить `.key`, `.sig`, `latest.json`, `SHA256SUMS.txt`,
   `RELEASE_NOTES.md`.
5. Не менять UpgradeCode.
6. Не использовать self-signed сертификат как замену Authenticode.
7. Не печатать/передавать приватный ключ и пароль.
8. PowerShell 5 `Set-Content -Encoding utf8` добавляет BOM — использовать
   Python/Node или `-Encoding utf8NoBOM` (PS7). BOM уже один раз ломал CI.
9. Google default branch — `master`.
10. Tauri updater-окно должно создаваться на main thread и с теми же
    WebView2 data dir/UA/browser args, иначе `0x8007139F`.
11. Удалённая страница не должна получать updater IPC; capability только
    на label `updater`.
12. UAC на машине владельца не появился — не считать это доказательством
    отсутствия UAC у пользователей.
13. `rollout=5` означает cohort 0–4; для гарантированного теста ставить 100.
14. Tag и main могут расходиться: релизный tag указывает на release-коммит,
    main/master могут быть впереди на docs/CI-фиксы. Это нормально.

---

## 12. Первые команды следующей сессии

```powershell
cd C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean
git status --short
git log --oneline -5
Get-Content .\SESSION-HANDOFF-2026-12-06-desktop-updater.md

cd C:\Users\oleg\Desktop\~AI~\ai-desktop-app
git status --short
git log --oneline -5
npm run check:version
npm run check:updater:release
npm test
npx eslint . --ext .js
cargo check --locked --manifest-path src-tauri\Cargo.toml

cd C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app
git status --short
git log --oneline -5
npm run check:version
npm run check:updater:release
npm test
npx eslint . --ext .js
cargo check --locked --manifest-path src-tauri\Cargo.toml
```

Для локальной сборки с подписью нужен пароль ключа; не запускать
`npm run tauri:build` без `TAURI_SIGNING_PRIVATE_KEY` /
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

---

## 13. Ссылки

- Releases:
  - `https://github.com/shtakan/deepseek-monitor-desktop/releases/tag/v1.3.6`
  - `https://github.com/shtakan/google-ai-monitor/releases/tag/v1.2.6`
- Updater contract:
  - `~/ai-desktop-app/docs/UPDATER.md`
  - `~/google-ai-desktop-app/docs/UPDATER.md`
- QA:
  - `~/ai-desktop-app/docs/UPDATER-QA.md`
  - `~/google-ai-desktop-app/docs/UPDATER-QA.md`
- ADR:
  - `~/ai-desktop-app/docs/decisions/free-mode-updater.md`
  - `~/google-ai-desktop-app/docs/decisions/free-mode-updater.md`
  - `ai-context-monitor-clean/docs/decisions/desktop-free-mode-updater.md`
- REPORT:
  - `ai-context-monitor-clean/acceptance/04.12.26/desktop-updater/REPORT.md`
- STATE:
  - `ai-context-monitor-clean/STATE.md`

---

## 14. Verification session 2026-12-06 (before 1.3.7)

Состояние git совпало с таблицей: clean `1479e1c`, DeepSeek main `15a322d`
(tag `v1.3.6` → `91ecc48`), Google master `2d28bf4` (tag `v1.2.6` → `1231994`).

Проверено по опубликованным артефактам (не по локальным QA-сборкам):

- `latest.json` → 1.3.6 / 1.2.6, stable, rollout 5; `signature` = `.sig`
  asset; `sha256`/`size` совпали; MSI скачаны, SHA-256 совпал с
  `SHA256SUMS.txt`.
- minisign проверен production pubkey из `tauri.conf.json`: `ED`,
  BLAKE2b-512, key id `346ae2c8…` / `1368c10a…`, signed version
  1.3.6 / 1.2.6, trusted comment OK.
- MSI properties: `ProductVersion` 1.3.6 / 1.2.6, `UpgradeCode`
  `{BE916D6F…}` / `{1C20C118…}`, `ALLUSERS=1`; `LaunchApplication` /
  `AUTOLAUNCHAPP` присутствуют.
- У владельца установлены 1.3.6 / 1.2.6; `updater/` содержит только
  `updater.log`, `install-id` отсутствует, `snooze.json` нет, channel stable.
- Гейты: `check:version` 13 points, `check:updater:release`, `npm test` 5/5,
  ESLint 0 errors (3 unused-disable warnings во вшитом бандле). Google
  `cargo check` PASS; у DeepSeek локальный `cargo check` падает в `ring`
  из-за cc-rs/VS18 (cl.exe не видит UCRT include) — окружение, не код;
  CI Build `15a322d` success.

Найдено:

- UAC-cancel: updater запускает `msiexec` и выходит до появления UAC;
  при отмене остаётся старая версия, автозапуск не происходит. `UPDATER.md`
  в обоих app-репозиториях исправлены.
- Beta-канал: `check-version-sync` принимает только `X.Y.Z`; prerelease
  потребует отдельного изменения version-sync.
- `release.yml`: `workflow_dispatch` по умолчанию ставит rollout 100, и при
  отсутствии `UPDATER_ROLLOUT` fallback тоже 100 — fail-open для canary.
  Рекомендация: default 5 или 0; менять только по решению владельца.

Открытый гейт: 1.3.7 / 1.2.7 не выпускались — нужно явное указание
владельца. После разрешения: bump 1.3.7 / 1.2.7 (13 points), CHANGELOG,
commit, tag, push main/master + tag, rollout 100 на время теста,
`Ctrl+Alt+U` → download → restart+install → UAC → passive MSI → 1.3.7,
проверка профиля, затем `workflow_dispatch` rollout 5 (или repository
variable + dispatch).

---

## 15. Production E2E 1.3.7 / 1.2.7 (2026-12-06)

- DeepSeek 1.3.7: tag `v1.3.7` → `7423df7`; MSI 2 830 336 B,
  SHA-256 `89e78acc…690a`.
- Google 1.2.7: tag `v1.2.7` → `9ba38f3`; MSI 2 822 144 B,
  SHA-256 `015652a1…1758`.
- Оба Release workflow (tag push) — success; assets MSI + `.sig` +
  `latest.json` + `SHA256SUMS.txt`; notes чистые; minisign/SHA/properties
  проверены.
- E2E PASS: 1.3.6 → 1.3.7 и 1.2.6 → 1.2.7 через startup check /
  `Ctrl+Alt+U` → download (`update downloaded and signature verified`) →
  「Перезапустить и установить」 → passive MSI → UAC → автозапуск.
  Вход/история/настройки/бейджи сохранились.
- `install-id` cohort 51 / 95 → при rollout 5 оба paused; для теста
  `latest.json` переключён на rollout 100 (заменой asset, без пересборки).
  Repository variable `UPDATER_ROLLOUT` остаётся 5.

Найдено:

- **Zombie-баг:** закрытие главного окна оставляет скрытое updater-окно;
  процесс жив, single-instance не находит `pake`, повторный запуск
  «ничего не делает». Восстановление — kill + запуск. Фикс на main/master:
  `CloseRequested` → `app.exit(0)`, `focus_main` пересоздаёт окно
  (`create_main_window(app, true)`). Коммиты `5bda6bb` / `903e235`.
- **Release-workflow баг:** `if (gh release view ... *> $null)` всегда
  ложно в PowerShell → существующий релиз уходил в `gh release create` и
  падал. `workflow_dispatch` rollout 100 для 1.3.7/1.2.7 упал на Publish;
  manifest переключён заменой asset. Фикс — `$LASTEXITCODE` (те же
  коммиты). 1.3.8/1.2.8 будут с исправленным workflow.

Дальше: patch-релиз 1.3.8 / 1.2.8 с zombie-фиксом (нужно разрешение
владельца), E2E 1.3.7 → 1.3.8, canary 5 % → 25 → 100, ручная UAC-матрица
(Win10 / диск / обрыв / AV).

---

## 16. 1.3.8 / 1.2.8 и проверка zombie-фикса (2026-12-06)

- DeepSeek 1.3.8: tag `v1.3.8` → `a38f638`; MSI 2 830 336 B,
  SHA-256 `5be4baa6…a7e2`.
- Google 1.2.8: tag `v1.2.8` → `cb51d12`; MSI 2 822 144 B,
  SHA-256 `128db709…89df`.
- В тегах уже исправленный release workflow (`$LASTEXITCODE`), tag release
  прошёл с первого раза.
- Canary 1.3.8 / 1.2.8: 5 % → 25 % → 100 %. Cohort 51 / 95: на 5 % и 25 %
  оба `paused`, на 100 % установились. После замены `latest.json` asset
  `releases/latest/download` отдавал старый манифест ~3 минуты (CDN).
- E2E 1.3.7 → 1.3.8 и 1.2.7 → 1.2.8 PASS: download → minisign verified →
  passive MSI → UAC → автозапуск; вход/история/настройки/бейджи сохранены.
- Zombie-фикс проверен: `WM_CLOSE` главного окна завершает процесс,
  повторный запуск открывает окно. DeepSeek PASS, Google PASS.
- Текущее состояние: установлены 1.3.8 / 1.2.8; `latest.json` обоих —
  rollout 100; repository variable `UPDATER_ROLLOUT=5` для следующего
  релиза.
- Машина владельца — **Windows 10 Pro 19045**; Windows 10 x64 E2E PASS;
  Windows 11 не проверялся.
- Process fixes 2026-12-06: `check-version-sync` принимает app-версию
  `X.Y.Z-beta.N` (extension остаётся plain `X.Y.Z`); `release.yml`
  `workflow_dispatch` default/fallback rollout 5 (fail-closed). Коммиты
  `052b46d` / `ee1fe6a`; stable и beta sync проверены.
- Dependabot #9–#12 merged: globals 17.15.0, @types/chrome 0.3.9,
  eslint 10.16.0, jest 30.5.2; полный Jest 330/4952/7, lint/build PASS.
- Ручная матрица закрыта 2026-12-09 на чистой Hyper-V VM (Windows 10
  22H2 19045.6456): UAC-cancel, диск полон, обрыв загрузки, AV/SmartScreen —
  PASS (stress-2026-12-09.md). Замечание: молчаливый откат MSI при нехватке
  места.

---

## 17. 2.4.6 + apps 1.3.9 / 1.2.9 (2026-12-06)

- Extension 2.4.6: tag `v2.4.6` → `449a2d9`; GitHub Release + 4 assets;
  Chrome `320c7b05…939a`, Firefox `37e3b0e1…6d35`, source `7225409d…3857`.
  AMO/Chrome Web Store 2.4.6 — не отправлена.
- `dist` 2.4.6 синхронизирован в оба app-репозитория; app-версии
  1.3.9 / 1.2.9 (tags `v1.3.9` → `0431cd7`, `v1.2.9` → `d8c2960`).
- MSI: DeepSeek 1.3.9 SHA-256 `67549b8c…87df`, Google 1.2.9
  `9acdb88d…8ef1`; minisign, sums, MSI properties — PASS.
- `latest.json` 1.3.9 / 1.2.9: 5 → 25 → 100; cohort 51 / 95 paused на 5/25,
  на 100 доступно. E2E 1.3.9/1.2.9 не повторялся — только bundled extension.
- Осталось: отправить 2.4.6 в AMO/CWS и закрыть ручную UAC-матрицу.
