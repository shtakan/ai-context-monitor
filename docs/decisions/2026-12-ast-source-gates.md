# AST source gates (2026-12-12)

Статус: **реализовано (шаг 3 architecture hardening).** Whitelists молчаливых
catch и bare console.* больше не пинятся по `file:line`; сдвиг строк не требует
re-pin. Проверяемые конструкции и их количество остались прежними.

## Проблема

Три source-гейта хранили адреса сайтов как номера строк:

- `tests/fixtures/catch-whitelist.json` — 419 молчаливых catch в 51 файле;
- `tests/fixtures/console-log-allow.json` — 51 сайт;
- `tests/fixtures/console-allow.json` — 12 сайтов.

Любая вставка кода выше сдвигала строки. `tools/repin-catch-whitelist.mjs`
перенумеровывал whitelist по порядку, console-allowlists правились вручную.
Проверяемая конструкция при этом не менялась — рос только шум правок.

## Ключ сайта

`tools/ast-sites.cjs` (Babel parser, devDependency `@babel/parser`) строит ключ:

```text
<scope>#<kind>#<ordinal>
```

- `scope` — цепочка именованных функций/классов/объектов от корня файла
  (`<top>` для верхнего уровня), например `ClaudeAdapter/detectModel` или
  `__bind/dumpHistorySnapshot`;
- `kind` — тип сайта:
  - catch: `catch-empty` / `catch-noop`;
  - console: `console.log` / `console.info` / `console.debug` /
    `console.warn` / `console.computed`;
- `ordinal` — порядковый номер сайта этого kind внутри scope.

Сдвиг строк ключ не меняет. Добавление/удаление сайта в том же scope, переезд в
другую функцию, смена `empty ↔ noop` или метода console меняют ключ — гейт
требует осознанного ревью. Это ratchet, а не ослабление.

## Схемы

`catch-whitelist.json`, `console-log-allow.json`, `console-allow.json`:

- `@1` — исторические `groups[].lines[]`;
- `@2` — `groups[].keys[]` (текущие).

Миграция автоматическая: первый запуск инструмента на `@1` сопоставляет каждую
строку с AST-сайтом и пишет `@2`. Дальше инструменты только проверяют; при
семантическом drift они падают и **не переписывают** whitelist, чтобы не потерять
`reason`.

## Инструменты

```powershell
node tools/repin-catch-whitelist.mjs [--check] [--json]
node tools/repin-console-allow.mjs --gate log|warn|all [--check] [--json]
```

Оба возвращают 0 на согласованном дереве, 1 — на drift/ошибке. `--check` ничего
не пишет. `npm run catch:repin` по-прежнему вызывает первый инструмент;
`bump-version` использует его как проверку.

## Что осталось line-based

- `tests/catch-hygiene.test.js` — baseline пустых catch вне whitelist
  (`options/`, `print/`) и identity-replace в `print/print.ts`: это не whitelist
  сайтов, а независимые детекторы;
- source-пины в тестах (`expect(source).toContain(...)`) — они не используют
  номера строк;
- отдельные helper-скрипты и probe-тесты, где номер строки — часть контракта
  (`tests/helpers/...`, `PDF`-срез `background.ts`). Их перевод — отдельная
  задача, если понадобится.

## Приёмка

- AST-сканер даёт ровно те же 419 catch в 51 файле, что и прежний лексер;
  console: 51 log-сайт и 12 warn-сайтов.
- Сдвиг строк (добавление `\n\n` в начало источника) не меняет ключи —
  проверено тестами catch-hygiene / no-bare-console-log / no-bare-console-warn
  и `repin-console-allow --check` на временном дереве.
- Добавленный catch/console-сайт валит инструмент и не переписывает whitelist.
- `@1 → @2` миграция идемпотентна: повторный запуск — `OK (no changes)`.
- Полные гейты: Jest, tsc (3 варианта), ESLint, architecture-lint, build,
  build:prod, check:size — зелёные.

## Откат

Один коммит: вернуть `@1`-фикстуры и прежние `repin`/console-тесты, удалить
`tools/ast-sites.cjs`, `tools/repin-console-allow.mjs` и зависимость
`@babel/parser`. Runtime-код не затрагивался.
