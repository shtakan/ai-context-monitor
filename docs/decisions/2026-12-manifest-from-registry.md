# Manifest generation from platform registry (2026-12-12)

Статус: **реализовано (шаг 1 architecture hardening).** Поведение расширения не
меняется; меняется только источник истины для двух списков манифеста.

## Что генерируется

Из `core/platforms/registry.json` выводятся ровно две секции `manifest.json`:

| Секция | Источник |
|---|---|
| `host_permissions` | `platform.matches` (или `platform.contentMatches`), `manifestExtras.contentScriptMatches`, `manifestExtras.hostPermissions` |
| `content_scripts[0].matches` | `platform.matches` (или `platform.contentMatches`), `manifestExtras.contentScriptMatches` |

Генератор: `tools/gen-manifest.mjs`. Отдельной npm-команды нет:
`npm run gen:platforms` обновляет оба артефакта — `registry.ts` и `manifest.json`.

## Почему понадобились дополнительные поля

- **`platform.contentMatches`** — контент-скрипт и MAIN-регистрация могут
  матчиться по-разному. Пример: Google Search AI. MAIN-перехватчик
  регистрируется на `https://www.google.com/*` (перехват `udm=50`), а
  ISOLATED-контент-скрипт должен работать только на `/search*`, иначе он
  инжектится на весь Google. Без поля пришлось бы держать ручной список в
  манифесте. `host_permissions` следуют `contentMatches`; если динамической
  регистрации нужен более широкий host, его добавляют явно в
  `manifestExtras.hostPermissions`.
- **`manifestExtras.contentScriptMatches`** — сайты с контент-скриптом, но без
  динамической платформенной регистрации. Сейчас это ChatGPT
  (`core/page-intercept.ts` регистрируется отдельным блоком в
  `core/background.ts`).
- **`manifestExtras.hostPermissions`** — хосты, нужные расширению, но не
  являющиеся платформами. Сейчас это BYOK-эндпоинт
  `https://generativelanguage.googleapis.com/*` (в Firefox-сборке снимается
  `build.mjs`).

## Порядок и reconcile-контракт

Генератор не сортирует списки и не переставляет существующие элементы:

1. элементы, которые есть и в манифесте, и в registry, сохраняют текущий порядок;
2. новые элементы из registry добавляются в конец;
3. элементы, которых в registry больше нет, удаляются.

Это идемпотентно (`reconcile(reconcile(x)) === reconcile(x)`), даёт минимальный
diff при добавлении платформы и не меняет порядок разрешений при обычных
прогонах. `--check` сравнивает результат reconcile с текущим манифестом и
падает при любом расхождении.

## Что НЕ генерируется (сознательно)

- `content_scripts[0].js` — это порядок склейки content-бандла, а не список
  платформ. Он остаётся в манифесте до шага 4 (content ESM-strangler).
- `background`, `permissions`, `action`, `icons`, `browser_specific_settings`,
  `version` и остальные статические поля — ими управляют сборка, релизный bump
  и AMO-требования, а не registry.
- `dist/manifest.json` и `dist-firefox/manifest.json` — артефакты `build.mjs`.
  Chrome-манифест получает переписанные `content_scripts[0].js` и
  `background.service_worker`; Firefox-манифест дополнительно возвращает
  `browser_specific_settings`, снимает BYOK-host и `offscreen`. Оба артефакта
  наследуют сгенерированные секции из корневого `manifest.json`.

## Гейты и команды

```powershell
npm run gen:platforms   # registry.ts + manifest.json
npm run gen:check      # drift обоих артефактов (CI: lint.yml)
```

`gen:check` — два шага: `gen-platform-registry.mjs --check` и
`gen-manifest.mjs --check`. Оба должны печатать `OK`.

## Как добавить платформу

1. Добавить запись в `core/platforms/registry.json` (`matches`, при
   необходимости `contentMatches`, `scripts`, `entry`, `registrationId`,
   `unregisterIds`).
2. Если у сайта есть контент-скрипт без динамической регистрации — добавить
   паттерн в `manifestExtras.contentScriptMatches`.
3. Если нужен не платформенный хост — добавить его в
   `manifestExtras.hostPermissions`.
4. `npm run gen:platforms` — обновятся `registry.ts` и `manifest.json`.
5. `npm run check:permissions` — осознанно подтвердить новый host.

## Приёмка

- `gen:check` — `platforms=7`, `matches=9`, `hosts=10`, drift отсутствует.
- Содержимое `manifest.json` не изменилось (генератор — no-op на текущем registry).
- Тесты `tests/platform-registry.test.js` проверяют: списки выведены из registry,
  Google Search имеет узкий content match, ChatGPT/BYOK присутствуют,
  `missing`/`stale` пусты.
- Полные гейты: Jest, tsc (3 варианта), ESLint, architecture-lint, build,
  check:size — зелёные.

## Откат

Один коммит: вернуть `manifest.json` и удалить `tools/gen-manifest.mjs`,
`manifestExtras`/`contentMatches` из registry и два шага из `gen:check`.
Runtime-id и регистрации не затрагиваются.
