/**
 * tools/gsa-registry-probe.js — clean core 11.1/11.2 acceptance.
 *
 * SW console: chrome://extensions → AI Context Monitor → Service Worker → Console.
 */
(async function () {
  'use strict';
  var EXPECTED = ['utils/debug.js', 'utils/google-search-folwr-parser.js', 'core/google-search/intercept.js'];
  var manifest = chrome.runtime.getManifest();
  var list = await chrome.scripting.getRegisteredContentScripts();
  var hits = list.filter(function (s) { return String(s.id || '').indexOf('google-search') !== -1; });
  var g = hits.length === 1 ? hits[0] : null;
  var checks = {
    singleRegistration: hits.length === 1,
    idV2: !!g && g.id === 'ai-cm-google-search-intercept-v2',
    matchesGoogle: !!g && (g.matches || []).indexOf('https://www.google.com/*') !== -1,
    scriptsExactOrder: !!g && JSON.stringify(g.js) === JSON.stringify(EXPECTED),
    worldMain: !!g && g.world === 'MAIN',
    runAtDocumentStart: !!g && g.runAt === 'document_start',
    allFramesFalse: !!g && g.allFrames === false,
    qwenV5Intact: list.some(function (s) { return s.id === 'ai-cm-qwen-intercept-v5'; }),
    geminiV21Intact: list.some(function (s) { return s.id === 'ai-cm-gemini-intercept-v21'; }),
    deepseekV13Intact: list.some(function (s) { return s.id === 'ai-cm-deepseek-intercept-v13'; }),
    aistudioV2Intact: list.some(function (s) { return s.id === 'ai-cm-aistudio-intercept-v2'; }),
    claudeV2Intact: list.some(function (s) { return s.id === 'ai-cm-claude-intercept-v2'; }),
    perplexityV2Intact: list.some(function (s) { return s.id === 'ai-cm-perplexity-intercept-v2'; })
  };
  var result = {
    schema: 'ai-cm/gsa-registry-probe@1',
    at: new Date().toISOString(),
    version: manifest.version,
    checks: checks,
    allPassed: Object.keys(checks).every(function (k) { return checks[k] === true; }),
    gsa: g ? { id: g.id, matches: g.matches, scripts: g.js, world: g.world, runAt: g.runAt, allFrames: g.allFrames } : null,
    candidates: hits.map(function (s) { return s.id; }),
    allIds: list.map(function (s) { return s.id; })
  };
  console.log('[gsa-registry-probe]', JSON.stringify(result, null, 2));
  return result;
})();
