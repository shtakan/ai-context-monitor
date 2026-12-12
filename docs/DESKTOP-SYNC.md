# Desktop apps: синхронизация встроенного расширения

Оба Pake-приложения (`deepseek-monitor-desktop`, `google-ai-monitor`) держат копию
собранного расширения в `<app>/ai-context-monitor/`. Ручной цикл описан в README
каждого приложения; автоматизация — `tools/sync-desktop-apps.mjs`.

## Что делает скрипт

Для каждого приложения:

1. копирует содержимое `dist/` в `<app>/ai-context-monitor/` (перезапись; app-only
   файлы `polyfill.js`, `pake-bundle.*.js`, `pake-main-world.json` не удаляются);
2. пишет `<app>/ai-context-monitor/pake-main-world.json` — MAIN-world список из
   `core/platforms/registry.json` + app-специфичные extras (DeepSeek:
   `core/pdf-bytes.js`). Его читает `build-pake-bundle.js` приложения, поэтому файл
   коммитится в app-репозиторий: CI приложения собирает бандл без extension-репо;
3. обновляет версию расширения в `polyfill.js` и `README.md` / `README.ru.md`
   (`Bundled extension`);
4. пересобирает Pake-бандл (`build-pake-bundle.js`) и проверяет его `node --check`;
5. запускает `scripts/check-version-sync.mjs`.

Версия приложения (`package.json`, `Current version` в README) НЕ меняется — это
отдельный релизный шаг. Версия расширения берётся из `dist/manifest.json`; если она
не совпадает с `package.json` extension-репозитория, скрипт останавливается и просит
пересобрать `dist`. Если версия расширения не поднята (та же, что уже в app), скрипт
печатает WARN: значит, под старым номером уедет новый код — для релиза сначала
сделайте bump.

## Команды

```powershell
cd C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean

# 0. Аудит: dist ↔ apps, версии, CHANGELOG (read-only, exit 1 при drift)
node tools/sync-desktop-apps.mjs --check

# 1. Проверить без изменений
node tools/sync-desktop-apps.mjs --dry-run

# 2. Синхронизировать dist и пересобрать бандлы
node tools/sync-desktop-apps.mjs

# 3. Дополнительно собрать MSI (Pake 3.x, Rust, WebView2)
node tools/sync-desktop-apps.mjs --msi

# Нестандартные пути к app-репозиториям
node tools/sync-desktop-apps.mjs --deepseek <path> --google <path>

# Нестандартный dist (например, для теста инструмента)
node tools/sync-desktop-apps.mjs --dist <path>
```

## Границы

- MSI по умолчанию не собирается: команда печатается, запуск — только с `--msi`.
  Сборка тяжёлая и требует Pake CLI; после неё всё равно нужно вручную удалить старую
  версию приложения и установить новый MSI.
- Скрипт не делает commit/push ни в одном репозитории: после прогона проверьте
  `git status` и diff в обоих app-репозиториях, затем коммитьте/тегируйте вручную.
- `--dry-run` показывает копирование, замены версий и будущий `pake-main-world.json`,
  но не пишет файлы и не запускает сборку.
- `--check` — read-only аудит: SHA-256 `dist` ↔ `<app>/ai-context-monitor` (без
  `polyfill.js`, `pake-bundle.*.js`, `pake-main-world.json`, `LICENSE`), manifest/
  polyfill/README-версии, согласованность `package.json` ↔ CHANGELOG (последняя запись
  должна называть версию расширения), актуальность `pake-main-world.json` относительно
  registry, синтаксис Pake-бандла и общий `scripts/check-version-sync.mjs`.
  Drift → exit 1 со списком файлов; ничего не пишет и не собирает.
