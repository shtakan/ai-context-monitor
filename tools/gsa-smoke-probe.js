/**
 * tools/gsa-smoke-probe.js — clean core 11.3 Google Search AI smoke probe.
 * Вставлять в консоль страницы www.google.com/search?... Только чтение.
 */
(function () {
  'use strict';
  if (window.__aiCmGsaSmoke) return;
  var SCHEMA = 'ai-cm/gsa-smoke-probe@1';

  function widget() {
    var w = document.querySelector('div.ai-widget-circle');
    if (!w) return { present: false };
    var pt = w.querySelector('.ai-widget-text');
    return {
      present: true,
      text: String((pt && pt.textContent) || '').trim().slice(0, 12),
      label: String(w.getAttribute('aria-label') || '').slice(0, 90)
    };
  }
  function snapshot() {
    return {
      schema: SCHEMA,
      at: Date.now(),
      url: location.pathname.slice(0, 20),
      main: {
        interceptInstalled: window.__aiCmGoogleSearchInterceptInstalled === true,
        folwrUtils: !!(window.GoogleFolwrUtils && typeof window.GoogleFolwrUtils === 'object')
      },
      widget: widget()
    };
  }
  function watch(ms) {
    var started = Date.now();
    var counts = {};
    function on() { counts.changed = (counts.changed || 0) + 1; }
    window.addEventListener('ai-cm-conversation-changed', on);
    return new Promise(function (resolve) {
      setTimeout(function () {
        window.removeEventListener('ai-cm-conversation-changed', on);
        resolve({ schema: SCHEMA, ms: Date.now() - started, counts: counts, snapshot: snapshot() });
      }, ms);
    });
  }

  window.__aiCmGsaSmoke = { schema: SCHEMA, snapshot: snapshot, watch: watch };
  var out = snapshot();
  console.log('[gsa-smoke-probe]', JSON.stringify(out, null, 2));
  return out;
})();
