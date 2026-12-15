# Живой замер UI-аудит #14 — скроллбар и `position: fixed`

Дата: 2026-12-15. Статус: **#14 закрыт без кода** — премиса про перекрытие
скроллбара живым замером не подтверждена.

## Что проверялось

Находка #14 (`docs/UI_AUDIT_QWEN_2026-09-28.md`): «Индикатор может перекрывать
скроллбар или fixed-элементы справа внизу»; рекомендация аудита —
`right: calc(12px + var(--acm-scrollbar-width, 0px) + env(safe-area-inset-right, 0px))`,
где ширину скроллбара предлагалось считать как
`innerWidth - documentElement.clientWidth`.

Текущее правило виджета (`core/widget.ts`):
`#ai-context-widget { position: fixed; bottom: var(--acm-safe-bottom, 24px); right: 24px; ... }`.

Гипотеза для проверки: `position: fixed; right: 24px` в Chrome и Firefox на
Windows при классическом вертикальном скроллбаре оставляет зазор до скроллбара,
а не уходит под него.

## Метод

- bsk 0.7.0 (daemon 0.7.0 / protocol 2.1), два подключённых браузера:
  Chrome 158.0.0.0 (`b34e2b84`) и Firefox 162.0 (`ad6999b7`).
- Страница `https://example.com/`, в неё через `bsk evaluate` добавлен
  div высотой `300vh` (классический вертикальный скроллбар) и probe-div:
  `position: fixed; right: 24px; bottom: 24px; width: 64px; height: 64px`
  (геометрия индикатора `.ai-widget-circle`; `pointer-events: none`).
- Измерено: `window.innerWidth/innerHeight`, `documentElement.clientWidth/clientHeight`,
  `getBoundingClientRect()` probe, `getComputedStyle(probe).position`.
  Скриншоты не сохранялись, данные аккаунтов и текст чатов не использовались;
  сессии bsk закрыты после замера.

## Результаты

| Браузер | position | innerWidth | clientWidth | scrollbar (inner−client) | rect.left | rect.right | rect.top | rect.bottom | clientWidth − rect.right | innerWidth − rect.right |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chrome 158 | fixed | 1214 | 1199 | 15 | 1111 | 1175 | 767 | 831 | **24** | 39 |
| Firefox 162 | fixed | 1060 | 1046 | 14 | 958 | 1022 | 665 | 729 | **24** | 38 |

- В обоих движках `rect.right = clientWidth − 24px`: `position: fixed`
  отсчитывается от layout viewport, который классический скроллбар не включает.
  Между индикатором и полосой прокрутки остаётся ровно 24 px.
- `innerWidth − rect.right` = 24 + ширина скроллбара (39 / 38 px) — это
  подтверждает, что рекомендация аудита `12px + scrollbarWidth` сдвинула бы
  индикатор ещё левее от скроллбара, а не устранила бы перекрытие.
- `dpr = 1`, `visualViewport.scale = 1` (масштаб 100 %); на десктопе
  `env(safe-area-inset-right) = 0`. Расширение десктопное; overlay-скроллбар
  места не занимает и перекрывать его нечем.

## Вывод и границы

- **Скроллбар:** перекрытие не воспроизводится; код не меняется,
  `--acm-scrollbar-width` не вводится. Root-строка `right: 24px` остаётся под
  существующими пинами (`tests/widget-collision-a11y-uiaudit.test.js:422`,
  `tests/widget-no-edge-mode.test.js:45`).
- **Fixed-элементы справа внизу:** вертикальная коллизия с полем ввода и
  кнопкой отправки уже закрыта `Critical #1` (расчёт `--acm-safe-bottom`).
  Накладка на произвольный фиксированный контент конкретного сайта в этой
  сессии не воспроизводилась и не проверялась; это свойство плавающего
  индикатора, а не скроллбара.
- Итог: #14 закрыт без кода 2026-12-15; открытых подтверждённых находок
  UI-аудита 2026-09-28 не осталось (вне рамок — примечание про шесть
  `<label>` без `for` в `options/options.html`, требующее отдельного решения
  владельца).
