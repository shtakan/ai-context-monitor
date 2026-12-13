# Session handoff — hub spike and paused distribution (2026-12-13)

Статус: **релиз 2.5.1 и desktop 1.3.14 / 1.2.14 завершены; growth P0
сделан; дистрибуция поставлена на паузу по решению владельца. Hub spike
переведён на child webviews (ChatGPT + DeepSeek); следующая задача по hub —
Claude/Gemini, затем drag and drop в desktop-приложениях.** Этот файл —
источник истины для новой сессии после компактизации.

## 1. Снимок состояния

| Объект | Ветка | HEAD / тег | Версия |
|---|---|---|---|
| `ai-context-monitor-clean` | `main` | `67e8ecf`, tag `v2.5.1` → `0312d7e` | **2.5.1** |
| DeepSeek-Monitor | `main` | `d727a34`, tag `v1.3.14` | **1.3.14** |
| Google-AI-Monitor | `master` | `56aa38c`, tag `v1.2.14` | **1.2.14** |
| `ai-context-hub` (spike) | `main` | `478a340` | **0.1.0** |

- GitHub Release `v2.5.1`: 4 ассета; Chrome 3 435 858 B /
  `febc0b51…b6de`, Firefox 3 435 944 B / `5ee00215…107e`, source
  3 727 381 B / `da192330…bfae`; Release ZIP #65 success.
- AMO 2.5.1 — **опубликована**, карточка обновлена: EN/RU Summary и
  Description, категории `privacy-security` + `search-tools`, теги
  `chat, privacy, search, security`, privacy policy, homepage — лендинг,
  лицензия MIT, 5 скриншотов с подписями. Публичная статистика: **6 DAU,
  0 отзывов** — ожидаемо.
- Desktop MSI: DeepSeek 1.3.14 / `e0f215cc…`, Google 1.2.14 /
  `ffa006f9…`; rollout **100 %**, `latest.json` disabled=false.
- CI: Lint #786 (`288e53b`) — success; `Deploy site #1/#2` — success.

Гейты расширения:

```text
Jest        350 suites / 5248 passed / 7 skipped
coverage    88.6 % st / 77.32 % br / 94.03 % fn
tsc         default / strict / strict-core / unused — 0
eslint      0
arch        8 / 255 / 0
content     399 177 / 412 000
background   37 138 / 63 000
options      75 659 / 78 000
```

## 2. Что уже сделано

- Релизы 2.5.0/2.5.1; desktop 1.3.13/1.2.13 и 1.3.14/1.2.14.
- Технический аудит и Волны 1–4 закрыты:
  `docs/audits/2026-12-12-project-audit.md`,
  `docs/decisions/2026-12-12-wave{1,2,3,4}-*.md`.
- Growth-аудит: `docs/audits/2026-12-13-growth-strategy.md`.
- P0 growth:
  - README RU/EN переписаны вокруг «Never lose a long AI chat»;
  - технические детали вынесены в `docs/ARCHITECTURE.md`, `docs/QWEN.md`;
  - лендинг `site/` опубликован: <https://shtakan.github.io/ai-context-monitor/>;
  - GitHub Pages включён, workflow `.github/workflows/pages.yml`;
  - демо `site/assets/demo.gif` / `.mp4` (23 секунды, 5 платформ);
  - AMO-карточка: `docs/amo-listing.md`;
  - launch kit: `docs/launch-kit.md`;
  - черновик статьи для Хабра: `docs/habr-article.md`.

## 3. Дистрибуция — пауза

Владелец поставил дистрибуцию на паузу: публичные запуски даются тяжело.
**Не публиковать ничего без прямой команды.**

Что уже проверено:

- **HN:** Show HN временно ограничен для новых аккаунтов; пост не создан.
  Обходы не использовались.
- **Reddit r/ChatGPT:** требует comment karma > 0; у аккаунта 0.
- **Reddit r/SideProject:** пост опубликован, но удалён **site-wide
  фильтрами Reddit**, не модераторами. Ссылка непубличная. Не перепубликовать
  сразу, не использовать alt-аккаунты и накрутку.
- **Habr:** владелец зарегистрирован/вошёл как `Shtakan`; статья сохранена
  как черновик в редакторе (backup на 21:13) и в `docs/habr-article.md`.
  **Не опубликована.** Причина: низкая уверенность и шероховатости текста.
  Публикация — только по отдельной команде.
- Следующие каналы, если владелец вернётся: Product Hunt, Habr, VC.ru,
  dev.to; Reddit — позже, после истории аккаунта.

## 4. Hub spike: child webviews (сделано 2026-12-13)

Путь: `C:\Users\oleg\Desktop\~AI~\ai-context-hub`
Локальный git, HEAD `478a340` (`c6f1097` — child webviews). Не опубликован.

### Что сделано и проверено

- Базовое `tauri::window::WindowBuilder` + локальный webview `hubbar` +
  content webviews `site-chatgpt`, `site-deepseek`.
- Tauri 2.12.7 `window.add_child`, feature `unstable`.
- Переключение вкладок — show/hide webview, без навигации.
  **Проверено:** текст `persist test 123`, введённый в ChatGPT, пережил
  переход на DeepSeek и обратно.
- Верхняя панель: вкладки, активная вкладка, badge, reload. Заголовок окна
  меняется на `AI Context Hub — <site>`.
- Badge: Rust-поток каждые 800 мс читает
  `#ai-context-widget .ai-widget-text` через `eval_with_callback` и
  отправляет `hub-state` в `hubbar`. **Проверено** на локальной тестовой
  странице: 12% → 55% → 91%, цвет точки и badge меняются; работает и для
  неактивной вкладки.
- Reload: `hub_reload` перезагружает активный webview. **Проверено** на
  тестовой странице (обновилась метка `loaded: ...`).
- Remote-страницы не получают Tauri IPC: capability
  `src-tauri/capabilities/hub-bar.json` только для webview `hubbar`,
  разрешение `core:event:default`. Команды `hub_get_state`, `hub_switch`,
  `hub_reload` доступны локальной панели.
- DeepSeek показывает предупреждение «Нестандартная среда использования»;
  закрывается, форма пароля работает. ChatGPT и DeepSeek используют общий
  профиль WebView2, поэтому cookies/логины общие.
- `npm run check` — OK; `cargo check` — OK; `cargo fmt` выполнен.
- Скриншот обновлён: `docs/spike-deepseek.png` в hub-репозитории.

### Замер памяти

Три webview (hub bar + ChatGPT + локальная тестовая страница) —
**~551 MB** WebView2 working set, приложение ~27 MB, 100% scale.
Четыре реальных AI-сайта будут тяжелее; это ограничение spike.

### Ограничения

- Только ChatGPT + DeepSeek. Claude и Gemini пока не добавлены.
- Полный сценарий чата под аккаунтом не проверялся: проверены страницы
  входа и сохранение введённого текста, не отправка сообщений.
- `eval_with_callback` и `add_child` — `unstable` API Tauri.
- Нет MSI/updater/code signing, нет автотестов.
- Bundle расширения скопирован из `ai-desktop-app/ai-context-monitor`.
- Локальная панель использует `core:event:default` (listen + emit); для
  продукта сузить до listen.
- Память: ~551 MB на 3 webview; 4 сайта могут быть > 700 MB.

### Следующие шаги

1. Добавить Claude + Gemini в `SITES` и проверить логин/cookies/память.
2. Проверить badge на реальном чате с расширением, не только на тестовой
   странице.
3. Замерить 4 webview; при необходимости — lazy-load (создавать webview
   при первом открытии вкладки).
4. 5–10 тестовых пользователей: удобнее ли это вкладок браузера.
5. Только после этого — MSI/updater/signing, если владелец решит делать
   продукт.

## 5. Следующая задача после hub: drag and drop в desktop

Владелец заметил: в **DeepSeek-Monitor** и **Google-AI-Monitor** не работает
drag and drop файлов/изображений в чат; в браузере на тех же сайтах
работает. Это ближайшая задача после hub.

Пути:

- `C:\Users\oleg\Desktop\~AI~\ai-desktop-app` — DeepSeek-Monitor 1.3.14;
- `C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app` — Google-AI-Monitor
  1.2.14.

Гипотезы (не выводы, проверить):

- Tauri `dragDropEnabled` или обработчик `WindowEvent::DragDrop`
  перехватывает drop до WebView2;
- WebView2 в Tauri 2 не получает HTML5 drag events для файлов;
- различия в `additional_browser_args`, `data_directory` или `user_agent`;
- drop в contenteditable vs обычный input;
- файлы vs изображения vs текст.

План:

1. Воспроизвести на обеих сборках; записать точный сценарий (файл, тип,
   куда drop).
2. Сравнить с браузером; проверить, приходят ли `dragenter`/`dragover`/
   `drop` в страницу (DevTools/логи).
3. Проверить настройки Tauri drag-drop и обработчики окна.
4. Исправить, прогнать сценарии на обеих сборках.
5. Релиз patch — только по прямой команде владельца.

Не менять релизные приложения до завершения hub.

## 6. Правила

- Релизы, bump, теги и внешние публикации — только по прямой команде.
- Ответы по-русски; evidence — на синтетических данных, без личных данных.
- Браузер — через `bsk`; сначала `bsk status`/`doctor`.
- Не делать force-push тегов; после тега — только новый patch.
- Не использовать alt-аккаунты, накрутку и обходы блокировок.
- Большие задачи дробить; hub — bounded spike, не бесконечный продукт.
- Перед следующей компактизацией снова обновить этот handoff.

## 7. Файлы

- `STATE.md` — проверяемое состояние и метрики.
- `docs/audits/2026-12-13-growth-strategy.md` — growth-аудит.
- `docs/launch-kit.md` — черновики запусков и статус каналов.
- `docs/amo-listing.md` — AMO-карточка.
- `docs/habr-article.md` — черновик статьи для Хабра.
- `site/README.md` — лендинг и деплой.
- `C:\Users\oleg\Desktop\~AI~\ai-context-hub` — desktop-hub spike:
  `src-tauri/src/lib.rs` (child webviews + badge poller),
  `src-tauri/capabilities/hub-bar.json` (только локальная панель),
  `ui/index.html` (таб-бар), `tools/build-hub-bundle.mjs`.
- `C:\Users\oleg\Desktop\~AI~\ai-desktop-app`,
  `C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app` — релизные desktop-приложения
  (следующая задача — drag and drop).
