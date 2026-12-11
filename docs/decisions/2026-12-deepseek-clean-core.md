# DeepSeek clean-core (Phase 7.1+)

Статус: **7.1 в работе (2026-12-11)**.

## Факты

- Регистрация: id `ai-cm-deepseek-intercept-v12`, `world: MAIN`, `runAt: document_start`,
  `allFrames: false`, matches `https://chat.deepseek.com/*`.
- 12 classic-скриптов: debug → diag → netsync → refetch → parse → conv → emit → net →
  ingest → files → sse → intercept. Ядро использует `with (D)`-bind, поэтому bundle-entry
  запрещён — регистрируется как scripts-only платформа (как Gemini).
- Объём: 11 `core/deepseek-*.js` (~375 КБ) + `adapters/deepseek-adapter.ts` (23.7 КБ);
  `utils/deepseek-*` нет.
- Прежние id в текущем коде: снимаются только v10 и v11.

## Волны

### 7.1 — SSOT + wiring

**Статус: PASS 2026-12-11.** Evidence: `docs/acceptance/2026-12-11-deepseek-registry/p0-registry.json`.
Регистрация прогнана через registry-ветку (сняли v12 → reload): id v12, 12 скриптов
в точном порядке, старые v10/v11 сняты, Qwen/Gemini целы; DeepSeek-виджет на странице
показывает 0.2%, все 10 модулей загружены.

- Добавить `deepseek` в `core/platforms/registry.json` (scripts 12, id v12,
  unregisterIds v10/v11, без entry).
- Удалить жёсткий блок из `core/background.ts`; регистрация — общим циклом.
- Поведение не меняется: тот же id и js[].
- Приёмка: SW probe показывает v12 с 12 скриптами; DeepSeek-виджет жив; Qwen/Gemini целы.

### 7.2 — перенос кластера

**Статус: PASS 2026-12-11** (commit `148a437`). Evidence:
`docs/acceptance/2026-12-11-deepseek-registry/p1-move-v13.json`.

- 11 файлов в `core/deepseek/`, scripts[] обновлены, id `v12 → v13`, v12 в unregisterIds;
- lint: DeepSeek убран из flat-grandfathered, 0 нарушений;
- probe: v13, 12 скриптов, старые id сняты, Qwen/Gemini целы;
- страница DeepSeek: виджет 0.2%, live.

- `core/deepseek-*.js` → `core/deepseek/`, обновить scripts[].
- Смена путей ⇒ бамп id v12 → v13, v12 в unregisterIds.
- Архитектурный lint: убрать DeepSeek из flat-grandfathered.

### 7.3 — smoke

**Статус: PASS 2026-12-11.** Evidence: `docs/acceptance/2026-12-11-deepseek-smoke/`.

| Шаг | Результат |
| --- | --- |
| G1 холодная история | PASS (baseComplete, reachedStart) |
| G2 live-SSE | PASS (новый чат, 2 сообщения, 0.0%) |
| G4 вложения | PASS после D3 (live-дозапрос истории по ref_file_ids) |
| G6 SPA-переключение | PASS (10↔4 сообщения, файлы целы) |
| G7 экспорт JSON/MD/TXT | PASS (4 секции [FILE] с телом; TXT с ролями USER/ASSISTANT) |
| G8 F5 | PASS (использован в G1/G4) |
| G9 пустой чат | PASS (новый чат: —) |

Отдельно исправлен D3: live-вложения DeepSeek не попадали в files до F5 —
теперь после SSE-finish делается history-дозапрос (fetch+XHR детект `ref_file_ids`).

- Аналог Qwen/Gemini: холодная история, live-SSE, reasoning, вложения, SPA, экспорт,
  F5, пустой чат, cross-platform.

## Риски

- `with (D)`-контракт: не бандлить.
- Порядок scripts[] зафиксирован тестами (deepseek-order, qwen-provider-wiring).
- Любая правка scripts[] = новый registrationId.
