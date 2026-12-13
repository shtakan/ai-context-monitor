# Документация проекта

**Состояние:** 2026-12-12, ветка `main`, версия **2.5.1**
(TXT-роли, каталог моделей P1–P3, live-фиксы платформ, clean-core Phase 6).

## Точка входа

- `../PROJECT_HANDOFF.md` — актуальный handoff: состояние, метрики, коммиты,
  открытые вопросы.
- `../STATE.md` — короткий проверяемый срез репозитория.
- `../CHANGELOG.md` — `[2.5.1]` и предыдущие релизы.

## Браузерные задачи

| Документ | Содержание |
|---|---|
| `BROWSER-MEDIATORS.md` | `bsk` vs CDP, safety-правила, глобальная инструкция |
| `BROWSER-TASK-PROTOCOL.md` | бюджет, пре-флайт, порядок сбора данных |
| `BSK-CHEATSHEET.md` | команды/лимиты bsk, специфика площадок |
| `SITE-RECIPES.md` | рецепты конкретных сайтов |

## Growth и дистрибуция

| Документ | Описание |
|---|---|
| `audits/2026-12-13-growth-strategy.md` | Growth-аудит: позиционирование, каналы, монетизация, roadmap |
| `amo-listing.md` | Готовый текст карточки AMO (EN/RU), категории, теги, reviewer notes |
| `launch-kit.md` | Черновики Show HN, Reddit, Product Hunt, Habr, VC.ru и расписание запуска |
| `habr-article.md` | Полный черновик статьи для Хабра: архитектура, тесты, desktop, уроки |
| `../site/README.md` | Лендинг на GitHub Pages: структура, деплой, ассеты |
| `DISTRIBUTION.md` | Статус каналов: AMO, CWS, Edge, Opera, Yandex, desktop |

## Архитектура и качество

| Документ | Содержание |
|---|---|
| `../ARCHITECTURE_STANDARDS.md` | архитектурные правила и границы модулей |
| `../CLINE_PROMPT_RULES.md` | правила промптов/сессий |
| `COORDINATION-RULES.md` | роли и порядок задач (DSH/act/review) |
| `STANDARDS-MATRIX.md` | матрица стандартов и регистрация отклонений |
| `TESTS.md` | тестовый контур и гейты |
| `QUALITY_AUDIT.md` | исторический аудит качества (legacy) |
| `HANDOFF_ARCHIVE.md` | архив handoff-записей и residual-точек |

## Релизные инструменты

- `npm run release:bump -- 2.5.1 --date 2026-12-12` — версии manifest/package/lock,
  README/BUILD/docs, версионные литералы тестов, CHANGELOG-скелет и обязательный
  `catch:repin`.
- `npm run catch:repin` — проверка `catch-whitelist` по AST-ключам
  (`<scope>#<kind>#<ordinal>`); сдвиг строк re-pin не требует.
- `node tools/repin-console-allow.mjs --check` — то же для console log/warn
  allowlists.
- `npm run build:prod && npm run release:package` — локальный
  `ai-context-monitor-v<version>.zip` из `dist/` (тот же состав, что у workflow).

## Приёмка 2.4

Вне репозитория, в `acceptance/BIG-2026-11/2.4/`:

- `PLAN-2.4.md` — этапы и целевые метрики;
- `RELEASE-2.4.md` — релизный чек-лист и решение по Qwen JSON;
- `STAGE9-CONTENT-3200.md` — Stage 9 + live smoke;
- `QWEN-JSON-FILES.md` — `id`/`files` и безопасный манифест;
- `mini/` — PDF Chrome/Firefox, диагностика, BYOK, Qwen JSON.

## Правила

- Коммиты/теги/push — по команде владельца; релиз — в самом конце.
- `dist/`, `dist-firefox/`, `coverage/`, `artifacts/`, `tools/_*` — вне git;
  тяжёлые артефакты не коммитятся.
- Живая приёмка — только на актуальном `dist`/`dist-firefox`.
