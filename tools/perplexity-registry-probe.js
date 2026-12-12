/**
 * tools/perplexity-registry-probe.js — clean core 10.1/10.2 acceptance.
 *
 * SW console: chrome://extensions → AI Context Monitor → Service Worker → Console.
 * Read-only: Perplexity registered from core/platforms/registry.json (id v2,
 * debug + bundled intercept).
 */
(async function () {
  'use strict';
  var EXPECTED = ['utils/debug.js', 'core/perplexity/intercept.js'];
  var manifest = chrome.runtime.getManifest();
  var list = await chrome.scripting.getRegisteredContentScripts();
  var hits = list.filter(function (s) { return String(s.id || '').indexOf('perplexity') !== -1; });
  var p = hits.length === 1 ? hits[0] : null;
  var checks = {
    singleRegistration: hits.length === 1,
    idV2: !!p && p.id === 'ai-cm-perplexity-intercept-v2',
    matchesPerplexity: !!p && (p.matches || []).indexOf('https://www.perplexity.ai/*') !== -1 &&
      (p.matches || []).indexOf('https://perplexity.ai/*') !== -1,
    scriptsExactOrder: !!p && JSON.stringify(p.js) === JSON.stringify(EXPECTED),
    worldMain: !!p && p.world === 'MAIN',
    runAtDocumentStart: !!p && p.runAt === 'document_start',
    allFramesFalse: !!p && p.allFrames === false,
    qwenV5Intact: list.some(function (s) { return s.id === 'ai-cm-qwen-intercept-v5'; }),
    geminiV21Intact: list.some(function (s) { return s.id === 'ai-cm-gemini-intercept-v21'; }),
    deepseekV13Intact: list.some(function (s) { return s.id === 'ai-cm-deepseek-intercept-v13'; }),
    aistudioV2Intact: list.some(function (s) { return s.id === 'ai-cm-aistudio-intercept-v2'; }),
    claudeV2Intact: list.some(function (s) { return s.id === 'ai-cm-claude-intercept-v2'; })
  };
  var result = {
    schema: 'ai-cm/perplexity-registry-probe@1',
    at: new Date().toISOString(),
    version: manifest.version,
    checks: checks,
    allPassed: Object.keys(checks).every(function (k) { return checks[k] === true; }),
    perplexity: p ? { id: p.id, matches: p.matches, scripts: p.js, world: p.world, runAt: p.runAt, allFrames: p.allFrames } : null,
    candidates: hits.map(function (s) { return s.id; }),
    allIds: list.map(function (s) { return s.id; })
  };
  console.log('[perplexity-registry-probe]', JSON.stringify(result, null, 2));
  return result;
})();
