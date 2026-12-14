# Badge float e292: замороженный снимок на разморозке (2026-12-14)

## Симптом

Чат `e292103e4b521dae`, браузерное расширение: бейдж плавает
**38.9 % → 37.9 % → 38.8 %** без действий пользователя. Hub на том же чате
стабильно **37.9 % / 48 466**.

## Проверка ключа

Свежая загрузка: `[byok] настройки загружены: exactCount=false, key=(пусто)`.
Ключа нет, exact выключен. Ключ живёт только в `chrome.storage.session` за SW
(перезапуск Chrome очищает), legacy plaintext в local удаляются
`aiCmPurgeLegacyByokKeys()`. В local остаются `ai_cm_exact_token_count` и
`ai-cm-byok-cache` (`{convId, text, count, ts}`, TTL 1 ч; текст чата, не ключ;
без key/exact инертен). **Ключ с прошлых тестов не остался.**

## Корень

Логи одного cold start:

```
20:19:27  база 164 648 → 49 625 ток. (38.8 %), badge-update
20:19:28  база 161 771 → 48 466 ток. (37.9 %), badge-update + [ctx-snap]
20:10:06* loader-done → badge-unfreeze
```

`badge-unfreeze` брал **замороженный pre-freeze снимок** (49 641 / 38.8 %)
вместо текущей базы (48 466 / 37.9 %). Отсюда визуальный скачок. Это не
вложения (пул 2 064 постоянен), не ключ и не exact.

## Фикс (2026-12-14)

`core/content.ts`, обработчик `AI_CM_EVENTS.loaderFreeze`: при разморозке
(`on=false`) вызывается `processAndSend()` — пересчёт по текущей базе; старый
снимок остаётся только fallback'ом, если пересчёт бросил. Лог:
`badge-unfreeze: recompute from settled base`.

Диагностика (только `aiCmDebug`):
- `[effective-text] branch/baseLen/tailLen/tailCount` — `core/hybrid-tail.ts`;
- `[token-breakdown] baseTokens/attachAdd/finalTokens/effectiveLen` —
  `core/content-metrics.ts`.

## Проверка

- Новый `tests/gemini-badge-unfreeze-recompute.test.js` — 3 теста: разморозка
  зовёт `processAndSend` и не рисует старый снимок; fallback при ошибке;
  заморозка ничего не рисует. `gemini-monotonic-badge` обновлён под новый
  контракт.
- Полный Jest — **356 suites / 5 290 passed / 7 skipped**; `lint:strict`,
  `lint:arch` (8/256/0) — OK; `content.js` 406 167 / 412 000 B.
- Живой прогон после reload: `e292…` — **37.9 % / 48 466**, стабильно на
  15-м и 30-м замере; tooltip: `3.6 Flash Расширенная`, Авто 128 000, окно
  1 048 576, вложения 2 064. Hub — те же 37.9 %.
- `198…` после reload: 30.8 % / 39 433 (база 123 068, 120 ходов) против hub
  29.9 % / 122 908. Разница ≈1 150 токенов при +160 символах — отдельный
  attachment/metric-вопрос, не плавание; exact/BYOK не используется.

## Остаток 198: stale tape re-merge (2026-12-14)

Разбор расхождения 30.8 % / 39 455 против hub 29.9 % / 38 254:

```
20:34:49  textLen=125788  baseTokens=36875 + attach=2580 → 39455 (30.8 %)
20:34:51  textLen=122908  baseTokens=35709 + attach=2580 → 38289 (29.9 %)
          [ctx-snap] 38289; hub snapshot 38254 (разница 35 токенов)
20:35:22  badge-unfreeze: recompute from settled base → 39455 (30.8 %)
```

То есть финальный снимок и hub почти совпали (38 289 против 38 254, +35
токенов), но на `loader-done` база **снова стала 125 788** — вернулся
restored tape, и `mergeRestoredTurns`/shrink-guard оставил более длинный
текст (122 908 → 125 788, +2 880 символов). Это тот же класс, что e292
(+2 877 символов), но здесь он виден как 30.8 vs 29.9. Вложения постоянны
(2 580), ключа/exact нет.

**Вывод:** расхождение 198 — не токенизатор и не вложения, а повторное
применение устаревшей ленты поверх **полной** сетевой базы. Hub такой ленты
не имеет, поэтому 29.9.

### Инвалидация ленты (2026-12-14)

Добавлено:
- `content-tape-restore`: skip при `baseSeen && baseComplete`;
- `gemini-ingest`: при `reachedStart` сетевой текст перезаписывает
  restored-ход (`restored-overridden-by-net`);
- `GeminiInterceptLogic.shouldInvalidateTape(reachedStart, restoredOnly)` +
  `checkTapeInvalidate(convId)` в ядре: при `reachedStart=true` и оставшихся
  `pageMode='restored'` ходах диспатчит `ai-cm-tape-invalidate`;
- вызов `checkTapeInvalidate` из `emitBaseSnapshot` и по завершении лоадера
  (`gemini-loader-scroll`: `.then`/`.catch` до `notifyLoaderState(false)`);
- `content-tape-restore` слушает событие и вызывает
  `GeminiTapeStore.remove(convId)` (`invalidated convId=… reason=restored-only`).

Живой прогон после reload: `198…` — **29.9 % / 38 295** (hub 29.9 % /
38 254, +41 токен); `e292…` — **37.9 % / 48 524** (hub 37.9 %), оба стабильны
на повторных замерах. Лента 198 (16 restored-only ходов) удалена, следующая
загрузка собрала ходы из сети.

Тесты: `gemini-tape-restore-complete` (7), `events-catalog` обновлён,
`gemini-ingest-module` line-pins; полный Jest — **357 suites / 5 300 passed /
7 skipped**; `lint:strict`, `lint:arch` (8/257/0) — OK; `content.js`
406 866 / 412 000 B.

## Остаток

- Точный приоритет exact над эвристикой (BYOK) — отдельное улучшение, к этому
  плаванию не относится.
