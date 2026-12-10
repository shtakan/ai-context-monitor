# AI Context Monitor
**English** | [Русский](README.md)

A Chrome, Microsoft Edge (Chromium) and Firefox extension (Manifest V3) that shows in real time how full the AI context window of your conversation is, across eight platforms. When a chat grows too long, models start losing details — AI Context Monitor warns you before that happens and can save the whole conversation automatically.

> **Version 2.4.7.** Gemini scroll-container lookup is cached instead of rescanning
> `main`, service-worker startup diagnostics no longer reach the console by default,
> and the test layer adds direct-import coverage for every adapter plus a CI guard
> for repository history. The instructions below refer to 2.4.7.

## Manual install

Chrome and Edge install from GitHub Releases (steps below); Firefox installs from [Mozilla Add-ons](https://addons.mozilla.org/firefox/addon/ai-context-monitor/). Chrome Web Store and Edge Add-ons are unavailable to the author (payment from Russia / country block) — see [docs/DISTRIBUTION.md](docs/DISTRIBUTION.md).

1. Download the `ai-context-monitor-v2.4.7.zip` archive from the release page: <https://github.com/shtakan/ai-context-monitor/releases/tag/v2.4.7>
2. Unpack the archive into any folder.
3. **Microsoft Edge**: open `edge://extensions`, enable **Developer mode**, click **Load unpacked** and select the unpacked folder.
4. **Google Chrome**: open `chrome://extensions` and do the same.

> **Update**: download the new ZIP and repeat steps 2–4, or click "Reload" on the extension tile on the extensions page.

The extension is fully open source ([source code](../../tree/main)): no store required for Chrome/Edge — you can always build and install it manually from the repository.

## Features

- **8 supported platforms**: Google Gemini, ChatGPT, DeepSeek, Claude, Perplexity, Google AI Search, Google AI Studio (aistudio.google.com), Qwen (chat.qwen.ai).
- **Real-time fill badge**: a live widget in the corner of the screen showing context fill (%, tokens / limit, model name), updated as you chat.
- **Auto-export at threshold**: when the configured fill threshold is reached, the full chat history is downloaded automatically as `txt`/`md` — once per chat, only after the complete history has been loaded.
- **DeepSeek reasoning in exports**: DeepSeek returns chain-of-thought fragments (`THINK`) alongside the answer, so an exported DeepSeek turn keeps both — `[REASONING] … [ANSWER] …`. Turns without reasoning (and every other platform) keep the previous export format unchanged.
- **Invisible full-history loader**: fetches the entire conversation in the background — no manual scrolling needed.
- **100% client-side**: no accounts, no servers, no telemetry. Everything runs locally in your browser.
- **Optional exact token counting** via the official Gemini `countTokens` API with your own key (BYOK).

## Install

> **Firefox:** [AI Context Monitor on Mozilla Add-ons](https://addons.mozilla.org/firefox/addon/ai-context-monitor/) — click **"Add to Firefox"**. The steps below are for Chrome/Edge.

1. Download the ZIP from the [Releases](../../releases) page.
2. Unpack it into any folder.
3. Open `chrome://extensions` in Chrome.
4. Enable **Developer mode** (toggle in the top-right corner).
5. Click **Load unpacked** and select the unpacked folder.

## Microsoft Edge (Chromium)

The extension targets Manifest V3 and uses only the cross-browser `chrome.*` APIs, so it runs unchanged in Microsoft Edge, which is built on the same Chromium engine. The offline guide (`docs/index.html`) and the screenshots are shipped inside the package, so the **Помощь / Help** link in the settings footer works after installation.

Install as an unpacked extension:

1. Download the ZIP from the [Releases](../../releases) page and unpack it into any folder.
2. Open `edge://extensions` in Microsoft Edge.
3. Enable **Developer mode** (toggle in the left-hand sidebar).
4. Click **Load unpacked** and select the unpacked folder.

Publication in the [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons) store is unavailable: the platform blocks registration from Russia. The supported Edge path is the unpacked install above, or the desktop app with the bundled extension.

## Firefox

[AI Context Monitor on Mozilla Add-ons](https://addons.mozilla.org/firefox/addon/ai-context-monitor/) — click **"Add to Firefox"**. The extension uses Manifest V3 (Firefox 140+); the badge, settings and export work the same as in Chrome/Edge.

For a manual install: `about:debugging` → **This Firefox** → **Load Temporary Add-on** → select `manifest.json` from the unpacked `dist-firefox/`.

## Quick start

1. Click the extension icon to open the popup.
2. Set the **auto-export threshold** (50–99% of the context window) and the export format (`txt` or `md`).
3. Toggle **Detailed logs** if you need verbose console output for troubleshooting.
4. *(Optional)* Paste your **Gemini API key** (BYOK) to switch from local estimation to exact token counting via `countTokens`.

## Architecture

Hybrid capture pipeline:

```
MAIN world interceptors (fetch/XHR)
        |  CustomEvents
        v
ISOLATED content script  -->  badge / auto-export / invisible loader
        |
        v
service worker (core/background.js)
```

- Platform adapters (`adapters/*`) intercept network responses in the MAIN world and forward full network snapshots via CustomEvents to the ISOLATED content script (`core/content.js`), which maintains state, renders the badge, triggers auto-export and runs the invisible history loader; the service worker handles background tasks.
- Export text assembly lives in `utils/export-text-builders.js`; reference/context text building in `utils/buildReferenceText.js`.

## Qwen badge: how context is counted

Qwen is the only platform where the provider **compresses** the conversation: the model
does not receive the whole dialogue but a summary of it. The badge therefore shows the
conversation volume, next to it the actual model input and the compression ratio. This warns
about early-context loss without presenting the provider's raw prompt as window usage.

### The three numbers

| Where | Meaning | Source |
|---|---|---|
| Ring and "Conversation" line | Messages and attachments without web panels, `bio` and service turns | `detail.dialogText` — clean history text |
| "Sent to model" line | Full prompt of the last request: system part, MCP, compression | SSE `usage.input_tokens` |
| "Archive incl. web panels" line | Everything stored in the chat, including search panels and tool output | full snapshot text `detail.text` |

Percentages are relative to the display limit (Qwen "Auto" = 1,000,000 tokens). If
"Conversation" / "Sent to model" > 3, the ring turns orange and the tooltip shows
"Qwen compressed the conversation Xx: the model received Y% of its volume".

### Pipeline

1. **History interception.** The MAIN interceptor (`core/qwen-intercept.js`) reads
   `GET /api/v2/chats/<id>` responses (XHR and fetch). The base page contains the last
   10 turns; the full history is fetched with cursor pagination. The payload is cached for
   up to 3 chats and replayed on SPA return when Qwen does not repeat the request.
2. **Two texts per snapshot.** For every message the interceptor builds:
   - `text` — full text including `web_search` / `web_extractor`, `bio` and tool extras;
   - `fileText` — dialogue only; web panels, `bio` and service turns are dropped.
   The `detail` payload carries `text` (full) and `dialogText` (joined clean texts).
3. **Metric text.** `aiCmMetricTextForTokens` uses `dialogText` for Qwen and the previous
   full `fullText` for other platforms. Export is unchanged: it already uses `fileText`.
4. **Tokens.** `Tokenizer.estimateDialogTokens` — v3 linear calibration: Cyrillic
   3.58 chars/token, Latin 4, plus 4 tokens per turn. Attachment tokens are added: documents
   are counted from their full body (`attachTokens`), the text keeps only a `[FILE: …]` label.
5. **Percent.** `tokens / displayLimit * 100`, rounded to 0.1. The display limit comes from
   the model catalogue and the user percentage (Qwen default 1,000,000).
6. **Model input.** The SSE frame `usage.input_tokens` gives the prompt size of the last
   request. It is stored per conversation in `chrome.storage.local`
   (`aiCmProviderUsage:qwen:<convId>`, 24 h TTL), so it survives F5 and SPA returns. It is
   updated from SSE only: the history API has no `usage`.
7. **Compression.** `ratio = dialogTokens / providerInput`. If `ratio > 3`, warning and orange
   ring. This is an observed signal, not an exact threshold: Qwen does not publish its
   compression policy.
8. **Archive.** The full snapshot text is tokenized lazily (idle) so it does not delay the
   badge: on a 4M-character chat this takes ~240 ms. The "Archive" line appears when done
   and keeps the previous 118.6% number available.

### Things to know

- "Sent to model" appears only after a model reply in this browser session: before the first
  SSE `usage` frame the tooltip shows "— (appears after a model reply)".
- Until the full history arrives the badge shows "…" and "Loading full history…" (Qwen
  returns the first page immediately and the full one later). If the endpoint does not reply
  within 20 s, a partial number with "~" and a "history is still loading" note is shown; it
  is replaced by the full number once history is applied.
- Web panels are not sent to the model and are excluded from "Conversation", but included in
  "Archive"; MCP schemas and tool results are included in "Sent to model" when the provider
  sends them.
- Diagnostics: enable "Detailed logs" — the console shows `qwen-badge`, `qwen-history` and
  `qwen-provider-usage` with numbers and sources.

## Tests

```bash
npm test
```

Runs Jest — **as of v2.2.0 (2026-11-24): 300 suites / 4653 tests**, green in CI. The counters are a dated snapshot of the v2.2.0 tree; the live numbers are whatever `npm test` prints as its `Tests: ... total` line. Sanitized fixtures are bundled in `tests/fixtures`. Personal ("live") captured samples are gitignored — tests that require them are skipped automatically when those files are absent.

## Privacy

Everything stays local: no telemetry, no analytics, no data collection. The only outbound requests go to the chat sites themselves and, optionally, to the Gemini API with your own key. Your BYOK key is stored only in `chrome.storage` on your machine.

The full policy ships with the extension and opens offline from the settings footer: [privacy/privacy.html](privacy/privacy.html).

## Screenshots

Five live captures, one per platform, stored in [`docs/screenshots/`](docs/screenshots/). The same files are bundled into the release ZIP and rendered by the offline guide in `docs/index.html`.

**Gemini — yellow zone (over 50%)**

![Gemini — yellow zone](docs/screenshots/gemini-yellow.png)

**ChatGPT — red zone (over 80%)**

![ChatGPT — red zone](docs/screenshots/chatgpt-red.png)

**Google Search AI popup — badge and extension popup**

![Google Search AI popup](docs/screenshots/google-search-popup.png)

**Claude — context indicator (Sonnet / Opus / Haiku, 200K window)**

![Claude — context indicator](docs/screenshots/claude.png)

**Perplexity — thread and answer-stream interception (Sonar / Sonar Pro)**

![Perplexity — thread interception](docs/screenshots/perplexity.png)

## Known limitations

- **Third-party interceptors on the same page.** If another extension on the same tab also monkey-patches `fetch` / `XMLHttpRequest` (for example, DeepSeek++ or All API Hub on chat.deepseek.com), the two interception layers compete for the same network stream. Symptoms vary — missing turns, garbled fragments, role mismatches — and depend on load order, which this extension cannot control. **Workaround**: keep ai-context-monitor as the only network-intercepting extension on the tab you are monitoring, or disable the other interceptors while exporting.
- **Google Search AI (GSA) server-side history trimming.** GSA can silently trim the server-side thread (observed: 59 → 6 messages). The extension counts exactly what the server returns; it cannot recover messages the server has already dropped.

## Disclaimer

This project is not affiliated with, endorsed by, or sponsored by Google, OpenAI, Anthropic, DeepSeek, Perplexity, or any other company mentioned. All product names and trademarks are the property of their respective owners.

## License

[MIT](LICENSE)

## 🎥 Demo

Watch the AI Context Monitor in action:

**[▶ Watch the demo video (MP4, 31 MB)](https://github.com/shtakan/ai-context-monitor/releases/download/v2.0.13/ai-context-monitor-demo-v2.0.13.mp4)**

*The video is stored as a release asset of `v2.0.13`, not in the git repository.*
