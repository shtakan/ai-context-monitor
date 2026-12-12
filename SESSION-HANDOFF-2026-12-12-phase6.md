# Session handoff — 2026-12-12, clean-core Phase 6 complete

Контекст-перенос для следующей сессии. Читать вместе с `STATE.md`,
`docs/decisions/2026-12-clean-core-strangler.md`,
`docs/decisions/2026-12-architecture-hardening-roadmap.md`.

## Итог сессии

Phase 6 закрыт полностью: все 7 платформ на `core/platforms/registry.json` и в
`core/<platform>/`.

| Платформа | Clean-core | Smoke |
|---|---|---|
| Qwen | PASS | PASS (P0–P10) |
| Gemini | PASS | PASS (D1/D2 fixed) |
| DeepSeek | PASS | PASS (D3 fixed) |
| AI Studio | PASS | PASS (G2/G7 live; G3–G5 N/A) |
| Claude | PASS | PASS (D5 fixed) |
| Perplexity | PASS | PASS (D6 fixed) |
| GSA | PASS | PASS (G6/G9 user-assisted) |

Registration ids: Claude/Perplexity/GSA — `-v2` (сменился путь в `js[]`),
AI Studio — `-v2`; старые id в `unregisterIds`. Hardcoded-регистраций в
`core/background.ts` не осталось, кроме ChatGPT page-intercept.

Дополнительно закрыто:

- **TXT-роли на всех платформах** (`USER:`/`ASSISTANT:`), MD не тронут —
  `docs/decisions/2026-12-txt-role-markers.md`, коммит `a39275b`.
- **Каталог моделей P1–P3** — дефолты из UI, `familyDefaults` 3.7, чистка
  1.5/2.0 (144 → 121 запись), `gemini-3.8-flash` статический —
  `docs/audits/2026-12-12-model-catalog-audit.md`, коммиты `baa21ec`, `bd55ce6`.
- **ESLint ESM-список из registry** — `691dd6c`.
- **Plan.md закрыт по Wave 1** (Wave 2 = no-go по spike).

## Дефекты, найденные и исправленные

- **D4** AI Studio: модель после SPA подменялась фолбэком — `detectModelSignal()`
  + чат-локальный кэш; `docs/audits/2026-12-11-aistudio-model-flap.md`.
- **D5** общий: `metrics-resync` помечал `histKey` записанным, не записав историю;
  на холодном пути Claude первая запись терялась. Фикс: ключ снимается, publish
  пишет срез с метриками; `docs/audits/2026-12-12-claude-history-dedup.md`.
- **D6** общий: сетевой снимок до `isInitialized` — observer + поздний `tryInit`;
  `docs/audits/2026-12-12-perplexity-spa-init.md`.

## Гейты и команды

```powershell
npx jest --silent
npx tsc --noEmit
npx tsc -p tsconfig.strict.json --noEmit
npm run lint:unused        # CI syntax-check гоняет и это — не забывать!
npx eslint .
node tools/architecture-lint.mjs
npm run build
npm run build:prod; npm run check:size
npm run gen:check
```

Текущие цифры: Jest **347 suites / 5198 passed / 7 skipped**; tsc 0 (3 варианта);
eslint 0; arch 8 правил / 261 файл / 0; size content **410 045 / 412 000**
(headroom 1955), background 62 224 / 63 000 (headroom 776), options 73 994 / 76 000.

**Грабли CI:** локально гонять `npm run lint:unused` — однажды пропустили
`noUnusedParameters` (`win(v,f)`), CI покраснел. `gh` не установлен; непроверенный
API check-runs без токена быстро упирается в rate limit — fallback — HTML-страница
`https://github.com/shtakan/ai-context-monitor/actions`.

## Следующая задача (roadmap закрыт по доступным данным)

Шаги №1–3 выполнены 2026-12-12:
- `tools/gen-manifest.mjs` выводит `host_permissions` и
  `content_scripts[0].matches` из registry, `gen:check` ловит drift
  (`docs/decisions/2026-12-manifest-from-registry.md`);
- `core/platforms/reconcile.ts` идемпотентно сверяет регистрации, изменение
  `js[]`/`matches` перерегистрирует платформу на месте, старые id снимаются
  автоматически (`docs/decisions/2026-12-platform-registration-reconciliation.md`);
- catch/console whitelists — AST-ключи `<scope>#<kind>#<ordinal>`, сдвиг строк
  больше не требует re-pin (`docs/decisions/2026-12-ast-source-gates.md`).

Шаг №4 остановлен на пилоте (2026-12-12):
- 2 модуля дали go: content 409 666 → 409 574 (−92 байта),
  `docs/audits/2026-12-content-esm-pilot.md`;
- `content-threshold-policy` — no-go: импорт в classic `widget.ts` превращает
  его в модуль и ломает глобальные `getServiceKey`/`computeEffectiveLimit`;
- `content-metric-diag` — no-go: +163 байта при глобальном состоянии;
- DI-spike `content-observer` — no-go на полный перенос без behavior-теста и
  каскада prelude/qwen (`docs/audits/2026-12-content-observer-di-spike.md`).

№5 (lazy-платформы) — **spike no-go** (2026-12-12): 63% исходников
платформенные, но при headroom 2,4 КБ и без профиля старта выигрыш не окупает
каскадную перестройку. Условия пересмотра — headroom < 1 КБ, профиль старта или
готовая ESM-база после №4 (`docs/audits/2026-12-lazy-platforms-spike.md`).

№6: для `ai-cm-full-history` сделан runtime-гейт конверта (только под debug,
один раз за сессию) и полная схема в тестах — `utils/event-contracts.ts`,
`tests/event-contracts.test.js`, `docs/decisions/2026-12-event-contracts.md`.
Остальные события/SW-сообщения — по мере дрейфа, отдельными схемами.

Roadmap закрыт по доступным данным: №1–3 done, №4 — пилот/стоп, №5 — spike
no-go, №6 — fullHistory. Дальше — релиз 2.5.0 по команде владельца или возврат
к №4/№5 при изменении условий (headroom < 1 КБ, профиль старта, ESM-база).

## Рабочие заметки по среде

- bsk работает в **отдельном Agent Window**; вкладки/сайдбары пользователя ему
  не видны. Для сложных SPA (GSA AI Mode) просить пользователя один раз открыть
  сайдбар и делать переходы, значения фиксировать по его шагам.
- Экспорт из попапа читает **активную вкладку**. Был случай, когда экспорт
  снялся с личного чата AI Studio — файлы сразу удалены, в evidence не попали.
  Всегда проверять, что активна синтетическая вкладка.
- `bsk debug start/requests/request --part response` — сетевые доказательства
  без DevTools (использовано для Perplexity).
- Catch/console whitelists — AST-ключи: сдвиг строк их больше не двигает.
  Проверка: `node tools/repin-catch-whitelist.mjs --check` и
  `node tools/repin-console-allow.mjs --check`. Семантический drift (новый сайт,
  переезд в другую функцию) по-прежнему требует ручного ревью.
- `diagnostics`: `aiCmDebugLogs` включается через SW:
  `chrome.storage.local.set({aiCmDebugLogs:true})`.

## Открытые решения

- **Релиз 2.5.0** — отложен владельцем; делать только по команде (bump, package,
  checksums, финальный live-smoke).
- Roadmap №2–6 — после №1; №4–5 отдельными R&D-волнами с правом no-go.
- AI Studio G3/G4 опционально можно добить искусственно (модель с видимыми
  thoughts / синтетический Drive-файл), но это не блокер.
