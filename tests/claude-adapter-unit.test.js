/**
 * Direct-import unit layer for adapters/claude-adapter.ts (task A4, pilot).
 *
 * Claude's source is normally executed by tests/helpers/adapter-harness.js inside a
 * `new Function` sandbox, which V8 coverage cannot attribute to the file. Here the
 * adapter is required as a real module through tests/helpers/adapter-direct.js, so
 * the constructor and every DOM-fallback branch produce coverage.
 *
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://claude.ai/chat/abc"}
 */

'use strict';

const { loadAdapter } = require('./helpers/adapter-direct');

describe('ClaudeAdapter (direct import)', () => {
  let ctx;

  afterEach(() => {
    if (ctx) {
      ctx.cleanup();
      ctx = null;
    }
  });

  function load(options) {
    ctx = loadAdapter('claude-adapter', options);
    return ctx;
  }

  test('constructor initializes claude defaults and subscribes to network model', () => {
    load();

    expect(ctx.adapter.siteName).toBe('claude');
    expect(ctx.adapter.defaultModel).toBe('claude-sonnet-4-6');
    expect(ctx.logs.some((e) => String(e.args[0]).indexOf('[ClaudeAdapter] Инициализирован') !== -1)).toBe(true);
  });

  test('ai-cm-full-history stores modelSlug from the event detail', () => {
    load();

    ctx.fire('ai-cm-full-history', { modelSlug: 'claude-opus-4-1' });
    expect(ctx.adapter._lastNetworkModel).toBe('claude-opus-4-1');

    // No detail / no modelSlug: the listener must stay safe and keep the old value.
    ctx.fire('ai-cm-full-history');
    ctx.fire('ai-cm-full-history', { detail: null });
    ctx.fire('ai-cm-full-history', { other: 1 });
    expect(ctx.adapter._lastNetworkModel).toBe('claude-opus-4-1');

    // Listener is scoped to siteName === 'claude'.
    ctx.adapter.siteName = 'other';
    ctx.fire('ai-cm-full-history', { modelSlug: 'ignored' });
    expect(ctx.adapter._lastNetworkModel).toBe('claude-opus-4-1');
  });

  test('isOnDialogPage requires claude.ai and a /chat/ path', () => {
    load();
    expect(ctx.adapter.isOnDialogPage()).toBe(true);

    ctx.cleanup();
    ctx = loadAdapter('claude-adapter', { location: { pathname: '/settings' } });
    expect(ctx.adapter.isOnDialogPage()).toBe(false);
  });

  test('isOnDialogPage returns false when logging throws mid-check', () => {
    load();
    let first = true;
    global.debugLog = () => {
      if (first) { first = false; throw new Error('log failure'); }
    };

    expect(ctx.adapter.isOnDialogPage()).toBe(false);
  });

  test('extractMessages always returns [] and logs once per conversation', () => {
    load();

    expect(ctx.adapter.extractMessages()).toEqual([]);
    const count = () => ctx.logs.filter((e) => String(e.args[0]).indexOf('возвращаю пустой массив') !== -1).length;
    expect(count()).toBe(1);

    expect(ctx.adapter.extractMessages()).toEqual([]);
    expect(count()).toBe(1);

    // A different conversation logs exactly once more.
    global.getCurrentConvId = () => 'conv-2';
    expect(ctx.adapter.extractMessages()).toEqual([]);
    expect(count()).toBe(2);
  });

  test('extractMessages survives a broken conv-id helper', () => {
    load();
    global.getCurrentConvId = () => { throw new Error('boom'); };

    expect(ctx.adapter.extractMessages()).toEqual([]);
  });

  test('detectModel prefers the network model and logs it once', () => {
    load();
    expect(ctx.adapter.detectModel()).toBe('claude-sonnet-4-6');

    ctx.fire('ai-cm-full-history', { modelSlug: 'claude-opus-4-1' });
    expect(ctx.adapter.detectModel()).toBe('claude-opus-4-1');
    expect(ctx.adapter.detectModel()).toBe('claude-opus-4-1');
    expect(ctx.logs.filter((e) => String(e.args[0]).indexOf('модель из сети') !== -1).length).toBe(1);
  });

  test('detectModel falls back to default when logging throws', () => {
    load();
    ctx.adapter._lastNetworkModel = 'claude-opus-4-1';
    global.debugLog = () => { throw new Error('log failure'); };

    expect(ctx.adapter.detectModel()).toBe('claude-sonnet-4-6');
  });

  test('_cleanText collapses whitespace', () => {
    load();

    expect(ctx.adapter._cleanText('')).toBe('');
    expect(ctx.adapter._cleanText('  a   b  ')).toBe('a b');
    expect(ctx.adapter._cleanText('a\n\n\n\nb')).toBe('a b');
  });
});
