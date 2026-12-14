/**
 * FLOAT-FIX (198): restored tape не применяется поверх полной сетевой базы.
 *
 * Живой дефект: после loader-done лента снова давала базу 125 788 при сетевой
 * 122 908 (+2 880) → бейдж 30.8 % вместо 29.9 % и расхождение с hub.
 *
 * Два гарда:
 *   1) content-tape-restore: skip, если baseSeen && baseComplete;
 *   2) ingest: при reachedStart сетевой текст авторитетен для restored-хода
 *      (shrink-guard больше не оставляет более длинный текст ленты).
 */

const { shouldSkipTapeRestore } = require('./helpers/load-esm.js').loadEsmModule('utils/tape-restore-decision.ts');
const { shouldInvalidateTape } = require('./helpers/load-esm.js').loadEsmModule('utils/gemini-intercept-logic.ts');
const { readModuleSource } = require('./helpers/read-module-source.js');

describe('shouldSkipTapeRestore: чистое решение', () => {
  test('сеть + полная база → skip', () => {
    expect(shouldSkipTapeRestore({ baseSeen: true, baseComplete: true })).toBe(true);
  });

  test('сеть неполная / ещё не пришла → ленту применять можно', () => {
    expect(shouldSkipTapeRestore({ baseSeen: true, baseComplete: false })).toBe(false);
    expect(shouldSkipTapeRestore({ baseSeen: false, baseComplete: true })).toBe(false);
    expect(shouldSkipTapeRestore({ baseSeen: false, baseComplete: false })).toBe(false);
  });

  test('null/undefined/пустой вход → не skip', () => {
    expect(shouldSkipTapeRestore(null)).toBe(false);
    expect(shouldSkipTapeRestore(undefined)).toBe(false);
    expect(shouldSkipTapeRestore({})).toBe(false);
  });
});

describe('shouldInvalidateTape: инвалидация ленты при restored-only ходах', () => {
  test('reachedStart + restored-only > 0 → удалить ленту', () => {
    expect(shouldInvalidateTape(true, 16)).toBe(true);
    expect(shouldInvalidateTape(true, 1)).toBe(true);
  });

  test('не reachedStart или нет restored-only → не трогать', () => {
    expect(shouldInvalidateTape(false, 16)).toBe(false);
    expect(shouldInvalidateTape(true, 0)).toBe(false);
    expect(shouldInvalidateTape(null, 5)).toBe(false);
    expect(shouldInvalidateTape(true, null)).toBe(false);
    expect(shouldInvalidateTape(undefined, undefined)).toBe(false);
  });
});

describe('проводка гардов', () => {
  test('content-tape-restore пропускает restore при полной базе', () => {
    const src = readModuleSource('core/content-tape-restore.ts');
    expect(src).toContain('shouldSkipTapeRestore({ baseSeen');
    expect(src).toContain('baseComplete }))');
    expect(src).toContain('skip reason=base-complete');
  });

  test('ingest отдаёт приоритет сети для restored-хода при reachedStart', () => {
    const src = readModuleSource('core/gemini/gemini-ingest.js');
    expect(src).toContain('preferNetRestored = (reachedStart === true && recRest.pageMode === \'restored\')');
    expect(src).toContain('restored-overridden-by-net');
    expect(src).toContain('keepFilesRm');
  });

  test('ingest инвалидирует ленту при reachedStart + restored-only', () => {
    const src = readModuleSource('core/gemini/gemini-ingest.js');
    expect(src).toContain('shouldInvalidateTape(reachedStart, restoredOnlyTape)');
    expect(src).toContain('ai-cm-tape-invalidate');
    expect(src).toContain('tape-invalidate reason=restored-only');
  });

  test('content-tape-restore слушает инвалидацию и удаляет ленту', () => {
    const src = readModuleSource('core/content-tape-restore.ts');
    expect(src).toContain('AI_CM_EVENTS.tapeInvalidate');
    expect(src).toContain('GeminiTapeStore.remove(cidTi)');
    expect(src).toContain('invalidated convId=');
  });

  test('лоадер вызывает checkTapeInvalidate по завершении', () => {
    const loader = readModuleSource('core/gemini/gemini-loader-scroll.js');
    expect(loader).toContain('D.checkTapeInvalidate(convId)');
    const core = readModuleSource('core/gemini/gemini-intercept.js');
    expect(core).toContain('function checkTapeInvalidate(convId)');
    expect(core).toContain('checkTapeInvalidate: checkTapeInvalidate,');
  });
});
