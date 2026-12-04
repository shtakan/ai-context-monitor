# ADR — desktop free-mode auto-update (DeepSeek-Monitor / Google-AI-Monitor)

Дата: 2026-12-04. Статус: принято и реализовано для обоих приложений.
Связанные ADR:

- `~/ai-desktop-app/docs/decisions/free-mode-updater.md`
- `~/google-ai-desktop-app/docs/decisions/free-mode-updater.md`

## Контекст

Оба desktop-приложения собраны Pake CLI 3.21.0 (Tauri 2.12.7). Pake-шаблон не
содержит `tauri-plugin-updater`, CLI не имеет updater-опции. Обновление было
ручным: пользователь скачивает MSI с GitHub Releases.

Владелец запретил платные сервисы, покупной Authenticode, Azure Trusted Signing
и Microsoft Store. Принят free-mode: Tauri updater + minisign + HTTPS +
GitHub Releases + SHA-256. Установка — только по согласию; обязателен ручной
fallback. Предупреждение Windows «Неизвестный издатель»/SmartScreen —
документированное ограничение, не маскируется self-signed сертификатом.

## Решение

Оба приложения переведены с Pake-оболочки на **собственный минимальный Tauri 2
shell** в своих репозиториях:

- `tauri-plugin-updater` (minisign, passive MSI);
- restart после установки — Rust `app.restart()`; отдельный
  `tauri-plugin-process` не нужен, JS process API не используется;
- `tauri-plugin-single-instance`;
- `tauri-plugin-window-state` (label `pake` — состояние Pake-эпохи читается);
- `tauri-plugin-opener` (ручная ссылка на GitHub Release);
- WebView2 download handler, popups и browser args перенесены из Pake;
- WebView2 profile указывает на `%APPDATA%\<ProductName>` — тот же путь, что у
  Pake, поэтому логины/настройки сохраняются;
- инжектируемый бандл расширения не переписывался; shell инжектит его на
  `document_start` (Pake инжектил после `DOMContentLoaded`).

Fallback (pinned fork Pake / companion updater) не выбран: измеримой критичной
разницы в downloads/popups/WebView2 не найдено, а перенос обработчиков дал
паритет. Pake остаётся референсом поведения.

## Updater contract (кратко)

- SemVer, каналы stable/beta; HTTPS endpoints GitHub Releases.
- `latest.json` static format; `signature` minisign, `sha256`/`size`, `rollout`,
  `disabled` (kill-switch).
- Клиент: проверка через 20 с, ручная проверка, согласие, download → minisign
  verify → SHA-256 verify → passive MSI → UAC → auto-restart.
- No-downgrade: Tauri updater + MSI MajorUpgrade.
- Rollout cohort: случайный install-id, первые 8 hex mod 100; 5 % → 25 % → 100 %.
- Откат: новый patch-релиз; kill-switch: `rollout=0` / `disabled=true`.
- Полный контракт: `docs/UPDATER.md` в каждом app-репозитории.

## Безопасность

- Production endpoints только HTTPS; `dangerousInsecureTransportProtocol`
  запрещён и проверяется release-гейтом.
- minisign проверяется до установки; SHA-256 — после загрузки.
- Updater UI — локальное окно `tauri.localhost` с отдельной capability.
  Удалённая страница не имеет capability: проверено CDP
  `Command updater_state not allowed by ACL`.
- Приватный ключ и пароль — только GitHub Secrets / офлайн. В репозитории
  только публичный ключ (после создания владельцем).
- Authenticode не используется; self-signed не выдаётся за доверенную подпись.

## CI / release

- `build.yml` (Windows): bundle, syntax, version sync, updater config, tool
  tests, ESLint, rustfmt, `cargo check --locked`.
- `release.yml` (tags `v*` / workflow_dispatch): MSI + `.sig`, `latest.json`,
  `SHA256SUMS.txt`, GitHub Release; beta — rolling `updater-beta` release.
- Rollout/kill-switch: `workflow_dispatch` с `tag`, `rollout`, `disabled`.
- Retention: последние 10 stable + все beta; старые ассеты удаляются вручную.

## Последствия и ограничения

- Нет Authenticode → «Неизвестный издатель»/SmartScreen.
- Production-релиз блокируется без minisign pubkey и GitHub secrets.
- Полная установка/UAC-отмена, Windows 10, диск полон и обрыв загрузки —
  ручная матрица; см. `docs/UPDATER-QA.md` в app-репозиториях.
- При переходе с Pake-сборки на новую MSI может потребоваться один UAC;
  профиль WebView2 сохраняется.
