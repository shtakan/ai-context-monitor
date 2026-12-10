/**
 * Direct-import unit layer for adapters/qwen-adapter.ts (task A5).
 *
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://chat.qwen.ai/c/abc"}
 */

'use strict';

const { loadAdapter } = require('./helpers/adapter-direct');

describe('QwenAdapter (direct import)', () => {
  let ctx;
  let logSpy;

  beforeEach(() => {
    document.body.innerHTML = '';
    sessionStorage.clear();
    delete window.__aiCmDebugLogs;
    delete global.AiCmExportBuilders;
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    if (ctx) {
      ctx.cleanup();
      ctx = null;
    }
    document.body.innerHTML = '';
    sessionStorage.clear();
    delete window.__aiCmDebugLogs;
    delete global.AiCmExportBuilders;
    if (logSpy) {
      logSpy.mockRestore();
      logSpy = null;
    }
  });

  function load(options) {
    ctx = loadAdapter('qwen-adapter', options);
    return ctx;
  }

  function user(content) {
    return '<div class="qwen-chat-message qwen-chat-message-user"><p>' + content + '</p></div>';
  }

  function assistant(content) {
    return '<div class="qwen-chat-message qwen-chat-message-assistant"><p>' + content + '</p></div>';
  }

  test('constructor initializes qwen selectors', () => {
    load();

    expect(ctx.adapter.siteName).toBe('qwen');
    expect(ctx.adapter.dialogContainerSelector).toContain('#chat-container');
    expect(ctx.adapter._messageSelectors[0]).toContain('qwen-chat-message-user');
    expect(ctx.adapter._mcpPanelSelectors).toContain('mcp-tool-call-panel');
  });

  test('isOnDialogPage accepts /c/ path, composer and message nodes', () => {
    load();
    expect(ctx.adapter.isOnDialogPage()).toBe(true); // /c/abc

    ctx.cleanup();
    ctx = loadAdapter('qwen-adapter', { location: { pathname: '/settings' } });
    expect(ctx.adapter.isOnDialogPage()).toBe(false);

    document.body.innerHTML = '<textarea placeholder="Спросить Qwen"></textarea>';
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    document.body.innerHTML = user('Q');
    expect(ctx.adapter.isOnDialogPage()).toBe(true);
  });

  test('_hasComposer catches document failures', () => {
    load();
    const real = document.querySelector;
    document.querySelector = () => { throw new Error('broken'); };

    try {
      expect(ctx.adapter._hasComposer()).toBe(false);
    } finally {
      document.querySelector = real;
    }
  });

  test('_messageNodes picks the first non-empty selector and drops turn wrappers', () => {
    load();
    document.body.innerHTML = [
      '<div class="qwen-chat-message-select-turn">wrapper</div>',
      user('Q'),
      assistant('A')
    ].join('');

    expect(ctx.adapter._messageNodes()).toHaveLength(2);
    expect(ctx.adapter._messageNodes()[0].textContent).toBe('Q');
  });

  test('_messageNodes falls back to data-message-id nodes', () => {
    load();
    document.body.innerHTML = '<div data-message-id="1">legacy</div>';

    expect(ctx.adapter._messageNodes()).toHaveLength(1);
  });

  test('_visibleMessageNodes filters zero-size nodes in a laid-out page', () => {
    load();
    const a = document.createElement('div');
    const b = document.createElement('div');
    a.getBoundingClientRect = () => ({ width: 10, height: 10 });
    b.getBoundingClientRect = () => ({ width: 0, height: 0 });
    document.body.getBoundingClientRect = () => ({ width: 100, height: 100 });

    expect(ctx.adapter._visibleMessageNodes([a, b])).toEqual([a]);
  });

  test('_visibleMessageNodes returns all nodes when layout is unavailable', () => {
    load();
    const a = document.createElement('div');
    document.body.getBoundingClientRect = () => { throw new Error('layout'); };

    expect(ctx.adapter._visibleMessageNodes([a])).toEqual([a]);
  });

  test('_readableText prefers innerText and normalizes CRLF and blank lines', () => {
    load();
    const el = document.createElement('div');
    Object.defineProperty(el, 'innerText', { configurable: true, get: () => '  line1\r\nline2 \n\n\nline3  ' });

    expect(ctx.adapter._readableText(el)).toBe('line1\nline2\nline3');
  });

  test('_readableText falls back to the structural innerText walk', () => {
    load();
    document.body.innerHTML = [
      '<div id="msg">',
      '<p>Первый</p><p>Второй<br>Третий</p>',
      '<!--ai-cm-qwen-cut-->',
      '<p>Четвёртый</p>',
      '</div>'
    ].join('');

    expect(ctx.adapter._readableText(document.getElementById('msg'))).toBe(
      'Первый\nВторой\nТретий\nЧетвёртый'
    );
  });

  test('_readableText falls back when the innerText getter throws', () => {
    load();
    document.body.innerHTML = '<div id="msg"><p>Текст</p></div>';
    const el = document.getElementById('msg');
    Object.defineProperty(el, 'innerText', { configurable: true, get() { throw new Error('inner'); } });

    expect(ctx.adapter._readableText(el)).toBe('Текст');
  });

  test('_normalizeLines collapses whitespace and handles null', () => {
    load();

    expect(ctx.adapter._normalizeLines(' a \r\nb \n\n\nc ')).toBe('a\nb\nc');
    expect(ctx.adapter._normalizeLines(null)).toBe('');
  });

  test('_removeKeepingCut leaves a cut marker at the removed node position', () => {
    load();
    document.body.innerHTML = '<div id="root"><span id="a">a</span><span id="b">b</span></div>';
    const root = document.getElementById('root');

    ctx.adapter._removeKeepingCut([document.getElementById('a')]);

    expect(document.getElementById('a')).toBeNull();
    expect(root.innerHTML).toContain('ai-cm-qwen-cut');
    expect(root.textContent).toBe('b');
  });

  test('_detachJournal and _restoreJournal round-trip a live node', () => {
    load();
    document.body.innerHTML = '<div id="root"><span id="a">a</span><span id="b">b</span></div>';
    const root = document.getElementById('root');
    const a = document.getElementById('a');
    const journal = [];

    ctx.adapter._detachJournal([a], journal);
    expect(document.getElementById('a')).toBeNull();
    expect(journal).toHaveLength(1);
    expect(root.innerHTML).toContain('ai-cm-qwen-cut');

    ctx.adapter._restoreJournal(journal);
    expect(document.getElementById('a')).toBe(a);
    expect(root.children[0]).toBe(a);
  });

  test('_mcpPanelsOf keeps only top-level panels', () => {
    load();
    document.body.innerHTML = [
      '<div id="msg" class="qwen-chat-message-assistant">',
      '<div class="qwen-mcp-tool-call-panel" id="outer">',
      '<div class="qwen-mcp-tool-call-panel" id="inner">inner</div>',
      '</div>',
      '</div>'
    ].join('');
    const msg = document.getElementById('msg');

    const panels = ctx.adapter._mcpPanelsOf(msg);
    expect(panels).toHaveLength(1);
    expect(panels[0].id).toBe('outer');
  });

  test('_mcpPanelText reads the collapsed panel body and strips noise', () => {
    load();
    document.body.innerHTML = [
      '<div class="qwen-mcp-tool-call-panel" id="panel">',
      'tool result<button>copy</button>',
      '</div>'
    ].join('');

    expect(ctx.adapter._mcpPanelText(document.getElementById('panel'))).toBe('tool result');
  });

  test('_textWithoutReasoning removes reasoning/noise and appends MCP text', () => {
    load();
    document.body.innerHTML = [
      '<div id="msg" class="qwen-chat-message-assistant">',
      '<div class="thinking">Thinking: шаг</div>',
      '<p>Ответ</p>',
      '<button>copy</button>',
      '<div class="qwen-mcp-tool-call-panel">tool result</div>',
      '</div>'
    ].join('');
    const msg = document.getElementById('msg');

    expect(ctx.adapter._textWithoutReasoning(msg)).toBe('Ответ\ntool result');
    // The live DOM must be restored after the measurement.
    expect(msg.querySelector('.thinking')).not.toBeNull();
    expect(msg.querySelector('.qwen-mcp-tool-call-panel')).not.toBeNull();
  });

  test('_stripReasoningHeader removes localized headers', () => {
    load();

    expect(ctx.adapter._stripReasoningHeader('Завершено размышление 3 с: шаг')).toBe('шаг');
    expect(ctx.adapter._stripReasoningHeader('Thinking… шаг')).toBe('шаг');
    expect(ctx.adapter._stripReasoningHeader('思考: шаг')).toBe('шаг');
    expect(ctx.adapter._stripReasoningHeader('')).toBe('');
  });

  test('_reasoningText reads nested thinking panels and skips tool cards', () => {
    load();
    document.body.innerHTML = [
      '<div id="msg" class="qwen-chat-message-assistant">',
      '<div class="thinking">Thinking: шаг</div>',
      '<div class="thinking tool-status-card">tool noise</div>',
      '</div>'
    ].join('');
    const msg = document.getElementById('msg');

    expect(ctx.adapter._reasoningText(msg)).toBe('шаг');
    expect(ctx.adapter._isToolStatusCard(msg.querySelector('.tool-status-card'))).toBe(true);
    expect(ctx.adapter._isToolStatusCard(msg)).toBe(false);
  });

  test('_reasoningText accepts the panel element itself', () => {
    load();
    document.body.innerHTML = '<div id="think" class="thinking">Thought: план</div>';

    expect(ctx.adapter._reasoningText(document.getElementById('think'))).toBe('план');
  });

  test('_detectRole follows live class tokens and legacy fallbacks', () => {
    load();
    document.body.innerHTML = [
      '<div id="u" class="qwen-chat-message-user">u</div>',
      '<div id="a" class="qwen-chat-message-assistant">a</div>',
      '<div id="legacy-u" class="message-user">u</div>',
      '<div id="legacy-a" class="bot-answer">a</div>',
      '<div id="nested"><span data-message-role="assistant">a</span></div>',
      '<div id="md"><div class="markdown">a</div></div>',
      '<div id="plain">p</div>'
    ].join('');

    expect(ctx.adapter._detectRole(document.getElementById('u'))).toBe('user');
    expect(ctx.adapter._detectRole(document.getElementById('a'))).toBe('assistant');
    expect(ctx.adapter._detectRole(document.getElementById('legacy-u'))).toBe('user');
    expect(ctx.adapter._detectRole(document.getElementById('legacy-a'))).toBe('assistant');
    expect(ctx.adapter._detectRole(document.getElementById('nested'))).toBe('assistant');
    expect(ctx.adapter._detectRole(document.getElementById('md'))).toBe('assistant');
    expect(ctx.adapter._detectRole(document.getElementById('plain'))).toBe('user');
  });

  test('_dropContainerNodes uses AiCmExportBuilders when present', () => {
    const drop = jest.fn((messages) => messages.filter((m) => m.content !== 'CONTAINER'));
    load({ globals: { AiCmExportBuilders: { aiCmDropContainerMessages: drop } } });
    const messages = [
      { role: 'user', content: 'Q' },
      { role: 'user', content: 'CONTAINER' }
    ];

    expect(ctx.adapter._dropContainerNodes(messages)).toEqual([{ role: 'user', content: 'Q' }]);
    expect(drop).toHaveBeenCalledWith(messages);
  });

  test('_dropContainerNodes returns the array as-is without the helper', () => {
    load();
    const messages = [{ role: 'user', content: 'Q' }];

    expect(ctx.adapter._dropContainerNodes(messages)).toBe(messages);
  });

  test('extractMessages returns user/assistant turns with hidden reasoning', () => {
    load();
    document.body.innerHTML = [
      user('Вопрос'),
      '<div class="qwen-chat-message qwen-chat-message-assistant">',
      '<div class="thinking">Thinking: шаг</div><p>Ответ</p>',
      '<div class="qwen-mcp-tool-call-panel">tool result</div>',
      '</div>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Вопрос' },
      { role: 'assistant', content: 'Ответ\ntool result', hiddenReasoning: 'шаг' }
    ]);
  });

  test('extractMessages drops empty and punctuation-only nodes', () => {
    load();
    document.body.innerHTML = [
      user('Q'),
      '<div class="qwen-chat-message qwen-chat-message-assistant"><p>.</p></div>',
      '<div class="qwen-chat-message qwen-chat-message-assistant"><p>   </p></div>'
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([{ role: 'user', content: 'Q' }]);
  });

  test('extractMessages drops container messages through the shared helper', () => {
    load({ globals: {
      AiCmExportBuilders: {
        aiCmDropContainerMessages: (messages) => messages.filter((m) => m.content !== 'CONTAINER')
      }
    } });
    document.body.innerHTML = [
      user('CONTAINER'),
      assistant('A')
    ].join('');

    expect(ctx.adapter.extractMessages()).toEqual([{ role: 'assistant', content: 'A' }]);
  });

  test('extractMessages runs the diagnostic and perf gates', () => {
    load();
    document.body.innerHTML = [user('Q'), assistant('A')].join('');
    sessionStorage.setItem('aiCmDebug', '1');
    sessionStorage.setItem('aiCmPerf', '1');

    expect(ctx.adapter.extractMessages()).toEqual([
      { role: 'user', content: 'Q' },
      { role: 'assistant', content: 'A' }
    ]);
    expect(logSpy).toHaveBeenCalled();
    expect(logSpy.mock.calls.some((c) => String(c[0]).indexOf('[AI CM][perf]') === 0)).toBe(true);
  });

  test('extractMessages returns [] when node collection throws', () => {
    load();
    ctx.adapter._messageNodes = () => { throw new Error('boom'); };

    expect(ctx.adapter.extractMessages()).toEqual([]);
    expect(ctx.logs.some((e) => String(e.args[0]).indexOf('[QwenAdapter] Ошибка:') !== -1)).toBe(true);
  });

  test('capture reports convId from /c/ and null elsewhere', () => {
    load();
    document.body.innerHTML = user('Q');

    expect(ctx.adapter.capture()).toMatchObject({
      v: 1,
      platform: 'qwen',
      kind: 'dom',
      convId: 'abc',
      routeKey: 'c/abc',
      complete: true
    });

    ctx.cleanup();
    ctx = loadAdapter('qwen-adapter', { location: { pathname: '/settings' } });
    document.body.innerHTML = user('Q');
    const batch = ctx.adapter.capture();
    expect(batch.convId).toBeNull();
    expect(batch.routeKey).toBe('/settings');
  });

  test('getFullDialogText joins messages', () => {
    load();
    document.body.innerHTML = [user('Q'), assistant('A')].join('');

    expect(ctx.adapter.getFullDialogText()).toBe('Q\nA');
  });

  test('detectModel reads Qwen slug from the UI and returns null otherwise', () => {
    load();
    document.body.innerHTML = '<div class="modelName">Qwen3.8-Max</div>';
    expect(ctx.adapter.detectModel()).toBe('qwen3.8-max');

    document.body.innerHTML = '<div class="modelName">Other</div>';
    expect(ctx.adapter.detectModel()).toBeNull();
  });

  test('detectModel catches unexpected selector failures', () => {
    load();
    ctx.adapter._safeQuerySelector = () => { throw new Error('boom'); };

    expect(ctx.adapter.detectModel()).toBeNull();
    expect(ctx.called.swallowSoft).toBe(1);
  });

  test('countMessages counts non-empty message nodes', () => {
    load();
    document.body.innerHTML = [user('Q'), assistant('   ')].join('');

    expect(ctx.adapter.countMessageNodes()).toBe(1);
    expect(ctx.adapter.countMessages()).toBe(1);
  });
});
