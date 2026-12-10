# SESSION HANDOFF — 2026-12-10 — release 2.4.7 + desktop 1.3.12/1.2.12

Решение по контексту: **не сжимать сессию, начать новый чат с этим handoff.**
Причина: следующий этап — релизы с версиями, тегами, AMO и MSI; ошибки
восстановления контекста здесь дороже, чем новый чат с точными SHA.

## 1. Состояние репозиториев

| Репозиторий | Ветка | HEAD | Версия | Что в HEAD |
| --- | --- | --- | --- | --- |
| `ai-context-monitor` | `main` | `467e2bb` | 2.4.6 | CI-гард истории `docs/videos` |
| `deepseek-monitor-desktop` | `main` | `1b6ca29` | 1.3.11 | disk-full preflight + UI |
| `google-ai-monitor` | `master` | `8e1a216` | 1.2.11 | disk-full preflight + UI |

Рабочие папки:

- `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean` — основная
  (node_modules, фикстуры, dist; здесь продолжаем).
- `C:\Users\oleg\Desktop\ai-context-monitor` — свежий клон пользователя.
- `C:\Users\oleg\Desktop\~AI~\ai-desktop-app` — DeepSeek.
- `C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app` — Google.

Последние коммиты расширения:

- `467e2bb` ci: guard history rewrite against docs/videos regression
- `ecdb501` docs: record GitHub Support ticket 5127064
- `27d5efa` chore(background): gate startup diagnostics behind debugLog
- `963dbc3` perf(gemini): narrow scroll-container scan and cache result
- `f9cd625` docs: mark adapter coverage and filter-repo tasks complete
- `d46966f` tip после `git filter-repo`; дальше docs/CI-коммиты

## 2. Что уже закрыто

- **A1–A5:** direct-import coverage всех `adapters/*.ts`; общий coverage
  **86,10 % st / 73,96 % br**, per-file ratchet 9 файлов; тесты
  **340 suites / 5109 passed / 7 skipped**.
- **B:** `git filter-repo` удалил `docs/videos/*.mp4` из всех веток/тегов;
  63 тега и 59 релизов/73 asset сохранены; свежий clone 17,49 MiB вместо
  44,55 MiB. Карта SHA и бэкапы — `docs/HISTORY-REWRITE-2026-12-10.md`.
- Локальные ветки со старой историей удалены, reflog/gc очищены; локально
  `docs/videos` больше не достижим.
- **GitHub Support #5127064** открыт (Sensitive data removal, Low) для purge
  `refs/pull/1..12`, cached views и server-side GC. Ждём ответ.
- **Desktop disk-full fix:** preflight свободного места, причина в
  `install-pending.json`, disk-specific UI, маппинг MSI 112/disk full.
  Тесты: cargo 8/8, npm 5/5 в обоих репозиториях. **Не релизился.**
- **P2:** Gemini `findScrollContainer()` сканирует только chat-history и
  кэширует scroller; startup-диагностика SW переведена на `debugLog`;
  `countTokens` уже однопроходный (пункт аудита устарел).
- **CI-гард:** `.github/workflows/lint.yml` с `fetch-depth: 0` падает, если
  `docs/videos/` снова достижим из любого ref.

## 3. Следующая задача — релиз расширения 2.4.7

Проверить CI на `467e2bb` (Lint #687; на момент handoff был in progress).

Порядок:

1. Прочитать `BUILD_INSTRUCTIONS.md` и `docs/STANDARDS-MATRIX.md`.
2. Bump версии (скрипт проекта):
   ```powershell
   npm run release:bump -- 2.4.7 --date 2026-12-10
   ```
   Проверить, что обновлены `manifest.json`, `package.json`,
   `package-lock.json`, README/BUILD-доки, версионные литералы тестов и
   CHANGELOG-скелет; `npm run catch:repin` — без diff.
3. Заполнить CHANGELOG `[2.4.7]`: Gemini scroll perf, quiet SW startup,
   test/coverage слой (не user-facing), CI history guard.
4. Гейты:
   ```powershell
   npm test
   npx tsc --noEmit
   npm run lint:strict
   npm run lint:baseline
   npm run lint:arch
   npm run build:prod
   npm run check:size
   npm run check:permissions
   npx jest tests/docs-hygiene.test.js --coverage=false
   ```
5. Коммит `chore(release): bump to 2.4.7`, tag `v2.4.7`, push tag.
6. GitHub Actions Release: проверить Chrome/Firefox/source ZIP + SHA256SUMS.
7. AMO: загрузить `ai-context-monitor-firefox-v2.4.7.zip`
   (Firefox-only; Chrome/Edge по-прежнему недоступны).
8. Обновить `STATE.md` (версия, tag, метрики, AMO).

## 4. После расширения — релиз desktop 1.3.12 / 1.2.12

1. В extension-репо: `node tools/sync-desktop-apps.mjs` (dist → оба app,
   Pake bundle, version sync). Сначала `--dry-run`, затем без флага.
2. В каждом app-репо: bump `package.json` + `src-tauri/tauri.conf.json` +
   `src-tauri/Cargo.toml` до 1.3.12 / 1.2.12; CHANGELOG; `npm run check:version`.
3. `npm test`, `cargo test --manifest-path src-tauri\Cargo.toml --lib`,
   `npm run check:updater:release`.
4. Коммит `chore(release): 1.3.12` / `1.2.12`, tag `v1.3.12` / `v1.2.12`, push.
5. Release workflow: MSI + `.sig` + `latest.json` + `SHA256SUMS.txt`.
6. Canary: `UPDATER_ROLLOUT=5` → 25 → 100; проверить обновление и
   disk-full сообщение (нехватка места / marker).
7. Обновить STATE/handoff.

## 5. Открытые внешние пункты

- **Support #5127064:** ждать; после ответа проверить
  `git fetch origin refs/pull/7/head` + `rev-list --objects FETCH_HEAD |
  findstr docs/videos` (пусто) и `repo size`. Если откажут — решать:
  удаление закрытых PR через Support / принять hidden refs / пересоздание.
- **Форков нет** (проверено на GitHub). Потребителей на GitHub, которых
  нужно уведомлять, нет; чужие локальные клоны — только если есть соавторы.
- **CWS/Edge** — внешний блок (оплата из РФ / страновой блок).
- **Windows 11 E2E** desktop updater — опционально, не блокер.
- **Остаток console-hygiene** — data/diagnostic `console.*` и 70 пинов;
  отдельный проход, не смешивать с релизом.

## 6. Бэкапы и ограничения

- Бэкапы rewrite: `D:\ai-context-monitor-backups\2026-12-10\` (mirror,
  bundle 45,2 MB, worktree-copy, refs, Releases snapshots).
- Не делать merge старых веток: CI-гард поймает `docs/videos`, но лучше
  rebase/re-clone.
- Коммиты/теги/push — по команде владельца; релиз — только по явному «да».
