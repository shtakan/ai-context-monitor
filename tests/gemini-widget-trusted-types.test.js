/**
 * v2.6 Gemini Trusted Types: widget markup parser.
 *
 * Gemini's CSP requires TrustedHTML for DOMParser.parseFromString. The widget
 * must create a Trusted Types policy once and reuse it; pages without TT get
 * the plain string fallback.
 */
const WIDGET_SRC = require('./helpers/content-source.js').moduleSource('core/widget.ts');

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

function runTrustedHtml(trustedTypes) {
  const ctx = {
    window: trustedTypes === undefined ? {} : { trustedTypes: trustedTypes },
    aiCmWidgetHtmlPolicy: null
  };
  const src = 'let aiCmWidgetHtmlPolicy = null;\n' +
    extractFn(WIDGET_SRC, 'aiCmWidgetTrustedHtml') +
    '\nctx.__html = aiCmWidgetTrustedHtml("<body>x</body>");' +
    '\nctx.__policy = aiCmWidgetHtmlPolicy;';
  new Function('ctx', 'with (ctx) {\n' + src + '\n}')(ctx);
  return ctx;
}

describe('v2.6 Gemini widget Trusted Types', () => {
  test('uses a Trusted Types policy when the page provides one', () => {
    const names = [];
    const trustedTypes = {
      createPolicy: function (name, rules) {
        names.push(name);
        return { createHTML: function (value) { return { trusted: value }; } };
      }
    };
    const ctx = runTrustedHtml(trustedTypes);
    expect(names[0]).toBe('ai-context-monitor-widget');
    expect(ctx.__html).toEqual({ trusted: '<body>x</body>' });
    expect(ctx.__policy).not.toBeNull();
  });

  test('falls back to the next allowed policy name', () => {
    const names = [];
    const trustedTypes = {
      createPolicy: function (name, rules) {
        names.push(name);
        if (names.length === 1) throw new Error('policy not allowed');
        return { createHTML: function (value) { return { trusted: value }; } };
      }
    };
    const ctx = runTrustedHtml(trustedTypes);
    expect(names).toEqual(['ai-context-monitor-widget', 'ai-cm-widget']);
    expect(ctx.__html).toEqual({ trusted: '<body>x</body>' });
  });

  test('returns the plain string when Trusted Types is absent', () => {
    const ctx = runTrustedHtml(undefined);
    expect(ctx.__html).toBe('<body>x</body>');
    expect(ctx.__policy).toBeNull();
  });
});
