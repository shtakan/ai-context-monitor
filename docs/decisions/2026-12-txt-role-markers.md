# TXT-экспорт: роли `USER:`/`ASSISTANT:` для всех платформ

Дата: 2026-12-12. Статус: **принято и реализовано** (решение владельца, вариант A).

## Решение

`TXT_ROLE_MARKER_SITES` расширен до всех поддерживаемых платформ:

```text
qwen, gemini, deepseek, chatgpt, claude, perplexity, aistudio, google_search
```

Каждый блок TXT начинается строкой роли, между блоками — пустая строка:

```text
USER:
вопрос

ASSISTANT:
ответ
```

## Что НЕ меняется

- **MD-контракт:** `### USER`/`### ASSISTANT` остаются только у Qwen
  (`isMdRoleMarkerHistory()`); Gemini/DeepSeek/остальные продолжают получать
  `## Пользователь`/`## Ассистент`.
- **`hiddenReasoning` в TXT** подмешивается только у Qwen (прежнее поведение);
  у прочих — только реальное поле `reasoning` и его секции.
- История без `site` (ручной путь до заполнения) — прежний «эталон» без ролей.
- Контейнер-чистка и порядок сообщений не менялись.

## Тесты

Обновлены пины, которые фиксировали легаси-формат:
`qwen-export-o36`, `qwen-o7-reasoning-toggle`, `qwen-reasoning-export-o37`,
`d-o41-reasoning-auto-on`, `gemini-source-tier`, `deepseek-o7-hidden-export`,
`inv-i3-export-projection`, `print/options-export-txt`, `claude-export-md-roles`.

Полный jest — 345/345. Evidence G7 для AI Studio/Claude/Perplexity/GSA
помечены как «legacy at capture time» (до расширения списка).

## Почему так

TXT — основной формат «скормить чат модели»; без ролей модель не видит, где
реплика пользователя, а где ответ. Остальные платформы уже получили роли
(Gemini/DeepSeek — 2026-12-11), теперь формат единый. MD и JSON не тронуты,
поэтому старые парсеры MD/JSON не ломаются.
