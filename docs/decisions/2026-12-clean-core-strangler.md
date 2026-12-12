# Clean core через strangler — план (2026-12-10)

Статус: **Phase 6 завершена 2026-12-12 — все платформы на registry SSOT и в
`core/<platform>/`; Phase 5 (приёмка Qwen) PASS; Phase 4 no-go**.
Инвентаризация и baseline:
[`2026-12-clean-core-phase0.md`](2026-12-clean-core-phase0.md).

## 1. Зачем

В проекте накопились структурные издержки: 68 плоских файлов `core/`,
платформенные пути продублированы в `manifest.json`, `build.mjs`,
`core/background.ts`, `tsconfig.json`, `eslint.config.mjs`, тестах и
allow-list'ах; TypeScript пришёл поздно; часть тестов — source-пины.

При этом доменная основа (interceptor → adapter → canonicalize → export),
privacy-first/offline-first, релизная дисциплина и объём тестов — сильные.
Поэтому задача не «переписать всё», а **постепенно заменить фундамент
проводки и границ**, не меняя продукт для пользователя.

## 2. Не-цели

- Новый репозиторий, новый extension ID, новый продукт.
- Big-bang перенос всех 68 файлов.
- Переписывание UI/options/privacy/export/desktop.
- Массовая замена source-пинов.
- Полная генерация `manifest.json` в первой волне.
- Изменение пользовательского поведения в Wave 1.
- Релиз/версия до приёмки пилота.

## 3. Целевая схема (пилот Qwen)

```text
core/
  qwen/                 # пилот: 4 файла переезжают сюда
    intercept.ts
    files.ts
    pagination.ts
    dualrun.ts
  platforms/
    registry.json       # SSOT: id, matches, adapter, scripts, entry, порядок
    registry.ts         # типизированная обёртка для runtime
  shared/               # позже: state/widget/base-handler/export-manager
  content/              # позже: разрез content.ts по доменам
types/
  platform.d.ts         # PlatformDescriptor / PlatformRuntime
```

Ключевой принцип: **registry — единственное место, где перечислены
платформенные пути и порядок загрузки**. `background.ts` и `build.mjs` читают
его, а не свои копии списков. `manifest.json` пока остаётся ручным для
content scripts; его генерация — отдельная волна.

## 4. Две волны

### Wave 1 — структурный фундамент (обязательная)

Платформенные каталоги + registry + registry-driven проводка + типы
дескриптора + проверки. Поведение не меняется, кроме обязательного бампа
registration id при смене `js[]`.

### Wave 2 — single extraction snapshot (R&D, может быть no-go)

Один проход extraction на снимок; `countMessages`/`getFullDialogText`/метрики
читают готовый snapshot. Это меняет поведение и производительность, поэтому
идёт после зелёной Wave 1 и с отдельным go/no-go по цифрам.

## 5. Фазы

### Phase 0 — инвентаризация и baseline (0.5–1 день)

- Зафиксировать карту Qwen-кластера: 4 файла, импорты, `js[]`, id
  регистрации, build-entry, tsconfig/eslint, тесты, catch/console-пины.
- Прогнать baseline: `npm test`, `npm run lint:arch`, `npm run dom:replay`,
  `npm run profile:adapters` (Qwen), `npm run build:prod`, `check:size`.
- Записать parity-чеклист: что должно остаться байтово/поведенчески тем же.
- Утвердить схему `registry.json` и список полей `PlatformDescriptor`.

**Выход:** этот документ + карта ссылок + baseline-цифры.
**Гейт:** схема registry и границы Wave 1 утверждены.

### Phase 1 — Qwen move-only (0.5–1 день)

- `git mv` четырёх файлов в `core/qwen/`.
- Обновить относительные импорты (`../../utils/*`, `../aistudio-dualrun`).
- `build.mjs`: путь `MAIN_INTERCEPTS`.
- `core/background.ts`: новые пути `js[]`; id `ai-cm-qwen-intercept-v4` →
  `-v5`; снять старые id (Chrome не обновляет `js[]` под старым id).
- `tsconfig.json`, `eslint.config.mjs`, `tools/architecture-lint.mjs`
  (allow-list минус 4, `MAIN_INTERCEPT_RE` на вложенный путь).
- Тесты/helpers: пути чтения, `qwen-provider-wiring` (id/пути/порядок),
  `qwen-files-module` (порядок `js[]`), catch/console-пины.
- Никакой логики, кроме путей/импортов/id.

**Гейты:** полный `npm test`, tsc, eslint, arch, build, size, catch:repin,
`dom:replay` (Qwen goldens без изменений).
**Smoke:** Qwen в Chrome — регистрация, SSE, вложения, пагинация, экспорт.
**Гейт:** move-only не дал регрессий → можно строить registry.

**Результат 2026-12-10:** выполнено. 4 файла в `core/qwen/`; id
`ai-cm-qwen-intercept-v5`; allow-list arch-lint 34; Qwen goldens 4/4;
все 343 suite / 5128 passed; Qwen profile extract 13,23 ms / count 0,22 ms /
fullText 12,21 ms / base 2,62 % — в пределах шума baseline. Chrome smoke —
на этапе приёмки после Phase 2–5 (локальный jsdom-прогон не заменяет ручную
проверку).

### Phase 2 — registry-driven проводка (1–2 дня)

- `core/platforms/registry.json`: Qwen-дескриптор (id, matches, adapter,
  scripts, entry, runAt/world, порядок, unregisterIds).
- `core/platforms/registry.ts`: generated-снимок с `PlatformDescriptor` и
  `PLATFORM_REGISTRY` без import'ов (runtime/тестовые песочницы).
- `tools/gen-platform-registry.mjs` + `npm run gen:check`: валидация файлов,
  id/matches/registrationId, порядка scripts и drift generated-файла.
- `core/background.ts`: Qwen-блок заменён циклом по registry; старые id
  снимаются по списку из дескриптора.
- `build.mjs`: `MAIN_INTERCEPTS` и runtime-список выводятся из registry.
- `tsconfig.json`: `core/qwen/**/*.ts`, `core/platforms/**/*.ts` вместо
  ручных Qwen-путей.
- `eslint.config.mjs`: актуальные Qwen/registry пути.
- Тесты: registry-валидация, `js[]`-порядок, id/scripts, generated drift;
  `gen:check` добавлен в CI lint.

**Гейт:** ни одного ручного Qwen-пути в `build.mjs`/`background.ts`;
`gen:check` в CI; Qwen-поведение и goldens прежние.

**Результат 2026-12-10:** выполнено. `registry.json` — SSOT, `registry.ts`
генерируется; background/build читают registry; allow-list arch-lint 34;
`gen:check` в `lint.yml`; Qwen goldens 4/4; все 344 suite / 5130 passed.
Chrome smoke — на этапе приёмки после Phase 5.

### Phase 3 — типизированный контракт платформы (1 день)

- `PlatformDescriptor` — generated-тип в `core/platforms/registry.ts`.
- `PlatformRegistration`/`PlatformRuntime` — `core/platforms/runtime.ts`;
  чистый descriptor → registration маппинг, без `any`-роста.
- `core/background.ts` использует `platformRuntimes(PLATFORM_REGISTRY)` и
  типизированный `registerSafe(cfg: PlatformRegistration)`; ручной литерал
  регистрации удалён.
- Контрактные тесты: drift registry, Qwen descriptor, descriptor → registration.
- Source-пины Qwen не трогали массово; только сломанные переносом/контрактом.

**Гейт:** `tsc` 0, новые типы не требуют правок продуктового поведения.

**Результат 2026-12-10:** выполнено. `runtime.ts` добавлен; background больше
не собирает `js[]`-объект вручную; `registerSafe` принимает
`PlatformRegistration`; тесты 344 suite / 5131 passed; arch 8/242/0;
background 61 799/63 000. Chrome smoke — на приёмке после Phase 5.

### Phase 4 — single extraction snapshot (2–3 дня, R&D)

Статус: **no-go 2026-12-10**. Продуктовый код не менялся.

- `ConversationSnapshot`: messages, counts, fullText, model, source, version.
- Qwen-адаптер собирает snapshot один раз; `countMessages`/
  `getFullDialogText` читают его.
- Точки `content.ts`, которые зовут `extractMessages` повторно, переводятся
  на snapshot/cache.
- Dual-run: старый и новый путь на одном DOM, сравнение K1/K2 и
  `dom:replay`; расхождение — стоп.
- Профайл до/после на 50/200/500 сообщениях; бюджет — в тест.
- Если паритет не достигается или выигрыша нет — **no-go**, старый путь
  остаётся.

**Гейт:** Qwen goldens byte-equal; perf не хуже; `profile:adapters` фиксирует
выигрыш; иначе откат.

**Результат 2026-12-10:** no-go. `tools/qwen-snapshot-spike.mjs` сравнил
legacy / существующий pass-cache / adapter snapshot на 50/200/500:
pass-cache уже даёт **1,99–2,24×** против legacy; дополнительный snapshot —
только **1,04–1,08×** и меняет семантику `countMessages` (exact вместо
приближения сверху). Оставляем `aiCmAdapterPassGet/Text`; отчёт
`docs/audits/2026-12-qwen-snapshot-spike.md`. Продуктовый код не менялся.


### Phase 5 — приёмка пилота (0.5 дня)

Статус: **пройдена 2026-12-11 — Qwen pilot PASS** (P0–P10; P4 потребовал
фикса live-вложений из тела completion-запроса). Gemini можно начинать.

- Полные гейты + Qwen DOM replay + Chrome smoke (холодный чат, длинная
  история, вложения, пагинация, экспорт, SPA-смена чата).
- Сверить тесты/покрытие/размер; записать ADR-результат.
- Обновить `STATE.md`, handoff, `ARCHITECTURE_STANDARDS.md`.

Подготовлено: `docs/acceptance/QWEN-PILOT-SMOKE.md`,
`tools/qwen-pilot-probe.js`, `tools/qwen-pilot-sw-probe.js`.
Проверка P0–P10, evidence в `acceptance/2026-12-10-qwen-pilot/`.
Итог и оговорки: раздел «Результат прогона 2026-12-11».
Хвосты: две проверки SW-пробника (ищут `.ts`-пути вместо бандла) и
`full-history-fail Not_Found`.

**Гейт:** пилот принят или остановлен с цифрами.

### Phase 6 — расширение (после приёмки)

Порядок: Gemini → DeepSeek → AI Studio → Claude/Perplexity/GSA. Один кластер
= один коммит/фаза, без big-bang. Для каждой платформы повторяются Phase 1–3;
Wave 2 — только если Qwen-пилот дал измеримый выигрыш.

**Итог (2026-12-12): завершена.** Все семь платформ переведены на registry и
в `core/<platform>/`: Qwen, Gemini, DeepSeek, AI Studio, Claude, Perplexity,
Google Search AI. Hardcoded-регистраций в `core/background.ts` не осталось
(кроме ChatGPT page-intercept); `PLATFORM_FLAT_GRANDFATHERED` пуст.
Registration id: Claude/Perplexity/GSA подняты до `-v2` из-за смены пути в
`js[]`. Детали по волнам — `2026-12-{gemini,deepseek,aistudio,claude,perplexity,gsa}-clean-core.md`;
дефекты D4/D5/D6 — `docs/audits/2026-12-1*`.

## 6. Registry: минимальная схема

```json
{
  "qwen": {
    "id": "qwen",
    "matches": ["https://chat.qwen.ai/*"],
    "adapter": "qwen-adapter",
    "registrationId": "ai-cm-qwen-intercept-v5",
    "scripts": [
      "utils/debug.js",
      "core/qwen/pagination.js",
      "core/qwen/files.js",
      "core/qwen/intercept.js"
    ],
    "entry": "core/qwen/intercept.ts",
    "runAt": "document_start",
    "world": "MAIN",
    "allFrames": false
  }
}
```

Поля могут поменяться после Phase 0; важно, что **все пути и порядок**
живут здесь.

## 7. Риски и меры

| Риск | Мера |
| --- | --- |
| Смена `js[]` под старым id не применится | Закрыто шагом 2 (2026-12-12): reconcile перерегистрирует на месте; id можно не бампать. |
| Импорты/бандлы после переноса | tsc, build:prod, size, `dom:replay`, Chrome smoke |
| Потеря Qwen-поведения | существующие 343 suite + Qwen goldens + live smoke |
| Source-пины/lines | `catch:repin`, точечная правка whitelist, не массовая |
| Registry станет новым ручным списком | `gen:check` + тесты уникальности/существования |
| Scope creep | Wave 1 только структура; Wave 2 отдельный go/no-go |
| Долгая двойная проводка | каждая фаза удаляет старый путь, без вечных флагов |

## 8. Критерии успеха пилота

- Qwen-файлы в `core/qwen/`; в build/background/tsconfig/eslint нет ручных
  Qwen-путей, кроме registry.
- Allow-list `core-platform-subdir` уменьшился на 4; новый плоский Qwen-файл
  по-прежнему падает.
- Все гейты зелёные; Qwen goldens не изменились; Chrome smoke PASS.
- `gen:check` ловит drift registry.
- Пилот уложился в таймбокс; если нет — стоп и разбор, не расширение.

## 9. Решения, которые нужны от владельца

1. Утвердить целевую схему `core/qwen/` + `core/platforms/registry.*`.
2. Утвердить, что Phase 1 (move-only) — это и есть «следующая задача по
   Qwen», то есть policy Phase 4 соблюдена.
3. Утвердить таймбокс Wave 1: 3–5 рабочих дней до приёмки пилота.
4. Решить, делать ли Wave 2 сразу или только после отдельного решения по
   perf-цифрам.

## 10. Предлагаемый первый шаг

Ничего не переносить в этом коммите. Сначала Phase 0: карта ссылок,
baseline-цифры и утверждение registry-схемы. Только после этого — move-only
Qwen одним коммитом.
