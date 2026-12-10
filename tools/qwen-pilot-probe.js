/**
 * tools/qwen-pilot-probe.js — Phase 5: page-side probe для Qwen smoke.
 *
 * Куда вставлять: DevTools → Console на chat.qwen.ai (основной мир страницы).
 * Скрипт ничего не меняет в продукте: только читает globals/DOM и по запросу
 * диспатчит read-only export-snapshot event.
 *
 * Команды после вставки:
 *   __aiCmQwenPilotProbe.snapshot()
 *   __aiCmQwenPilotProbe.watch(8000)
 *   __aiCmQwenPilotProbe.exportSnapshot()
 *   __aiCmQwenPilotProbe.download('p1-after-history')
 *   __aiCmQwenPilotProbe.copy(__aiCmQwenPilotProbe.snapshot())
 *   __aiCmQwenPilotProbe.help()
 *
 * Важно: для evidence используйте синтетический чат; id чата маскируются,
 * полный текст сообщений в snapshot не попадает.
 */
(function () {
  'use strict';

  var SCHEMA = 'ai-cm/qwen-pilot-probe@1';
  var EVENTS = {
    fullHistory: 'ai-cm-full-history',
    conversationChanged: 'ai-cm-conversation-changed',
    historyPending: 'ai-cm-qwen-history-pending',
    providerUsage: 'ai-cm-qwen-provider-usage',
    liveTail: 'ai-cm-qwen-live-tail',
    liveTailMerged: 'ai-cm-qwen-live-tail-merged',
    exportRequest: 'ai-cm-qwen-export-snapshot-request',
    exportResponse: 'ai-cm-qwen-export-snapshot-response'
  };
  var WATCH_EVENTS = [
    EVENTS.fullHistory, EVENTS.conversationChanged, EVENTS.historyPending,
    EVENTS.providerUsage, EVENTS.liveTail, EVENTS.liveTailMerged
  ];

  function safe(fn, fallback) {
    try { return fn(); } catch (e) {
      return { error: String(e && e.message || e) };
    }
  }

  function mask(value) {
    var s = String(value == null ? '' : value);
    if (!s) return '';
    return s.length <= 8 ? s : s.slice(0, 8) + '…';
  }

  function redactPath(value) {
    return String(value || '').replace(/\/c\/[A-Za-z0-9_-]+/g, '/c/<id>');
  }

  function parseDetail(detail) {
    if (typeof detail === 'string') {
      try { return JSON.parse(detail); } catch (e) { return detail; }
    }
    return detail;
  }

  function countMarkers(text, marker) {
    var s = String(text || '');
    var n = 0;
    var at = 0;
    while ((at = s.indexOf(marker, at)) !== -1) { n++; at += marker.length; }
    return n;
  }

  /** Компактная сводка detail без полного текста сообщений. */
  function summarizeDetail(detail) {
    var d = parseDetail(detail);
    if (d == null) return { type: 'null' };
    if (typeof d !== 'object') {
      return { type: typeof d, chars: String(d).length };
    }
    var out = { type: Array.isArray(d) ? 'array' : 'object', keys: Object.keys(d).slice(0, 24) };
    ['count', 'baseCount', 'complete', 'tailPending', 'recoveredLiveTail', 'attachTokens',
      'filesPending', 'missingUserTurns', 'modelSlug'].forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(d, key)) out[key] = d[key];
    });
    if (d.chatId) out.chatId = mask(d.chatId);
    if (Array.isArray(d.messages)) {
      out.messages = d.messages.length;
      out.roles = { user: 0, assistant: 0, other: 0 };
      out.reasoningMessages = 0;
      out.textChars = 0;
      for (var i = 0; i < d.messages.length; i++) {
        var m = d.messages[i] || {};
        if (m.role === 'user') out.roles.user++;
        else if (m.role === 'assistant') out.roles.assistant++;
        else out.roles.other++;
        if (m.reasoning || m.hiddenReasoning) out.reasoningMessages++;
        out.textChars += String(m.text || m.content || '').length;
      }
    }
    if (Array.isArray(d.messageTexts)) {
      out.messageTexts = d.messageTexts.length;
      out.fileMarkers = 0;
      for (var j = 0; j < d.messageTexts.length; j++) {
        out.fileMarkers += countMarkers(d.messageTexts[j], '[FILE:');
      }
    }
    if (typeof d.text === 'string') {
      out.textLen = d.text.length;
      out.fileMarkers = countMarkers(d.text, '[FILE:');
    }
    return out;
  }

  function summarizeFiles(files) {
    if (!files || typeof files !== 'object') return files == null ? null : { type: typeof files };
    return {
      queued: files.queued,
      active: files.active,
      pending: files.pending,
      texts: files.texts,
      messages: Array.isArray(files.messages) ? files.messages.length : null,
      chats: Array.isArray(files.chats) ? files.chats.map(mask) : null
    };
  }

  function summarizeUsage(usage) {
    if (!usage || typeof usage !== 'object') return usage == null ? null : { type: typeof usage };
    var out = {};
    ['input', 'output', 'reasoning', 'total', 'cached'].forEach(function (key) {
      if (typeof usage[key] === 'number') out[key] = usage[key];
    });
    return out;
  }

  function summarizePagination(state) {
    if (!state || typeof state !== 'object') return state == null ? null : { type: typeof state };
    return {
      running: !!state.running,
      chatId: mask(state.chatId),
      cursor: mask(state.cursor),
      pages: state.pages,
      orderFloor: state.orderFloor,
      partialReason: state.partialReason,
      usedCursors: Array.isArray(state.usedCursors) ? state.usedCursors.length : null
    };
  }

  function snapshot() {
    var bridge = window.__aiCmQwenBridge || null;
    var filesApi = window.AiCmQwenFiles || null;
    var paginationApi = window.AiCmQwenPagination || null;
    var userNodes = document.querySelectorAll('.qwen-chat-message.qwen-chat-message-user');
    var assistantNodes = document.querySelectorAll('.qwen-chat-message.qwen-chat-message-assistant');
    var wrapperNodes = document.querySelectorAll('.qwen-chat-message-select-turn');
    var composer = document.querySelector('textarea[placeholder*="Qwen"], textarea[placeholder*="Спросить"]');
    var widget = document.getElementById('ai-context-widget');
    var widgetText = widget ? widget.querySelector('.ai-widget-text') : null;
    var widgetTooltip = widget ? widget.querySelector('.ai-widget-tooltip') : null;
    var panel = widget ? widget.querySelector('#ai-widget-panel') : null;
    var lastAssistant = assistantNodes.length ? assistantNodes[assistantNodes.length - 1] : null;
    var lastUser = userNodes.length ? userNodes[userNodes.length - 1] : null;

    var out = {
      schema: SCHEMA,
      at: new Date().toISOString(),
      page: {
        host: String(location.hostname || ''),
        path: redactPath(location.pathname),
        hrefHasSearch: !!location.search
      },
      chrome: {
        runtimeAvailable: (typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id)
      },
      main: {
        interceptInstalled: window.__aiCmQwenInterceptInstalled === true,
        bridgePresent: !!bridge,
        filesGlobalPresent: !!filesApi,
        paginationGlobalPresent: !!paginationApi,
        emitChannelSeen: window.__aiCmEmitChannelSeen === true,
        debugLogs: window.__aiCmDebugLogs === true,
        netModelSlug: mask(window.__aiCmNetModelSlug)
      },
      bridge: bridge ? {
        present: true,
        currentChatId: mask(safe(function () { return bridge.currentChatId; }, '')),
        chatIdFromUrl: mask(safe(function () { return bridge.chatIdFromUrl(location.href); }, '')),
        turns: safe(function () { return bridge.turns().length; }, null),
        userTurns: safe(function () { return bridge.userTurns().length; }, null),
        lastParsed: safe(function () { return summarizeDetail(bridge.lastParsed()); }, null),
        files: safe(function () { return summarizeFiles(bridge.files()); }, null),
        usage: safe(function () { return summarizeUsage(bridge.usage()); }, null),
        paginateState: safe(function () { return summarizePagination(bridge.paginateState()); }, null),
        lastEmitMeta: safe(function () {
          var m = bridge.lastEmitMeta;
          return m ? {
            tokens: m.tokens,
            complete: m.complete,
            chatId: mask(m.chatId),
            responseId: mask(m.responseId)
          } : null;
        }, null),
        diagLines: safe(function () { return bridge.diagLines(); }, null),
        exportSnapshot: typeof bridge.exportSnapshot === 'function'
      } : { present: false },
      dom: {
        userMessages: userNodes.length,
        assistantMessages: assistantNodes.length,
        totalMessages: userNodes.length + assistantNodes.length,
        turnWrappers: wrapperNodes.length,
        composerPresent: !!composer,
        lastUserTextLen: lastUser ? String(lastUser.textContent || '').length : 0,
        lastAssistantTextLen: lastAssistant ? String(lastAssistant.textContent || '').length : 0
      },
      filesApi: filesApi ? {
        present: true,
        stats: safe(function () { return summarizeFiles(filesApi.qfStats()); }, null)
      } : { present: false },
      paginationApi: paginationApi ? {
        present: true,
        methods: ['paginateLoop', 'finishQuiet', 'runCompletenessProbe', 'state']
          .filter(function (name) { return typeof paginationApi[name] === 'function'; })
      } : { present: false },
      widget: widget ? {
        present: true,
        text: widgetText ? String(widgetText.textContent || '').trim() : '',
        ariaLabel: String(widget.getAttribute('aria-label') || ''),
        display: String(widget.style.display || ''),
        panelOpen: !!(panel && panel.className && panel.className.indexOf('open') !== -1),
        tooltipChars: widgetTooltip ? String(widgetTooltip.textContent || '').length : 0
      } : { present: false },
      storage: {
        aiCmDebug: safe(function () { return sessionStorage.getItem('aiCmDebug'); }, null),
        aiCmPerf: safe(function () { return sessionStorage.getItem('aiCmPerf'); }, null)
      }
    };
    return out;
  }

  function watch(ms) {
    var duration = Number(ms);
    if (!isFinite(duration) || duration <= 0) duration = 8000;
    return new Promise(function (resolve) {
      var started = Date.now();
      var counts = {};
      var last = {};
      var handlers = {};
      WATCH_EVENTS.forEach(function (name) {
        counts[name] = 0;
        var handler = function (ev) {
          counts[name] += 1;
          last[name] = summarizeDetail(ev && ev.detail);
        };
        handlers[name] = handler;
        window.addEventListener(name, handler);
      });
      setTimeout(function () {
        WATCH_EVENTS.forEach(function (name) {
          window.removeEventListener(name, handlers[name]);
        });
        resolve({ schema: SCHEMA, ms: Date.now() - started, counts: counts, last: last });
      }, duration);
    });
  }

  function exportSnapshot(options) {
    var opts = options || {};
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        window.removeEventListener(EVENTS.exportResponse, onResponse);
        reject(new Error('export-snapshot timeout: no bridge response'));
      }, opts.timeoutMs || 5000);
      function onResponse(ev) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener(EVENTS.exportResponse, onResponse);
        var detail = parseDetail(ev && ev.detail);
        resolve(opts.full ? detail : summarizeDetail(detail));
      }
      window.addEventListener(EVENTS.exportResponse, onResponse);
      try {
        window.dispatchEvent(new CustomEvent(EVENTS.exportRequest));
      } catch (eDispatch) {
        clearTimeout(timer);
        window.removeEventListener(EVENTS.exportResponse, onResponse);
        reject(eDispatch);
      }
    });
  }

  function download(name, data) {
    var payload = data == null ? snapshot() : data;
    var json = JSON.stringify(payload, null, 2);
    var blob = new Blob([json], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = (name || 'qwen-pilot-probe') + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return json;
  }

  function copy(data) {
    var payload = data == null ? snapshot() : data;
    var json = JSON.stringify(payload, null, 2);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(json).then(function () { return json; });
    }
    console.log(json);
    return Promise.resolve(json);
  }

  function help() {
    console.log([
      '[qwen-pilot-probe] commands:',
      '  __aiCmQwenPilotProbe.snapshot()',
      '  __aiCmQwenPilotProbe.watch(8000)',
      '  __aiCmQwenPilotProbe.exportSnapshot()',
      '  __aiCmQwenPilotProbe.exportSnapshot({full:true})',
      '  __aiCmQwenPilotProbe.download("p1-after-history")',
      '  __aiCmQwenPilotProbe.copy(__aiCmQwenPilotProbe.snapshot())'
    ].join('\n'));
  }

  var api = {
    schema: SCHEMA,
    snapshot: snapshot,
    watch: watch,
    exportSnapshot: exportSnapshot,
    download: download,
    copy: copy,
    help: help
  };
  window.__aiCmQwenPilotProbe = api;
  console.log('[qwen-pilot-probe] ready: __aiCmQwenPilotProbe.snapshot()');
  return api;
})();
