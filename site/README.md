# Landing site

Static landing page for **AI Context Monitor**. No build step, no external JS,
no analytics. Everything is plain HTML/CSS plus local images.

## Preview

From the repository root:

```bash
npx serve site
```

or any static server. Open the printed URL.

## Deploy

The site deploys to GitHub Pages from `.github/workflows/pages.yml` on every
push to `main` that touches `site/`.

Before the first deploy, enable Pages once: **Settings → Pages → Build and
deployment → Source: GitHub Actions**. The workflow then deploys on every
push that touches `site/`.

`actions/configure-pages` cannot enable Pages with the default `GITHUB_TOKEN`
(its `enablement` option needs a PAT with Pages write); that is why the
one-time repository setting is required.

Expected URL: <https://shtakan.github.io/ai-context-monitor/>

## Assets

- `assets/demo.gif` / `assets/demo.mp4` — generated from the five screenshots
  in `docs/screenshots/` with ffmpeg. The checked-in files are the source of
  truth for the site; rebuild them only when the screenshots or captions change.
- `assets/screenshots/` — 1600 px versions of the same screenshots for the
  landing page. The extension package keeps the full-resolution originals in
  `docs/screenshots/`.
- `assets/icon.svg` — simple ring mark; no external brand assets.

## Editing rules

- Keep the page self-contained: no CDN fonts, no third-party scripts.
- Use the same claims as the README and AMO listing. Do not promise features
  that are not in the extension.
- If a store becomes available (Chrome Web Store, Edge Add-ons, Opera), update
  the install cards and `docs/DISTRIBUTION.md`.
