/**
 * tools/aistudio-smoke-probe.js — clean core 8.3 AI Studio smoke probe.
 *
 * Вставлять в консоль страницы AI Studio (DevTools на вкладке, мир страницы). Только
 * чтение: MAIN-модули (перехватчик/вложения), их счётчики и бейдж. Без текстов
 * сообщений и названий чатов — только агрегаты.
 *
 *   __aiCmAistudioSmoke.snapshot()
 *   __aiCmAistudioSmoke.watch(5000)
 */
(function () {
  'use strict';
  if (window.__aiCmAistudioSmoke) return;

  var SCHEMA = 'ai-cm/aistudio-smoke-probe@1';

  function mask(v) {
    var s = String(v || '');
    return s ? s.slice(0, 8) : '';
  }
  function safe(fn, dflt) {
    try { var v = fn(); return v === undefined ? (dflt === undefined ? null : dflt) : v; }
    catch (e) { return 'ERR:' + String(e && e.message || e).slice(0, 80); }
  }
  function widget() {
    var w = document.querySelector('div.ai-widget-circle');
    if (!w) return { present: false };
    var pt = w.querySelector('.ai-widget-text');
    return {
      present: true,
      text: String((pt && pt.textContent) || '').trim().slice(0, 12),
      label: String(w.getAttribute('aria-label') || '').slice(0, 80)
    };
  }
  function interceptStats() {
    var I = window.AiCmAistudioIntercept;
    if (!I || typeof I.stats !== 'function') return null;
    var s = I.stats() || {};
    return {
      version: I.version || null,
      lastTokens: s.lastTokens || 0,
      historySig: mask(s.lastHistorySig),
      verbose: !!s.verbose,
      handlers: I.__handlers ? Object.keys(I.__handlers).length : 0
    };
  }
  function filesStats() {
    var F = window.AiCmAistudioFiles;
    if (!F || typeof F.stats !== 'function') return null;
    var s = F.stats() || {};
    var stats = s.stats || {};
    return {
      active: !!s.active,
      texts: s.texts || 0,
      known: s.known || 0,
      queued: stats.queued || 0,
      done: stats.done || 0,
      failed: stats.failed || 0,
      chars: stats.chars || 0
    };
  }

  function snapshot() {
    return {
      schema: SCHEMA,
      at: Date.now(),
      url: location.pathname.slice(0, 40),
      chatId: mask((location.pathname.match(/\/prompts\/([\w-]+)/) || [])[1]),
      modules: {
        intercept: !!window.AiCmAistudioIntercept,
        files: !!window.AiCmAistudioFiles,
        pdf: !!window.AiCmPdf
      },
      intercept: interceptStats(),
      files: filesStats(),
      widget: widget()
    };
  }

  function watch(ms) {
    var started = Date.now();
    var counts = {};
    var last = null;
    var names = ['ai-cm-conversation-changed'];
    function on() {
      counts.changed = (counts.changed || 0) + 1;
      last = { at: Date.now(), url: location.pathname.slice(0, 40) };
    }
    names.forEach(function (n) { window.addEventListener(n, on); });
    return new Promise(function (resolve) {
      setTimeout(function () {
        names.forEach(function (n) { window.removeEventListener(n, on); });
        resolve({ schema: SCHEMA, ms: Date.now() - started, counts: counts, last: last, snapshot: snapshot() });
      }, ms);
    });
  }

  window.__aiCmAistudioSmoke = { schema: SCHEMA, snapshot: snapshot, watch: watch };
  var out = snapshot();
  console.log('[aistudio-smoke-probe]', JSON.stringify(out, null, 2));
  return out;
})();
