# Session handoff — release 2.5.0 + desktop + Firefox (2026-12-12)

Статус: **выполнено 2026-12-12** (расширение 2.5.0 опубликовано, desktop
1.3.13 / 1.2.13 опубликованы, rollout 100 %). Осталось внешнее: загрузка
Firefox/source ZIP в AMO и локальная проверка установки обновления.
Актуальные значения и SHA — в `STATE.md`; итог — раздел 9.

## 1. Снимок состояния

| Объект | Ветка | HEAD / тег | Версия |
|---|---|---|---|
| `ai-context-monitor-clean` (расширение) | `main` | `3e1505c`, tag `v2.5.0` | **2.5.0** |
| DeepSeek-Monitor | `main` | `bf82080`, tag `v1.3.13` | **1.3.13** |
| Google-AI-Monitor | `master` | `a246a56`, tag `v1.2.13` | **1.2.13** |

Рабочие папки:

- расширение: `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean`
- DeepSeek: `C:\Users\oleg\Desktop\~AI~\ai-desktop-app`
- Google: `C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app`

CI расширения: **Release ZIP #64** (3e1505c) success, **Lint** (3e1505c)
success. Рабочие деревья чистые; релиз опубликован.

Текущие гейты расширения:

```text
Jest        347 suites / 5199 passed / 7 skipped
tsc         default / strict / lint:unused — 0
eslint      0
arch        8 rules / 261 file / 0
content     410 045 / 412 000 (headroom 1 955)
background   62 224 / 63 000 (headroom 776)
options      73 994 / 76 000
```

`dist/manifest.json` собран с версией **2.4.7**.

## 2. Состав релиза 2.5.0

Пользовательские изменения:

- **TXT-роли на всех 8 платформах** — `USER:` / `ASSISTANT:`; MD-контракт не
  менялся (Qwen `### USER`). Evidence:
  `docs/decisions/2026-12-txt-role-markers.md`, коммит `a39275b`.
- **Каталог моделей P1–P3** — 144 → 121 запись, дефолты из UI,
  `familyDefaults` 3.7, удалены алиасы 1.5/2.0, `gemini-3.8-flash` статический.
  Evidence: `docs/audits/2026-12-12-model-catalog-audit.md`,
  коммиты `baa21ec`, `bd55ce6`.
- **AI Studio** — G2/G7 live PASS, D4 (model flap) исправлен; G3–G5 N/A.
- **GSA** — G6/G9 user-assisted PASS; **Claude** — D5; **Perplexity** — D6.

Внутренние изменения (в CHANGELOG можно сгруппировать кратко):

- clean-core Phase 6: все 7 платформ на `core/platforms/registry.json`;
- manifest generation, reconciliation регистраций, AST-гейты, content ESM pilot,
  fullHistory contract.

Подробности — `STATE.md`, `docs/decisions/2026-12-*`,
`docs/audits/2026-12-*`.

## 3. Открытые задачи перед релизом

1. **`desktop:check` сейчас красный — это ожидаемо.** Оба приложения содержат
   старую раскладку `core/*-intercept.js` (36 stale) и не содержат новую
   (`core/<platform>/*`, 36 missing), плюс 7 изменённых файлов. Причина —
   clean-core path moves после последней синхронизации.
   - **Рекомендация:** добавить в `tools/sync-desktop-apps.mjs` prune-шаг:
     после копирования удалять из `<app>/ai-context-monitor/` файлы, которых нет
     в `dist/` и которые не app-only (`polyfill.js`, `pake-bundle.*.js`,
     `LICENSE`). Плюс тест. Иначе `desktop:check` не станет зелёным.
   - Fallback: одноразовая ручная чистка appExt с сохранением app-only файлов.
2. **Версия desktop-приложений.** Рекомендуется patch: **1.3.13 / 1.2.13**
   (код приложения не менялся, меняется только bundled extension). Решение
   владельца.
3. **PROJECT_HANDOFF.md** — после bump версия должна стать `2.5.0` (или хотя бы
   `2.4.7`), иначе `tests/docs-hygiene.test.js` упадёт: handoff обязан называть
   текущую или предыдущую версию CHANGELOG.
4. **BUILD_INSTRUCTIONS.md** — bump обновит версию, но секция source ZIP там
   историческая/ручная. Авторитетный инструмент — `tools/package-source.mjs`;
   при желании обновить текст и счётчики тестов отдельным docs-коммитом.
5. **AMO** — загрузка Firefox/source ZIP требует владельца (доступы). Chrome/
   Edge stores по-прежнему недоступны (оплата/регион); распространяем через
   GitHub Releases.

## 4. Релиз расширения 2.5.0

### 4.1 Bump

```powershell
git status --short          # должно быть пусто
npm run release:bump -- 2.5.0 --date YYYY-MM-DD
```

Bump обновляет: `manifest.json`, `package.json`, `package-lock.json`,
README/README.en, `BUILD_INSTRUCTIONS.md`, `docs/README.md`, `docs/index.html`,
версионные литералы тестов, CHANGELOG-скелет, `catch-whitelist` (идемпотентно).
**Не обновляет:** `STATE.md`, `PROJECT_HANDOFF.md`, исторические записи.

После bump:

- заполнить `CHANGELOG.md` `[2.5.0]`: Added / Changed / Fixed / Tests / Tooling;
- обновить `PROJECT_HANDOFF.md` (версия `2.5.0`);
- обновить `STATE.md` (версия, дата, релизный блок);
- проверить `npm run catch:repin` и `node tools/repin-console-allow.mjs --check`.

### 4.2 Гейты

```powershell
npx jest --silent
npx tsc --noEmit
npx tsc -p tsconfig.strict.json --noEmit
npm run lint:unused
npx eslint .
npm run lint:arch
npm run build:prod
npm run check:size
npm run check:permissions
npm run gen:check
```

Ожидаемо: Jest 347/5199/7, tsc 0, eslint 0, arch 8/261/0, content 410 045,
background 62 224, options 73 994. `build:prod` собирает `dist/` и
`dist-firefox/` с версией 2.5.0.

### 4.3 Коммит, тег, release workflow

```powershell
git add -A
git commit -m "chore(release): 2.5.0"
git tag v2.5.0
git push
git push origin v2.5.0
```

Затем **опубликовать GitHub Release** с тегом `v2.5.0` (workflow
`.github/workflows/release.yml` реагирует на `release: published`) или запустить
`workflow_dispatch`. Workflow собирает и проверяет:

- `ai-context-monitor-v2.5.0.zip` (Chrome/Edge);
- `ai-context-monitor-firefox-v2.5.0.zip`;
- `source-code-2.5.0.zip`;
- `SHA256SUMS.txt`.

Локальная проверка тех же артефактов (после `build:prod`):

```powershell
node tools/package-chrome.mjs
node tools/package-firefox.mjs --dist dist-firefox
node tools/package-source.mjs
node tools/release-checksums.mjs --out SHA256SUMS.txt `
  ai-context-monitor-v2.5.0.zip `
  ai-context-monitor-firefox-v2.5.0.zip `
  source-code-2.5.0.zip
```

`package-source.mjs` берёт `git ls-files`, поэтому source ZIP должен собираться
уже из закоммиченного HEAD. Скачать ассеты из Release и сверить
`SHA256SUMS.txt` (`sha256sum -c` или PowerShell `Get-FileHash`).

### 4.4 AMO

1. `npm run build:prod` → `dist-firefox/` с версией 2.5.0.
2. `node tools/package-firefox.mjs --dist dist-firefox` →
   `ai-context-monitor-firefox-v2.5.0.zip`.
3. `node tools/package-source.mjs` → `source-code-2.5.0.zip`.
4. Загрузить оба ZIP в AMO (владелец), дождаться проверки, убедиться, что версия
   2.5.0 видна.

Firefox-инварианты уже проверяются сборкой: `browser_specific_settings`,
`background.scripts`, нет `generativelanguage.googleapis.com`, нет `offscreen`.

## 5. Релиз desktop-приложений

Порядок для каждого приложения (DeepSeek → Google):

### 5.1 Синхронизация extension 2.5.0

```powershell
# в репозитории расширения, после build:prod 2.5.0
node tools/sync-desktop-apps.mjs --dry-run
node tools/sync-desktop-apps.mjs
npm run desktop:check
```

`sync-desktop-apps` копирует `dist/` в `<app>/ai-context-monitor/`, обновляет
`polyfill.js` и README (Bundled extension), собирает Pake-бандл и запускает
`check-version-sync`. **Не** удаляет stale-файлы — см. открытую задачу 3.1.

### 5.2 Bump приложения

Рекомендуемые версии: **1.3.13** (DeepSeek), **1.2.13** (Google).

Обновить в каждом app-репо:

- `package.json` — version;
- `package-lock.json` — version + `packages[""].version`;
- `src-tauri/tauri.conf.json` — version;
- `src-tauri/Cargo.toml` — package version;
- `src-tauri/Cargo.lock` — version пакета `pake-deepseekmonitor` /
  `pake-googleaimonitor` (или `cargo update -p <name> --precise <version>`);
- `README.md` / `README.ru.md` — Current version / Текущая версия;
- `CHANGELOG.md` — новая запись, обязательно упомянуть bundled extension 2.5.0
  (это проверяет `check-version-sync`).

Проверки:

```powershell
npm run check:version
npm test
cargo test --manifest-path src-tauri\Cargo.toml --lib
npm run check:updater:release
```

### 5.3 Коммит, тег, MSI

```powershell
git add -A
git commit -m "chore(release): 1.3.13"   # или 1.2.13
git tag v1.3.13
git push
git push origin v1.3.13
```

Release workflow приложения собирает MSI + `.sig` + `latest.json` +
`SHA256SUMS.txt` (нужны secrets `TAURI_SIGNING_PRIVATE_KEY` /
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`). Проверить ассеты и `latest.json`.

Canary: `UPDATER_ROLLOUT=5` → 25 → 100; проверить обновление и сообщение
disk-full.

## 6. Порядок и зависимости

1. Расширение 2.5.0: bump → gates → commit/tag → GitHub Release → AMO.
2. Desktop: extension 2.5.0 `dist/` → prune/sync → app bump → tag → MSI.
   Desktop можно начинать после того, как `dist/` собран с 2.5.0; ждать AMO
   не обязательно.
3. Обновить `STATE.md` и этот handoff после каждого этапа.

## 7. Риски и откат

- **Не force-push теги.** До тега bump можно откатить одним revert-коммитом.
  После тега — только новый patch-релиз.
- **Stale-файлы desktop** — до prune-шага `desktop:check` будет красным; не
  игнорировать, иначе в app останется старый код.
- **source ZIP** — только из закоммиченного HEAD; иначе AMO-пакет разъедется с
  тегом.
- **AMO/desktop secrets** — внешние; без них релиз не завершить.
- **Chrome/Edge stores** — внешний блок, не считать релиз неполным.

## 8. Открытые вопросы владельцу

- Дата релиза 2.5.0.
- Версии desktop: 1.3.13/1.2.13 (рекомендация) или иная схема.
- Prune stale-файлов: добавить в `sync-desktop-apps.mjs` (рекомендация) или
  одноразовая ручная чистка.
- Включать ли внутренние архитектурные изменения в пользовательский CHANGELOG.
- Доступы AMO и готовность загрузить Firefox/source ZIP.

## 9. Итог выполнения (2026-12-12)

Расширение:

- `chore(release): 2.5.0` — `3e1505c`; tag `v2.5.0` запушен.
- `tools/sync-desktop-apps.mjs` получил prune stale-файлов (+ удаление пустых
  каталогов) и тест; `catch/console` whitelists не сдвинулись.
- Гейты: Jest 347/5199/7, tsc/strict/unused 0, eslint 0, arch 8/261/0,
  content 410 045/412 000, background 62 224/63 000, permissions OK.
- CI: Release ZIP #64 success; GitHub Release опубликован с 4 ассетами.
  Chrome 3 446 406 B / `adb2fba7…8304`, Firefox 3 446 491 B /
  `72156cce…4fab`, source 3 717 958 B / `dd7bafcc…77c3`.
- Локальные ZIP +13 B к CI из-за CRLF `LICENSE`; для AMO скачаны CI-ассеты
  в `C:\Temp\opencode\release-2.5.0\` и сверены с `SHA256SUMS.txt`.

Desktop:

- `build-pake-bundle.js` в обоих приложениях переведён на `core/<platform>/`
  (после clean-core); guard сканирует новый каталог.
- sync: 72 файла, pruned 36 в каждом; `desktop:check` — 0 drift.
- DeepSeek **1.3.13** `bf82080` / tag `v1.3.13`; Google **1.2.13**
  `a246a56` / tag `v1.2.13`.
- Проверки: `check:version`, `npm test`, `check:bundle`, `check:updater`
  (placeholder OK), `cargo test --lib` 8/8 — зелёные.
- Запущены Release-workflow по тегам (MSI + `.sig` + `latest.json`), rollout
  по `UPDATER_ROLLOUT` (по умолчанию 5).

Canary desktop: 5 % (tag push) → 25 % (Release #16) → 100 % (Release #17),
все прогоны success. Финальные MSI: DeepSeek 2 838 528 B / `55c5e2c6…f60b`,
Google 2 826 240 B / `ec5c6efa…5c69`; sha256 в `latest.json` и
`SHA256SUMS.txt`, signature совпадает с `.sig` — PASS. `latest.json`:
rollout 100, channel stable, disabled false.

Осталось (внешнее):

- AMO: загрузить `ai-context-monitor-firefox-v2.5.0.zip` и
  `source-code-2.5.0.zip` (владелец), дождаться проверки.
- Локально получить 1.3.13 / 1.2.13 через «Проверить снова» → установить
  (UAC) и убедиться, что версия в приложении обновилась.

Пост-релизное улучшение (desktop, 2026-12-12):

- `tools/promote-rollout.mjs` + workflow `Rollout`: меняет только
  `rollout`/`disabled`/`pub_date` в текущем `latest.json`, MSI и `.sig` не
  пересобираются. Проверено на v1.3.13 / v1.2.13: sha256 MSI сохранился.
- `updater-ui`: фаза `paused` показывает процент текущей волны.
- Коммиты: DeepSeek `d284eff`, Google `7469242`; теги `v1.3.13` / `v1.2.13`
  не двигались.
