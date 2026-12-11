/**
 * tools/claude-registry-probe.js — clean core 9.1/9.2 acceptance.
 *
 * SW console: chrome://extensions → AI Context Monitor → Service Worker → Console.
 * Read-only: checks that Claude is registered from core/platforms/registry.json
 * with the contract of wave 9.2 (id v1, debug + bundled intercept).
 */
(async function () {
  'use strict';
  var EXPECTED = [
    'utils/debug.js',
    'core/claude/intercept.js'
  ];
  var manifest = chrome.runtime.getManifest();
  var list = await chrome.scripting.getRegisteredContentScripts();
  var hits = list.filter(function (s) { return String(s.id || '').indexOf('claude') !== -1; });
  var c = hits.length === 1 ? hits[0] : null;
  var checks = {
    singleRegistration: hits.length === 1,
    idV2: !!c && c.id === 'ai-cm-claude-intercept-v2',
    matchesClaude: !!c && (c.matches || []).indexOf('https://claude.ai/*') !== -1,
    scriptsExactOrder: !!c && JSON.stringify(c.js) === JSON.stringify(EXPECTED),
    worldMain: !!c && c.world === 'MAIN',
    runAtDocumentStart: !!c && c.runAt === 'document_start',
    allFramesFalse: !!c && c.allFrames === false,
    qwenV5Intact: list.some(function (s) { return s.id === 'ai-cm-qwen-intercept-v5'; }),
    geminiV21Intact: list.some(function (s) { return s.id === 'ai-cm-gemini-intercept-v21'; }),
    deepseekV13Intact: list.some(function (s) { return s.id === 'ai-cm-deepseek-intercept-v13'; }),
    aistudioV2Intact: list.some(function (s) { return s.id === 'ai-cm-aistudio-intercept-v2'; })
  };
  var result = {
    schema: 'ai-cm/claude-registry-probe@1',
    at: new Date().toISOString(),
    version: manifest.version,
    checks: checks,
    allPassed: Object.keys(checks).every(function (k) { return checks[k] === true; }),
    claude: c ? { id: c.id, matches: c.matches, scripts: c.js, world: c.world, runAt: c.runAt, allFrames: c.allFrames } : null,
    candidates: hits.map(function (s) { return s.id; }),
    allIds: list.map(function (s) { return s.id; })
  };
  console.log('[claude-registry-probe]', JSON.stringify(result, null, 2));
  return result;
})();
