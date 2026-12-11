/**
 * tools/gemini-smoke-probe.js — clean core 6.3 Gemini smoke probe.
 *
 * Вставлять в консоль страницы Gemini (DevTools на вкладке). Только чтение:
 * state/turns/baseCount/флаги полноты/виджет/файлы. Без текстов сообщений.
 *
 *   __aiCmGeminiSmoke.snapshot()
 *   __aiCmGeminiSmoke.watch(5000)   // события ai-cm-conversation-changed
 */
(function () {
  'use strict';
  if (window.__aiCmGeminiSmoke) return;

  var SCHEMA = 'ai-cm/gemini-smoke-probe@1';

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
    var txt = String(w.innerText || '').trim();
    return {
      present: true,
      text: txt.slice(0, 12),
      label: String(w.getAttribute('aria-label') || '').slice(0, 80)
    };
  }
  function filesStats() {
    var F = window.AiCmGeminiFiles;
    if (!F || typeof F.gfStats !== 'function') return null;
    var s = F.gfStats() || {};
    return {
      pending: s.pending || 0,
      queued: s.queued || 0,
      texts: s.texts || 0,
      chats: (s.chats || []).length,
      messages: (s.messages || []).length
    };
  }

  function snapshot() {
    var st = window.AiCmGeminiState || null;
    if (!st) return { schema: SCHEMA, at: Date.now(), state: false, url: location.pathname.slice(0, 40) };
    var turns = st.turnsMap ? Object.keys(st.turnsMap).length : null;
    return {
      schema: SCHEMA,
      at: Date.now(),
      state: true,
      url: location.pathname.slice(0, 40),
      convId: mask(st.currentConvId),
      turns: turns,
      baseCount: typeof st.lastBaseCount === 'number' ? st.lastBaseCount : null,
      ordered: st.lastOrderedIds ? st.lastOrderedIds.length : null,
      baseLen: typeof st.lastBaseTextLen === 'number' ? st.lastBaseTextLen : null,
      flags: {
        reachedStart: !!st.reachedStart,
        reachedStartByScroll: !!st.reachedStartByScroll,
        quietActive: !!st.quietActive,
        quietPaginated: !!st.quietPaginated,
        historyFullByQuiet: !!st.historyFullByQuiet,
        lowConfidence: !!st.isLowConfidenceBase,
        loaderRunning: !!st.loaderRunningFor,
        loaderDone: !!(st.loaderDoneMap && st.currentConvId && st.loaderDoneMap[st.currentConvId]),
        lastLoaderReason: st.lastLoaderDoneReason || ''
      },
      loader: st.loaderState ? {
        topReached: !!st.loaderState.topReached,
        scrollEngaged: !!st.loaderState.scrollEngaged,
        startH: st.loaderState.startH,
        maxHSeen: st.loaderState.maxHSeen
      } : null,
      files: filesStats(),
      widget: widget(),
      modules: {
        rpc: !!window.AiCmGeminiRpc,
        sse: !!window.AiCmGeminiSse,
        parse: !!window.AiCmGeminiParse,
        ingest: !!window.AiCmGeminiIngest,
        files: !!window.AiCmGeminiFiles,
        state: !!window.AiCmGeminiState
      }
    };
  }

  function watch(ms) {
    var started = Date.now();
    var counts = {};
    var last = null;
    var names = ['ai-cm-conversation-changed'];
    function on(ev) {
      var key = 'changed';
      counts[key] = (counts[key] || 0) + 1;
      last = { key: key, at: Date.now(), url: location.pathname.slice(0, 40) };
    }
    names.forEach(function (n) { window.addEventListener(n, on); });
    return new Promise(function (resolve) {
      setTimeout(function () {
        names.forEach(function (n) { window.removeEventListener(n, on); });
        resolve({ schema: SCHEMA, ms: Date.now() - started, counts: counts, last: last, snapshot: snapshot() });
      }, ms);
    });
  }

  window.__aiCmGeminiSmoke = { schema: SCHEMA, snapshot: snapshot, watch: watch };
  var out = snapshot();
  console.log('[gemini-smoke-probe]', JSON.stringify(out, null, 2));
  return out;
})();
