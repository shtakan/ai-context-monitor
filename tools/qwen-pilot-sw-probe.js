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
    // PDF-хелпер ai-cm-pdf-bytes-v1 тоже матчит chat.qwen.ai, поэтому
    // фильтруем по id платформенного перехватчика, а не по matches.
    return String(s.id || '').indexOf('qwen') !== -1;
  });
  var q = qwen.length === 1 ? qwen[0] : null;
  var contentScripts = manifest.content_scripts || [];
  // Installed manifest bundles the content side into a single content.js; source
  // paths like adapters/qwen-adapter.ts never appear there. Check the bundle itself.
  var hasContentBundle = contentScripts.some(function (cs) {
    return (cs.js || []).indexOf('content.js') !== -1;
  });
  var bundleHasQwen = false;
  var bundleError = null;
  try {
    var resp = await fetch(chrome.runtime.getURL('content.js'));
    var bundleText = await resp.text();
    bundleHasQwen = bundleText.indexOf('QwenAdapter') !== -1 &&
      bundleText.indexOf('chat.qwen.ai') !== -1;
  } catch (eBundle) {
    bundleError = String(eBundle && eBundle.message || eBundle);
  }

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
    contentBundlePresent: hasContentBundle,
    contentBundleHasQwen: bundleHasQwen,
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
    bundleError: bundleError,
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
