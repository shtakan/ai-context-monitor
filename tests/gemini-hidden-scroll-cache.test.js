'use strict';

/**
 * core/gemini/gemini-hidden-scroll.js: repeated findScrollContainer() calls must reuse the
 * valid chat-history scroller and must not rescan all of `main`.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readCore } = require('./helpers/core-src.js');

const ROOT = path.join(__dirname, '..');
const SRC = readCore('core/gemini/gemini-hidden-scroll.js', fs.readFileSync(path.join(ROOT, 'core/gemini/gemini-hidden-scroll.js'), 'utf8'));

function makeHarness() {
  let scanCalls = 0;
  let styleCalls = 0;
  const el = {
    tagName: 'INFINITE-SCROLLER',
    className: 'chat-history',
    id: '',
    clientHeight: 900,
    isConnected: true,
    closest: () => el,
    get scrollHeight() { return 5000; },
    get scrollTop() { return 0; },
    set scrollTop(_v) {}
  };
  const main = {
    querySelectorAll(selector) {
      scanCalls += 1;
      return selector === '*' ? [el] : [];
    }
  };
  const document = {
    querySelector: (selector) => (selector === 'main' ? main : null),
    querySelectorAll: () => [],
    body: {},
    documentElement: { scrollHeight: 1000 },
    scrollingElement: null
  };
  const window = { innerHeight: 900, addEventListener() {}, removeEventListener() {} };
  const ctx = vm.createContext({
    window,
    document,
    console,
    getComputedStyle: () => {
      styleCalls += 1;
      return { overflowY: 'auto' };
    },
    module: { exports: {} }
  });
  vm.runInContext(SRC, ctx);
  return {
    api: ctx.window.AiCmGeminiHiddenScroll,
    get scanCalls() { return scanCalls; },
    get styleCalls() { return styleCalls; }
  };
}

test('findScrollContainer caches a valid scroller and avoids a second full scan', () => {
  const h = makeHarness();
  expect(h.api).toBeTruthy();

  const first = h.api.findScrollContainer();
  expect(first).toBeTruthy();
  expect(first.mode).toBe('el');
  expect(h.scanCalls).toBe(2); // narrow selector -> fallback `*` in this mock
  expect(h.styleCalls).toBe(1);

  const second = h.api.findScrollContainer();
  expect(second).toBe(first);
  expect(h.scanCalls).toBe(2);
  expect(h.styleCalls).toBe(1);
});
