# Архитектура

Гибридный конвейер сбора данных:

```
MAIN world interceptors (fetch/XHR)
        |  CustomEvents
        v
ISOLATED content script  -->  badge / auto-export / invisible loader
        |
        v
service worker (core/background.js)
```

- Адаптеры платформ (`adapters/*`) перехватывают сетевые ответы в MAIN-мире и передают полные сетевые снимки через CustomEvents в контент-скрипт ISOLATED (`core/content.js`), который хранит состояние, отрисовывает бейдж, запускает автоэкспорт и выполняет невидимый загрузчик истории; фоновые задачи обрабатывает service worker.
- Сборка текста экспорта находится в `utils/export-text-builders.js`; построение справочного/контекстного текста — в `utils/buildReferenceText.js`.

