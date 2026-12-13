# AI Context Monitor
**English** | [Русский](README.md)

**Never lose a long AI chat.**
AI Context Monitor warns you before the context window fills up and automatically saves the full conversation — across ChatGPT, Claude, Gemini, DeepSeek and four more platforms. Local-only: no account, no server, no telemetry.

![AI Context Monitor demo](site/assets/demo.gif)

**Install:** [Firefox](https://addons.mozilla.org/firefox/addon/ai-context-monitor/) · [Windows desktop](https://github.com/shtakan/deepseek-monitor-desktop/releases) · [Chrome / Edge ZIP](https://github.com/shtakan/ai-context-monitor/releases) · [Website](https://shtakan.github.io/ai-context-monitor/)

> **Version 2.5.1.** Maintenance release: storage hardening, strict history envelope, widget lifecycle, archive index, shared retry/stream helpers. No new permissions. See [CHANGELOG.md](CHANGELOG.md).

## Features

- **Auto-save before overflow.** When the chat reaches your threshold, the full history is downloaded once as `txt` or `md` — after the complete conversation has loaded.
- **Live context badge.** See the fill level, tokens / limit and model name in the corner of the page.
- **8 platforms, one tool.** ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Google Search AI, Google AI Studio and Qwen.
- **Local-only by design.** No account, no backend, no analytics. Chats and settings stay in your browser.
- **Full-history loader.** Fetches the whole conversation in the background — no manual scrolling.
- **Optional exact counting.** Add your own Gemini API key (BYOK) to use the official `countTokens` API.

## Install

### Firefox

[AI Context Monitor on Mozilla Add-ons](https://addons.mozilla.org/firefox/addon/ai-context-monitor/) — click **Add to Firefox**. One-click install and automatic updates.

### Chrome / Edge (manual)

Chrome Web Store and Edge Add-ons are unavailable to the author (payment / country block). The Chromium build installs manually:

1. Download `ai-context-monitor-v2.5.1.zip` from the [release page](https://github.com/shtakan/ai-context-monitor/releases/tag/v2.5.1).
2. Unpack it into any folder.
3. Open `chrome://extensions` or `edge://extensions`.
4. Enable **Developer mode**.
5. Click **Load unpacked** and select the unpacked folder.

> **Update:** download the new ZIP and repeat steps 2–5, or click **Reload** on the extension card.

### Windows desktop

Two Tauri-based desktop apps bundle the extension and update automatically:

- [DeepSeek-Monitor](https://github.com/shtakan/deepseek-monitor-desktop/releases)
- [Google-AI-Monitor](https://github.com/shtakan/google-ai-monitor/releases)

The MSI is not Authenticode-signed, so Windows may show **Unknown publisher** / SmartScreen; choose **More info → Run anyway**. Updates are minisign-signed and verified before install.

## Microsoft Edge (Chromium)

The extension targets Manifest V3 and uses only cross-browser `chrome.*` APIs, so it runs unchanged in Microsoft Edge. Edge Add-ons is unavailable to the author (country block); use the manual install above or the desktop app with the bundled extension.

## Screenshots

**ChatGPT — live context badge**
![ChatGPT — live context badge](docs/screenshots/chatgpt-red.png)

**Claude — context indicator (Sonnet / Opus / Haiku, 200K window)**
![Claude — context indicator](docs/screenshots/claude.png)

**Gemini — live context badge**
![Gemini — live context badge](docs/screenshots/gemini-yellow.png)

**Google Search AI popup — badge and extension popup**
![Google Search AI popup](docs/screenshots/google-search-popup.png)

**Perplexity — thread and answer-stream interception (Sonar / Sonar Pro)**
![Perplexity — thread interception](docs/screenshots/perplexity.png)

## Privacy

Everything stays local: no telemetry, no analytics, no data collection. The only outbound requests go to the chat sites themselves and, optionally, to the Gemini API with your own key. Read the full policy: [privacy/privacy.html](privacy/privacy.html).

## FAQ

**Does it send my chats anywhere?** No. Parsing, counting and export run in your browser.

**Which plans does it work with?** Free and paid web plans. The badge reads the page; you can set the model and limit manually if detection is wrong.

**What happens when the context is full?** The badge turns red. If auto-export is enabled, the full chat is saved once at your threshold.

**Why does it need permissions?** `storage` keeps settings and history; `scripting` registers the page interceptors; `notifications` shows threshold warnings. Host permissions are limited to the supported AI sites.

**Is it free?** Yes, MIT-licensed. The source is on GitHub.

## Architecture

```
MAIN world interceptors (fetch/XHR)
        |  CustomEvents
        v
ISOLATED content script  -->  badge / auto-export / invisible loader
        |
        v
service worker (core/background.js)
```

The short version: platform adapters capture the site's own API responses, the content script keeps state and renders the badge, and the service worker handles background tasks. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Qwen-specific counting: [docs/QWEN.md](docs/QWEN.md).

## Tests

```bash
npm test
```

Runs Jest — **as of v2.2.0 (2026-11-24): 300 suites / 4653 tests**, green in CI. The counters are a dated snapshot; the live numbers are whatever `npm test` prints. See [docs/TESTS.md](docs/TESTS.md).

## License

[MIT](LICENSE)

## Disclaimer

This project is not affiliated with, endorsed by, or sponsored by Google, OpenAI, Anthropic, DeepSeek, Perplexity, or any other company mentioned. All product names and trademarks are the property of their respective owners.

## Demo

[Watch the full demo video (MP4, 31 MB)](https://github.com/shtakan/ai-context-monitor/releases/download/v2.0.13/ai-context-monitor-demo-v2.0.13.mp4) — stored as a release asset of `v2.0.13`.
