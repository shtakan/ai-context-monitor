/**
 * v2.6 Gemini widget lifecycle: ensure-loop.
 *
 * Gemini replaces document.body after the first createWidget, so the floating
 * widget disappears. The content script now re-creates it while showWidget is
 * enabled, and never re-creates it after the user disabled it.
 */
const CONTENT_SRC = require('./helpers/content-source.js').moduleSource('core/content.ts');

function extractFn(src, name) {
  const marker = 'function ' + name + '(';
  const i = src.indexOf(marker);
  expect(i).toBeGreaterThan(-1);
  let depth = 0;
  const start = i;
  for (let k = src.indexOf('{', i); k < src.length; k++) {
    const ch = src[k];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(start, k + 1);
    }
  }
  throw new Error('unbalanced function body: ' + name);
}

function runEnsure(options) {
  const opts = options || {};
  const calls = { create: 0, update: [] };
  const widget = {};
  let created = false;
  const ctx = {
    widgetDesired: opts.desired !== false,
    document: {
      body: opts.body === false ? null : {},
      getElementById: function () { return (opts.hasWidget || created) ? widget : null; }
    },
    createWidget: function () { calls.create++; created = true; },
    lastWidgetData: opts.data || null,
    updateWidget: function () { calls.update.push(Array.prototype.slice.call(arguments)); },
    swallowSoft: jest.fn(),
    aiCmWidgetDataFromSnapshot: function () { return opts.snapshot || null; },
    aiCmReadContextSnapshot: function () { return {}; },
    aiCmCanonicalConvId: function () { return ''; }
  };
  const src = extractFn(CONTENT_SRC, 'aiCmEnsureWidgetPresent');
  new Function('ctx', 'with (ctx) {\n' + src + '\n aiCmEnsureWidgetPresent();\n}')(ctx);
  return calls;
}

describe('v2.6 Gemini widget ensure-loop', () => {
  test('re-creates the widget when it disappeared from the DOM', () => {
    const calls = runEnsure({ hasWidget: false });
    expect(calls.create).toBe(1);
    expect(calls.update).toHaveLength(0);
  });

  test('does nothing when the widget is already present', () => {
    const calls = runEnsure({ hasWidget: true });
    expect(calls.create).toBe(0);
  });

  test('does nothing after the user disabled showWidget', () => {
    const calls = runEnsure({ hasWidget: false, desired: false });
    expect(calls.create).toBe(0);
  });

  test('does nothing while document.body is not available', () => {
    const calls = runEnsure({ hasWidget: false, body: false });
    expect(calls.create).toBe(0);
  });

  test('restores the last widget data after re-creating', () => {
    const data = {
      percentage: 0.4,
      tokenEstimate: 12,
      effectiveLimit: 1000000,
      contextLimit: 1000000,
      displayLimit: 1000000,
      modelName: 'Gemini',
      attachBreak: null
    };
    const calls = runEnsure({ hasWidget: false, data: data });
    expect(calls.create).toBe(1);
    expect(calls.update).toHaveLength(1);
    expect(calls.update[0][0]).toBe(0.4);
    expect(calls.update[0][5]).toBe('Gemini');
  });
});
