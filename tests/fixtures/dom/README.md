# DOM replay fixtures

Offline corpus for `tools/dom-replay.mjs` (Qwen audit, фаза 2). Each `<case>.json`
is a saved DOM snapshot in the collector format:

```json
{
  "meta": { "tool": "ai-cm-dom-snapshot-collector", "platform": "qwen", "url": "…" },
  "bodyOuterHTML": "<body>…</body>",
  "bodyInnerText": "…",
  "counts": { "totalNodes": 0, "totalMessages": 0 }
}
```

`<case>.golden.json` is the export-like adapter output (`messages`, `counts`,
`roles`, `roleHash`) captured by the runner. The weekly [DOM fixtures
workflow](../../../.github/workflows/dom-fixtures.yml) and `npm test` compare the
two with accept-compare K1/K2.

## Rules

- **Synthetic or sanitized only.** No personal chats, emails, API keys, tokens,
  account ids. Every current fixture has `meta.synthetic: true`.
- Keep the corpus small: the runner enforces a 5 MB total limit; individual
  cases should stay well below 1 MB.
- `bodyOuterHTML` must include the `<body …>` element (collector output), not
  just inner HTML.
- No `<script>` tags and no external resources: replay runs with jsdom only,
  without scripts or network.
- A fixture update changes `domSha256` and therefore the golden; refresh it
  intentionally, never to silence a real adapter drift.

## Commands

```powershell
npm run dom:replay          # check corpus against goldens
npm run dom:replay:update   # rewrite goldens after an intentional change
node tools/dom-replay.mjs --platform=qwen --json
```

Report: `dom-replay-report.json` (gitignored; uploaded by CI).

## Adding a platform

1. Save the collector output as `tests/fixtures/dom/<platform>/<case>.json`.
2. Add the platform to `PLATFORMS` in `tools/dom-replay.mjs` (adapter, host,
   default URL).
3. Generate the golden: `npm run dom:replay:update`.
4. Run `npx jest tests/dom-replay.test.js --coverage=false`.

Pilot: **Qwen + Gemini**. Other platforms are added after the pilot stays green.
