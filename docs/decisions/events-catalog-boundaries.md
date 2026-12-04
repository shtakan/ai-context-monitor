# Events catalog — границы применения

Дата решения: 2026-12-04. Статус: принято. Версия: 2.4.5.

## Правило

`AI_CM_EVENTS` (`utils/events.ts`) импортируют только ESM-модули, которые
собираются в общий бандл. Импорт в classic-скрипт делает его модулем и ломает
видимость глобальных функций для соседних classic-файлов; импорт в
runtime-registered classic-копию запрещён сборкой. Поэтому в этих файлах
литералы `ai-cm-*` остаются осознанно.

## Инвентаризация (2026-12-04)

Всего в перечисленных файлах: **93 уникальные пары файл/строка**, **128
вхождений**. Не все они — события: часть — id элементов, версии протокола,
ключи хранилища и имена каналов.

| Файл / группа | Пар | Почему литералы |
|---|---:|---|
| `adapters/*.ts` | 5 | classic-глобальные адаптеры; импорт сломал бы `ClaudeAdapter`/`PerplexityAdapter` в `content.ts` |
| `core/base-handler.ts` | 10 | classic-глобальный мост ISOLATED↔MAIN, загружается до `export-manager` |
| `core/export-manager.ts` | 7 | classic-глобальный экспортный модуль |
| `core/content-byok.ts` | 1 | classic-глобальный модуль; `ai-cm-byok-cache` — ключ хранилища, не событие |
| `core/aistudio-intercept.ts` | 4 | runtime-registered classic-копия MAIN-перехватчика |
| `core/deepseek-*.js` | 35 | runtime-registered classic-копии; часть строк — версии `ai-cm-deepseek-intercept-vN`, не события |
| `core/gemini-*.js` | 23 | runtime-registered classic-копии; часть строк — id элементов (`ai-cm-loader-overlay`, `ai-cm-loader-spinner`, …), не события |
| `core/pdf-bytes.ts` | 8 | runtime-registered classic-копия; здесь 6 событий PDF + имена каналов `ai-cm-pdf`/`ai-cm-pdf-local` |

## Что не мигрировать

- `ai-cm-deepseek-intercept-v*` — версии/маркеры протокола.
- `ai-cm-loader-overlay`, `ai-cm-loader-spinner`, `ai-cm-loader-label`,
  `ai-cm-loader-style` — id DOM-элементов.
- `ai-cm-byok-cache` — ключ `chrome.storage`.
- `ai-cm-pdf`, `ai-cm-pdf-local` — имена каналов/префиксы, не имена событий.

## Решение

Оставить литералы в classic- и runtime-registered-файлах. Миграция — только
при изменении архитектуры:

1. classic-адаптеры/`base-handler`/`export-manager` станут ESM-модулями;
2. сборка начнёт подставлять константы в runtime-registered classic-копии;
3. runtime-registered MAIN-копии перейдут на общий ESM-бандл.

До этого `events-catalog` architecture-lint продолжает действовать для
модулей, импортирующих `AI_CM_EVENTS`; на classic-границы правило не
расширяется, чтобы не требовать фиктивного импорта.
