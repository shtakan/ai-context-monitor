/**
 * utils/gemini-batchexecute-parser-publish.ts — публикация парсера в MAIN-мир.
 *
 * Только для classic-артефакта dist/utils/gemini-batchexecute-parser.js:
 * build.mjs конкатенирует этот файл с парсером и снимает import. ISOLATED-бандл
 * (content.js) сюда не импортирует — ему нужны лишь конкретные функции.
 */

import { api } from './gemini-batchexecute-parser.ts';

if (typeof window !== 'undefined') {
  (window as any).GeminiBatchexecuteParser = api;
}
