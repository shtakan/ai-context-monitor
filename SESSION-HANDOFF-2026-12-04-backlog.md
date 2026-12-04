# SESSION HANDOFF — 2026-12-04 — backlog P2

**Читать первым:** `STATE.md`, затем этот файл.
**Репозиторий:** `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean`
**Ветка:** `main`, HEAD **`34c76c3`**, `origin/main` = `34c76c3`.
**Версия:** `2.4.5`. **Дерево:** чистое.
**Решение сессии:** context transfer (не compaction). Следующая сессия стартует
с этого файла; 2.4.5 и desktop-релизы закрыты.

## 1. Где мы

- 2.4.5 опубликован: tag `v2.4.5` → `ef4f70d`, GitHub Release (4 ассета),
  AMO 2.4.5 одобрена (0 errors, 5 warnings).
- Desktop: DeepSeek-Monitor **1.3.5** (`454f17f`, tag `v1.3.5`),
  Google-AI-Monitor **1.2.5** (`1918642`, tag `v1.2.5`); MSI опубликованы,
  локально установлены.
- Закрыты docs/reproducibility хвосты (`34c76c3`):
  `BUILD_INSTRUCTIONS` (332/4959), source ZIP включает `tools/package-firefox.mjs`
  и `tools/package-chrome.mjs`, `PROJECT_HANDOFF` обновлён на 2.4.5.
- Публичный `source-code-2.4.5.zip` не перезаливался — решение владельца:
  исправления уйдут в следующий релиз.

### Гейты (baseline)

| Гейт | Значение |
|---|---|
| `npx jest --silent` | **332 suites / 4 959 passed / 7 skipped / 0 failed** |
| `npx tsc --noEmit` | 0 |
| `npm run lint:unused` | 0 |
| `npx eslint . --max-warnings 0` | 0/0 |
| `npx jest tests/catch-hygiene.test.js` | 13/13 |
| `npm run lint:arch` | 7 rules / 231 files / 0 |
| `npm run build:prod` | 53 `.js` |

## 2. Backlog: порядок

### P2-2 tail — P0 в этом backlog

Рекалибровка уже сделана: `acceptance/04.12.26/p2-2-tail/RECALIBRATION.md`.
Цифры не артефакт brace-скана:

| Функция | Строки | Файл |
|---|---:|---|
| `doAutoExportDownload` | 402 | `core/export-manager.ts:1819–2220` |
| `applyHistoryPayload` | 280 | `core/qwen-intercept.ts:679–958` |
| `processAndSend` | 379 | `core/content.ts:1725–2103` |

Порядок extraction:

1. `doAutoExportDownload` — вынести решение defer/ready, сборку снимка и старт
   скачивания. Это export-путь, риск ниже, чем у общего pipeline.
2. `applyHistoryPayload` — отделить full-history/pagination guard, применение
   parsed-ходов и emit снимка.
3. `processAndSend` — только после 1–2. Если после них останется >350 строк,
   решать отдельно; это общий pipeline всех площадок.

**Критерии:** move-only (`tools/content-function-hash.mjs` до/после), все гейты,
`build:prod` 53 `.js`, Chrome Qwen smoke (`baseComplete=1`, 22.2 %, экспорт
678 167 B / тело 594 645 / SHA-256 `3a08eada…`). Без изменения поведения.

### Остальные пункты (после P2-2)

> **2026-12-04: все три пункта закрыты.** `tsconfig.*`-измерители удалены,
> `aiCmPerf` оставлен под гейтом (+1 666 B, решение в
> `docs/decisions/runtime-diagnostics.md`), границы `events-catalog`
> инвентаризированы в `docs/decisions/events-catalog-boundaries.md`.
> Актуальное состояние — `STATE.md`.

| Пункт | Действие | Приоритет |
|---|---|---|
| `tsconfig.chrome.json` / `tsconfig.strict.json` | проверить ссылки, удалить или пометить историческими | низкий, быстрый |
| `aiCmPerf` | решить: оставить под `sessionStorage.aiCmPerf` или убрать из релизного бюджета | низкий, решение |
| `events-catalog` boundaries | инвентаризация литералов в `adapters/*`, `base-handler.ts`, `export-manager.ts`, `content-byok.ts`, classic-копиях; миграция только при изменении архитектуры | низкий, docs/decision |

## 3. Первые команды следующей сессии

```powershell
cd C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean
git status --short
git log --oneline -3
npx jest --silent
npx tsc --noEmit
npm run lint:unused
npx eslint . --max-warnings 0
npx jest tests/catch-hygiene.test.js
npm run lint:arch
npm run build:prod
```

Перед extraction снять хеши:

```powershell
node tools/content-function-hash.mjs core/export-manager.ts core/content.ts core/qwen-intercept.ts --json
```

## 4. Границы

- Не менять поведение продукта в P2-2: только move-only extraction + пины.
- Версию не менять без релизного шага; `tools/bump-version.mjs` — единственный путь.
- После правок `core/` — `npm run catch:repin` и `tests/catch-hygiene`.
- Push — отдельным решением; не делать без запроса.
- 2.4.5 source asset не перезаливать, если владелец не попросит.
