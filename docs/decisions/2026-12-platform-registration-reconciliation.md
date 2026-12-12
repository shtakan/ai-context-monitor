# Platform registration reconciliation (2026-12-12)

Статус: **реализовано (шаг 2 architecture hardening).** Ручной бамп
`registrationId` при изменении `js[]` больше не обязателен: background сверяет
существующую регистрацию с descriptor и перерегистрирует её на месте.

## Проблема

MV3 не перечитывает `js[]`/`matches` у уже зарегистрированного id. Старый код
`ensureInterceptor()`:

- пропускал платформу, если её `registrationId` уже есть в
  `getRegisteredContentScripts()` — даже если `js[]` устарел;
- снимал `unregisterIds` только когда нового id ещё не было;
- мог оставить старые id навсегда, если новый id уже зарегистрирован.

Отсюда правило «любая правка `scripts[]` требует нового `registrationId`» и
риск «забыли бампнуть».

## Политика

`core/platforms/reconcile.ts` — чистые функции без chrome API:

- `sameRegistration(existing, desired)` сравнивает `id`, `matches`, `js`,
  `runAt`, `world`, `allFrames` (учитывая MV3-дефолты `document_idle` и
  `ISOLATED`);
- `planPlatformReconcile(runtime, existingById)` возвращает план:
  - `ok` — всё совпадает, ничего не делать;
  - `created` — регистрации нет, зарегистрировать;
  - `updated` — id есть, но поля разошлись: снять этот id и зарегистрировать заново;
  - `cleaned` — регистрация совпадает, но остались старые id: снять только их.

Старые id вычисляются из двух источников:

1. `descriptor.unregisterIds` (явный список);
2. versioned-родственники текущего id: база `ai-cm-qwen-intercept` и
   `ai-cm-qwen-intercept-vN` для любого N, кроме текущего. Суффиксы вроде
   `-v5-backup` не считаются.

Это идемпотентно: повторный прогон на уже сверенном состоянии даёт `ok` и не
вызывает `register/unregister`. Если новый id зарегистрирован, а старый
остался, старый снимается при следующем старте SW.

## Интеграция

`core/background.ts`:

1. один раз получает `getRegisteredContentScripts()` и строит карту `id → script`;
2. для каждой платформы вызывает `planPlatformReconcile()`;
3. применяет план: `unregisterSafe(plan.unregister)` → `registerSafe(...)`;
4. обновляет карту, чтобы следующие платформы видели актуальное состояние;
5. пишет в `debugLog` только реальные изменения (`зарегистрирован`,
   `перерегистрирован`, `сняты устаревшие id`), не шумит на каждом старте.

`registerSafe()` остаётся страховкой от `Duplicate script ID`. `unregisterSafe()`
не считает отсутствие старых id ошибкой (чистая установка).

## Что не входит

- PDF-хелпер (`ai-cm-pdf-bytes-v1`) и ChatGPT page-intercept
  (`ai-cm-page-intercept`) — стабильные hardcoded id, не платформы registry;
  их сверка не менялась.
- Уже открытые вкладки не перезагружаются: новая регистрация действует на
  будущие инъекции; для уже внедрённого classic-скрипта нужен reload страницы.
- Платформа, полностью удалённая из registry, не снимается автоматически,
  если её id не попал в `unregisterIds` другой платформы. Это отдельный
  сценарий (retired platforms), текущим шагом не покрыт.

## Тесты

`tests/platform-reconcile.test.js` — 17 сценариев: идентичность, изменение
`js[]`/`matches`/`runAt`/`world`/`allFrames`, создание, очистка старых id,
авто-снятие не перечисленного в `unregisterIds` versioned-id, защита чужих id и
суффиксов, одновременное изменение и очистка; отдельный блок проверяет порядок
применения `unregister → register` на фейковом io.

Полные гейты: Jest, tsc (3 варианта), ESLint, architecture-lint, build,
build:prod, check:size — зелёные. Background: 62 224 / 63 000 (headroom 776).

## Откат

Один коммит: вернуть старый цикл `if (ids.indexOf(...)) continue` в
`core/background.ts`, удалить `core/platforms/reconcile.ts` и его тест,
восстановить line-пины catch/console. Runtime-id не меняются.
