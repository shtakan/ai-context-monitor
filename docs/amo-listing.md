# AMO listing copy — AI Context Monitor 2.5.2

Готовый текст для карточки Mozilla Add-ons. **Не публиковать без проверки
владельца.** После публикации лендинга privacy URL должен указывать на
`https://shtakan.github.io/ai-context-monitor/privacy/`.

## Name

`AI Context Monitor`

## Summary (EN, up to ~250 chars)

Never lose a long AI chat: see how full the context window is, get warned before it overflows, and auto-save the full conversation. Local-only, 8 AI platforms.

## Summary (RU, up to ~250 chars)

Не теряйте длинные AI-чаты: смотрите заполнение контекста, получайте предупреждение до переполнения и автосохранение полной переписки. Локально, 8 платформ.

> Copy the text without surrounding backticks; AMO stores them literally.

## Description (EN)

```
AI Context Monitor is a local-only browser extension for people who use AI chat web apps for real work.

Long conversations do not fail loudly. The model quietly loses the beginning, the answer drifts, and the useful part is gone. AI Context Monitor makes the limit visible and saves the conversation before that happens.

WHAT IT DOES
• Live context badge: percent, tokens / limit and model name in the corner of the page.
• Auto-export at your threshold: the full history is downloaded once as TXT or Markdown, after the complete conversation has loaded.
• Full-history loader: fetches the whole chat in the background, no manual scrolling.
• 8 platforms: ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Google Search AI, Google AI Studio and Qwen.
• Optional exact counting: add your own Gemini API key (BYOK) to use the official countTokens API. Chrome and Edge builds only; the Firefox build uses the local estimator.
• Desktop apps for Windows: DeepSeek-Monitor and Google-AI-Monitor bundle the extension and update automatically.

PRIVACY
• No account, no developer backend, no telemetry, no analytics.
• Parsing, counting and export run in your browser.
• History and settings stay in browser storage; you can delete them at any time.
• The only outbound requests go to the AI sites you have open and, optionally, to the Gemini API with your own key.

PERMISSIONS
• storage — settings and history.
• scripting — registers the page interceptors on the supported AI sites.
• notifications — optional threshold warnings.
• Host permissions are limited to the supported AI sites. No <all_urls>, no optional hosts.

SUPPORTED BROWSERS
• Firefox 140+ (this listing).
• Chrome / Edge: manual ZIP install from GitHub Releases; the stores are unavailable to the author.
• Windows desktop: MSI with the extension bundled.

OPEN SOURCE
MIT license. Source code and build instructions:
https://github.com/shtakan/ai-context-monitor

This project is not affiliated with, endorsed by, or sponsored by Google, OpenAI, Anthropic, DeepSeek, Perplexity, or any other company mentioned. All product names and trademarks belong to their respective owners.
```

## Description (RU)

```
AI Context Monitor — локальное расширение для тех, кто использует AI-чаты для реальной работы.

Длинные диалоги ломаются незаметно: модель теряет начало, ответ уходит в сторону, а полезная часть исчезает. Расширение показывает предел контекста и сохраняет переписку до того, как это произойдёт.

ЧТО ДЕЛАЕТ
• Живой бейдж контекста: процент, токены / лимит и имя модели в углу страницы.
• Автоэкспорт на вашем пороге: полная история один раз скачивается в TXT или Markdown — после загрузки всей переписки.
• Загрузчик полной истории: подтягивает весь чат в фоне, без ручной прокрутки.
• 8 платформ: ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Google Search AI, Google AI Studio и Qwen.
• Опциональный точный подсчёт: свой ключ Gemini API (BYOK) для официального countTokens. Только сборки Chrome и Edge; в Firefox используется локальная оценка.
• Desktop-приложения для Windows: DeepSeek-Monitor и Google-AI-Monitor со встроенным расширением и автообновлением.

ПРИВАТНОСТЬ
• Без аккаунта, бэкенда разработчика, телеметрии и аналитики.
• Парсинг, подсчёт и экспорт выполняются в браузере.
• История и настройки остаются в хранилище браузера; их можно удалить в любой момент.
• Единственные исходящие запросы идут к открытым AI-сайтам и, опционально, к Gemini API с вашим ключом.

РАЗРЕШЕНИЯ
• storage — настройки и история.
• scripting — регистрация перехватчиков на поддерживаемых AI-сайтах.
• notifications — опциональные предупреждения о пороге.
• Host permissions ограничены поддерживаемыми AI-сайтами. Без <all_urls> и опциональных хостов.

ПОДДЕРЖИВАЕМЫЕ БРАУЗЕРЫ
• Firefox 140+ (эта карточка).
• Chrome / Edge: ручная установка ZIP из GitHub Releases; магазины недоступны автору.
• Windows desktop: MSI со встроенным расширением.

ОТКРЫТЫЙ КОД
Лицензия MIT. Исходники и инструкция по сборке:
https://github.com/shtakan/ai-context-monitor

Проект не связан с Google, OpenAI, Anthropic, DeepSeek, Perplexity или любой другой упомянутой компанией, не одобрен и не спонсируется ими. Все названия продуктов и товарные знаки принадлежат их владельцам.
```

## Categories

The current AMO UI does **not** offer a `Productivity` category. Available
choices that fit:

1. `Privacy & Security` — local-only, no telemetry.
2. `Search Tools` — AI chat / search utilities.
3. `Communication` — optional third; closer than `Web Development`.

Uncheck `Web Development`: it is not where end users browse. Two categories are
enough if AMO allows it.

## Tags

`chatgpt`, `claude`, `gemini`, `deepseek`, `token-counter`, `context-window`,
`chat-export`, `privacy`, `ai-chat`, `local-first`

If AMO does not let the developer edit tags, put these words into the summary
and description and ask the editors to add them.

## Links

- Homepage: `https://shtakan.github.io/ai-context-monitor/`
- Support: `https://github.com/shtakan/ai-context-monitor/issues`
- Privacy policy: `https://shtakan.github.io/ai-context-monitor/privacy/`
- Source code: `https://github.com/shtakan/ai-context-monitor`
- License: `https://github.com/shtakan/ai-context-monitor/blob/main/LICENSE`

## Screenshot captions

1. `ChatGPT — live context badge with the current fill level.`
2. `Claude — context indicator for Sonnet, Opus and Haiku.`
3. `Gemini — live context badge on a long conversation.`
4. `Google Search AI — badge and settings popup.`
5. `Perplexity — thread and answer-stream interception.`

**Russian captions (if AMO asks for the RU locale):**

1. `ChatGPT — живой бейдж с текущим заполнением контекста.`
2. `Claude — индикатор контекста для Sonnet, Opus и Haiku.`
3. `Gemini — живой бейдж контекста в длинном диалоге.`
4. `Google Search AI — бейдж и попап настроек.`
5. `Perplexity — перехват треда и потока ответов.`

Use the five images from `docs/screenshots/` (the same files ship in the
extension). If AMO requires a specific size, export 1280×720 versions; the
originals are 4K.

## What's new (2.5.2)

```
2.5.2 — patch release, no new permissions.

• Gemini: long chats load and count more reliably; the badge no longer jumps after loading; the widget survives page updates.
• ChatGPT: a new empty chat no longer inherits the previous chat's percentage; chats opened from history initialize correctly.
• Claude and ChatGPT: the first badge appears without delay.
```

## What's new (2.5.1)

```
2.5.1 — maintenance release, no new permissions.

• Storage writes now handle quota errors and report failures instead of silently losing data.
• The full-history event envelope is validated before use.
• Attachment queue isolation on Google AI Studio.
• Widget observers and media-query listeners are torn down when the widget is re-created.
• Archive list uses an index instead of scanning the whole storage.
• Shared retry/stream helpers for Claude and Perplexity; no behavior change.
```

## Privacy policy field (AMO)

AMO's **Privacy Policy** field is a text area, not a URL field. Do **not** paste
reviewer notes there. Use this short policy text (the full policy is on the
landing page).

### English

```
AI Context Monitor processes all data locally in your browser. It has no
developer servers, no telemetry, no analytics, and no account. Conversation
text, chat metadata, settings and imported archives are stored in browser
storage on your device. Settings may be synced by your browser (Firefox Sync or
Chrome Sync) if you enable it. The optional Gemini API key (Chrome and Edge
builds only) is kept in session memory and is never written to disk. The only
outbound requests go to the AI sites you have open and, optionally, to the
Gemini API with your own key. No data is sold or shared with third parties.

Full policy: https://shtakan.github.io/ai-context-monitor/privacy/
Contact: https://github.com/shtakan/ai-context-monitor/issues
```

### Russian

```
AI Context Monitor обрабатывает все данные локально в вашем браузере. У
расширения нет серверов разработчика, телеметрии, аналитики и аккаунта. Текст
переписки, метаданные чатов, настройки и импортированные архивы хранятся в
хранилище браузера на вашем устройстве. Настройки могут синхронизироваться
браузером (Firefox Sync или Chrome Sync), если вы это включили. Необязательный
ключ Gemini API (только сборки Chrome и Edge) хранится в памяти сессии и никогда
не записывается на диск. Единственные исходящие запросы идут к открытым AI-сайтам
и, опционально, к Gemini API с вашим ключом. Данные не продаются и не передаются
третьим лицам.

Полная политика: https://shtakan.github.io/ai-context-monitor/privacy/
Контакт: https://github.com/shtakan/ai-context-monitor/issues
```

## Reviewer notes

```
AI Context Monitor 2.5.2 — reviewer notes

Patch release; no new features, no new permissions and no changes to data
handling. manifest.json differs from 2.5.1 only in "version"; Firefox
permissions, host_permissions and data_collection_permissions = "none" are
unchanged.

What changed:
- Gemini: fixed incomplete history/base on long chats (contradictory floor
  records, DOM base fallback, stale tape invalidation), badge recomputation on
  loader unfreeze, and widget re-creation after Gemini replaces document.body
  (Trusted Types + ensure-loop).
- ChatGPT: ignore hidden previous-conversation nodes; retry initialization
  after SPA route changes.
- Claude/ChatGPT: first badge initializes without delay.
- Tooling only: updated dev lockfile and @babel/parser; no runtime
  dependencies changed.

Source code: source-code-2.5.2.zip is the exact commit for this build
(tag v2.5.2: https://github.com/shtakan/ai-context-monitor/tree/v2.5.2).
Build instructions are in BUILD_INSTRUCTIONS.md ("For AMO reviewers").

Reproduce the submitted package:
  npm ci
  npm run build:prod
  node tools/package-firefox.mjs --dist dist-firefox --out ai-context-monitor-firefox.zip

Requirements: Node.js 22+ (verified on 24.18.0); dependencies come from the
committed package-lock.json. No build step downloads or executes remote code;
the build only generates local bundles in .build/ and dist/. esbuild is used
for bundling/minification (no obfuscation, no eval). The submitted ZIP is
built from dist-firefox/; dist/ is the Chromium variant.

Permissions (unchanged): storage — user settings and token counts;
scripting — registers the MAIN-world interceptors that read the sites' own
API responses on the pages listed in host_permissions; notifications —
threshold warning; host_permissions — exactly the supported AI sites
(ChatGPT, Gemini, DeepSeek, AI Studio, Google Search AI, Claude, Perplexity,
Qwen); no <all_urls> and no optional hosts. The Firefox manifest omits the
Chromium-only "offscreen" permission and the generativelanguage.googleapis.com
host; background.scripts is used for the Firefox build.
data_collection_permissions = "none".

Data handling (unchanged): no telemetry, no analytics, no remote
configuration, no developer backend. Parsing, counting and export run locally;
the extension only observes responses of the sites the user has open.

Optional checks: npx jest (357 suites / 5300 passed / 7 skipped);
npm run test:coverage; npx tsc --noEmit.
```

## Listing checklist

- [ ] Add English description (currently only RU).
- [ ] Add Russian description if AMO shows a separate RU locale.
- [ ] Change categories to Privacy & Security / Search Tools; uncheck Web Development.
- [ ] Add tags or keywords.
- [ ] Upload five screenshots with captions.
- [ ] Add privacy policy text from the “Privacy policy field (AMO)” section.
- [ ] Remove reviewer notes from the privacy policy field; they belong in version notes, not the policy.
- [ ] Add support URL (GitHub Issues).
- [ ] Add homepage URL (landing page).
- [ ] Verify version 2.5.2 is the current public version.
- [ ] Ask 10–20 real users for honest reviews after the launch; do not seed fake reviews.
- [ ] Re-check the listing after 48 hours for rendering and broken links.
