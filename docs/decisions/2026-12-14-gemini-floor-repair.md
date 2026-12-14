# Gemini floor repair: противоречивый пол (2026-12-14)

## Проблема

Пол (`ai-cm-gemini-floor-g3-<conv>`) — HWM прошлой полной сборки. Timebox
2026-12-14 нашёл испорченную запись **66 / 541 094** при чистой базе
**113 / 153 142** (веб — 38.8 % / 48 499 токенов). Последствия:

- resolveFloor/v78 поднимают `effectiveLen` до 541K, пока база меньше 66 ходов
  (бейдж раздут в разы);
- `stableFloorConfirm`/`stableCheck74` подтверждают полноту по `count` пола:
  усечённая 66-ходовая база покрывает пол тривиально;
- `saveFloor` требует `baseComplete && reachedStart`, поэтому чистая база
  113 не сохраняется и пол навсегда остаётся испорченным.

Снимать `base-complete-stall`/stall-guard нельзя: timebox показал 90
`stall-retry` на stale-курсоре без роста.

## Решение

1. `floorContradictionVerdict(floor, {baseCount, baseLen})` — чистое решение:
   пол противоречит базе, только если `baseCount` **строго** больше
   `floorCount`, а `baseLen` меньше половины `effectiveLen`. Равный count при
   меньшем тексте не трогается — это штатное самоунижение
   (`selfHealFloorVerdict`).
2. `writeRepairedFloor` — отдельная точка записи (общий `writeFloorRecord` с
   `writeSelfHealedFloor`), источник `floor-contradiction-rebuild`.
   `saveFloor`/HWM/self-heal не переписаны.
3. `core/gemini/gemini-ingest.js` — при вердикте заменяет запись текущей базой
   **до** `resolveFloor` и эмиссии.
4. `core/gemini/gemini-oracle.js` — противоречивый пол не участвует в
   `floor-confirm` и в `loader-stable-stop` (`floorCount78 = 0`); остаётся
   только физический `top`.

## Проверка

- Новый `tests/adapters/gemini-floor-contradiction.test.js` — 16 тестов:
  чистый вердикт (живые числа 66/541094 vs 113/153142, границы, мусор),
  `writeRepairedFloor`, проводка ingest/oracle, поведение реального
  `stableFloorConfirm` в песочнице.
- `npx jest tests/adapters/gemini` — 38 suites / 676 passed / 2 skipped.
- Полный Jest — 354 suites / 5 280 passed / 7 skipped.
- `lint:strict`, `lint:arch` (8 правил, 255 файлов, 0 нарушений), eslint
  изменённых файлов — OK.
- Обновлены line-pins в `gemini-ingest-module.test.js` (+9 строк обёртки
  `repairFloor`).

## Живая проверка (hub, длинный чат `1984298ffe185ef1`)

Debug-сборка hub, копия login-профиля, CDP, только метаданные (без текста
чатов). На этом прогоне вердикт **не сработал**: пол `60 / 431 586`, база
дошла до `60 / 431 586` (равный count), пагинация остановилась
`early-stop reason=clean-end-unscrollable`, оракул подтвердил полноту
(`oracle=clean-end-stable`), затем состояние упало до `20 / 13 424` с
`baseComplete=true` — бейдж **5.0 %** против веб-38.8 %.

Вывод: floor-repair закрывает случай «count меньше, текст больше», но не
текущий блокер. На этом чате испорчена сама база (≈7.2K символов на ход против
≈1.4K в вебе), а `vf5`/restore откатывает её к 20 ходам, сохраняя
`baseComplete=true`. Следующий шаг — валидация плотности/дублей базы и
расследование отката после `vf5`, а не дальнейшее ослабление stall-guard.
