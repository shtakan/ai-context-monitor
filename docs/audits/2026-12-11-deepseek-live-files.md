# D3 (open): DeepSeek live attachments are not captured until reload

Дата: 2026-12-11. Статус: **open** (диагностика запроса не завершена).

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
