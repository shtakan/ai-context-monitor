/**
 * tools/gemini-registry-probe.js — clean core 6.1 acceptance.
 *
 * Куда вставлять: chrome://extensions → AI Context Monitor → Service Worker → Console.
 * Только читает manifest/registrations. Проверяет, что Gemini зарегистрирован из
 * core/platforms/registry.json с прежним контрактом (id v20, 22 classic-скрипта).
 */
(async function () {
  'use strict';
  var EXPECTED = [
    'utils/debug.js',
    'utils/messages/turns.js',
    'utils/gemini-batchexecute-parser.js',
    'utils/gemini-intercept-logic.js',
    'core/gemini/gemini-hidden-scroll.js',
    'core/gemini/gemini-diag.js',
    'core/gemini/gemini-rpc.js',
    'core/gemini/gemini-parse.js',
    'core/gemini/gemini-sse.js',
    'core/pagination/pagination.js',
    'core/gemini/gemini-loader-scroll.js',
    'core/gemini/gemini-files.js',
    'core/gemini/gemini-payload.js',
    'core/gemini/gemini-ingest.js',
    'core/gemini/gemini-overlay.js',
    'core/gemini/gemini-archive.js',
    'core/gemini/gemini-oracle.js',
    'core/gemini/gemini-diag-dump.js',
    'core/gemini/gemini-spa-lifecycle.js',
    'core/gemini/gemini-active-refresh.js',
    'core/gemini/gemini-state.js',
    'core/gemini/gemini-intercept.js'
  ];
  var OLD = [];
  for (var i = 1; i <= 19; i++) OLD.push('ai-cm-gemini-intercept' + (i === 1 ? '' : '-v' + i));

  var manifest = chrome.runtime.getManifest();
  var list = await chrome.scripting.getRegisteredContentScripts();
  var gem = list.filter(function (s) { return String(s.id || '').indexOf('gemini') !== -1; });
  var g = gem.length === 1 ? gem[0] : null;

  var checks = {
    singleRegistration: gem.length === 1,
    idV21: !!g && g.id === 'ai-cm-gemini-intercept-v21',
    matchesGemini: !!g && (g.matches || []).indexOf('https://gemini.google.com/*') !== -1,
    matchesAistudio: !!g && (g.matches || []).indexOf('https://aistudio.google.com/*') !== -1,
    scriptsExactOrder: !!g && JSON.stringify(g.js) === JSON.stringify(EXPECTED),
    worldMain: !!g && g.world === 'MAIN',
    runAtDocumentStart: !!g && g.runAt === 'document_start',
    allFramesFalse: !!g && g.allFrames === false,
    oldGeminiIdsAbsent: OLD.every(function (id) { return !list.some(function (s) { return s.id === id; }); }),
    qwenV5Intact: list.some(function (s) { return s.id === 'ai-cm-qwen-intercept-v5'; })
  };
  var result = {
    schema: 'ai-cm/gemini-registry-probe@1',
    at: new Date().toISOString(),
    version: manifest.version,
    checks: checks,
    allPassed: Object.keys(checks).every(function (k) { return checks[k] === true; }),
    gemini: g ? { id: g.id, matches: g.matches, scripts: g.js.length, world: g.world, runAt: g.runAt, allFrames: g.allFrames } : null,
    geminiCandidates: gem.map(function (s) { return s.id; }),
    allIds: list.map(function (s) { return s.id; })
  };
  console.log('[gemini-registry-probe]', JSON.stringify(result, null, 2));
  return result;
})();
