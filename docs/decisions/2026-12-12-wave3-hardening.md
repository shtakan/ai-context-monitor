# Wave 3: устойчивость и гигиена (2026-12-12)

Статус: **выполнено.** Основание — `docs/audits/2026-12-12-project-audit.md`,
раздел 6/7.

## 1. Storage: quota-aware запись

- `utils/storage.ts` — `aiCmStorageSet(items, cb?)`: читает
  `chrome.runtime.lastError`, логирует `storage:set` через
  `aiCmDiagWarn → debugLog → console.warn`, отдаёт текст ошибки в callback.
- Заменены **все 22 runtime-вызова** `chrome.storage.local.set`:
  background (1), content (3), content-publish (3), content-archive (2),
  content-byok (1), export-manager (1), options (11).
- В content-бандле хелпер доступен classic-модулям как `aiCmStorageSet`
  (импорт в `content.ts`), в options — прямым import.
- Импорт архива сохраняет `getBytesInUse`/9 МБ-гейт и теперь различает
  ошибку записи; «готово» не показывается при quota-отказе.
- Source-gate: `tests/storage-helper.test.js` запрещает сырые
  `chrome.storage.local.set` вне `utils/storage.ts`.

## 2. Provenance: обязательный конверт fullHistory

- `core/content.ts` проверяет `hasFullHistoryEnvelope(detail)` **всегда**,
  не только под debug: `text` — строка, `count` — число, `messages` —
  массив (если есть).
- Отклонённый снимок игнорируется; одно предупреждение
  `full-history-rejected` за сессию.
- Полная схема опциональных полей остаётся в `utils/event-contracts.ts` и
  тестах.
- Threat model: страница делит `window` с MAIN-перехватчиком, поэтому
  криптографическая аутентификация CustomEvent невозможна; защита —
  валидация конверта + последующие sanity-проверки. Это осознанное
  ограничение, а не «полная защита от подделки».

## 3. Widget lifecycle

- `themeObserver`, `MediaQueryList` и `change`-handler теперь хранятся в
  `aiCmThemeObserver` / `aiCmThemeMql` / `aiCmThemeMqlHandler`.
- `aiCmWidgetTeardown()` disconnect/remove, идемпотентен, останавливает
  H25-poll и safe-bottom watcher; вызывается перед повторным `createWidget`
  и при отключении контейнера.
- Шаблон виджета (7 886 символов) не менялся.
- Новый тест `tests/widget-theme-lifecycle-h26.test.js`: повторное
  создание, disconnect, идемпотентный teardown.

## 4. Strict-core и coverage на PR

- `tsconfig.strict-core.json` + `npm run lint:strict:core`: strict для
  `utils/proactive`, `utils/event-contracts`, `utils/storage-keys`,
  `core/content-threshold-policy`, `core/content-snapshot-policy`,
  `core/platforms/**`.
- `lint.yml`: strict-core — blocking; тесты идут через
  `npm run test:coverage`, поэтому per-file floors проверяются на каждом
  PR/push (раньше — только weekly).
- `coverage.yml` остаётся weekly-отчётом и issue-трекером.

## 5. Docs / CI / зависимости

- `BUILD_INSTRUCTIONS.md`: Node 22+ (совпадает с `engines`), счётчик тестов
  заменён ссылкой на `STATE.md`, уточнено «генерирует, но не скачивает код».
- `docs/README.md` — дата примера bump; `docs/TESTS.md` — `npm ci`,
  dated-снимок помечен; `STATE.md` — статус релиза/волн.
- CI: `cache: npm`, `timeout-minutes`, `concurrency`, syntax-check `.mjs`;
  dependabot покрывает `github-actions`.
- `babel-jest` объявлен в devDependencies; неиспользуемый `@types/chrome`
  удалён; комментарий pdfjs обновлён на 6.5.438; добавлен `.nvmrc` (22).

## 6. Гейты

```text
Jest        350 suites / 5220 passed / 7 skipped
coverage    statements 86.22 %, functions 93.26 % (floors pass)
tsc         default / strict / strict-core / unused — 0
eslint      0
arch        8 rules / 255 files / 0
content     399 415 / 412 000 (headroom 12 585)
background   37 138 / 63 000 (headroom 25 862)
options      75 406 / 76 000 (headroom 594)
```

`catch` whitelist 418, console whitelists без изменений; YAML всех
workflow и dependabot валиден.

## 7. Известные ограничения

- Options headroom — **594 B**: следующая правка options требует либо
  упрощения, либо пересмотра бюджета.
- Полный Jest всё ещё печатает worker-warning из других lifecycle-тестов
  (`gsa-foreign-replay` и т.п.); это не регресс Волны 3.
- CustomEvent provenance — конверт + sanity, не аутентификация (см. §2).

## 8. Откат

Каждый блок — отдельный коммит. `aiCmStorageSet` можно заменить обратно на
`chrome.storage.local.set`; обязательный envelope — вернуть debug-гейт;
widget teardown — убрать вызовы, оставив прежнее создание.
