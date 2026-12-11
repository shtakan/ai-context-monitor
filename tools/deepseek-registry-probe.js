/**
 * tools/deepseek-registry-probe.js — clean core 7.1 acceptance.
 *
 * SW console: chrome://extensions → AI Context Monitor → Service Worker → Console.
 * Read-only: checks that DeepSeek is registered from core/platforms/registry.json
 * with the previous contract (id v12, 12 classic scripts in exact order).
 */
(async function () {
  'use strict';
  var EXPECTED = [
    'utils/debug.js',
    'core/deepseek/deepseek-diag.js',
    'core/deepseek/deepseek-netsync.js',
    'core/deepseek/deepseek-refetch.js',
    'core/deepseek/deepseek-parse.js',
    'core/deepseek/deepseek-conv.js',
    'core/deepseek/deepseek-emit.js',
    'core/deepseek/deepseek-net.js',
    'core/deepseek/deepseek-ingest.js',
    'core/deepseek/deepseek-files.js',
    'core/deepseek/deepseek-sse.js',
    'core/deepseek/deepseek-intercept.js'
  ];
  var OLD = ['ai-cm-deepseek-intercept-v10', 'ai-cm-deepseek-intercept-v11', 'ai-cm-deepseek-intercept-v12'];

  var manifest = chrome.runtime.getManifest();
  var list = await chrome.scripting.getRegisteredContentScripts();
  var ds = list.filter(function (s) { return String(s.id || '').indexOf('deepseek') !== -1; });
  var d = ds.length === 1 ? ds[0] : null;

  var checks = {
    singleRegistration: ds.length === 1,
    idV13: !!d && d.id === 'ai-cm-deepseek-intercept-v13',
    matchesDeepseek: !!d && (d.matches || []).indexOf('https://chat.deepseek.com/*') !== -1,
    scriptsExactOrder: !!d && JSON.stringify(d.js) === JSON.stringify(EXPECTED),
    worldMain: !!d && d.world === 'MAIN',
    runAtDocumentStart: !!d && d.runAt === 'document_start',
    allFramesFalse: !!d && d.allFrames === false,
    oldDeepseekIdsAbsent: OLD.every(function (id) { return !list.some(function (s) { return s.id === id; }); }),
    qwenV5Intact: list.some(function (s) { return s.id === 'ai-cm-qwen-intercept-v5'; }),
    geminiV21Intact: list.some(function (s) { return s.id === 'ai-cm-gemini-intercept-v21'; })
  };
  var result = {
    schema: 'ai-cm/deepseek-registry-probe@1',
    at: new Date().toISOString(),
    version: manifest.version,
    checks: checks,
    allPassed: Object.keys(checks).every(function (k) { return checks[k] === true; }),
    deepseek: d ? { id: d.id, matches: d.matches, scripts: d.js.length, world: d.world, runAt: d.runAt, allFrames: d.allFrames } : null,
    candidates: ds.map(function (s) { return s.id; }),
    allIds: list.map(function (s) { return s.id; })
  };
  console.log('[deepseek-registry-probe]', JSON.stringify(result, null, 2));
  return result;
})();
