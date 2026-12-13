# Launch kit — AI Context Monitor

Черновики для запуска P0. **Не публиковать без проверки владельца.** Перед
постом проверьте, что лендинг, AMO-карточка и release-ссылки открываются.

## Pre-launch checklist

- [ ] `https://shtakan.github.io/ai-context-monitor/` открывается.
- [ ] `/privacy/` открывается, ссылка есть в AMO и на лендинге.
- [ ] AMO-карточка содержит английское описание и 5 скриншотов.
- [ ] GitHub Release 2.5.1 — актуальный; ZIP и Firefox-сборка скачиваются.
- [ ] Desktop MSI 1.3.14 / 1.2.14 — актуальные; `latest.json` rollout 100%.
- [ ] В README и на лендинге нет битых ссылок.
- [ ] Подготовлены 5–10 ответов на вероятные вопросы (Chrome, privacy, permissions, BYOK).
- [ ] Есть 2–3 честных отзыва от реальных пользователей (не фейковых).

## Show HN

> **Status 2026-12-13:** HN temporarily restricts Show HN for new accounts.
> The submit attempt returned “Update re Show HNs”; no post was created.
> Do not retry with a disguised title. Participate and build account history
> first; use Reddit / Product Hunt now.

**Title:**

`Show HN: Local-only context monitor and auto-exporter for 8 AI chat platforms`

**Body:**

```
Hi HN,

I built AI Context Monitor, a browser extension for people who use AI chat web
apps for long work sessions.

The problem: long chats do not fail loudly. The model quietly loses the
beginning, the answer drifts, and by the time you notice, the useful part is
gone. The UI does not show how full the context window is.

What it does:
- shows a live badge with context fill, tokens / limit and model name;
- warns before the configured threshold;
- optionally auto-saves the full conversation as TXT or Markdown before it
  overflows;
- loads the complete history in the background, so the export is not partial;
- works on ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Google Search AI,
  Google AI Studio and Qwen;
- is local-only: no account, no backend, no telemetry, MIT license.

Firefox is one-click via AMO. Chrome and Edge install from a ZIP because I
cannot register/pay for those stores from my current location. There are also
two Windows desktop apps (Tauri) with the extension bundled.

Links:
- Site: https://shtakan.github.io/ai-context-monitor/
- Source: https://github.com/shtakan/ai-context-monitor
- Firefox: https://addons.mozilla.org/firefox/addon/ai-context-monitor/

I would especially value feedback on:
1) whether the context badge is understandable without reading docs;
2) which platform breaks first;
3) whether auto-export should be on by default.

I am the author; no affiliate links, no signup, no analytics.
```

## Reddit

> **Status 2026-12-13:** r/ChatGPT requires comment karma > 0. A new account
> with 0 comment karma is blocked with “Вы пока не можете добавлять публикации
> в это сообщество”. The r/SideProject post was then removed by **Reddit
> site-wide filters** (“этот пост был удален фильтрами Reddit”), not by the
> subreddit moderators; the link is correct but not public. Do not repost
> immediately, do not use alt accounts or vote rings. Either build account
> history with genuine comments, or use another channel (Product Hunt, Habr,
> dev.to, VC.ru) and return to Reddit later.

### r/SideProject (new-account friendly first try)

**Title:**

```text
I built a local-only context monitor for long AI chats
```

**Body:**

```text
Long AI chats quietly lose the beginning. I built a small browser extension
that shows a live context badge and can auto-save the full conversation before
it overflows.

It works with ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Google Search AI,
Google AI Studio and Qwen. Local-only: no account, no backend, no telemetry,
MIT.

Firefox: one-click from AMO. Chrome/Edge: ZIP (the stores are unavailable to
me). Windows: desktop app with the extension bundled.

Site: https://shtakan.github.io/ai-context-monitor/
Source: https://github.com/shtakan/ai-context-monitor

I am the author; happy to answer questions and get feedback.
```

### r/ChatGPT

**Title:**

`I built a local-only extension that warns before ChatGPT loses context and auto-saves the chat`

**Body:**

```
Long ChatGPT threads quietly lose the beginning. I got tired of noticing it
only after the answer drifted, so I built a small extension that shows a live
context badge and can auto-save the full conversation before it overflows.

It is local-only: no account, no backend, no telemetry. It also works on
Claude, Gemini, DeepSeek, Perplexity, Google Search AI, Google AI Studio and
Qwen.

Firefox: one-click from AMO.
Chrome/Edge: manual ZIP, because the stores are unavailable to me.
Windows: desktop app with the extension bundled.

Site: https://shtakan.github.io/ai-context-monitor/
Source: https://github.com/shtakan/ai-context-monitor

I am the author. Happy to answer questions about how the badge estimates
tokens, what happens at the threshold, or why there is no Chrome store listing.
```

### r/ClaudeAI

**Title:**

`Local-only context badge + auto-export for Claude (and 7 other AI chats)`

**Body:**

```
Claude's 200K window is large, but long projects still drift. I built a
local-only extension that shows context fill and can save the full chat as
Markdown before it overflows.

It reads the page, not your account. No telemetry, no backend. Works with
Claude, ChatGPT, Gemini, DeepSeek, Perplexity, Google Search AI, Google AI
Studio and Qwen.

I would love feedback from Claude users:
- does the badge match your sense of when the thread is getting long?
- would you use auto-export at 70/85/95%?
- is a full-history export more useful than a manual copy?

Site: https://shtakan.github.io/ai-context-monitor/
Source: https://github.com/shtakan/ai-context-monitor

I am the author; not affiliated with Anthropic.
```

### r/LocalLLaMA

**Title:**

`Local-only context monitor and auto-exporter for AI chat web UIs (open source)`

**Body:**

```
Not a model, not a client — a small local-first utility for people who use AI
chat web apps. It shows context fill and auto-saves the full conversation
before the window overflows.

- 8 platforms: ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Google Search AI,
  Google AI Studio, Qwen.
- No account, no backend, no telemetry; MIT.
- Firefox one-click; Chrome/Edge manual ZIP; Windows desktop apps.
- 350 Jest suites, coverage gates, strict TypeScript core.

Source: https://github.com/shtakan/ai-context-monitor
Site: https://shtakan.github.io/ai-context-monitor/

Feedback welcome, especially on the interception approach and platform
breakage. I am the author.
```

### r/firefox

**Title:**

`AI Context Monitor — local-only context badge and auto-exporter, now on AMO`

**Body:**

```
I published a Firefox extension for long AI chats. It shows how full the
context window is and can auto-save the full conversation before the model
loses the beginning.

No account, no telemetry, no backend. Manifest V3, Firefox 140+.

AMO: https://addons.mozilla.org/firefox/addon/ai-context-monitor/
Site: https://shtakan.github.io/ai-context-monitor/

I am the author. Feedback on the AMO listing and onboarding is welcome.
```

### r/opensource

**Title:**

`Open-source local-first context monitor for 8 AI chat platforms — looking for adapter feedback`

**Body:**

```
I built an MIT-licensed extension that monitors context usage and auto-exports
long AI chats. The interesting engineering part is the adapter layer: each
platform is intercepted in the MAIN world, normalized, and passed to an
isolated content script.

Repo: https://github.com/shtakan/ai-context-monitor
Site: https://shtakan.github.io/ai-context-monitor/

I am looking for:
- adapter testers for Gemini/DeepSeek/Qwen;
- feedback on the storage quota and full-history envelope;
- contributors for platform health checks.

No telemetry, no account. I am the author.
```

## Product Hunt

**Tagline:**

`Never lose a long AI chat.`

**Description:**

```
AI Context Monitor is a local-only browser extension that shows how full the
context window is and automatically saves the full conversation before the
model loses the beginning. Works across ChatGPT, Claude, Gemini, DeepSeek,
Perplexity, Google Search AI, Google AI Studio and Qwen. No account, no
backend, no telemetry. Free and open source.
```

**First comment:**

```
Hi Product Hunt! I built this after losing the beginning of a long ChatGPT
thread one too many times.

The badge shows context fill, tokens and the model limit. At your threshold,
the extension saves the complete chat as TXT or Markdown — once per chat,
after the full history has loaded.

It is local-only: no account, no server, no analytics. Firefox is one click;
Chrome/Edge use a ZIP because the stores are unavailable to me; Windows has a
desktop app with the extension bundled.

I would love feedback on the onboarding and on which platform to improve next.
```

## Habr

**Title:**

`Как я построил local-first расширение для 8 AI-платформ с 350 тестами`

**Outline:**

1. Проблема: длинные чаты теряют контекст незаметно.
2. Почему badge, а не ещё один AI-клиент.
3. Архитектура: MAIN-world interceptors → CustomEvents → content script →
   service worker.
4. Как считаются токены и почему есть эвристика + BYOK.
5. Хранение: quota, fullHistory envelope, архив, TTL.
6. Тесты: 350 suites, coverage-полы, strict-core, CI.
7. Desktop: Tauri, updater, minisign, SmartScreen.
8. Что я понял про рынок: context meter — фича, export — массовый сценарий.
9. Что дальше: landing, AMO, запуск, интервью.
10. Ссылки и приглашение к тестированию.

**Tone:** инженерная история, не реклама. Не обещать revenue.

## VC.ru

**Title:**

`Я сделал бесплатное расширение, которое спасает длинные AI-чаты. Вот что я понял про продукт и рынок`

**Outline:**

1. Личная боль: потерянный контекст.
2. Что делает продукт.
3. Почему local-only.
4. Рынок: token counters vs exporters vs toolboxes (публичные цифры).
5. Почему не Chrome Web Store.
6. Монетизация: почему её пока нет.
7. План на 90 дней.
8. Приглашение к тестированию.

## X / LinkedIn thread

```
1/ Long AI chats do not fail loudly. They quietly lose the beginning. I built
a local-only extension that shows context fill and auto-saves the full chat
before it overflows.

2/ 8 platforms: ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Google Search
AI, Google AI Studio, Qwen.

3/ No account. No backend. No telemetry. MIT.

4/ Firefox one-click. Windows desktop app. Chrome/Edge ZIP because the stores
are unavailable to me.

5/ Site: https://shtakan.github.io/ai-context-monitor/
Source: https://github.com/shtakan/ai-context-monitor

6/ Feedback welcome: which platform should I improve first?
```

## Newsletter / creator pitch

**Subject:** `Local-only context monitor for 8 AI chat platforms (open source)`

```
Hi [name],

I built AI Context Monitor, a local-only browser extension that warns before
the AI context window fills up and auto-saves the full conversation. It works
with ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Google Search AI, Google AI
Studio and Qwen.

No account, no backend, no telemetry; MIT license. Firefox one-click, Windows
desktop app, Chrome/Edge ZIP.

Site: https://shtakan.github.io/ai-context-monitor/
Source: https://github.com/shtakan/ai-context-monitor

If it fits your audience, I can provide screenshots, a short demo, or a
technical write-up. No payment or affiliate arrangement requested.

[Name]
```

## Schedule

| Day | Channel | Notes |
|---|---|---|
| Day 1 | r/SideProject | Launch-friendly first try; check rules |
| Day 2 | r/ClaudeAI | Tailor text; check karma rules |
| Day 3 | r/ChatGPT | Only after comment karma > 0 |
| Day 1 | X/LinkedIn | Build-in-public thread |
| Day 2 | Product Hunt | Launch with GIF; first comment ready |
| Day 2 | r/LocalLLaMA + r/firefox | Technical angle |
| Day 3 | Habr | Engineering story |
| Day 3 | VC.ru | Product story |
| Day 4 | r/opensource | Contributor ask |
| Next week | Newsletters/creators | 5–10 personalized pitches |
| Later | Show HN | Only after the account has real history; do not force |

**Fallback order when a channel blocks:** Product Hunt → Habr/VC.ru →
dev.to/LinkedIn/X → Reddit later → HN later. Never disguise a blocked Show HN
as a regular link post, and never evade Reddit filters with alt accounts.

## Rules

- Disclose that you are the author.
- Follow each community's self-promotion rules; do not cross-post identical text.
- Do not buy reviews, stars, or upvotes.
- Answer every technical question; link to source and privacy policy.
- If a platform breaks, say so and publish a patch — do not hide it.
- Do not promise a paid tier, Chrome store, or mobile support until it exists.

## Metrics to watch

- Landing visits (if privacy-friendly analytics enabled).
- Firefox installs (AMO dashboard).
- GitHub release downloads.
- GitHub stars/issues.
- AMO reviews.
- Desktop MSI downloads.
- Qualitative: which platform users mention most; top 3 onboarding complaints.
