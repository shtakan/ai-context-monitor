/**
 * Clean core Phase 2: registry SSOT (core/platforms/registry.json) и
 * generated-снимок registry.ts должны быть синхронны.
 *
 * Тест намеренно не читает продуктовые исходники: он гоняет CLI-генератор
 * в режиме --check и проверяет его JSON-отчёт (behavior-only gate).
 */

'use strict';

const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const GEN = path.join(ROOT, 'tools', 'gen-platform-registry.mjs');
const { platformRuntimes } = require('../core/platforms/runtime.ts');

function runCheck() {
  const result = spawnSync(process.execPath, [GEN, '--check', '--json'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 20000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout);
}

describe('platform registry', () => {
  test('generated registry.ts синхронен с registry.json', () => {
    const report = runCheck();
    expect(report.changed).toBe(false);
    expect(report.platforms).toBeGreaterThanOrEqual(1);
  });

  test('Qwen-дескриптор имеет порядок scripts и старые id', () => {
    const report = runCheck();
    const qwen = report.descriptors.find((p) => p.id === 'qwen');
    expect(qwen).toBeTruthy();
    expect(qwen.registrationId).toBe('ai-cm-qwen-intercept-v5');
    expect(qwen.scripts).toEqual([
      'utils/debug.js',
      'core/qwen/pagination.js',
      'core/qwen/files.js',
      'core/qwen/intercept.js',
    ]);
    expect(qwen.unregisterIds).toContain('ai-cm-qwen-intercept-v4');
    expect(qwen.entry).toBe('core/qwen/intercept.ts');
  });

  test('Gemini-descriptor: classic cluster without entry, 22 scripts, id v20', () => {
    const report = runCheck();
    const gemini = report.descriptors.find((p) => p.id === 'gemini');
    expect(gemini).toBeTruthy();
    expect(gemini.registrationId).toBe('ai-cm-gemini-intercept-v21');
    expect(gemini.matches).toEqual([
      'https://gemini.google.com/*',
      'https://aistudio.google.com/*',
    ]);
    expect(gemini.scripts).toHaveLength(22);
    expect(gemini.scripts[0]).toBe('utils/debug.js');
    expect(gemini.scripts[gemini.scripts.length - 1]).toBe('core/gemini/gemini-intercept.js');
    expect(gemini.entry).toBeUndefined();
    expect(gemini.unregisterIds).toContain('ai-cm-gemini-intercept-v19');
    expect(gemini.world).toBe('MAIN');
    expect(gemini.runAt).toBe('document_start');
  });

  test('runtime-слой: descriptor → registration без ручного литерала', () => {
    const report = runCheck();
    const runtime = platformRuntimes(report.descriptors)[0];
    expect(runtime.descriptor).toBe(report.descriptors[0]);
    expect(runtime.registration).toEqual({
      id: 'ai-cm-qwen-intercept-v5',
      matches: ['https://chat.qwen.ai/*'],
      js: [
        'utils/debug.js',
        'core/qwen/pagination.js',
        'core/qwen/files.js',
        'core/qwen/intercept.js',
      ],
      runAt: 'document_start',
      world: 'MAIN',
      allFrames: false,
    });
  });
});
