/**
 * tools/qwen-pilot-sw-probe.js — Phase 5: service-worker probe для Qwen smoke.
 *
 * Куда вставлять: chrome://extensions → AI Context Monitor → Inspect views:
 * service worker → Console. Скрипт только читает manifest/registrations.
 *
 * Ожидаемый результат: checks.allPassed === true и qwen.id ===
 * 'ai-cm-qwen-intercept-v5'. Если есть красные checks — smoke останавливается.
 */
(async function () {
  'use strict';
  var SCHEMA = 'ai-cm/qwen-pilot-sw-probe@1';
  var EXPECTED_SCRIPTS = [
    'utils/debug.js',
    'core/qwen/pagination.js',
    'core/qwen/files.js',
    'core/qwen/intercept.js'
  ];
  var OLD_QWEN_IDS = [
    'ai-cm-qwen-intercept',
    'ai-cm-qwen-intercept-v2',
    'ai-cm-qwen-intercept-v3',
    'ai-cm-qwen-intercept-v4'
  ];

  var manifest = chrome.runtime.getManifest();
  var list = [];
  var error = null;
  try {
    list = await chrome.scripting.getRegisteredContentScripts();
  } catch (e) {
    error = String(e && e.message || e);
  }

  var qwen = list.filter(function (s) {
    var idHit = String(s.id || '').indexOf('qwen') !== -1;
    var matchHit = (s.matches || []).some(function (m) { return String(m).indexOf('chat.qwen.ai') !== -1; });
    return idHit || matchHit;
  });
  var q = qwen.length === 1 ? qwen[0] : null;
  var contentScripts = manifest.content_scripts || [];
  var hasQwenAdapter = contentScripts.some(function (cs) {
    return (cs.js || []).indexOf('adapters/qwen-adapter.ts') !== -1;
  });
  var hasContentEntry = contentScripts.some(function (cs) {
    return (cs.js || []).indexOf('core/content.ts') !== -1;
  });

  var checks = {
    manifestIs247: manifest.version === '2.4.7',
    qwenRegistrationCountIsOne: qwen.length === 1,
    qwenIdIsV5: !!q && q.id === 'ai-cm-qwen-intercept-v5',
    qwenMatchesChat: !!q && (q.matches || []).indexOf('https://chat.qwen.ai/*') !== -1,
    qwenScriptsExactOrder: !!q && JSON.stringify(q.js) === JSON.stringify(EXPECTED_SCRIPTS),
    qwenWorldMain: !!q && q.world === 'MAIN',
    qwenRunAtDocumentStart: !!q && q.runAt === 'document_start',
    qwenAllFramesFalse: !!q && q.allFrames === false,
    oldQwenIdsAbsent: OLD_QWEN_IDS.every(function (id) {
      return !list.some(function (s) { return s.id === id; });
    }),
    qwenAdapterInContentScripts: hasQwenAdapter,
    contentEntryInContentScripts: hasContentEntry,
    registrationReadOk: error === null
  };
  var allPassed = Object.keys(checks).every(function (key) {
    return checks[key] === true;
  });

  var result = {
    schema: SCHEMA,
    at: new Date().toISOString(),
    version: manifest.version,
    error: error,
    checks: checks,
    allPassed: allPassed,
    qwen: q ? {
      id: q.id,
      matches: q.matches,
      js: q.js,
      runAt: q.runAt,
      world: q.world,
      allFrames: q.allFrames
    } : null,
    qwenCandidates: qwen.map(function (s) { return s.id; }),
    allRegistrationIds: list.map(function (s) { return s.id; })
  };
  console.log('[qwen-pilot-sw-probe]', JSON.stringify(result, null, 2));
  return result;
})();
