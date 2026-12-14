/**
 * aiCmEnsureInitObserver: после SPA-перехода ходы могут уже быть в DOM, но
 * MutationObserver сам по себе ждёт следующей мутации. Функция обязана сразу
 * позвать tryInit на странице диалога и оставить observer страховкой.
 */
'use strict';

const vm = require('vm');
const H = require('./helpers/content-source.js');

const CONTENT = H.contentSource;

function fnDecl(src, name) {
  const start = src.indexOf('function ' + name + '(');
  expect(start).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('unbalanced declaration: ' + name);
}

function makeContext(overrides) {
  const calls = { tryInit: 0, observe: 0, soft: [] };
  const ctx = Object.assign({
    isInitialized: false,
    currentAdapter: { isOnDialogPage: function () { return true; } },
    startObserving: function () { calls.observe++; },
    tryInit: function () { calls.tryInit++; return Promise.resolve(); },
    swallowSoft: function (error, tag) { calls.soft.push(tag); }
  }, overrides || {});
  const source = fnDecl(CONTENT, 'aiCmEnsureInitObserver');
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  return { ctx, calls };
}

describe('aiCmEnsureInitObserver (SPA init)', () => {
  test('initializes immediately when the dialog is already in the DOM', () => {
    const { ctx, calls } = makeContext();

    ctx.aiCmEnsureInitObserver();

    expect(calls.tryInit).toBe(1);
    expect(calls.observe).toBe(1);
    expect(calls.soft).toEqual([]);
  });

  test('waits while the page is not a dialog page', () => {
    const { ctx, calls } = makeContext({
      currentAdapter: { isOnDialogPage: function () { return false; } }
    });

    ctx.aiCmEnsureInitObserver();

    expect(calls.tryInit).toBe(0);
    expect(calls.observe).toBe(0);
  });

  test('does nothing after initialization', () => {
    const { ctx, calls } = makeContext({ isInitialized: true });

    ctx.aiCmEnsureInitObserver();

    expect(calls.tryInit).toBe(0);
    expect(calls.observe).toBe(0);
  });

  test('swallows a rejected tryInit and still starts the observer', async () => {
    const { ctx, calls } = makeContext({
      tryInit: function () { calls.tryInit++; return Promise.reject(new Error('boom')); }
    });

    ctx.aiCmEnsureInitObserver();
    await Promise.resolve();

    expect(calls.tryInit).toBe(1);
    expect(calls.observe).toBe(1);
    expect(calls.soft).toContain('content:ensure-init-tryinit');
  });
});
