# Build instructions - AI Context Monitor 2.5.2

Один и тот же исходник собирается в две цели:

| Каталог | Браузер | Что это |
| --- | --- | --- |
| `dist/` | Chrome, Edge (Chromium, MV3) | распакованное расширение: «Загрузить распакованное» → `dist/` |
| `dist-firefox/` | Firefox 140+ (AMO) | тот же код с Firefox-манифестом (`browser_specific_settings`, без хоста `generativelanguage.googleapis.com`) |

Обе цели создаёт один скрипт `build.mjs` (esbuild, без обфускации). Артефакт для AMO собран
из `dist-firefox/` в прод-режиме (`npm run build:prod`: minified, без sourcemaps).

## For AMO reviewers (English)

Requirements: Node.js 22 or newer (`package.json` `engines`: `>=22`; verified on 24.18.0),
npm 10.x or newer (verified on 12.2.0). Dependencies are installed from the committed
`package-lock.json`; no network access is needed beyond the npm registry, and no build step
downloads code: the build only generates local intermediates (`.build/`) and the `dist/` bundles.

```
npm ci
npm run build:prod
```

`npm run build:prod` writes `dist/` (Chromium) and `dist-firefox/` (Firefox), minified, without sourcemaps. The submitted package is built from `dist-firefox/`. To reproduce the submitted ZIP:

```
node tools/package-firefox.mjs --dist dist-firefox --out ai-context-monitor-firefox.zip
```

The tool uses the same deterministic ZIP writer as the Chrome asset (fixed timestamps, `*.map` excluded, `LICENSE` added) and is the exact command used by the release workflow.

Optional checks: `npx jest` (test suite) and `npx tsc --noEmit` (type check, JavaScript checked
with `checkJs`). Neither is required to build.

## Требования

- **Node.js**: 22 или новее (`engines` в `package.json`: `>=22`). Проверено на Node **24.18.0**.
- **npm**: 10.x или новее. Проверено на npm **12.2.0**.
- `package-lock.json` закоммичен и используется как единственный источник версий
  (`npm ci` ставит ровно зафиксированное дерево; `npm install` не нужен).
- Внешних CLI-инструментов (zip-утилит, make, python) сборка не требует: `esbuild` — локальная
  devDependency из `node_modules`.

## Команды

```bash
npm ci            # установка зависимостей строго по package-lock.json
node build.mjs    # сборка: dist/ + dist-firefox/
```

Режимы `build.mjs`:

```bash
node build.mjs --minify        # прод-режим (без sourcemaps)
node build.mjs --no-sourcemap  # без .map при dev-сборке
node build.mjs --clean         # удалить dist/ и dist-firefox/ и выйти
```

Для Chrome/Edge используется `dist/`, для Firefox (AMO) — `dist-firefox/`. Обе папки
самодостаточны: `dist/` содержит `manifest.json` Chromium, `dist-firefox/` — Firefox-манифест.

## ZIP для AMO (готовый пакет расширения)

```bash
cp LICENSE dist-firefox/
cd dist-firefox && tar -a -c -f ../ai-context-monitor-firefox.zip *
```

Контент эквивалентен релизному пакету (release-упаковщик дополнительно фиксирует
timestamp и порядок файлов; для побайтового сравнения используйте
`node tools/package-firefox.mjs` из source ZIP).

## Пакет исходников для AMO (source code submission)

Пакет собирается из закоммиченных файлов HEAD, без `node_modules/`, без медиа и без служебных
документов (`docs/videos/`, `PROJECT_HANDOFF.md`, `CHANGELOG.md`, `plan-*.md`, `step-*`), без
логов и посторонних `.zip`/`.diff`/`.txt`. Страница помощи и её скриншоты в пакет входят:
`docs/index.html` и `docs/screenshots/` сборка копирует в `dist/docs/`.

PowerShell из корня репозитория (команда проверена на этом дереве; посторонних нет).
В пакет входят только два release-упаковщика из `tools/` — `package-firefox.mjs`
и его зависимость `package-chrome.mjs`, чтобы команда сборки Firefox ZIP ниже
работала прямо из source ZIP:

```powershell
$inc = '^(build\.mjs|package\.json|package-lock\.json|manifest\.json|tsconfig\.json|eslint\.config\.mjs|LICENSE|README\.md|README\.en\.md|BUILD_INSTRUCTIONS\.md)$|^(core|utils|adapters|options|print|parser|types|icons|_locales|privacy)/|^docs/index\.html$|^docs/screenshots/|^tools/package-(firefox|chrome)\.mjs$'
$files = git ls-files | Where-Object {
  $_ -match $inc -and $_ -notmatch '^tests/'
}
# список путей пишется с LF: CRLF ломает имена файлов в bsdtar -T
[System.IO.File]::WriteAllText("$PWD\source-files.txt", (($files -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding($false)))
tar -a -c -f source-code-2.5.2.zip -T source-files.txt
Remove-Item source-files.txt
tar -tf source-code-2.5.2.zip | Select-String -Pattern 'videos|PROJECT_HANDOFF|node_modules|\.zip$'
```

`parser/` и `docs/index.html` + `docs/screenshots/` обязательны: `build.mjs` копирует `parser/*.js` как runtime-registered файлы и читает обе docs-цели для `dist/docs/`; без них сборка падает на `verify`.

Последняя строка должна не напечатать ничего: она проверяет, что в пакет не попали видео,
`PROJECT_HANDOFF.md`, `node_modules/` и посторонние архивы.

Проверка воспроизводимости: распаковать пакет в пустой каталог, выполнить `npm ci` и
`npm run build:prod` — полученный `dist-firefox/` должен совпасть с `ai-context-monitor-firefox.zip`
(пустой diff по содержимому файлов).

## Проверки (опционально, но так проверялся пакет)

```bash
npx jest                 # числа печатает Jest; срез — STATE.md, раздел «Метрики»
npx tsc --noEmit         # exit 0 (JavaScript под checkJs)
```

## Что НЕ входит в пакет исходников и почему

- `docs/videos/` (31 МБ) — медиа для README/GitHub Pages, к сборке отношения не имеет.
- `docs/decisions/` — рабочие решения проекта, не исходник (из `docs/` в пакет входят только
  `index.html` и `screenshots/`, которые сборка копирует в `dist/docs/`).
- `PROJECT_HANDOFF.md` (1 МБ) — журнал состояния проекта, не исходник.
- `tests/` (5 МБ) — тестовый набор; ревьюеру для сборки не нужен, но он есть в публичном
  репозитории (`homepage_url` в манифесте).
- `tools/` — служебные скрипты; в пакет входят только `tools/package-firefox.mjs`
  и `tools/package-chrome.mjs`, необходимые для точной сборки Firefox ZIP.
- `node_modules/` — ставится из `package-lock.json` командой `npm ci`.
