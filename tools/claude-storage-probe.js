/**
 * tools/claude-storage-probe.js — Claude smoke (9.3), SW console.
 *
 * chrome://extensions → AI Context Monitor → Service Worker → Console.
 * Read-only, только агрегаты: без текстов сообщений и названий чатов.
 */
(async function () {
  'use strict';
  var all = await chrome.storage.local.get(null);
  function mask(v) { var s = String(v || ''); return s ? s.slice(0, 8) : ''; }
  var histories = [];
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('aiCmHistory:') !== 0) return;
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
      var hits = (t.match(/\[FILE:/g) || []).length;
      fileSections += hits;
    });
    histories.push({
      site: h.site || '',
      convId: mask(h.convId || ''),
      messages: msgs.length,
      roles: roles,
      fileSections: fileSections,
      tokens: h.tokens || 0,
      limit: h.limit || 0,
      percent: h.percent || 0,
      model: h.model || '',
      bodyProjection: h.bodyProjection === true,
      partial: h.partial === true,
      ageMin: h.updatedAt ? Math.round((Date.now() - h.updatedAt) / 60000) : null
    });
  });
  histories.sort(function (a, b) { return (a.ageMin || 1e9) - (b.ageMin || 1e9); });
  var out = {
    schema: 'ai-cm/claude-storage-probe@1',
    at: new Date().toISOString(),
    version: chrome.runtime.getManifest().version,
    claudeHistories: histories.filter(function (h) { return h.site === 'claude'; }),
    otherHistories: histories.filter(function (h) { return h.site !== 'claude'; }).map(function (h) {
      return { site: h.site, messages: h.messages };
    })
  };
  console.log('[claude-storage-probe]', JSON.stringify(out, null, 2));
  return out;
})();
