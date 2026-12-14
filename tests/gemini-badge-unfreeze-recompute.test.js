/**
 * FLOAT-FIX (e292): разморозка лоадера обязана пересчитывать метрику по
 * текущей базе, а не рисовать замороженный pre-freeze снимок.
 *
 * Живой дефект: пока лоадер скрыт, база схлопывается 164 648 → 161 771
 * (38.8 % → 37.9 %), commit держит прежний снимок, а badge-unfreeze рисовал
 * 49 641 (38.8 %) → визуальный скачок 38.8 → 37.9 → 38.8.
 *
 * Тест исполняет РЕАЛЬНЫЙ обработчик AI_CM_EVENTS.loaderFreeze из content.ts
 * в песочнице: processAndSend должен быть вызван; snapshot-fallback — только
 * если пересчёт невозможен.
 */

const { contentSource } = require('./helpers/content-source.js');

function extractFreezeHandler(src) {
  const marker = 'loaderFreeze, function';
  const i = src.indexOf(marker);
  expect(i).toBeGreaterThan(-1);
  const paramsEnd = src.indexOf(') {', i);
  expect(paramsEnd).toBeGreaterThan(i);
  const open = paramsEnd + 2;
  let depth = 0;
  for (let j = open; j < src.length; j += 1) {
    if (src[j] === '{') depth += 1;
    else if (src[j] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(open + 1, j);
    }
  }
  throw new Error('unbalanced loaderFreeze handler');
}

function runHandler(ctx, ev) {
  const body = extractFreezeHandler(contentSource);
  const fn = new Function('ctx', 'ev', 'with (ctx) { (function (ev) {\n' + body + '\n})(ev); }');
  fn(ctx, ev);
  return ctx;
}

function makeCtx(overrides) {
  const ctx = {
    aiCmLoaderFreeze: true,
    recomputeCalls: 0,
    widgetCalls: [],
    logs: [],
    processAndSend: function () { ctx.recomputeCalls += 1; },
    aiCmWidgetDataFromSnapshot: function () {
      return {
        percentage: 37.9,
        tokenEstimate: 48466,
        effectiveLimit: 128000,
        contextLimit: 1048576,
        displayLimit: 128000,
        modelName: 'Gemini 3.6 Flash',
        attachBreak: null
      };
    },
    aiCmReadContextSnapshot: function () { return { stale: true, percent: 38.8 }; },
    aiCmCanonicalConvId: function () { return 'e292103e4b521dae'; },
    updateWidget: function () { ctx.widgetCalls.push([].slice.call(arguments)); },
    debugLog: function (level, msg) { ctx.logs.push(String(msg)); },
    swallowSoft: function () { }
  };
  return Object.assign(ctx, overrides || {});
}

describe('badge-unfreeze: пересчёт вместо замороженного снимка', () => {
  test('разморозка вызывает processAndSend и не рисует старый снимок', () => {
    const ctx = runHandler(makeCtx(), { detail: { on: false } });
    expect(ctx.aiCmLoaderFreeze).toBe(false);
    expect(ctx.recomputeCalls).toBe(1);
    expect(ctx.widgetCalls).toHaveLength(0);
    expect(ctx.logs.join('\n')).toContain('badge-unfreeze: recompute from settled base');
  });

  test('если пересчёт упал — snapshot-fallback всё равно рисует значение', () => {
    const ctx = runHandler(makeCtx({
      processAndSend: function () { throw new Error('boom'); }
    }), { detail: { on: false } });
    expect(ctx.recomputeCalls).toBe(0);
    expect(ctx.widgetCalls).toHaveLength(1);
    expect(ctx.widgetCalls[0][0]).toBe(37.9);
    expect(ctx.logs.join('\n')).toContain('badge-unfreeze: snapshot fallback pct=37.9');
  });

  test('заморозка (on=true) не пересчитывает и не рисует', () => {
    const ctx = runHandler(makeCtx(), { detail: { on: true } });
    expect(ctx.aiCmLoaderFreeze).toBe(true);
    expect(ctx.recomputeCalls).toBe(0);
    expect(ctx.widgetCalls).toHaveLength(0);
  });
});
