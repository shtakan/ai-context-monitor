# SESSION HANDOFF — 2026-12-02 — P1-1 adapter gateway

**Читать первым:** `STATE.md`, затем этот файл.
**Архитектурный отчёт:** `acceptance/02.12.26/architecture-review/REPORT.md`.
**Репозиторий:** `C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean`.
**Ветка:** `main`, HEAD `0c9f7f8` = `origin/main`; версия **2.4.4**.
**Состояние:** 2.4.4 выпущен (GitHub + AMO одобрена); desktop apps
1.3.4 (`299bbb0`, tag `v1.3.4`) и 1.2.4 (`c4bac8f`, tag `v1.2.4`);
Chrome 8/8 + Firefox 3/3 live PASS. Открытых задач нет.

## 1. Задача P1-1: единый gateway доступа к адаптеру

### Проблема

Основной путь использует `aiCmAdapterPassGet/Text`, но шесть мест зовут
`currentAdapter.extractMessages()` напрямую:

| Файл:строка | Контекст | Нужен текст? |
|---|---|---|
| `core/content.ts:2456` | `GET_STATS` (открытие попапа) | нет, только count |
| `core/base-handler.ts:328` | `staleTimer` на холодном чате | нет, только count |
| `core/content.ts:1391` | терминальный reshoot Qwen | нет, только count |
| `core/content.ts:1920` | Gemini DOM-base refresh | да |
| `core/export-manager.ts:356` | диагностика DeepSeek под `aiCmDebug` | нет, только count |
| `core/hybrid-tail.ts:405` | ChatGPT visible messages | да |

На Qwen-чате 376 сообщений один `extractMessages()` измерен в P1 как
**~3 с Firefox / ~0.8 с Chrome**. `GET_STATS` при открытом попапе может
запускать этот обход без необходимости. `getMessageCount()` объявлен в
`Adapter`/`BaseAdapter`, но нигде не используется; дешёвый
`countMessageNodes()` есть только у Qwen и не входит в интерфейс.

### Цель

Один gateway; для путей, которым нужен только размер, — дешёвый счётчик или
`baseCount`, без полного DOM-обхода. Поведение, отображаемые числа и экспорт
не меняются.

## 2. План по шагам (не начинать все сразу)

### Шаг 1 — контракт count

- Добавить в `types/adapter.d.ts` и `adapters/base-adapter.ts` метод
  `countMessages(): number` (default `return this.extractMessages().length`).
- Qwen: override через `countMessageNodes()` **только после проверки
  семантики**. Сейчас `countMessageNodes()` считает непустые текстовые узлы;
  `extractMessages().length` может отличаться (на 376-чате встречались
  `kept=185` и `kept=374` в разные моменты). Если числа расходятся, для
  `messageCount`/`GET_STATS` использовать `baseCount`/`aiCmAdapterBaseCount`,
  а count — только как «есть ли сообщения» (stale/терминал).
- Тесты поведения (не source-pins): для каждого адаптера на существующей
  фикстуре count == extract length; Qwen count не вызывает extract (можно
  проверить счётчиком вызовов в песочнице).

### Шаг 2 — gateway и два горячих пути

- В `core/content-process-prelude.ts` добавить `aiCmAdapterCount()` рядом с
  `aiCmAdapterPassGet/Text`; внутри — adapter count, с fallback.
- `GET_STATS`:
  `baseSeen && baseCount` → `aiCmAdapterCount()` → `extractMessages()` только
  если count недоступен/не доказан. Число в ответе должно остаться прежним
  (376 на тестовом чате).
- `staleTimer`: проверять `aiCmAdapterCount() > 0`; полный extract не нужен.
- Замер: на Qwen 376 открыть попап с `aiCmPerf=1`; в логе не должно быть
  нового `qwen.extract` от `GET_STATS`.

### Шаг 3 — остальные точки

- Терминальный reshoot: count вместо полного извлечения (нужен только размер
  базы; `aiCmAdapterBaseCount`).
- `export-manager` диагностика DeepSeek: count (только под `aiCmDebug`).
- `content.ts:1920` Gemini и `hybrid-tail:405` ChatGPT — **не трогать**:
  им нужен текст/visible messages.
- Не менять `processAndSend`/canonical/export pipeline.

### Шаг 4 — защита от рецидива

- Новое правило `tools/architecture-lint.mjs`: прямой
  `currentAdapter.extractMessages(` запрещён вне `adapters/` и
  gateway-файла (разрешить `content-process-prelude.ts` и, если нужно,
  тестовые срезы).
- Обновить `--list-rules`/тесты architecture-lint; правило должно ловить
  намеренное нарушение и не ломать существующие 5 правил.

### Шаг 5 — гейты и live

- `npx jest --silent` — ожидание **321/4870/7** (число может вырасти только
  за счёт новых behavior-тестов).
- `npx tsc --noEmit`, `npx eslint . --max-warnings 0`,
  `npx jest tests/catch-hygiene.test.js`, `npm run lint:arch`,
  `npm run build` (53 `.js`).
- Live Qwen FF/Chrome, чат `56131c00` (376):
  - открыть попап; число сообщений = 376 (как до правки);
  - в логе нет тяжёлого `qwen.extract` от `GET_STATS`;
  - экспорт: имя без `[LOW CONFIDENCE]`, тело 594 645 символов,
    SHA-256 `3a08eada…` (эталон 2.4.4).
- Повторить короткий smoke на одном не-Qwen адаптере (Gemini/ChatGPT):
  попап/бейдж без регресса.

## 3. Ограничения

- Экспорт байт-в-байт; никаких изменений формата/ролей.
- Не трогать ESM/classic-границу, `with(D)`/`__bind`, пороговые оси.
- `tests/behavior-only-gate.test.js` запрещает новые тесты, читающие
  product-исходники. Новые тесты — behavior-only (`loadAsClassic`/песочница),
  без `readFileSync` по `core/`.
- `tests/fixtures/catch-whitelist.json` пинует silent catch по `file:line`:
  вставки в `content.ts`/`base-handler.ts` сдвинут строки. После правок —
  `node tools/_r1-repin-catch-whitelist.js` из чистого состояния и коммит
  фикстуры; либо вставлять код после последнего запиненного catch.
- Версия не меняется (2.4.4); CHANGELOG не трогать — это не релиз.

## 4. Файлы

- `types/adapter.d.ts`, `adapters/base-adapter.ts`, `adapters/qwen-adapter.ts`
- `core/content-process-prelude.ts` (gateway)
- `core/content.ts`, `core/base-handler.ts`, `core/export-manager.ts`
- `tools/architecture-lint.mjs` + его тесты
- новые behavior-тесты (имя на выбор, без source-read)
- `tests/fixtures/catch-whitelist.json` (только если сдвиг)

## 5. После P1-1

1. **P1-2:** замер `aiCmDomTextSig`/`aiCmDomRealTextLen`, `debugLog`,
   `countMessageNodes` в cache-key; фикс только по цифрам. План — в
   architecture-report, раздел P1-2.
2. **P1-3:** `tools/bump-version.mjs` + обязательный catch-repin; затем
   packaging (`package-chrome.mjs`).

## 6. Команды

```powershell
cd C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean
git status --short
npx jest tests/... --silent
npx tsc --noEmit
npx eslint . --max-warnings 0
npx jest tests/catch-hygiene.test.js --silent
npm run lint:arch
npm run build
```

Live-разбор Qwen-лога:
`node acceptance/02.12.26/qwen-perf/perf-report.mjs <log>`.
