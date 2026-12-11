'use strict';

/**
 * Исходник core-модуля для source-level пин-тестов сьюта (Core Wave 2).
 *
 * Пин-тесты ищут в исходнике и код (`var aiCmSanitizeSkipLogged = {};`), и
 * комментарии, и режут функции по балансу скобок. После перевода
 * core/base-handler, core/hybrid-tail, core/export-manager и core/content на
 * TypeScript сырой текст содержит аннотации и EOF-блоки интерфейсов, поэтому для
 * ЭТИХ четырёх
 * модулей отдаётся текст, равный прежнему (до миграции): `stripTypesKeepComments`
 * снимает типы, СОХРАНЯЯ комментарии и модульный формат (UMD-хвост
 * `module.exports = Api` остаётся как был).
 *
 * Ранее мигрированные модули (core/state.ts, core/widget.ts, utils/*.ts) и все
 * `.js` отдаются как есть: часть тестов пиннит уже типизированные подписи.
 */
const fs = require('fs');
const path = require('path');
const { stripTypesKeepComments } = require('./read-module-source.js');

const ROOT = path.join(__dirname, '..', '..');

const STRIPPED = new Set([
  'core/base-handler.ts',
  'core/hybrid-tail.ts',
  'core/export-manager.ts',
  'core/content.ts',
  'core/content-url.ts',
  'core/content-diag.ts',
  'core/content-pdf.ts',
  'core/content-aistudio.ts',
  'core/content-autoexport.ts',
  'core/content-threshold-policy.ts',
  'core/content-manual-export.ts',
  'core/content-model.ts',
  'core/content-resync.ts',
  'core/content-snapshot-policy.ts',
  'core/content-byok.ts',
  'core/content-metrics.ts',
  'core/content-archive.ts',
  'core/content-publish.ts',
  'core/content-tape-restore.ts',
  'core/content-observer.ts',
  'core/content-process-prelude.ts',
  'core/content-metric-diag.ts',
  // P2-1: Qwen-runtime вынесен из core/content.ts в отдельный classic-модуль
  // (manifest: перед core/content.ts); песочницы читают stripped-текст.
  'core/content-qwen.ts',
  'core/aistudio/intercept.ts',
  'core/gemini/gemini-payload.ts',
  'core/qwen/pagination.ts',
  'core/gemini/gemini-parse.ts',
  'core/gemini/gemini-rpc.ts',
  'core/perplexity-intercept.ts',
  'core/page-intercept.ts',
  // Stage 20: classic MAIN-модули вложений переведены на TypeScript in-place;
  // тесты исполняют их в vm/new Function и потому читают stripped-текст.
  'core/qwen/files.ts',
  'core/gemini/gemini-files.ts',
  // Stage 21: classic MAIN-модуль вложений AI Studio переведён на TypeScript
  // in-place; тесты исполняют его в vm и потому читают stripped-текст.
  'core/aistudio/files.ts',
  // Stage 22a: ESM MAIN-перехватчик Claude; vm/eval-тесты читают stripped-текст.
  'core/claude-intercept.ts',
  // Stage 23a: ESM MAIN-перехватчик Qwen; vm/eval-тесты читают stripped-текст.
  'core/qwen/intercept.ts',
  // Stage 24a: ESM MAIN-перехватчик Google Search AI; vm/eval-тесты читают stripped-текст.
  'core/google-search-intercept.ts'
]);

/**
 * @param {string} rel путь от корня репозитория
 * @param {string} [src] уже прочитанный исходник (вызывающий читает сам — так
 *   source-пин остаётся видимым для behavior-gate: `readFileSync` в его теле)
 */
function readCore(rel, src) {
  const text = typeof src === 'string' ? src : fs.readFileSync(path.join(ROOT, rel), 'utf8');
  return STRIPPED.has(rel.replace(/\\/g, '/')) ? stripTypesKeepComments(text, rel) : text;
}

module.exports = { ROOT, readCore };
