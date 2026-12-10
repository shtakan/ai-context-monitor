# Qwen extraction snapshot — Phase 4 spike

Дата: 2026-12-10. Статус: **no-go**. Продуктовый код не менялся.

Источник: `docs/decisions/2026-12-clean-core-strangler.md`, Phase 4.
Вопрос: стоит ли вводить отдельный adapter-level `ConversationSnapshot` для Qwen,
если один проход extraction уже кэшируется в `core/content-process-prelude.ts`?

## Метод

Инструмент: `tools/qwen-snapshot-spike.mjs`.
Среда: jsdom, синтетическая Qwen-лента (user/assistant, reasoning-панели,
MCP-панели), Node v24.18.0, 7 замеров на размер, 2 прогрева.

Сравнивались три сценария на одном DOM:

| Сценарий | Что делает | Реальные extract-вызовы |
| --- | --- | --- |
| `legacy` | `extractMessages` + `countMessages` + `getFullDialogText` | 2 (getFull делает второй проход) |
| `pass-cache` | один `extractMessages`, `countMessages`, fullText из массива — текущий `aiCmAdapterPassGet/Text` | 1 |
| `snapshot` | один `extractMessages`, snapshot `{messages,count,fullText}`, чтения без DOM | 1 |

Плюс dual-run: `compareQwenMessages(messages, capture())`.

## Результаты

| Сообщений | legacy | pass-cache | snapshot | legacy → pass | pass → snapshot |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 30,011 ms | 13,413 ms | 12,394 ms | **2,24×** | 1,08× |
| 200 | 101,889 ms | 51,100 ms | 47,549 ms | **1,99×** | 1,08× |
| 500 | 253,404 ms | 127,544 ms | 123,165 ms | **1,99×** | 1,04× |

Проверки паритета на всех размерах:

- `messages` — одинаковые;
- `fullText` — одинаковый;
- count — 50/50/50, 200/200/200, 500/500/500;
- dual-run `compareQwenMessages` — `same`, `firstDiff=-1`.

## Вывод

**No-go для отдельного adapter-level snapshot.**

Что уже есть:

- `aiCmAdapterPassGet` в `content-process-prelude.ts` уже является единым
  снимком Qwen: TTL 10 с, инвалидация по `site|convId|DOM-revision|nodes`;
- `aiCmAdapterPassText` читает fullText из того же снимка, без второго обхода;
- `countMessages()` у Qwen уже дешёвый (`countMessageNodes`), а не полный
  extract;
- `capture()` вызывает extract только в dual-run под флагом
  `aiCmV2Messages`, не на обычном пользовательском пути.

Что дал бы новый слой:

- pass-cache уже убирает второй проход: **~2×** против legacy;
- adapter snapshot поверх pass-cache даёт **3,6–8,2 %**, в пределах шума и
  стоимости дополнительной инвалидации;
- замена `countMessages()` на `messages.length` из snapshot изменила бы
  семантику счётчика (у Qwen это осознанное приближение сверху), а не только
  производительность.

Поэтому оставляем текущий pass-cache. Возвращаться к отдельному snapshot
имеет смысл только если live-профиль покажет повторный extraction вне
pass-cache, либо если typed snapshot понадобится для читаемости — но тогда
его надо встраивать в существующий pass-cache, а не создавать второй слой
инвалидации.

## Ограничения

- Синтетический DOM, не live-страницы; персональные дампы не использовались.
- `capture()`/dual-run не входит в замеренные сценарии, кроме проверки
  паритета.
- Абсолютные ms зависят от машины; решение — по соотношению и структуре
  вызовов.

## Воспроизведение

```powershell
npm run spike:qwen-snapshot -- --sizes=50,200,500 --iterations=7 --markdown
# JSON: qwen-snapshot-spike-report.json (gitignored)
```
