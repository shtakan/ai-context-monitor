/**
 * tools/aistudio-storage-probe.js — AI Studio smoke (8.3, план B1), SW console.
 *
 * chrome://extensions → AI Context Monitor → Service Worker → Console.
 * Read-only, только агрегаты: без текстов сообщений и без названий чатов.
 * Печатает один JSON: по каждому aiCmHistory:* — site, число сообщений, роли,
 * токены/процент, возраст, число секций [FILE:], маскированный convId.
 */
(async function () {
  'use strict';
  var all = await chrome.storage.local.get(null);
  function mask(v) { var s = String(v || ''); return s ? s.slice(0, 8) : ''; }
  var histories = [];
  var stateKeys = [];
  var prefixes = {};
  Object.keys(all).forEach(function (k) {
    var prefix = k.split(':')[0];
    prefixes[prefix] = (prefixes[prefix] || 0) + 1;
    if (k.indexOf('aiCmHistory:') === 0) {
      var h = all[k] || {};
      var msgs = Array.isArray(h.messages) ? h.messages : [];
      var roles = { user: 0, assistant: 0, other: 0 };
      var fileSections = 0;
      msgs.forEach(function (m) {
        var r = m && m.role;
        if (r === 'user' || r === 'human') roles.user++;
        else if (r === 'assistant' || r === 'model') roles.assistant++;
        else roles.other++;
        var t = m && typeof m.text === 'string' ? m.text : '';
        var hits = t.match(/\[FILE:/g);
        if (hits) fileSections += hits.length;
      });
      histories.push({
        site: h.site || '',
        convId: mask(h.convId || (h.convId === 0 ? 0 : '')),
        messages: msgs.length,
        roles: roles,
        fileSections: fileSections,
        tokens: h.tokens || 0,
        limit: h.limit || 0,
        percent: h.percent || 0,
        model: h.model || '',
        bodyProjection: h.bodyProjection === true,
        ageMin: h.updatedAt ? Math.round((Date.now() - h.updatedAt) / 60000) : null
      });
    } else if (k.indexOf('aiCmState') === 0) {
      var s = all[k] || {};
      stateKeys.push({
        key: k,
        host: s.host || '',
        convId: mask(s.convId || ''),
        msgs: s.msgs || 0,
        tokens: s.tokens || 0,
        pct: s.pct || 0,
        ageMin: s.updatedAt ? Math.round((Date.now() - s.updatedAt) / 60000) : null
      });
    }
  });
  histories.sort(function (a, b) { return (a.ageMin || 1e9) - (b.ageMin || 1e9); });
  var out = {
    schema: 'ai-cm/aistudio-storage-probe@1',
    at: new Date().toISOString(),
    version: chrome.runtime.getManifest().version,
    prefixes: prefixes,
    aistudioHistories: histories.filter(function (h) { return h.site === 'aistudio'; }),
    otherHistories: histories.filter(function (h) { return h.site !== 'aistudio'; }).map(function (h) {
      return { site: h.site, messages: h.messages };
    }),
    aiCmState: stateKeys
  };
  console.log('[aistudio-storage-probe]', JSON.stringify(out, null, 2));
  return out;
})();
