# REPORT — release 2.4.6 (2026-12-06)

- Tag: `v2.4.6` → `449a2d9` (`chore(release): bump to 2.4.6`).
- GitHub Release: `https://github.com/shtakan/ai-context-monitor/releases/tag/v2.4.6`
- Release workflow `Release ZIP` (run 47642728824) — success; assets собраны workflow.
- Assets:
  - `ai-context-monitor-v2.4.6.zip` — 3 439 298 B,
    SHA-256 `320c7b05f8383eec80ad8782b43bb984a6985562eea58e5307c6957b391a939a`
  - `ai-context-monitor-firefox-v2.4.6.zip` — 3 439 384 B,
    SHA-256 `37e3b0e1c4af302a50459b9bcd4c4f95ef9273eae1a65acdd8f1757597e96d35`
  - `source-code-2.4.6.zip` — 3 704 349 B,
    SHA-256 `7225409d5e34c702916bc9cbbeb2edaefd0965637da1de9ab035adb3f2a43857`
  - `SHA256SUMS.txt`
- `sha256sum -c SHA256SUMS.txt` в workflow — PASS; скачанные ассеты совпали с суммами.
- Source ZIP намеренно содержит `tools/package-chrome.mjs` и
  `tools/package-firefox.mjs` (воспроизводимость Firefox ZIP); workflow
  разрешает ровно эти два файла и по-прежнему запрещает остальные
  `tests/tools/.github`.
- Содержимое: Qwen `applyMs` (payload → history emit, только под
  `aiCmDebug`), восстановленная evidence P1 Qwen/Firefox, dev-зависимости.
  Пользовательских изменений поведения нет.
- Гейты: Jest 330/4952/7, tsc 0, eslint 0, catch 13/13, arch 7/239/0,
  build:prod 53 `.js`, web-ext 0 errors / 5 warnings.
- AMO 2.4.6 — **public** с 2026-12-07. Chrome Web Store и Edge Add-ons
  недоступны (оплата из РФ / страновой блок); Chrome/Edge — GitHub Releases
  ZIP и desktop-приложения. Подробности: `docs/DISTRIBUTION.md`.
- Desktop apps 1.3.9 / 1.2.9 содержат bundled 2.4.6; см.
  `acceptance/04.12.26/desktop-updater/REPORT.md`.
