/**
 * tools/perplexity-smoke-probe.js — clean core 10.3 Perplexity smoke probe.
 *
 * Вставлять в консоль страницы perplexity.ai. Только чтение: MAIN-флаг
 * перехватчика, бейдж, URL. Без текстов сообщений и названий чатов.
 *
 *   __aiCmPerplexitySmoke.snapshot()
 *   __aiCmPerplexitySmoke.watch(5000)
 */
(function () {
  'use strict';
  if (window.__aiCmPerplexitySmoke) return;
  var SCHEMA = 'ai-cm/perplexity-smoke-probe@1';

  function mask(v) { var s = String(v || ''); return s ? s.slice(0, 8) : ''; }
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
    var m = location.pathname.match(/\/search\/([\w-]+)/);
    return {
      schema: SCHEMA,
      at: Date.now(),
      url: location.pathname.slice(0, 40),
      chatId: mask(m && m[1]),
      main: {
        interceptInstalled: window.__aiCmPerplexityInterceptInstalled === true
      },
      widget: widget()
    };
  }
  function watch(ms) {
    var started = Date.now();
    var counts = {};
    var last = null;
    function on() {
      counts.changed = (counts.changed || 0) + 1;
      last = { at: Date.now(), url: location.pathname.slice(0, 40) };
    }
    window.addEventListener('ai-cm-conversation-changed', on);
    return new Promise(function (resolve) {
      setTimeout(function () {
        window.removeEventListener('ai-cm-conversation-changed', on);
        resolve({ schema: SCHEMA, ms: Date.now() - started, counts: counts, last: last, snapshot: snapshot() });
      }, ms);
    });
  }

  window.__aiCmPerplexitySmoke = { schema: SCHEMA, snapshot: snapshot, watch: watch };
  var out = snapshot();
  console.log('[perplexity-smoke-probe]', JSON.stringify(out, null, 2));
  return out;
})();
