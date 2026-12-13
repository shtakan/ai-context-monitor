# Session handoff — growth audit (2026-12-13)

Статус: **релиз 2.5.1 и desktop 1.3.14/1.2.14 завершены; growth-аудит
проведён** — `docs/audits/2026-12-13-growth-strategy.md`. **P0 начат
2026-12-13:** README переписан, лендинг `site/` опубликован на GitHub Pages,
AMO-карточка подготовлена в `docs/amo-listing.md`, демо собрано, черновики
запуска — `docs/launch-kit.md`. Desktop-hub spike: `~AI~\ai-context-hub`
(4 вкладки + общий badge, коммит `1412044`). AMO-карточка обновлена
(категории, теги, privacy, EN/RU). HN Show HN временно заблокирован для
новых аккаунтов; r/ChatGPT требует comment karma > 0; r/SideProject-пост
удалён фильтрами Reddit (не модераторами). Следующие каналы — Product Hunt /
Habr / VC.ru / dev.to; Reddit — позже, после истории аккаунта. Черновик
статьи для Хабра — `docs/habr-article.md`. Дальше — 10 интервью.

## 1. Снимок состояния

| Объект | Ветка | HEAD / тег | Версия |
|---|---|---|---|
| `ai-context-monitor-clean` | `main` | `d8cea99`, tag `v2.5.1` | **2.5.1** |
| DeepSeek-Monitor | `main` | `d727a34`, tag `v1.3.14` | **1.3.14** |
| Google-AI-Monitor | `master` | `56aa38c`, tag `v1.2.14` | **1.2.14** |

- GitHub Release `v2.5.1`: 4 ассета, Release ZIP #65 success; Chrome
  3 435 858 B / `febc0b51…b6de`, Firefox 3 435 944 B / `5ee00215…107e`,
  source 3 727 381 B / `da192330…bfae`.
- AMO 2.5.1 — **на проверке** (0 errors / 5 warnings на момент загрузки).
  Владелец уведомит о смене статуса.
- Desktop MSI: DeepSeek 1.3.14 / `e0f215cc…`, Google 1.2.14 / `ffa006f9…`;
  rollout **100 %**, `latest.json` disabled=false; обновления установлены
  без ошибок.
- CI: Lint #779 (`0312d7e`) и #781 (`d8cea99`) — success.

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

- Релизы 2.5.0 (12.12) и 2.5.1 (13.12); desktop 1.3.13/1.2.13 и
  1.3.14/1.2.14; AMO 2.5.0 одобрена, 2.5.1 на проверке.
- Аудит проекта (технический) — `docs/audits/2026-12-12-project-audit.md`,
  волны 1–4 закрыты:
  - storage quota/lastError (22 сайта), обязательный fullHistory envelope,
    file-queue scoping, widget lifecycle, archive index;
  - release-гейты и lock-фикс, desktop PDF-хелпер, GSA timers;
  - SW −26 КБ, content −12 КБ; coverage-полы core; strict-core; coverage
    на PR; docs/CI/deps-гигиена.
- Решения: `docs/decisions/2026-12-12-wave{1,2,3,4}-*.md`.

## 3. Известные ограничения

- `content-model.ts` / `content-observer.ts` без coverage-полов: source-eval
  harness и stateful-DI no-go.
- Worker-warning полного Jest — teardown воркеров, `--detectOpenHandles`
  чист; non-actionable.
- Chrome Web Store / Edge Add-ons — внешний блок (оплата/регион);
  распространение: GitHub Releases + AMO.
- Options-бюджет 78 КБ, headroom 2 341; content headroom 12 823.
- `desktop:check` зелёный на 2.5.1; после следующих изменений dist снова
  разойдётся до sync.

## 4. Следующая задача: growth-аудит

**Цель:** определить дальнейшие пути развития и роста проекта, а не
очередной технический аудит.

### 4.1. Что оценить

1. **Продукт и пользователи.** Персоны и jobs-to-be-done: кто и зачем
   ставит расширение; трение при установке/настройке/экспорте; удержание;
   какие функции реально используются (issues, отзывы, AMO/GitHub).
2. **Рынок и конкуренты.** Токен-счётчики, context monitors, экспортёры
   чатов, AI-клиенты; чем отличаемся (local-only, 8 платформ, desktop).
3. **Каналы роста.** GitHub, AMO, CWS/Edge (когда разблокируются), SEO
   docs, сообщества, desktop-приложения как дистрибуция, локализация.
4. **Монетизация/устойчивость.** Бесплатно vs paid, BYOK, донаты,
   поддержка; privacy как позиционирование.
5. **Roadmap-кандидаты.** Новые платформы, аналитика по нескольким чатам,
   учёт стоимости, экспорт в Obsidian/Notion, командные сценарии,
   мобильные браузеры, API/интеграции.
6. **Технические enablers/риски.** Лимиты stores, permissions, дрейф
   сайтов, бюджеты бандлов, поддержка.

### 4.2. Метод

- Инвентаризация текущих продуктовых артефактов: README, options,
  CHANGELOG, issues, AMO-статистика, GitHub downloads.
- Веб-исследование конкурентов и каналов (websearch/webfetch; браузер —
  только для логинов/интерактива).
- Скоринг идей: impact / effort / risk / стратегическое соответствие.
- Три горизонта: 0–1 мес (quick wins), 1–3 мес, 3–6+ мес.
- Deliverable: `docs/audits/2026-12-13-growth-strategy.md` с вариантами,
  скорингом, рекомендацией и метриками проверки.

### 4.3. Вопросы владельцу (нужны до старта)

- Целевая аудитория: личный инструмент, нишевый продукт для power users
  или массовый?
- Есть ли цель монетизации/окупаемости, или это open-source проект?
- Сколько времени в неделю готовы тратить на развитие?
- Планы по CWS/Edge (оплата/регион) и локализациям?
- Насколько важны desktop-приложения как отдельный продукт?

## 5. Рабочие правила

- Релизы, bump, теги и внешние публикации — только по прямой команде.
- Ответы по-русски; evidence — на синтетических данных.
- Браузер — через `bsk`; сначала `bsk status`/`doctor`.
- Не делать force-push тегов; после тега — только новый patch.
- Большие задачи дробить и при возможности отдавать агентам.
- Перед следующей компактизацией снова обновить этот handoff.

## 6. Файлы

- `STATE.md` — проверяемое состояние и метрики.
- `docs/audits/2026-12-12-project-audit.md` — технический аудит, статусы волн.
- `docs/decisions/2026-12-12-wave4-leftovers.md` — последние технические решения.
- `PROJECT_HANDOFF.md` — долгий контекст проекта.
- Desktop: `C:\Users\oleg\Desktop\~AI~\ai-desktop-app`,
  `C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app`.
