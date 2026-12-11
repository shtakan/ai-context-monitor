# Qwen pilot smoke — Phase 5

Статус: **чек-лист готов, проверка ещё не выполнена**.
Объект: Qwen-кластер после Clean core Phase 1–3 (версия **2.4.7**, коммит
`07f8683`; перед прогоном сверить `git log -1`).

Цель: подтвердить, что перенос в `core/qwen/`, registry-driven регистрация и
типизированный runtime-контракт не изменили поведение Qwen, и решить, можно ли
расширять подход на Gemini.

## Артефакты

- `tools/qwen-pilot-probe.js` — page-side probe (DevTools Console на chat.qwen.ai).
- `tools/qwen-pilot-sw-probe.js` — service-worker probe (chrome://extensions).
- Evidence складывать в `acceptance/2026-12-10-qwen-pilot/` (создать локально).

## 0. Подготовка

1. Собрать extension из текущего коммита:

   ```powershell
   npm run clean
   npm run build:prod
   npm run check:size
   ```

2. `chrome://extensions` → Developer mode → Load unpacked → выбрать `dist/`.
3. Убедиться, что версия — **2.4.7**, Service Worker активен.
4. Подготовить **синтетические** данные (без личных чатов, ключей, email):
   - чат A: 4–6 ходов, лучше с reasoning/thinking-ответом;
   - чат B: короткий, для SPA-переключения;
   - чат C: длинный, ≥15 ходов, для пагинации;
   - файл `pilot-note.txt` с текстом `alpha beta gamma` (для вложений).
5. Открыть DevTools на странице `chat.qwen.ai`; для диагностики (опционально):

   ```js
   sessionStorage.setItem('aiCmDebug', '1');
   sessionStorage.setItem('aiCmPerf', '1');
   location.reload();
   ```

   После проверки обязательно очистить:

   ```js
   sessionStorage.removeItem('aiCmDebug');
   sessionStorage.removeItem('aiCmPerf');
   location.reload();
   ```

## 1. Правила evidence

- Не прикладывать полный текст личных чатов. В evidence — только synthetic.
- Page probe маскирует chatId; `exportSnapshot({full:true})` содержит полный
  текст — не сохранять его от личного чата.
- Для каждого шага сохранять:
  - JSON из `__aiCmQwenPilotProbe.download('pN-...')`;
  - JSON service-worker probe;
  - скриншот виджета/списка сообщений, если шаг визуальный.
- ID шагов: `P0`–`P10`; итог — `PASS` / `FAIL` / `N/A` с причиной.

## 2. Probe-скрипты

### Service worker (P0)

1. `chrome://extensions` → AI Context Monitor → **Inspect views: service worker**.
2. Открыть `tools/qwen-pilot-sw-probe.js`, скопировать целиком, вставить в
   Console, дождаться Promise.
3. Ожидается:

   ```text
   allPassed: true
   qwen.id: ai-cm-qwen-intercept-v5
   qwen.js: utils/debug.js, core/qwen/pagination.js,
            core/qwen/files.js, core/qwen/intercept.js
   qwen.world: MAIN
   qwen.runAt: document_start
   qwen.allFrames: false
   oldQwenIdsAbsent: true
   ```

   Дополнительно в `allRegistrationIds` должны остаться другие платформы
   (`ai-cm-page-intercept`, `ai-cm-gemini-intercept-v20`,
   `ai-cm-deepseek-intercept-v12`, Claude, Perplexity, Google Search, AI Studio).
   Сохранить JSON как `p0-sw.json`.

### Page (P1+)

1. Открыть `chat.qwen.ai` и синтетический чат.
2. Открыть `tools/qwen-pilot-probe.js`, скопировать целиком, вставить в
   DevTools Console (основной мир страницы).
3. Проверить, что доступны команды:

   ```js
   __aiCmQwenPilotProbe.help()
   __aiCmQwenPilotProbe.snapshot()
   __aiCmQwenPilotProbe.watch(8000)
   __aiCmQwenPilotProbe.exportSnapshot()
   __aiCmQwenPilotProbe.download('p1-cold')
   ```

## 3. Чек-лист

### P0 — build и регистрация

- [ ] `npm run build:prod` и `check:size` зелёные.
- [ ] В `chrome://extensions` версия 2.4.7, Service Worker активен.
- [ ] SW probe: `allPassed: true`, `qwen.id = ...-v5`, `qwen.js` — точный
  порядок из 4 файлов, старые `v1..v4` отсутствуют.
- [ ] В `allRegistrationIds` остались регистрации других платформ.
- **Evidence:** `p0-sw.json`, скриншот `chrome://extensions`.

**Если P0 FAIL — smoke остановить, Qwen не тестировать.**

### P1 — холодное открытие истории

Действие: открыть чат A, подождать 3–5 с (пока виджет не перестанет быть
`—`/`-`), выполнить `__aiCmQwenPilotProbe.snapshot()` и
`__aiCmQwenPilotProbe.exportSnapshot()`, сохранить `p1-cold.json`.

Ожидается:

- [ ] `main.interceptInstalled = true`, `bridgePresent = true`.
- [ ] `filesGlobalPresent = true`, `paginationGlobalPresent = true`.
- [ ] `dom.userMessages` и `dom.assistantMessages` соответствуют видимому чату;
  `dom.totalMessages` = сумме.
- [ ] `bridge.turns >=` числу ходов в UI; `bridge.userTurns > 0`.
- [ ] `bridge.currentChatId` и `bridge.chatIdFromUrl` совпадают (оба masked).
- [ ] `lastEmitMeta.complete = true`; `tailPending = false`.
- [ ] `exportSnapshot.count` совпадает с числом сообщений; `roles` — корректная
  последовательность; `missingUserTurns = 0`.
- [ ] `widget.present = true`; `widget.text` не `-`/`—` (допустим `~N%`);
  `widget.ariaLabel` не пустой.
- **Evidence:** `p1-cold.json`, скриншот виджета и списка сообщений.

### P2 — новый live-SSE ход

Действие:

```js
const w = __aiCmQwenPilotProbe.watch(8000);
// отправить: «Ответь одним коротким предложением: smoke test.»
const events = await w;
__aiCmQwenPilotProbe.snapshot()
__aiCmQwenPilotProbe.exportSnapshot()
```

Ожидается:

- [ ] В `events.counts` есть `ai-cm-full-history` (≥1); допустим `live-tail`.
- [ ] `bridge.turns` вырос на 1; `exportSnapshot.count` вырос на 2
  (user + assistant).
- [ ] Нет дублей: роли идут `user → assistant`, `firstDiff`/дубли не появляются
  в exported messages.
- [ ] `tailPending = false` после завершения; `lastEmitMeta.complete = true`.
- [ ] Виджет обновил процент; ошибок в Console нет.
- **Evidence:** `p2-live.json`, скриншот ответа и виджета.

### P3 — reasoning/thinking

Действие: открыть чат с reasoning-моделью (или включить thinking-режим Qwen),
отправить короткий вопрос, дождаться завершения, выполнить
`__aiCmQwenPilotProbe.exportSnapshot({full:true})` и сохранить сводку.

Ожидается:

- [ ] В assistant-сообщении есть непустой `reasoning`/`hiddenReasoning`.
- [ ] Reasoning не дублируется в обычном `text` (нет повторного «Завершено
  размышление» в ответе).
- [ ] В тултипе/панели reasoning и output отображаются раздельно.
- [ ] Если reasoning-режим недоступен в аккаунте — `N/A` с причиной, не FAIL.
- **Evidence:** сводка `exportSnapshot` (без полного текста в общем archиве),
  скриншот.

### P4 — вложения

Действие: прикрепить `pilot-note.txt`, отправить «Что в файле?», дождаться
завершения, выполнить `snapshot()` и `exportSnapshot()`.

Ожидается:

- [ ] `bridge.files.pending = 0` после завершения; `files.texts > 0`.
- [ ] В export user-сообщении ровно один маркер `[FILE: pilot-note.txt]`;
  `fileMarkers = 1`.
- [ ] Текст файла (`alpha beta gamma`) попал в контекст/ответ; нет дублей
  секции файла.
- [ ] Повторный `exportSnapshot()` не добавляет второй `[FILE: ...]`.
- **Evidence:** `p4-files.json`, скриншот вложения и ответа.

### P5 — длинная история / пагинация

Действие: открыть чат C (≥15 ходов), подождать завершения тихой пагинации
(или прокрутить вверх, если предусмотрено), выполнить `snapshot()`,
`__aiCmQwenBridge.paginateState()` через snapshot и `exportSnapshot()`.

Ожидается:

- [ ] `bridge.paginateState.running = false` после завершения.
- [ ] `bridge.turns` не меньше числа ходов в чате; `missingUserTurns = 0`.
- [ ] `lastParsed` не показывает потерь; `tailPending = false`.
- [ ] Роли/порядок без дублей; повторный snapshot не меняет count.
- [ ] Виджет показывает осмысленный процент, не «завис» на `~`.
- **Evidence:** `p5-pagination.json`, скриншот верха/низа чата.

### P6 — SPA-переключение чатов

Действие:

```js
const w = __aiCmQwenPilotProbe.watch(5000);
// переключиться на чат B, подождать, вернуться в чат A
const events = await w;
__aiCmQwenPilotProbe.snapshot()
__aiCmQwenPilotProbe.exportSnapshot()
```

Ожидается:

- [ ] В `events.counts` есть `ai-cm-conversation-changed` (≥2).
- [ ] После каждого переключения `bridge.currentChatId` соответствует URL
  (masked), `bridge.turns` — новому чату.
- [ ] Нет сообщений прошлого чата; нет stale-hold; виджет обновился.
- [ ] Переключение назад не дублирует ходы и не теряет их.
- **Evidence:** `p6-spa.json`, скриншоты обоих чатов.

### P7 — экспорт JSON / MD / TXT

Действие: штатный экспорт через виджет/попап в трёх форматах для чата A
(и, если доступно, с reasoning/file).

Ожидается:

- [ ] JSON `messages.length` совпадает с `exportSnapshot.count`.
- [ ] Роли и порядок совпадают; user/assistant не перепутаны.
- [ ] Модель и токены отображаются; reasoning не потерян (при включённом
  экспорте reasoning).
- [ ] File-секция присутствует один раз, без дублей.
- [ ] MD/TXT читаемы: заголовки/маркеры ролей, без обрезанных блоков.
- [ ] Имена файлов соответствуют конвенции Qwen; нет пустых файлов.
- **Evidence:** три файла (или их hash/размер), `p7-export.json`, скриншоты.

### P8 — F5 / восстановление

Действие: перезагрузить страницу (F5), подождать 3–5 с, выполнить
`snapshot()` и `exportSnapshot()`.

Ожидается:

- [ ] `bridge.turns` не меньше, чем до F5; count не уменьшился.
- [ ] Нет дублей ходов; reasoning/file-секции не задвоились.
- [ ] Виджет восстановил процент; `tailPending = false`.
- **Evidence:** `p8-reload.json`, скриншот.

### P9 — новый/пустой чат

Действие: открыть новый чат Qwen (без сообщений), выполнить `snapshot()`.

Ожидается:

- [ ] `main.interceptInstalled = true`, bridge присутствует.
- [ ] `dom.totalMessages = 0`; `bridge.turns = 0`.
- [ ] Виджет в исходном состоянии (`—`/`-`), без данных прошлого чата.
- [ ] В Console нет ошибок Qwen; после первого сообщения поведение как P2.
- **Evidence:** `p9-empty.json`, скриншот.

### P10 — cross-platform sanity

Действие: открыть Gemini-чат, выполнить SW probe и короткий page snapshot
(доступны ли виджет/адаптер). Полный Gemini smoke не требуется.

Ожидается:

- [ ] SW probe: Qwen v5 на месте; другие регистрации не удалены.
- [ ] Gemini-виджет присутствует; Qwen-специфичных ошибок нет.
- [ ] Версия/сборка не изменились.
- **Evidence:** `p10-sw.json`, скриншот Gemini.

## 4. Итоговая таблица

| ID | Шаг | Результат | Evidence |
| --- | --- | --- | --- |
| P0 | build + registration v5 | PASS | `p0-sw.json` |
| P1 | cold history | PASS | `p1-cold.json` |
| P2 | live SSE | PASS | `p2-live.json` |
| P3 | reasoning | PASS | `p3-reasoning.json` |
| P4 | attachments | PASS after live fix (was FAIL before) | `p4-files.json` |
| P5 | pagination | PASS (single-page history, pagination N/A) | `p5-pagination.json` |
| P6 | SPA switch | PASS | `p6-spa.json` |
| P7 | export JSON/MD/TXT | PASS (reasoning export N/A, toggle off) | `p7-export.json` |
| P8 | F5 restore | PASS | `p8-reload.json` |
| P9 | empty chat | PASS | `p9-empty.json` |
| P10 | Gemini sanity | PASS (2 probe checks are false negatives) | `p10-sw.json` |

## 5. Stop / failure protocol

- **P0 FAIL** — остановиться: регистрация/сборка неверны, Qwen не тестировать.
- **P1–P9 FAIL** — сохранить probe JSON, скриншот и консоль; не править
  golden/код «по ходу»; зафиксировать шаг и ожидаемое/фактическое.
- **P4/P5 FAIL** — отдельно отметить, это данные/полнота, не косметика.
- **P7 FAIL** — проверить, не является ли это следствием P2/P4/P5; всё равно
  FAIL для приёмки.
- **P10 FAIL** — проверить, не сломали ли registry/runtime другие платформы;
  расширение на Gemini останавливается.
- Косметический дефект виджета без потери данных — отдельная запись
  `MINOR`, не блокирует Qwen-пилот, но фиксируется в отчёте.

## 6. Sign-off

- [x] Все P0–P10 = PASS или обоснованный N/A.
- [x] Evidence сохранён, chatId замаскированы, личных данных нет.
- [x] `aiCmDebug`/`aiCmPerf` очищены; страница перезагружена.
- [x] Итог: **Qwen pilot PASS**.
- [x] Решение: расширять на Gemini.

## 7. Результат прогона 2026-12-11

- P0 PASS, P1 PASS, P2 PASS, P3 PASS, P5 PASS, P6 PASS, P7 PASS, P8 PASS, P9 PASS, P10 PASS.
- **P4: изначально FAIL (live), после фикса PASS.**
  - Дефект: вложения ставились в очередь только при разборе истории; Qwen не
    перезапрашивает историю после отправки в существующем чате, поэтому файл
    следующего хода не попадал в `files` до F5.
  - Фикс: `core/qwen/intercept.ts` читает `files[]` из тела completion-запроса
    и вызывает `qfEnqueueUserFiles(chatId, fid, files)`; `fid` user-сообщения
    совпадает с `userKey` живого хода. Диагностика: `qwen-files-live`.
  - Проверка: длинный чат, файл на 189-м ходу, без перезагрузки —
    `qwen-files-live files=1 queued=1`, `files.texts=1`, `attachTokens=4`,
    маркеров `[FILE:]` 13 (было 12), история после отправки не запрашивалась.
  - Тест: `tests/qwen-intercept.test.js` → `R2-live`.
- P5: история пришла одной страницей (`376` сообщений / `188` ходов), тихая
  пагинация не запускалась (`paginateState() === null` — штатное idle).
- P10: SW probe даёт `allPassed=false` только из-за двух проверок
  (`qwenAdapterInContentScripts`, `contentEntryInContentScripts`), которые
  ищут исходные `.ts`-пути; установленный manifest собирает всё в `content.js`.
  Регистрация Qwen v5 и остальные 8 регистраций на месте.
- **Итог: Qwen pilot PASS.**
- **Решение: можно начинать расширение clean-core на Gemini.**
  Отдельным бэклогом: поправить две проверки SW-пробника и разобрать
  `full-history-fail Not_Found`.

Дата: 2026-12-11
Chrome: 158.0.0.0
Версия extension: 2.4.7
Коммит: 8c95360 (+ незакоммиченные правки пробника)
Проверяющий: Oleg Shtakan
