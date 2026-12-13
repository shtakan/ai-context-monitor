# Session handoff — hub spike and paused distribution (2026-12-13)

Статус: **релиз 2.5.1 и desktop 1.3.14 / 1.2.14 завершены; growth P0
сделан; дистрибуция поставлена на паузу по решению владельца; следующая
задача — развитие `ai-context-hub`.** Этот файл — источник истины для новой
сессии после компактизации.

## 1. Снимок состояния

| Объект | Ветка | HEAD / тег | Версия |
|---|---|---|---|
| `ai-context-monitor-clean` | `main` | `67e8ecf`, tag `v2.5.1` → `0312d7e` | **2.5.1** |
| DeepSeek-Monitor | `main` | `d727a34`, tag `v1.3.14` | **1.3.14** |
| Google-AI-Monitor | `master` | `56aa38c`, tag `v1.2.14` | **1.2.14** |
| `ai-context-hub` (spike) | `main` | `869063d` | **0.1.0** |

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

## 4. Следующая задача: `ai-context-hub`

Путь: `C:\Users\oleg\Desktop\~AI~\ai-context-hub`
Локальный git, коммит `869063d`. Не опубликован.

### Что уже работает

- Одно окно Tauri 2.12.7 + WebView2.
- Вкладки ChatGPT / Claude / Gemini / DeepSeek.
- Общий badge в верхней панели; последние значения по сайтам хранятся в
  `window.name`.
- Кнопка сворачивания панели.
- Проверены ChatGPT, Claude, DeepSeek; Gemini показывает панель после
  согласия на cookie-модалку.
- `npm run check` — bundle + `node --check` OK; `cargo check` — OK.
- Скриншот: `docs/screenshots/hub-spike.png` в основном репозитории.

### Ограничения spike

- Переключение вкладки — переход по URL, SPA-состояние теряется.
- Badge показывает последнее значение, не live-обновления из неактивных
  вкладок.
- Нет MSI/updater/code signing, нет тестов, только 4 сайта.
- Bundle расширения скопирован из `ai-desktop-app/ai-context-monitor`;
  обновлять после релизов расширения.
- В `ai-context-hub` есть untracked `package-lock.json` — решить, коммитить
  ли его.

### План следующего spike

1. **Child webviews вместо URL-навигации.**
   - Базовое `tauri::window::WindowBuilder` + верхний локальный `Webview`
     для таб-бара + отдельный content `Webview` на каждый сайт.
   - Tauri 2.12.7: `window.add_child(...)`, API за фичей `unstable`.
     Включить `tauri = { features = ["unstable"] }` и проверить.
   - Показывать/скрывать webview, не перезагружать.
2. **Общий badge через Rust.**
   - Content webview отправляет `{site, pct}` узкой командой
     `hub_report_context`.
   - Верхний webview читает `hub_get_state`.
   - Никакого широкого IPC для remote-страниц; только узкая команда с
     валидацией.
3. **Сначала 2 вкладки:** ChatGPT + DeepSeek. Проверить логин, cookies,
   память, переключение. Потом Claude + Gemini.
4. **Минимальный UX:** таб-бар, активная вкладка, badge, reload,
   «сайт не загрузился». Без трея/хоткеев/MSI.
5. **Критерий успеха:** 4 сайта логинятся, переключение не теряет
   состояние, badge обновляется, 4 WebView2 не съедают память, 5–10
   пользователей говорят, что удобнее вкладок браузера.

### Риски

- `unstable` API Tauri может измениться.
- 4 WebView2 — память; замерить.
- ChatGPT/Claude могут блокировать встроенный WebView/логин.
- Remote-страницы + IPC — только узкие capabilities.
- Поддержка 4 сайтов + обновление bundle — отдельная работа.

## 5. Правила

- Релизы, bump, теги и внешние публикации — только по прямой команде.
- Ответы по-русски; evidence — на синтетических данных, без личных данных.
- Браузер — через `bsk`; сначала `bsk status`/`doctor`.
- Не делать force-push тегов; после тега — только новый patch.
- Не использовать alt-аккаунты, накрутку и обходы блокировок.
- Большие задачи дробить; hub — bounded spike, не бесконечный продукт.
- Перед следующей компактизацией снова обновить этот handoff.

## 6. Файлы

- `STATE.md` — проверяемое состояние и метрики.
- `docs/audits/2026-12-13-growth-strategy.md` — growth-аудит.
- `docs/launch-kit.md` — черновики запусков и статус каналов.
- `docs/amo-listing.md` — AMO-карточка.
- `docs/habr-article.md` — черновик статьи для Хабра.
- `site/README.md` — лендинг и деплой.
- `C:\Users\oleg\Desktop\~AI~\ai-context-hub` — desktop-hub spike.
- `C:\Users\oleg\Desktop\~AI~\ai-desktop-app`,
  `C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app` — релизные desktop-приложения.
