# AI Context Monitor
**Русский** | [English](README.en.md)

**Не теряйте длинные AI-чаты.**
AI Context Monitor предупреждает, когда контекстное окно заполняется, и автоматически сохраняет полную переписку — в ChatGPT, Claude, Gemini, DeepSeek и ещё четырёх сервисах. Локально: без аккаунта, сервера и телеметрии.

![Демо AI Context Monitor](site/assets/demo.gif)

**Установить:** [Firefox](https://addons.mozilla.org/firefox/addon/ai-context-monitor/) · [Windows desktop](https://github.com/shtakan/deepseek-monitor-desktop/releases) · [Chrome / Edge ZIP](https://github.com/shtakan/ai-context-monitor/releases) · [Сайт](https://shtakan.github.io/ai-context-monitor/)

> **Версия 2.5.1.** Патч после аудита 2.5.0: устойчивость storage, строгий конверт истории, lifecycle виджета, индекс архивов, общие retry/stream-хелперы. Разрешения не менялись. Подробности — [CHANGELOG.md](CHANGELOG.md).

## Возможности

- **Автосохранение до переполнения.** Когда чат доходит до порога, полная история один раз скачивается в `txt` или `md` — после загрузки всей переписки.
- **Живой бейдж контекста.** Заполнение, токены / лимит и имя модели — в углу страницы.
- **8 платформ, один инструмент.** ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Google Search AI, Google AI Studio и Qwen.
- **Local-only по умолчанию.** Без аккаунта, бэкенда и аналитики. Чаты и настройки остаются в браузере.
- **Загрузчик полной истории.** Подтягивает весь диалог в фоне — прокручивать вручную не нужно.
- **Опциональный точный подсчёт.** Свой ключ Gemini API (BYOK) для официального `countTokens`.

## Установка

### Firefox

[AI Context Monitor на Mozilla Add-ons](https://addons.mozilla.org/firefox/addon/ai-context-monitor/) — нажмите **Add to Firefox**. Установка в один клик и автоматические обновления.

### Chrome / Edge (вручную)

Chrome Web Store и Edge Add-ons недоступны автору (оплата / страновой блок). Chromium-сборка ставится вручную:

1. Скачайте `ai-context-monitor-v2.5.1.zip` со [страницы релиза](https://github.com/shtakan/ai-context-monitor/releases/tag/v2.5.1).
2. Распакуйте архив в любую папку.
3. Откройте `chrome://extensions` или `edge://extensions`.
4. Включите **Режим разработчика**.
5. Нажмите **Загрузить распакованное расширение** и выберите папку.

> **Обновление:** скачайте новый ZIP и повторите шаги 2–5 или нажмите **Обновить** на карточке расширения.

### Windows desktop

Два desktop-приложения на Tauri со встроенным расширением и автообновлением:

- [DeepSeek-Monitor](https://github.com/shtakan/deepseek-monitor-desktop/releases)
- [Google-AI-Monitor](https://github.com/shtakan/google-ai-monitor/releases)

MSI не подписан Authenticode, поэтому Windows может показать **Unknown publisher** / SmartScreen; выберите **More info → Run anyway**. Обновления подписаны minisign и проверяются перед установкой.

## Microsoft Edge (Chromium)

Расширение рассчитано на Manifest V3 и использует только кроссбраузерные `chrome.*` API, поэтому работает в Microsoft Edge без изменений. Edge Add-ons недоступен автору (страновой блок); используйте ручную установку выше или desktop-приложение со встроенным расширением.

## Скриншоты

**ChatGPT — живой бейдж контекста**
![ChatGPT — живой бейдж контекста](docs/screenshots/chatgpt-red.png)

**Claude — индикатор контекста (Sonnet / Opus / Haiku, окно 200K)**
![Claude — индикатор контекста](docs/screenshots/claude.png)

**Gemini — живой бейдж контекста**
![Gemini — живой бейдж контекста](docs/screenshots/gemini-yellow.png)

**Попап Google Search AI — бейдж и попап расширения**
![Попап Google Search AI](docs/screenshots/google-search-popup.png)

**Perplexity — перехват треда и потока ответов (Sonar / Sonar Pro)**
![Perplexity — перехват треда](docs/screenshots/perplexity.png)

## Приватность

Всё остаётся локально: без телеметрии, аналитики и сбора данных. Единственные исходящие запросы идут к самим чат-сайтам и, опционально, к Gemini API с вашим ключом. Полная политика: [privacy/privacy.html](privacy/privacy.html).

## FAQ

**Расширение отправляет чаты куда-нибудь?** Нет. Парсинг, подсчёт и экспорт работают в браузере.

**С какими тарифами это работает?** С бесплатными и платными веб-тарифами. Бейдж читает страницу; модель и лимит можно задать вручную, если автоопределение ошиблось.

**Что происходит, когда контекст заполнен?** Бейдж становится красным. Если включён автоэкспорт, полный чат один раз сохраняется на вашем пороге.

**Зачем нужны разрешения?** `storage` хранит настройки и историю; `scripting` регистрирует перехватчики на странице; `notifications` показывает предупреждения о пороге. Host permissions ограничены поддерживаемыми AI-сайтами.

**Это бесплатно?** Да, лицензия MIT. Исходный код на GitHub.

## Архитектура

```
MAIN world interceptors (fetch/XHR)
        |  CustomEvents
        v
ISOLATED content script  -->  badge / auto-export / invisible loader
        |
        v
service worker (core/background.js)
```

Коротко: адаптеры платформ перехватывают ответы самих сайтов, content script хранит состояние и рисует бейдж, service worker выполняет фоновые задачи. Подробности: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Подсчёт Qwen: [docs/QWEN.md](docs/QWEN.md).

## Тесты

```bash
npm test
```

Запускает Jest — **as of v2.2.0 (2026-11-24): 300 suites / 4653 tests**, зелёный в CI. Счётчики — датированный снимок; актуальные числа печатает `npm test`. Подробности: [docs/TESTS.md](docs/TESTS.md).

## Лицензия

[MIT](LICENSE)

## Отказ от ответственности

Проект не связан с Google, OpenAI, Anthropic, DeepSeek, Perplexity или любой другой упомянутой компанией, не одобрен и не спонсируется ими. Все названия продуктов и товарные знаки принадлежат их соответствующим владельцам.

## Демо

[Смотреть полное демо-видео (MP4, 31 МБ)](https://github.com/shtakan/ai-context-monitor/releases/download/v2.0.13/ai-context-monitor-demo-v2.0.13.mp4) — хранится в ассетах релиза `v2.0.13`.
