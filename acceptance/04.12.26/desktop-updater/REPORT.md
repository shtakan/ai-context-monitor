# REPORT — desktop free-mode updater (DeepSeek pilot + Google)

Дата: 2026-12-04 (обновлено 2026-12-06). Автор: session. Статус:
2.4.6 и 1.3.9 / 1.2.9 опубликованы. E2E 1.3.6 → 1.3.8 PASS; 1.3.9 / 1.2.9
содержат только bundled extension 2.4.6, отдельный E2E не повторялся.
Осталось: strict adapters и архивация документов; AMO 2.4.6 public, CWS/Edge
недоступны (`docs/DISTRIBUTION.md`).

## 1. Что сделано

Оба desktop-приложения переведены с Pake CLI 3.21.0 на собственный Tauri
2.12.7 shell с официальным `tauri-plugin-updater`:

| | DeepSeek-Monitor | Google-AI-Monitor |
|---|---|---|
| Repo | `~/ai-desktop-app` | `~/google-ai-desktop-app` |
| App version | 1.3.5 (не менялась) | 1.2.5 (не менялась) |
| Bundled extension | 2.4.5 | 2.4.5 |
| Identifier | `com.deepseek.monitor` | `com.shtakan.googleaimonitor` |
| UpgradeCode | `{BE916D6F-40E7-5500-A0DD-3BA602C6984C}` | `{1C20C118-69EF-5D6B-B87E-72ECDC2A4AAA}` |
| Publisher | `deepseek` | `shtakan` |
| Profile | `%APPDATA%\DeepSeek-Monitor` | `%APPDATA%\Google-AI-Monitor` |
| Endpoint stable | `.../deepseek-monitor-desktop/releases/latest/download/latest.json` | `.../google-ai-monitor/releases/latest/download/latest.json` |

Ключевые файлы (в обоих репозиториях):

- `src-tauri/src/lib.rs` — главное окно, WebView2 profile, popups,
  reserved updater route `https://updates.ai-context-monitor.invalid/open`;
- `src-tauri/src/download.rs` — Pake-паритет downloads (Downloads, без overwrite,
  WebView2 UI);
- `src-tauri/src/updater.rs` — check/download/install, minisign + SHA-256,
  rollout/kill-switch/no-downgrade, snooze, privacy log;
- `src-tauri/tauri.conf.json` — MSI, per-machine, UpgradeCode, passive updater;
- `src-tauri/capabilities/updater.json` — capability только для окна `updater`;
- `updater-ui/` — локальное окно обновления;
- `tools/make-update-manifest.mjs`, `tools/check-updater-config.mjs`,
  `tools/tests/update-manifest.test.mjs`;
- `.github/workflows/build.yml`, `.github/workflows/release.yml`;
- `docs/UPDATER.md`, `docs/UPDATER-QA.md`, `docs/decisions/free-mode-updater.md`.

Pake-бандлы (`build-pake-bundle.js`) расширены кнопкой «⟳ Обновления приложения»
и hotkey `Ctrl+Alt+U`; остальное поведение не менялось.

## 2. Этапы и гейты

| Этап | Результат |
|---|---|
| 0 Spike + ADR | Custom shell выбран; parity checklist в ADR; Pake fallback не нужен |
| 1 Контракт | SemVer, stable/beta, latest.json, notes, SHA-256, .sig, no-downgrade, rollback/kill-switch — `docs/UPDATER.md` |
| 2 Build/release CI | Windows workflows готовы; GitHub Actions не запускались (нет push/secrets) |
| 3 Updater core | check → download → minisign → SHA-256 → passive MSI; timeout 30 s, proxy env, offline error |
| 4 UX | Неблокирующее окно, notes, Install/Later, progress, errors, Restart+Install, manual link/hash |
| 5 Security | HTTPS-only gate, signature before install, SHA-256, ACL updater-окна, no-downgrade, profile вне install dir |
| 6 Packaging | MSI `ALLUSERS=1`, per-machine, UpgradeCode сохранён; version-sync app/ext |
| 7 QA matrix | PASS: UAC-cancel, disk-full, interrupted download, AV/SmartScreen (VM, 2026-12-09) |
| 8 Rollout | Механизм rollout/kill-switch готов; canary 5 % не запускался |

## 3. Локальные тесты (DeepSeek pilot)

QA: app 1.3.5, QA MSI 1.3.6 (`5933cffc…20c43`), тестовый minisign-ключ,
локальный HTTP endpoint (QA-only).

- Check 1.3.5 → 1.3.6: `available`, notes/SHA-256/rollout.
- Download: `ready`, 2 830 336 B, minisign verified.
- Битая подпись: `Invalid encoding in minisign data` → отказ.
- Неверный SHA-256: `SHA-256 mismatch` → отказ.
- Downgrade 1.3.4: `uptodate`.
- `disabled:true` и `rollout:0`: `disabled`.
- Rollout cohort 8: `rollout=1` → `paused`, `rollout=100` → `available`.
- Offline: phase `error`, manual fallback.
- Remote ACL: CDP `Command updater_state not allowed by ACL`.
- Hotkeys: `Ctrl+Alt+,` (overlay), `Ctrl+Alt+H` (hide/show), `Ctrl+Alt+U`
  (updater window).
- Downloads: blob → `%USERPROFILE%\Downloads\ai-cm-download-test.txt` (11 B).
- Popups: `window.open` → отдельное окно, `opener=true`, расширение не
  инжектится, `window.close()` работает.
- Single instance: второй процесс завершился, первый жив.
- Manifest 2.4.5, badge, intercept installed, `__TAURI__` отсутствует.
- QA MSI: `ALLUSERS=1`, `ProductVersion=1.3.6`, publisher `deepseek`.
- Production MSI: `ProductName=DeepSeek-Monitor`, `ProductVersion=1.3.5`,
  `UpgradeCode={BE916D6F-…}`, `ALLUSERS=1`.

## 4. Локальные тесты (Google)

- `cargo check`, `cargo test` (5/5), `rustfmt --check`.
- `npm test` 5/5, `check:version` 13 points, `check:updater` PASS.
- Bundle 0.63 МБ; `node --check` PASS.
- QA app 1.2.5 + copied profile: badge/intercept/manifest 2.4.5, settings
  nonce работает (статистика в srcdoc), `Ctrl+Alt+,` overlay, `Ctrl+Alt+U`
  updater window, remote ACL DENIED.
- Download blob → Downloads (18 B).
- Updater check 1.2.5 → 1.2.6: `available`; download 2 822 144 B → `ready`
  (minisign verified).
- QA MSI: `ALLUSERS=1`, `ProductVersion=1.2.6`, publisher `shtakan`.
- Production MSI: `ProductName=Google-AI-Monitor`, `ProductVersion=1.2.5`,
  `UpgradeCode={1C20C118-…}`, `ALLUSERS=1`.

## 4a. Production keys и release-подготовка (2026-12-06)

- DeepSeek: production minisign key создан, pubkey `ae128e4`, GitHub secrets
  добавлены, локальная MSI 1.3.5 + `.sig` собрана.
- Google: production key создан, pubkey `e0cb4d3`, GitHub secrets добавлены,
  локальная MSI 1.2.5 + `.sig` собрана.
- Release-коммиты: DeepSeek `51c2898` (tag `v1.3.6` → `91ecc48`), Google
  `8e06e84` (tag `v1.2.6` → `1231994`). Version-sync, release config gate,
  tool tests, ESLint, rustfmt, `cargo test` — PASS.
- **GitHub Releases опубликованы 2026-12-06.** Оба `Release` workflow —
  success. Assets: MSI + `.sig` + `latest.json` + `SHA256SUMS.txt`.
- DeepSeek MSI SHA-256
  `54d6689be26ff4447b4e52e82f94fbc36544928a16961c7cec5fd8bf20922e71`;
  Google MSI SHA-256
  `19c7f29cb997e6c90ba9811342a78829aef57bc313feef9abb3c5b5c298b45a2`.
  `latest.json` обоих: version 1.3.6 / 1.2.6, `rollout: 5`, signature и
  SHA-256 совпали с ассетами; `releases/latest/download/latest.json` отдаёт
  новые версии.
- **Разовая миграция выполнена владельцем 2026-12-06:** DeepSeek 1.3.6
  поверх Pake 1.3.5 (вход/история/настройки сохранены, бейдж 8.1 %,
  `Ctrl+Alt+U` → «последняя версия»); Google 1.2.6 поверх Pake 1.2.5
  (AI Mode, вход, бейдж 14.8 %, настройки сохранены). UAC на машине владельца
  не появился (возможно, elevated/UAC policy) — UAC-cancel остаётся ручной
  проверкой на чистой non-elevated машине.
- Следующий шаг: production update 1.3.6 → 1.3.7 (реальная проверка
  minisign + passive MSI), canary 5 % → 25 → 100, Windows 10/диск/обрыв/AV.

## 4b. Production artifact verification (2026-12-06)

Проверены именно опубликованные GitHub-ассеты, а не локальные QA-сборки.

| Проверка | DeepSeek 1.3.6 | Google 1.2.6 |
|---|---|---|
| `releases/latest/download/latest.json` | 1.3.6, stable, rollout 5 | 1.2.6, stable, rollout 5 |
| MSI size / SHA-256 | 2 830 336 B / `54d6689b…22e71` | 2 822 144 B / `19c7f29c…b45a2` |
| `SHA256SUMS.txt` = MSI | PASS | PASS |
| `latest.json.signature` = `.sig` asset | PASS | PASS |
| minisign vs production pubkey в `tauri.conf.json` | PASS: `ED`, BLAKE2b-512, key id `346ae2c8…`, signed `version:1.3.6` | PASS: `ED`, BLAKE2b-512, key id `1368c10a…`, signed `version:1.2.6` |
| MSI properties | `ProductVersion=1.3.6`, `UpgradeCode={BE916D6F-…}`, `ALLUSERS=1`, publisher `deepseek` | `ProductVersion=1.2.6`, `UpgradeCode={1C20C118-…}`, `ALLUSERS=1`, publisher `shtakan` |
| MSI `LaunchApplication` / `AUTOLAUNCHAPP` | есть, `After=InstallFinalize` | есть, `After=InstallFinalize` |
| Установлено у владельца | 1.3.6 (`pake-deepseekmonitor.exe` 1.3.6) | 1.2.6 (`pake-googleaimonitor.exe` 1.2.6) |

Дополнительно:

- `%APPDATA%\DeepSeek-Monitor\updater` и `%APPDATA%\Google-AI-Monitor\updater`
  содержат только `updater.log`; `install-id` ещё не создан, потому что
  обновление ни разу не было доступно. Первая проверка после выхода
  1.3.7 / 1.2.7 создаст install-id и вычислит cohort. При rollout 5
  вероятность попадания в когорту — 5 %; для гарантированного E2E нужен
  rollout 100.
- `snooze.json` отсутствует, `channel` = stable (по умолчанию).
- UAC при ручной установке на машине владельца не появился (вероятно,
  elevated shell или политика UAC). Это не доказывает отсутствие UAC
  у пользователей.
- UAC-cancel: Tauri updater на Windows запускает `msiexec` и завершает
  процесс до появления UAC. При отмене UAC остаётся текущая версия,
  автозапуск не происходит — приложение нужно открыть вручную. Это
  ожидаемое поведение для ручной проверки.
- Локальные гейты app-репозиториев: `check:version` 13 points PASS,
  `check:updater:release` PASS, `npm test` 5/5 PASS, ESLint 0 errors
  (3 unused-disable warnings во вшитом бандле расширения). `cargo check`
  Google PASS; у DeepSeek локальный `cargo check` упал в `ring` из-за
  cc-rs/VS18 (cl.exe не находит UCRT include) — это дефект локального
  тулчейна, не кода: CI Build на `15a322d` success.
- 2026-12-06 исправлено: `check-version-sync` принимает app-версию
  `X.Y.Z` и `X.Y.Z-beta.N` (версия расширения остаётся plain `X.Y.Z`);
  `release.yml` при `workflow_dispatch` по умолчанию ставит rollout 5,
  fallback при отсутствии `UPDATER_ROLLOUT` — тоже 5 (fail-closed).
  Проверено: beta 1.3.9-beta.1 / 1.2.9-beta.1 проходят sync; stable 1.3.8 /
  1.2.8 — PASS. Коммиты `052b46d` / `ee1fe6a`.
- Dependabot 2026-12-06: #9 globals 17.15.0, #10 @types/chrome 0.3.9,
  #11 eslint 10.16.0, #12 jest 30.5.2 — merged; полный Jest
  330/4952/7, lint/build — PASS.

## 4c. Production E2E 1.3.6 → 1.3.7 / 1.2.6 → 1.2.7 (2026-12-06)

Опубликованы:

- DeepSeek-Monitor 1.3.7: tag `v1.3.7` → `7423df7`; MSI 2 830 336 B,
  SHA-256 `89e78accb2644bfb12a7e553a9314ca8eb1a78656a84dd58207704f82660690a`.
- Google-AI-Monitor 1.2.7: tag `v1.2.7` → `9ba38f3`; MSI 2 822 144 B,
  SHA-256 `015652a1685b2d2cbd08813c1ae95cc28ac264fe29e309c0c97c1a30608e1758`.
- `latest.json` 1.3.7 / 1.2.7, stable; release notes чистые (без строки
  даты); minisign, SHA-256, size и MSI properties — PASS.

E2E:

- `install-id` cohort 51 (DeepSeek) и 95 (Google): при rollout 5 оба были
  бы `paused`, поэтому манифест переключён на rollout 100.
- 1.3.6 → 1.3.7 и 1.2.6 → 1.2.7: стартовая проверка/`Ctrl+Alt+U` →
  «Доступно обновление» → download → `update downloaded and signature
  verified` → «Перезапустить и установить» → passive MSI → UAC →
  автозапуск. Установлены 1.3.7 / 1.2.7 (`pake-*.exe` 1.3.7 / 1.2.7).
- Вход, история, настройки и бейджи сохранились; профили WebView2 не
  пересоздавались.
- UAC на машине владельца не появился (вероятно, elevated shell или
  политика). UAC-cancel остаётся ручной проверкой.

Найдено в E2E:

- **Zombie-баг окна.** Закрытие главного окна оставляет скрытое
  updater-окно, процесс продолжает жить; повторный запуск уходит в
  single-instance, `focus_main` не находит `pake` и ничего не делает —
  приложение «не запускается». Восстановление: завершить процесс и
  запустить заново. Фикс на main/master: `CloseRequested` главного окна →
  `app.exit(0)`; `focus_main` при отсутствии окна пересоздаёт его
  (`create_main_window(app, true)`). Коммиты DeepSeek `5bda6bb`,
  Google `903e235`; в теги 1.3.7/1.2.7 не входят, нужен 1.3.8 / 1.2.8.
- **Release-workflow баг.** `if (gh release view ... *> $null)` в
  PowerShell проверяет вывод, а не exit code, поэтому для существующего
  тега workflow уходил в `gh release create` и падал. `workflow_dispatch`
  rollout 100 для 1.3.7/1.2.7 упал на Publish; `latest.json` переключён
  заменой asset (rollout 100), MSI/подпись не менялись. Фикс —
  `$LASTEXITCODE` (те же коммиты); 1.3.8/1.2.8 будут собираться уже с
  исправленным workflow.

## 4d. Patch 1.3.8 / 1.2.8 — zombie fix verification (2026-12-06)

- DeepSeek 1.3.8: tag `v1.3.8` → `a38f638`; MSI 2 830 336 B, SHA-256
  `5be4baa616a809dee66ed7c31c5cf5d3871ea786cf24f287307805651cb6a7e2`.
- Google 1.2.8: tag `v1.2.8` → `cb51d12`; MSI 2 822 144 B, SHA-256
  `128db709a2dcdb7c4737a579fca8b1f5e0118d95c7835d7f7dcbfe5016c289df`.
- Release workflow в тегах уже с фиксом `$LASTEXITCODE`; tag release
  опубликован с rollout 5.
- Canary 1.3.8 / 1.2.8: 5 % → 25 % → 100 %. Cohort 51 / 95, поэтому на
  5 % и 25 % оба были `paused`; на 100 % обновление установилось.
  После замены `latest.json` asset `releases/latest/download` отдавал
  старый манифест ~3 минуты (CDN) — проверять tag-specific URL или ждать.
- E2E 1.3.7 → 1.3.8 и 1.2.7 → 1.2.8: download → minisign verified →
  «Перезапустить и установить» → passive MSI → UAC → автозапуск; вход,
  история, настройки и бейджи сохранились.
- Zombie-фикс проверен: `WM_CLOSE` главного окна завершает процесс,
  повторный запуск открывает главное окно. DeepSeek PASS (PID 15376),
  Google PASS (PID 12620). Старый баг воспроизводился на 1.3.7/1.2.7
  (скрытое updater-окно удерживало процесс).
- Машина владельца — **Windows 10 Pro 19045**; Windows 10 x64 E2E PASS
  (1.3.6 → 1.3.8 / 1.2.6 → 1.2.8). Windows 11 x64 не проверялся и в
матрицу не входит: целевая ОС — Windows 10 x64.
- UAC на машине владельца не появился (non-elevated shell, вероятно
  политика auto-elevate); UAC-cancel остаётся ручной проверкой на чистой VM.

## 4e. Bundled extension 2.4.6 → apps 1.3.9 / 1.2.9 (2026-12-06)

- Extension 2.4.6: tag `v2.4.6` → `449a2d9`; GitHub Release + 4 assets;
  Chrome `320c7b05…939a`, Firefox `37e3b0e1…6d35`, source `7225409d…3857`.
  AMO 2.4.6 — public с 2026-12-07; Chrome Web Store и Edge Add-ons
  недоступны (оплата из РФ / страновой блок), Chrome/Edge — GitHub Releases
  ZIP и desktop-приложения (`docs/DISTRIBUTION.md`).
- `dist` 2.4.6 синхронизирован в оба app-репозитория; app-версии
  1.3.9 / 1.2.9 (tags `v1.3.9` → `0431cd7`, `v1.2.9` → `d8c2960`).
- MSI: DeepSeek 1.3.9 SHA-256 `67549b8c…87df`, Google 1.2.9
  `9acdb88d…8ef1`; minisign, `SHA256SUMS.txt`, MSI properties
  (`ProductVersion`, `UpgradeCode`, `ALLUSERS=1`) — PASS.
- `latest.json` 1.3.9 / 1.2.9: rollout 5 → 25 → 100; cohort 51 / 95
  paused на 5/25, на 100 доступно.
- E2E 1.3.9 / 1.2.9 не повторялся: изменилось только встроенное
  расширение 2.4.6; E2E 1.3.6 → 1.3.8 остаётся в силе.

## 5. Секреты, которые нужны владельцу

1. Создать production minisign key:
   `npx tauri signer generate -w <offline-path>\<app>.key`.
2. Записать `.pub` в `src-tauri/tauri.conf.json` → `plugins.updater.pubkey`.
3. GitHub secrets:
   - `TAURI_SIGNING_PRIVATE_KEY` — содержимое приватного ключа;
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — пароль.
4. Прогнать `npm run check:updater:release` в обоих репозиториях.
5. Сделать backup ключа/пароля офлайн.

Без этого release-workflow падает на гейте; production-обновления не могут быть
подписаны. QA-ключ, использованный в этой сессии, лежит вне репозитория и не
должен попасть в production.

## 6. Что осталось

- Patch-релизы desktop **1.3.11 / 1.2.11** (2026-12-09): фикс молчаливого
  отказа установки (`install-pending.json` + фаза `install_failed`) и
  сохранение окна ошибки после стартовой проверки; canary 5 → 25 → 100,
  marker-тест PASS. 1.3.10/1.2.10 были промежуточными и перекрыты.
- AMO 2.4.6 — public (review 2026-12-07); Chrome Web Store и Edge Add-ons
  недоступны (`docs/DISTRIBUTION.md`). GitHub Release и desktop-бандлы
  содержат 2.4.6.
- Ручная матрица закрыта 2026-12-09 на чистой Hyper-V VM (Windows 10 22H2
  19045.6456): UAC-cancel, диск полон, AV/SmartScreen, обрыв загрузки — PASS
  (DeepSeek; stress-2026-12-09.md). Замечание: при нехватке места MSI
  откатывается молча, без сообщения пользователю.
- Windows 11 x64 — вне матрицы: целевая ОС Windows 10 x64.
- E2E 1.3.9 / 1.2.9 — опционально: изменилось только bundled extension
  2.4.6; E2E 1.3.6 → 1.3.8 остаётся в силе.
- Push/release — только по отдельному указанию владельца.

## 7. Принятые ограничения free-mode

- Нет Authenticode: «Неизвестный издатель»/SmartScreen.
- Нет платного хостинга/подписи; доступность зависит от GitHub Releases.
- Нет серверной телеметрии; canary оценивается по загрузкам/обращениям.
- Self-signed сертификат не используется и не выдаётся за publisher trust.
- Заявка в SignPath Foundation/OSSign — опционально, не блокер; Authenticode
  можно добавить в CI позже без смены архитектуры.
