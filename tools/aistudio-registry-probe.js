/**
 * tools/aistudio-registry-probe.js — clean core 8.1/8.2 acceptance.
 *
 * SW console: chrome://extensions → AI Context Monitor → Service Worker → Console.
 * Read-only: checks that AI Studio is registered from core/platforms/registry.json
 * with the contract of wave 8.2 (id v2, 3 classic scripts in exact order, moved
 * sources under core/aistudio/).
 */
(async function () {
  'use strict';
  var EXPECTED = [
    'utils/debug.js',
    'core/aistudio/intercept.js',
    'core/aistudio/files.js'
  ];
  var OLD = ['ai-cm-aistudio-intercept'];

  var manifest = chrome.runtime.getManifest();
  var list = await chrome.scripting.getRegisteredContentScripts();
  var hits = list.filter(function (s) { return String(s.id || '').indexOf('aistudio') !== -1; });
  var a = hits.length === 1 ? hits[0] : null;

  var checks = {
    singleRegistration: hits.length === 1,
    idV2: !!a && a.id === 'ai-cm-aistudio-intercept-v2',
    matchesAistudio: !!a && (a.matches || []).indexOf('https://aistudio.google.com/*') !== -1,
    scriptsExactOrder: !!a && JSON.stringify(a.js) === JSON.stringify(EXPECTED),
    worldMain: !!a && a.world === 'MAIN',
    runAtDocumentStart: !!a && a.runAt === 'document_start',
    allFramesFalse: !!a && a.allFrames === false,
    oldAistudioIdsAbsent: OLD.every(function (id) { return !list.some(function (s) { return s.id === id; }); }),
    qwenV5Intact: list.some(function (s) { return s.id === 'ai-cm-qwen-intercept-v5'; }),
    geminiV21Intact: list.some(function (s) { return s.id === 'ai-cm-gemini-intercept-v21'; }),
    deepseekV13Intact: list.some(function (s) { return s.id === 'ai-cm-deepseek-intercept-v13'; })
  };
  var result = {
    schema: 'ai-cm/aistudio-registry-probe@1',
    at: new Date().toISOString(),
    version: manifest.version,
    checks: checks,
    allPassed: Object.keys(checks).every(function (k) { return checks[k] === true; }),
    aistudio: a ? { id: a.id, matches: a.matches, scripts: a.js, world: a.world, runAt: a.runAt, allFrames: a.allFrames } : null,
    candidates: hits.map(function (s) { return s.id; }),
    allIds: list.map(function (s) { return s.id; })
  };
  console.log('[aistudio-registry-probe]', JSON.stringify(result, null, 2));
  return result;
})();
