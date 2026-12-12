/**
 * utils/google-search-folwr-parser-publish.ts — публикация GSA-парсера в MAIN-мир.
 *
 * Только для classic-артефакта dist/utils/google-search-folwr-parser.js:
 * build.mjs конкатенирует этот файл с парсером и снимает import. ISOLATED-бандл
 * (content.js) сюда не импортирует — ему нужны лишь конкретные функции.
 */

import { googleFolwrUtils, parseGoogleFolwrOpen } from './google-search-folwr-parser.ts';

if (typeof window !== 'undefined') {
  (window as any).parseGoogleFolwrOpen = parseGoogleFolwrOpen;
  (window as any).GoogleFolwrUtils = googleFolwrUtils;
}
