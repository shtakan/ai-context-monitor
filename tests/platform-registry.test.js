/**
 * Clean core Phase 2: registry SSOT (core/platforms/registry.json) и
 * generated-снимок registry.ts должны быть синхронны.
 *
 * Architecture hardening, шаг 1: manifest.json (host_permissions и
 * content_scripts[0].matches) тоже выводится из registry — проверяется через
 * tools/gen-manifest.mjs --check.
 *
 * Тест намеренно не читает продуктовые исходники: он гоняет CLI-генераторы
 * в режиме --check и проверяет их JSON-отчёты (behavior-only gate).
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const GEN = path.join(ROOT, 'tools', 'gen-platform-registry.mjs');
const GEN_MANIFEST = path.join(ROOT, 'tools', 'gen-manifest.mjs');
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

function runManifestCheck() {
  const result = spawnSync(process.execPath, [GEN_MANIFEST, '--check', '--json'], {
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

  test('DeepSeek-descriptor: classic cluster without entry, 12 scripts, id v12', () => {
    const report = runCheck();
    const deepseek = report.descriptors.find((p) => p.id === 'deepseek');
    expect(deepseek).toBeTruthy();
    expect(deepseek.registrationId).toBe('ai-cm-deepseek-intercept-v13');
    expect(deepseek.matches).toEqual(['https://chat.deepseek.com/*']);
    expect(deepseek.scripts).toHaveLength(12);
    expect(deepseek.scripts[0]).toBe('utils/debug.js');
    expect(deepseek.scripts[deepseek.scripts.length - 1]).toBe('core/deepseek/deepseek-intercept.js');
    expect(deepseek.entry).toBeUndefined();
    expect(deepseek.unregisterIds).toEqual([
      'ai-cm-deepseek-intercept-v10',
      'ai-cm-deepseek-intercept-v11',
      'ai-cm-deepseek-intercept-v12',
    ]);
    expect(deepseek.world).toBe('MAIN');
    expect(deepseek.runAt).toBe('document_start');
  });

  test('AI Studio-descriptor: classic cluster, 3 scripts, id v2', () => {
    const report = runCheck();
    const aistudio = report.descriptors.find((p) => p.id === 'aistudio');
    expect(aistudio).toBeTruthy();
    expect(aistudio.registrationId).toBe('ai-cm-aistudio-intercept-v2');
    expect(aistudio.matches).toEqual(['https://aistudio.google.com/*']);
    expect(aistudio.scripts).toEqual([
      'utils/debug.js',
      'core/aistudio/intercept.js',
      'core/aistudio/files.js',
    ]);
    expect(aistudio.entry).toBeUndefined();
    expect(aistudio.unregisterIds).toEqual(['ai-cm-aistudio-intercept']);
    expect(aistudio.world).toBe('MAIN');
    expect(aistudio.runAt).toBe('document_start');
  });

  test('Claude-descriptor: bundle-entry + debug, id v2', () => {
    const report = runCheck();
    const claude = report.descriptors.find((p) => p.id === 'claude');
    expect(claude).toBeTruthy();
    expect(claude.registrationId).toBe('ai-cm-claude-intercept-v2');
    expect(claude.matches).toEqual(['https://claude.ai/*']);
    expect(claude.scripts).toEqual([
      'utils/debug.js',
      'core/claude/intercept.js',
    ]);
    expect(claude.entry).toBe('core/claude/intercept.ts');
    expect(claude.unregisterIds).toEqual(['ai-cm-claude-intercept']);
    expect(claude.world).toBe('MAIN');
    expect(claude.runAt).toBe('document_start');
  });

  test('Perplexity-descriptor: bundle-entry + debug, id v2', () => {
    const report = runCheck();
    const pplx = report.descriptors.find((p) => p.id === 'perplexity');
    expect(pplx).toBeTruthy();
    expect(pplx.registrationId).toBe('ai-cm-perplexity-intercept-v2');
    expect(pplx.matches).toEqual(['https://www.perplexity.ai/*', 'https://perplexity.ai/*']);
    expect(pplx.scripts).toEqual([
      'utils/debug.js',
      'core/perplexity/intercept.js',
    ]);
    expect(pplx.entry).toBe('core/perplexity/intercept.ts');
    expect(pplx.unregisterIds).toEqual(['ai-cm-perplexity-intercept']);
    expect(pplx.world).toBe('MAIN');
    expect(pplx.runAt).toBe('document_start');
  });

  test('Google Search AI-descriptor: bundle-entry + classic parser, id v2', () => {
    const report = runCheck();
    const gsa = report.descriptors.find((p) => p.id === 'google-search');
    expect(gsa).toBeTruthy();
    expect(gsa.registrationId).toBe('ai-cm-google-search-intercept-v2');
    expect(gsa.matches).toEqual(['https://www.google.com/*']);
    expect(gsa.scripts).toEqual([
      'utils/debug.js',
      'utils/google-search-folwr-parser.js',
      'core/google-search/intercept.js',
    ]);
    expect(gsa.entry).toBe('core/google-search/intercept.ts');
    expect(gsa.unregisterIds).toEqual(['ai-cm-google-search-intercept']);
    expect(gsa.world).toBe('MAIN');
    expect(gsa.runAt).toBe('document_start');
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

  test('manifest.json: host_permissions и content matches выведены из registry', () => {
    const report = runManifestCheck();
    expect(report.changed).toBe(false);
    expect(report.platforms).toBe(7);
    expect(report.contentMatches).toHaveLength(9);
    expect(report.hostPermissions).toHaveLength(10);
  });

  test('manifest.json: Google Search — узкий content match, MAIN — широкий', () => {
    const registry = runCheck();
    const gsa = registry.descriptors.find((p) => p.id === 'google-search');
    expect(gsa.matches).toEqual(['https://www.google.com/*']);
    expect(gsa.contentMatches).toEqual(['https://www.google.com/search*']);

    const report = runManifestCheck();
    expect(report.contentMatches).toContain('https://www.google.com/search*');
    expect(report.hostPermissions).toContain('https://www.google.com/search*');
    expect(report.contentMatches).not.toContain('https://www.google.com/*');
  });

  test('manifest.json: extras — ChatGPT content script и BYOK host', () => {
    const report = runManifestCheck();
    expect(report.contentMatches).toContain('https://chatgpt.com/*');
    expect(report.hostPermissions).toContain('https://chatgpt.com/*');
    expect(report.hostPermissions).toContain('https://generativelanguage.googleapis.com/*');
    expect(report.missing).toEqual([]);
    expect(report.stale).toEqual([]);
  });

  test('ESLint ESM-список платформ выводится из registry, без ручных путей', () => {
    const ESLINT_CONFIG = fs.readFileSync(path.join(ROOT, 'eslint.config.mjs'), 'utf8');
    expect(ESLINT_CONFIG).toContain('core/platforms/registry.json');
    expect(ESLINT_CONFIG).toContain('...PLATFORM_ESM_ENTRIES');
    // Ручные пути платформенных перехватчиков не должны вернуться в конфиг.
    ['core/qwen/intercept.ts', 'core/claude/intercept.js',
      'core/perplexity/intercept.js', 'core/google-search/intercept.js']
      .forEach(function (p) {
        expect(ESLINT_CONFIG.indexOf("'" + p + "'")).toBe(-1);
      });
  });
});
