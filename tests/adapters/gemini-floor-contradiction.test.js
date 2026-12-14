/**
 * v1.16.6 (FLOOR-REPAIR): противоречивый пол — детект и замена.
 *
 * БАГ. Пол прошлой сборки может описывать МЕНЬШЕ ходов при БОЛЬШЕМ тексте, чем вся
 * текущая база (живой случай на длинном Gemini-чате: floor 66 / 541 094 против базы
 * 113 / 153 142). Такой пол:
 *   • поднимает effectiveLen на частичных базах (count пола ещё не покрыт);
 *   • тривиально «подтверждает» усечённую базу 66 ходов (floor-confirm/stable-stop);
 *   • не даёт сохранить чистую базу: saveFloor требует baseComplete+reachedStart.
 *
 * ФИКС. floorContradictionVerdict — чистое решение: baseCount СТРОГО больше floorCount
 * и текст базы меньше половины пола. По вердикту:
 *   • ingest заменяет запись текущей базой через repairFloor → writeRepairedFloor;
 *   • оракул не использует противоречивый пол в floor-confirm и loader-stable-stop.
 * Равный count при меньшем тексте не трогается — это штатное самоунижение.
 *
 * Пол и его HWM saveFloor/self-heal не переписаны: новая запись — отдельная точка.
 */

const GIL = require('../helpers/load-esm.js').loadEsmModule('utils/gemini-intercept-logic.ts');
const { readModuleSource } = require('../helpers/read-module-source.js');
const CORE_GEMINI = require('../helpers/gemini-intercept-source.js').geminiSource;

// Тело реальной stableFloorConfirm из оракула (конвенция gemini-floor-confirmed).
function extractBody(src, name) {
  const marker = 'function ' + name + '() {';
  const i = src.indexOf(marker);
  expect(i).toBeGreaterThan(-1);
  const open = i + marker.length - 1;
  let depth = 0;
  for (let j = open; j < src.length; j += 1) {
    if (src[j] === '{') depth += 1;
    else if (src[j] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(open + 1, j);
    }
  }
  throw new Error('unbalanced: ' + name);
}

function runBody(body, ctx) {
  const fn = new Function('ctx', 'with (ctx) { (function () {\n' + body + '\n})(); }');
  fn(ctx);
  return ctx;
}

function floorConfirmCtx(overrides) {
  const now = Date.now();
  const ctx = {
    logs: [],
    emits: 0,
    convId: CONV_ID,
    historyFullByQuiet: false,
    loaderRunningFor: null,
    quietActive: false,
    pendingCursor: null,
    lastBaseCount: 113,
    lastBaseTextLen: 153142,
    lastBaseCountChangeAt: now - 6000,
    lastOlderNonPagAddAt: now - 6000,
    reachedStart: false,
    quietIncompleteNoStart: true,
    oracleIncompleteSeen: {},
    getConvId: function () { return CONV_ID; },
    loadFloor: function () { return FLOOR; },
    emitBaseSnapshot: function () { ctx.emits += 1; },
    debugLog: function (level, msg) { ctx.logs.push(String(msg)); },
    swallowSoft: function () { },
    window: { GeminiInterceptLogic: GIL }
  };
  return Object.assign(ctx, overrides || {});
}

const PARSER_VERSION = 'g-floor-repair';
const CONV_ID = 'conv-floor-repair';

function makeStorage() {
  const map = {};
  return {
    getItem: (k) => (k in map ? map[k] : null),
    setItem: (k, v) => { map[k] = String(v); },
    _map: map
  };
}

const FLOOR = { count: 66, effectiveLen: 541094 };
const BASE = { baseCount: 113, baseLen: 153142 };

describe('floorContradictionVerdict: чистое решение', () => {
  test('живой случай 66/541094 против 113/153142 → противоречие', () => {
    expect(GIL.floorContradictionVerdict(FLOOR, BASE)).toEqual({
      contradicted: true,
      reason: 'more-turns-less-text'
    });
  });

  test('чистый пол 101/142440 против 113/153142 → доверяем', () => {
    const v = GIL.floorContradictionVerdict({ count: 101, effectiveLen: 142440 }, BASE);
    expect(v).toEqual({ contradicted: false, reason: 'len-consistent' });
  });

  test('база меньше пола по count — случай self-heal, не противоречие', () => {
    const v = GIL.floorContradictionVerdict(FLOOR, { baseCount: 20, baseLen: 6154 });
    expect(v).toEqual({ contradicted: false, reason: 'base-not-larger' });
  });

  test('равный count не трогаем (штатное самоунижение)', () => {
    const v = GIL.floorContradictionVerdict(FLOOR, { baseCount: 66, baseLen: 50000 });
    expect(v).toEqual({ contradicted: false, reason: 'base-not-larger' });
  });

  test('текст базы больше половины пола — доверяем', () => {
    const v = GIL.floorContradictionVerdict(FLOOR, { baseCount: 113, baseLen: 300000 });
    expect(v).toEqual({ contradicted: false, reason: 'len-consistent' });
  });

  test('ровно половина пола — граница доверия (>=)', () => {
    const v = GIL.floorContradictionVerdict(FLOOR, { baseCount: 113, baseLen: 270547 });
    expect(v.contradicted).toBe(false);
  });

  test('нет пола / нет базы / мусор → не противоречие', () => {
    expect(GIL.floorContradictionVerdict(null, BASE).reason).toBe('no-floor');
    expect(GIL.floorContradictionVerdict({}, BASE).reason).toBe('no-floor');
    expect(GIL.floorContradictionVerdict(FLOOR, null).reason).toBe('no-base');
    expect(GIL.floorContradictionVerdict(FLOOR, { baseCount: 0, baseLen: 0 }).reason).toBe('no-base');
    expect(GIL.floorContradictionVerdict({ count: 66 }, BASE).reason).toBe('no-floor');
    expect(GIL.floorContradictionVerdict(undefined, undefined).contradicted).toBe(false);
  });
});

describe('writeRepairedFloor: отдельная точка записи', () => {
  test('заменяет запись текущей базой и сохраняет источник', () => {
    const storage = makeStorage();
    GIL.saveFloor(CONV_ID, PARSER_VERSION, FLOOR.count, FLOOR.effectiveLen, storage);
    const rec = GIL.writeRepairedFloor(CONV_ID, PARSER_VERSION, BASE.baseCount, BASE.baseLen, null, storage);
    expect(rec).toMatchObject({
      count: 113,
      effectiveLen: 153142,
      source: 'floor-contradiction-rebuild',
      version: PARSER_VERSION
    });
    const loaded = GIL.loadFloor(CONV_ID, PARSER_VERSION, storage);
    expect(loaded).toMatchObject({ count: 113, effectiveLen: 153142 });
    // после замены вердикт молчит — повторной записи не будет
    expect(GIL.floorContradictionVerdict(loaded, BASE).contradicted).toBe(false);
  });

  test('self-heal сохраняет прежний контракт и источник', () => {
    const storage = makeStorage();
    GIL.saveFloor(CONV_ID, PARSER_VERSION, 108, 216714, storage);
    const rec = GIL.writeSelfHealedFloor(CONV_ID, PARSER_VERSION, 80, 123456, 'clean-end-self-heal', storage);
    expect(rec).toMatchObject({ count: 80, effectiveLen: 123456, source: 'clean-end-self-heal' });
  });

  test('writeRepairedFloor не пишет пустой/нулевой count', () => {
    const storage = makeStorage();
    expect(GIL.writeRepairedFloor(CONV_ID, PARSER_VERSION, 0, 1000, null, storage)).toBeNull();
    expect(GIL.loadFloor(CONV_ID, PARSER_VERSION, storage)).toBeNull();
  });
});

describe('проводка в core: только по вердикту', () => {
  test('ingest заменяет пол до resolveFloor и логирует причину', () => {
    const src = readModuleSource('core/gemini/gemini-ingest.js');
    const iVerdict = src.indexOf('floorContradictionVerdict(savedFloor');
    const iRepair = src.indexOf('repairFloor(fid, ids.length, text.length)');
    expect(iVerdict).toBeGreaterThan(-1);
    expect(iRepair).toBeGreaterThan(iVerdict);
    expect(src).toContain('floor repaired (contradiction)');
    // до resolveFloor: repair живёт выше применения пола
    expect(iRepair).toBeLessThan(src.indexOf('resolveFloor(text.length, ids.length, savedFloor'));
  });

  test('floor-confirm не подтверждает полноту по противоречивому полу', () => {
    const src = readModuleSource('core/gemini/gemini-oracle.js');
    expect(src).toContain('reason=floor-contradicted(floor-confirm)');
    // гейт стоит до подтверждения полноты (historyFullByQuiet = true)
    const iGate = src.indexOf('reason=floor-contradicted(floor-confirm)');
    const iConfirm = src.indexOf('historyFullByQuiet = true', iGate);
    expect(iGate).toBeGreaterThan(-1);
    expect(iConfirm).toBeGreaterThan(iGate);
  });

  test('loader-stable-stop обнуляет доверие к противоречивому полу', () => {
    const src = readModuleSource('core/gemini/gemini-oracle.js');
    const iLog = src.indexOf('floor-contradicted(loader-stable-stop)');
    expect(iLog).toBeGreaterThan(-1);
    const tail = src.slice(iLog, iLog + 400);
    expect(tail).toContain('floorCount78 = 0;');
  });

  test('ядро отдаёт repairFloor в ingest', () => {
    const src = readModuleSource('core/gemini/gemini-intercept.js');
    expect(src).toContain('repairFloor: repairFloor,');
    expect(src).toContain('function repairFloor(convId, count, effectiveLen)');
    expect(src).toContain('writeRepairedFloor');
  });
});

describe('stableFloorConfirm: реальный код оракула', () => {
  const body = extractBody(CORE_GEMINI, 'stableFloorConfirm');

  test('противоречивый пол (66/541094) при базе 113/153142 полноту НЕ подтверждает', () => {
    const ctx = runBody(body, floorConfirmCtx());
    expect(ctx.historyFullByQuiet).toBe(false);
    expect(ctx.reachedStart).toBe(false);
    expect(ctx.emits).toBe(0);
    expect(ctx.logs.join('\n')).toContain('reason=floor-contradicted(floor-confirm)');
  });

  test('согласованный пол (101/142440) при той же базе подтверждает как прежде', () => {
    const ctx = runBody(body, floorConfirmCtx({
      loadFloor: function () { return { count: 101, effectiveLen: 142440 }; }
    }));
    expect(ctx.historyFullByQuiet).toBe(true);
    expect(ctx.reachedStart).toBe(true);
    expect(ctx.emits).toBe(1);
  });
});
