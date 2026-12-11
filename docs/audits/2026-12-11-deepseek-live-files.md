# D3 (fixed): DeepSeek live attachments are not captured until reload

Дата: 2026-12-11. Статус: **fixed** (84d55bc + XHR-ветка). Evidence: docs/acceptance/2026-12-11-deepseek-smoke/g4b-live-files.json.

## Симптом

Синтетический чат `8874c621…`: пользователь прикрепил `pilot-note.txt` (TXT 17B) и
спросил «Что в файле…». Модель ответила `alpha beta gamma` (файл реально прочитан).

До F5:

- `AiCmDeepseekFiles.fileQueueStats()` → `{ pending: 0, queued: 0, texts: 0, keys: [] }`;
- `fileTextsByMsg` — пустой объект;
- в консоли нет ни одного `deepseek-files` события.

После F5:

- `texts: 1`, ключ `8874c621…\u00003`, длина текста 15;
- то есть файл подтягивается только из истории, как это было у Qwen (P4).

## Что уже известно

- В UI вложение есть: `pilot-note.txt TXT 17B`.
- `enqueueChainFiles(chain, signals)` вызывается только из `deepseek-ingest.js`
  (разбор `history_messages`), live-SSE путь файлы не ставит.
- Протокол DeepSeek (docs/BSK-CHEATSHEET.md): `push({type:"FILE", id:-2, files})` +
  `push({type:"REQUEST", content, id:-1})`, в запросе — `ref_file_ids`.
- Захват completion-запроса на живой отправке не удался: пользователь отправил
  сообщение в дублирующей вкладке (`2009683618`), вне захваченного таба.

## План диагностики

1. Открыть чистую вкладку DeepSeek под bsk, включить `debug start`.
2. Пользователь прикрепляет файл и отправляет сообщение **в этой вкладке**.
3. Снять `POST /api/v0/chat/completion`: поля `ref_file_ids`, id сообщения/parent,
   `chat_session_id`.
4. Решить привязку: enqueue по `ref_file_ids` + ключ сообщения из запроса; либо
   после stream-end дернуть history и разобрать её как F5.

## Влияние

- live-экспорт без файла (метка/текст появляются только после F5);
- блокирует G4 DeepSeek-smoke.


## Фикс и проверка

- completion-запрос ловит `ref_file_ids` в fetch- и XHR-обёртках;
- после `ai-cm-deepseek-sse-finished` (или 20-с фолбэка) вызывается `refetchFullHistory`;
- ingest истории раскладывает FILE-фрагменты в files-модуль, как при F5.

Проверка: после F5 отправлен новый файл без перезагрузки. Появился ключ
`8874c621…\u000011` с текстом 15 символов; `msgs=10`, `baseComplete=true`, очередь пуста.
