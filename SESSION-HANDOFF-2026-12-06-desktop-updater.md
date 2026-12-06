# SESSION HANDOFF — 2026-12-06 — desktop free-mode updater

**Читать первым:** `STATE.md`, затем этот файл.
Решение сессии: **context transfer** (не compaction). Следующая сессия
продолжает с этого файла.

## 1. Состояние

| Репозиторий | Ветка | HEAD | Статус |
|---|---|---|---|
| `ai-context-monitor-clean` | `main` | `1895fa2` + этот handoff | docs/ADR/REPORT, дерево чистое до handoff |
| `~/ai-desktop-app` | `feature/free-mode-updater` | `09273a3` | release 1.3.6 подготовлен, не запушено |
| `~/google-ai-desktop-app` | `feature/free-mode-updater` | `fa3ff49` | release 1.2.6 подготовлен, не запушено |

Версии: DeepSeek **1.3.5**, Google **1.2.5**, встроенное расширение **2.4.5**.
Версии не менялись; version-sync проходит (13 points).

## 2. Что сделано

Оба приложения переведены на собственный Tauri 2.12.7 shell:
`tauri-plugin-updater` + `tauri-plugin-single-instance` +
`tauri-plugin-window-state` + `tauri-plugin-opener`; Pake — референс.

- Профиль WebView2: `%APPDATA%\DeepSeek-Monitor` / `%APPDATA%\Google-AI-Monitor`
  (тот же, что Pake), логин и настройки сохраняются.
- Инжект бандла — `document_start`; Google CSP nonce/folwr-recovery сохранены.
- Downloads/popups/single instance/window state — паритет с Pake.
- Updater UI — локальное окно с отдельной capability; удалённая страница
  получает `Command updater_state not allowed by ACL`.
- Конфиг: MSI per-machine, `ALLUSERS=1`, `installMode=passive`,
  `requireSignedVersion=true`, `allowDowngrades=false`.
- CI: `build.yml`, `release.yml` (Windows, MSI + `.sig` + `latest.json` +
  `SHA256SUMS.txt`, beta rolling release, rollout/kill-switch через dispatch).
- Документы: `docs/UPDATER.md`, `docs/UPDATER-QA.md`,
  `docs/decisions/free-mode-updater.md` в каждом app-репо;
  общий ADR и REPORT — в `ai-context-monitor-clean`.

## 3. Проверено (кратко)

DeepSeek pilot (1.3.5 → QA 1.3.6): `available` → `ready` (minisign + SHA-256),
битая подпись/SHA mismatch/offline — отказ, downgrade → `uptodate`,
`disabled`/`rollout=0` → `disabled`, cohort 8: `rollout=1` → `paused`.
Hotkeys, downloads, popups, single instance, ACL — PASS.

Google (1.2.5 → QA 1.2.6): `available` → `ready`, minisign verified;
`requireSignedVersion=true` проверен live; settings nonce, downloads, ACL — PASS.

Production MSI properties: DeepSeek `{BE916D6F-40E7-5500-A0DD-3BA602C6984C}`,
Google `{1C20C118-69EF-5D6B-B87E-72ECDC2A4AAA}`, `ALLUSERS=1`, publisher
`deepseek`/`shtakan`.

## 4. Ключи и секреты — готово (2026-12-06)

- DeepSeek: production key `%USERPROFILE%\.tauri\deepseek-monitor.key`,
  pubkey в `src-tauri/tauri.conf.json` (`ae128e4`), GitHub secrets
  `TAURI_SIGNING_PRIVATE_KEY` + `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
  Локальная подписанная MSI 1.3.5 собрана, `.sig` создан.
- Google: production key `%USERPROFILE%\.tauri\google-ai-monitor.key`,
  pubkey в `src-tauri/tauri.conf.json` (`e0cb4d3`), те же два GitHub secrets.
  Локальная подписанная MSI 1.2.5 собрана, `.sig` создан.
- Ключи заархивированы с паролем и вынесены в другое место; пароли — отдельно.
- `npm run check:updater:release` проходит в обоих репозиториях.

## 5. Что осталось

1. **Release-коммиты готовы:** DeepSeek `09273a3` (1.3.6), Google
   `fa3ff49` (1.2.6); version-sync 13 points, `check:updater:release`,
   `npm test`, eslint, `cargo test` — PASS.
2. Слить `feature/free-mode-updater` в `main`, push (только по явному
   указанию владельца).
3. Tag `v1.3.6` / `v1.2.6`; release-workflow соберёт MSI + `.sig` +
   `latest.json` + `SHA256SUMS.txt`.
4. Canary: `UPDATER_ROLLOUT=5` → 25 → 100 (repo variable или dispatch).
5. Ручная матрица: полная установка поверх Pake, UAC-cancel, Windows 10 x64,
   диск полон, обрыв загрузки, AV/SmartScreen.

QA-ключ этой сессии удалён с диска; в репозиториях только production pubkey.
`src-tauri/tauri-qa.example.json` — шаблон QA-overlay; реальные
`tauri.*.conf.json` gitignored.

## 5. Границы

- Push и release — только по отдельному указанию владельца.
- Не переиздавать 2.4.5.
- Не коммитить `.key`, `.sig`, `latest.json`, `SHA256SUMS.txt`.
- UpgradeCode не менять.
