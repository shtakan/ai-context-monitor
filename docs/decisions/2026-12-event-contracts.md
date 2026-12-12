# Event contracts: fullHistory (2026-12-12)

Статус: **реализовано для `ai-cm-full-history`; остальные cross-world события —
по необходимости.** Roadmap: `docs/decisions/2026-12-architecture-hardening-roadmap.md`,
шаг 6 (схемы сообщений/событий).

## Проблема

`ai-cm-full-history` — главный контракт MAIN→ISOLATED: перехватчик MAIN-мира
диспатчит объект с текстом, счётчиком, сообщениями и вложениями; `content.ts`
читает его без общей типизации (классические interceptors и ESM-модуль).
Опечатка или смена поля не ловится `tsc` и приводит к тихому неверному
бэйджу/экспорту.

## Что сделано

`utils/event-contracts.ts`:

- `AiCmFullHistoryDetail` — типовая схема конверта и опциональных полей;
- `hasFullHistoryEnvelope(detail)` — дешёвая runtime-проверка обязательного
  конверта (`text: string`, `count: number`, `messages` — массив, если есть);
- `validateFullHistoryDetail(detail)` — полная проверка полей для тестов:
  `messages[]`, `messageTexts`, `messageIds`, `attachBreak`, `historyComplete`,
  `serverTokens`, `lastMessageText`, `modelSlug`, `native`.

`core/content.ts`:

- на первом реальном снимке (после guard `detail.text`) и только под
  `aiCmDiagOn()` проверяется конверт;
- при расхождении — одна строка `aiCmDiagWarn('event-contract',
  'full-history-envelope')` в ring-буфер;
- флаг `window.__aiCmFullHistoryContractChecked` не даёт спамить;
- проверка не меняет поток: при любом исходе снимок обрабатывается как раньше.

## Почему runtime — только конверт

Полный `validateFullHistoryDetail` в бандле стоил **+1 542 байта**:
content 409 574 → 411 116, headroom падал до 884. Это слишком дорого для
диагностического гейта. Поэтому:

- полная схема остаётся в модуле и используется **только тестами**;
- в runtime импортируется только `hasFullHistoryEnvelope`; esbuild
  tree-shakes неиспользуемую полную проверку;
- итоговый content: **410 045 / 412 000**, headroom **1 955** (+471 байт от
  ESM-пилота).

## Тесты

`tests/event-contracts.test.js` — 21 сценарий:

- валидные формы ChatGPT/Gemini (messages, native, attachBreak, serverTokens);
- `messageIds` как string/number;
- лишние поля не ломают контракт;
- 16 типовых расхождений: нет `text`/`count`, неверные типы, `messages` не
  массив, `attachBreak` не объект, `historyComplete` не boolean и т.п.;
- отдельный блок для `hasFullHistoryEnvelope` (runtime-гейт).

## Что не входит

- Остальные `AI_CM_EVENTS.*` (Qwen live-tail/provider usage, DeepSeek stream,
  PDF, diag response) — у них свои парсеры/гарды; схемы можно добавить по той же
  модели, если появится дрейф.
- Сообщения `chrome.runtime` (`COUNT_TOKENS`, `THRESHOLD_PCT`, `BADGE_RESET`) —
  обе стороны на TypeScript, контракт уже общий; runtime-схема не добавлялась,
  чтобы не трогать background (headroom 776).
- Полная JSON-Schema-валидация — избыточна и слишком дорога для бандла.

## Приёмка

- Jest: 347 suites / 5198 passed / 7 skipped.
- tsc default / strict / lint:unused — 0; ESLint — 0; architecture-lint —
  8/261/0.
- build + build:prod OK; content 410 045 / 412 000; background 62 224 / 63 000.
- `gen:check`, `catch:repin`, `repin-console-allow` — OK.

## Откат

Один коммит: убрать import/вызов из `content.ts`, удалить
`utils/event-contracts.ts` и тест, убрать поле из `types/core-globals.d.ts`.
Runtime-id и регистрации не затрагиваются.
