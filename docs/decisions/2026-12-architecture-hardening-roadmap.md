# Architecture hardening roadmap (2026-12-12)

Статус: **шаги 1–3 реализованы (2026-12-12); шаги 4–6 не начаты.** Продолжение
clean-core Phase 6: платформы уже на registry и в `core/<platform>/`, но
архитектура остаётся хрупкой в известных местах.

## Что уже снижает хрупкость

- `core/platforms/registry.json` — SSOT регистраций, `registry.ts` генерируется.
- Типизированный `PlatformRuntime` (`platformRuntimes()`), `gen:check` в CI.
- Платформы в подкаталогах, `MAIN_INTERCEPTS` из registry.
- ESLint ESM-список выводится из registry (2026-12-12).
- Behavior-only gate и контрактные тесты.

## Неустранимые внешние риски

- DOM/внутренние API сайтов меняются без предупреждения (виртуализация,
  A/B-разметка, смена эндпоинтов).
- Тайминги SPA/гидрации (D4–D6 — живые примеры).
- MV3: сон service worker, `registerContentScripts`, лимиты бандла.

Цель — не «неуязвимость», а **устойчивость к изменениям**: явные контракты, SSOT,
маленький радиус поражения, быстрый откат.

## Шаги (по возрастанию риска)

| # | Шаг | Что даёт | Риск | Оценка |
|---|---|---|---|---|
| 1 ✅ | Генерация `manifest.json` из registry | Убирает последний ручной дубль путей (content_scripts matches, host_permissions; MAIN js[] уже из registry) — `docs/decisions/2026-12-manifest-from-registry.md` | низкий | 0.5–1 день |
| 2 ✅ | Reconciliation регистраций | Идемпотентная сверка id/`js[]`, авто-снятие старых id, меньше «забыли бампнуть v2» — `docs/decisions/2026-12-platform-registration-reconciliation.md` | низкий | 1 день |
| 3 ✅ | AST-гейты вместо line-пинов | Правки перестают двигать whitelists; проверки привязаны к конструкциям — `docs/decisions/2026-12-ast-source-gates.md` | средний | 1–2 дня |
| 4 | Content ESM-strangler | Явные импорты вместо общего лексического скоупа; нет коллизий имён, лучше типы, возможен tree-shaking | высокий | 3–5 дней, по модулям |
| 5 | Lazy-загрузка платформ | content-бандл меньше 409 КБ, быстрее старт на чужих сайтах | высокий (MV3 dynamic import, web_accessible) | 2–4 дня |
| 6 | Схемы сообщений/событий | Валидация на границе MAIN↔ISOLATED, ловим дрейф контрактов | средний | 1–2 дня |

## Рекомендованный порядок

1. **Сейчас: №4–5 — R&D-волны.** №1–3 закрыты (2026-12-12). Только с замерами
   и правом на no-go (прецедент — Phase 4 single snapshot). Для №4 идти по швам:
   `utils/export`, `utils/metrics`, `utils/messages`, затем `content-*.ts`,
   `content.ts` последним. Classic MAIN-перехватчики остаются classic
   (контракт `with`/shared globals).
2. **По желанию: №6.** Схемы сообщений/событий на границе MAIN↔ISOLATED —
   если дрейф контрактов станет заметен.

## Критерии приёмки для №1 (выполнены 2026-12-12)

- `manifest.json` (Chrome) и Firefox-манифест собираются из `registry.json`;
  ручные списки путей удалены (matches/host_permissions; content js[] — шаг 4).
- `gen:check` ловит drift манифеста так же, как drift `registry.ts`.
- Поведение не меняется: Jest, tsc (default/strict/lint:unused), lint:arch,
  build/build:prod, size — зелёные; регистрации 7 платформ на месте.
- Откат: один коммит, без изменения runtime-id.

## Критерии приёмки для №3 (выполнены 2026-12-12)

- Catch/console whitelists используют `<scope>#<kind>#<ordinal>`, а не номера строк.
- Сдвиг строк не меняет ключи и не требует re-pin.
- Добавление/удаление сайта или смена конструкции валит гейт и требует ревью.
- Старые `@1`-фикстуры мигрируют в `@2` идемпотентно.

## Критерии приёмки для №2 (выполнены 2026-12-12)

- Повторный запуск сверки на неизменённом registry не вызывает
  register/unregister (идемпотентность).
- Изменение `js[]`/`matches`/`runAt`/`world`/`allFrames` под тем же id
  перерегистрирует платформу, а не пропускает её.
- Старые versioned-id снимаются даже без явного `unregisterIds`.
- Чужие id (PDF-хелпер, ChatGPT page-intercept) не затрагиваются.

## Ссылки

- `docs/decisions/2026-12-clean-core-strangler.md` — исходный план и Phase 6.
- `docs/decisions/2026-12-manifest-from-registry.md` — шаг 1: источники,
  reconcile-контракт, что не генерируется.
- `docs/decisions/2026-12-platform-registration-reconciliation.md` — шаг 2:
  план сверки, интеграция в background, что не входит.
- `docs/decisions/2026-12-ast-source-gates.md` — шаг 3: ключи, схемы @1→@2,
  инструменты, что осталось line-based.
- `docs/audits/2026-12-qwen-snapshot-spike.md` — пример no-go.
- `docs/decisions/2026-12-txt-role-markers.md`, `docs/audits/2026-12-12-model-catalog-audit.md`
  — решения этой сессии.
