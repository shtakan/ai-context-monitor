/**
 * S4 / D3 (ADR-001 §7 п.4): Gemini — число = ТЕКУЩЕЕ измерение канонического тела.
 *
 * История: v2.0.35 удерживала бейдж на неполной базе (9% → 7% не принималось), затем
 * O-32 сбрасывала храповик на раздутой базе. D3 снимает монотонность как ИСТОЧНИК числа:
 * `maxTokenCount = tokenEstimate` — единственное присваивание, падение процента при
 * неполной (но канонической) базе разрешено и является целевым поведением.
 *
 * Окно сбора (loader / GSA-probe / net-snapshot / нет bodyHash) число не двигает не
 * удержанием, а публикацией: aiCmCommitContextSnapshot возвращает prev со stale+ageMs
 * (см. tests/inv-i4-partial-barrier.test.js и tests/inv-i6-conv-switch.test.js).
 *
 * Пины, которые нельзя сдвинуть байтово: `const percentage = displayLimit > 0 …`,
 * вызов updateWidget(percentage, maxTokenCount, …); useMonotonic и badge-strict-hold удалены.
 */
const CONTENT = require('./helpers/content-source.js').contentSource;
const { readSource } = require('./helpers/content-source.js');
const fs = require('fs');
const path = require('path');
const ROOT = require('./helpers/content-source.js').ROOT;

// Рез функции по балансу фигурных скобок (как в tests/o32-gsa-spa-inflation.test.js).
function sliceFunction(src, name) {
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
  throw new Error('unterminated ' + name);
}

/** Срез присваивания числа (D3): единственный `maxTokenCount = tokenEstimate;` … percentage. */
function metricMaxBranch() {
  const draw = sliceFunction(CONTENT, 'aiCmProcessCollectMetrics');
  const iStart = draw.indexOf('maxTokenCount = tokenEstimate;');
  expect(iStart).toBeGreaterThan(-1);
  expect(draw.indexOf('useMonotonic')).toBe(-1);
  expect(draw.indexOf('badge-strict-hold')).toBe(-1);
  const iEnd = draw.indexOf('const snapshotPercentage = snapshotPolicy.snapshotPercentage;', iStart);
  expect(iEnd).toBeGreaterThan(iStart);
  return draw.slice(iStart, iEnd);
}

const BRANCH = metricMaxBranch();

function pctOf(o) {
  return Math.round((o.maxTokenCount / o.displayLimit) * 1000) / 10;
}

/**
 * Прогон реального ветвления на заданном состоянии прохода.
 * Флаг сброса храповика объявлен ВНЕ среза (в коде — перед цепочкой), поэтому в
 * песочнице он передаётся в ctx; в браузере это var того же прохода.
 */
function runMaxBranch(o) {
  const logs = [];
  const ctx = {
    metricServerTokens: o.metricServerTokens || 0,
    byokHeuristicHold: o.byokHeuristicHold === true,
    baseComplete: o.baseComplete === true,
    baseSeen: o.baseSeen === true,
    baseCount: o.baseCount,
    aiCmDomListS1: (o.domMsgs == null) ? null : new Array(o.domMsgs),
    useMonotonic: o.useMonotonic === true,
    tokenEstimate: o.tokenEstimate,
    maxTokenCount: o.maxTokenCount,
    lastBounded: o.lastBounded === true,
    displayLimit: o.displayLimit,
    lastPercentage: o.lastPercentage,
    aiCmRatchetResetByDom: false,
    logs: logs,
    debugLog: function (level, msg) { logs.push(String(msg)); }
  };
  new Function('ctx', 'with (ctx) { ' + BRANCH + '\nreturn maxTokenCount; }')(ctx);
  return ctx;
}

describe('Gemini (D3): число — текущее измерение, падение разрешено', () => {
  test('baseComplete=false: 9% → 7% ПРИНИМАЕТСЯ (D3, не регресс)', () => {
    const ctx = runMaxBranch({
      baseComplete: false, lastPercentage: 9, displayLimit: 100000,
      tokenEstimate: 7000, maxTokenCount: 7000
    });
    expect(ctx.maxTokenCount).toBe(7000);
    expect(pctOf(ctx)).toBe(7);
    expect(ctx.logs.some(function (m) { return m.indexOf('badge-strict-hold') !== -1; })).toBe(false);
  });

  test('падение серией: 9% → 7% → 5%, затем полная база — то же измерение', () => {
    const limit = 200000;
    let ctx = runMaxBranch({
      baseComplete: false, lastPercentage: -1, displayLimit: limit,
      tokenEstimate: 18000, maxTokenCount: 0
    });
    expect(pctOf(ctx)).toBe(9);
    ctx = runMaxBranch({
      baseComplete: false, lastPercentage: 9, displayLimit: limit,
      tokenEstimate: 14000, maxTokenCount: 14000
    });
    expect(pctOf(ctx)).toBe(7);
    ctx = runMaxBranch({
      baseComplete: false, lastPercentage: 7, displayLimit: limit,
      tokenEstimate: 10000, maxTokenCount: 10000
    });
    expect(pctOf(ctx)).toBe(5);
    // полная база — то же текущее измерение, без «догоняющего» максимума
    ctx = runMaxBranch({
      baseComplete: true, lastPercentage: 5, displayLimit: limit,
      tokenEstimate: 10000, maxTokenCount: 10000
    });
    expect(pctOf(ctx)).toBe(5);
  });

  test('рост процента проходит так же безусловно (9% → 11%)', () => {
    const ctx = runMaxBranch({
      baseComplete: false, lastPercentage: 9, displayLimit: 100000,
      tokenEstimate: 11000, maxTokenCount: 11000
    });
    expect(ctx.maxTokenCount).toBe(11000);
    expect(pctOf(ctx)).toBe(11);
  });

  test('новый разговор (lastPercentage=-1/0): бейдж с нуля, как и раньше', () => {
    [-1, 0].forEach(function (prev) {
      const ctx = runMaxBranch({
        baseComplete: false, lastPercentage: prev, displayLimit: 100000,
        tokenEstimate: 7000, maxTokenCount: 7000
      });
      expect(ctx.maxTokenCount).toBe(7000);
      expect(pctOf(ctx)).toBe(7);
    });
  });

  test('O-32 (база с дублями): храповик не спасает — число = текущая оценка', () => {
    const ctx = runMaxBranch({
      baseComplete: false, lastBounded: true, baseSeen: true, baseCount: 10, domMsgs: 6,
      lastPercentage: 95, displayLimit: 100000,
      tokenEstimate: 5658, maxTokenCount: 11475
    });
    expect(ctx.maxTokenCount).toBe(5658);
    expect(ctx.lastBounded).toBe(false);
  });

  test('точное серверное число (metricServerTokens>0) авторитетно', () => {
    const ctx = runMaxBranch({
      metricServerTokens: 5000, baseComplete: false, lastPercentage: 9, displayLimit: 100000,
      tokenEstimate: 5000, maxTokenCount: 9000
    });
    expect(ctx.maxTokenCount).toBe(5000);
    expect(pctOf(ctx)).toBe(5);
  });
});

describe('пины контракта (строки, которые нельзя сдвинуть)', () => {
  test('useMonotonic удалён, updateWidget и percentage сохранены байтово', () => {
    expect(CONTENT).not.toContain('const useMonotonic');
    expect(CONTENT).not.toContain('badge-strict-hold');
    expect(CONTENT).toContain('updateWidget(badgeData.percentage, badgeData.tokenEstimate, badgeData.effectiveLimit,');
    expect(CONTENT).toContain('badgeData.contextLimit, badgeData.displayLimit, badgeData.modelName, badgeData.attachBreak);');
    expect(CONTENT).toContain('const snapshotPercentage = snapshotPolicy.snapshotPercentage;');
  });

  test('между цепочкой и percentage нет удержания — только присваивание измерения', () => {
    expect(BRANCH).not.toContain('lastPercentage');
    expect(BRANCH).not.toContain('strictHoldTokens');
    const iAssign = BRANCH.indexOf('maxTokenCount = tokenEstimate;');
    expect(iAssign).toBeGreaterThan(-1);
    expect(BRANCH.indexOf('lastBounded = false;', iAssign)).toBeGreaterThan(iAssign);
  });
});

// =====================================================================================
// v2.6 (R1) D5/D6: ЕДИНЫЙ снимок метрики. Живой дефект R1 — 81 токен между счётчиком
// панели файла и бейджем сразу после F5: панель считала Math.max(эвристика, максимум),
// а шапка файла читала maxTokenCount напрямую, при этом флаш истории шёл ДО ресинка метрик.
// Фикс: число считается в ОДНОЙ функции (aiCmTokenSnapshot), фиксируется в
// state.ts:lastTokensSnapshot в ОДНОЙ точке и оттуда читается панелью и шапкой файла.
// Пины ниже — расширение (D5: одна точка записи; D6: значение виджета до ветвления + wiring).
// =====================================================================================
describe('v2.6 (R1) D5/D6: снимок метрики фиксируется ОДИН раз и до ветвления', () => {
  const COMMIT = 'lastTokensSnapshot = aiCmCommitContextSnapshot(';

  test('D5: одна точка записи снимка — после percentage и без удержания', () => {
    // единственная запись во всём контент-скрипте: иначе панель и файл разойдутся с бейджем
    expect(CONTENT.split(COMMIT).length - 1).toBe(1);
    const draw = sliceFunction(CONTENT, 'aiCmProcessCommitAndPublish');
    const process = sliceFunction(CONTENT, 'processAndSend');
    const iCommit = draw.indexOf(COMMIT);
    expect(iCommit).toBeGreaterThan(-1);
    // maxTokenCount/percentage уже окончательны: сборка метрик идёт до коммита
    expect(process.indexOf('aiCmProcessCommitAndPublish('))
      .toBeGreaterThan(process.indexOf('aiCmProcessCollectMetrics('));
    expect(draw.slice(0, iCommit)).not.toContain('strictHoldTokens');
    // и до расчёта числа не пишется: запись ровно одна на проход
    expect(draw.split(COMMIT).length - 1).toBe(1);
  });

  test('D6: значение виджета пишется ДО ветвления — любая ветка видит посчитанное число', () => {
    const draw = sliceFunction(CONTENT, 'aiCmProcessCommitAndPublish');
    // 2.4 Stage 10: чтение снимка и ветки отрисовки живут в core/widget.ts;
    // порядок «lastWidgetData → вердикт супрессии» проверяем в самой функции.
    const stage = sliceFunction(CONTENT, 'aiCmDrawBadgeStage');
    const iWidget = stage.indexOf('lastWidgetData = badgeData;');
    const iCascade = stage.indexOf('var badgePendingDrawn');
    expect(iWidget).toBeGreaterThan(-1);
    expect(iCascade).toBeGreaterThan(iWidget);
    expect(draw).toContain('aiCmDrawBadgeStage(');
    // копий значения в ветках больше нет (прежние две записи удалены)
    expect(stage.split('lastWidgetData = badgeData;').length - 1).toBe(1);
    // все «держащие» ветки на месте: супрессия SPA, заморозка лоадера, щит O-1, BYOK
    ['[content-trace] badge-suppress', '[content-trace] badge-freeze', '[content-trace] byok-hold']
      .forEach(function (marker) { expect(stage).toContain(marker); });
    expect(stage).toContain("} else if (badgePolicy.reason === 'badge-hold') {");
    // и на разморозке лоадера слушатель пересчитывает по текущей базе, а не
    // рисует замороженный снимок (FLOAT-FIX e292: 38.8 → 37.9 → 38.8)
    expect(CONTENT).toContain('badge-unfreeze: recompute from settled base');
    expect(CONTENT).toContain('processAndSend();');
    expect(CONTENT).toContain('if (!recomputed) {');
    expect(CONTENT).not.toContain('if (!aiCmLoaderFreeze && unfreezeData) {');
    expect(CONTENT).toContain('updateWidget(d.percentage, d.tokenEstimate, d.effectiveLimit, d.contextLimit, d.displayLimit, d.modelName, d.attachBreak);');
  });

  test('D6/I6: state.ts объявляет снимок и зеркалит в UMD; reset гасит только чужой', () => {
    const state = fs.readFileSync(path.join(ROOT, 'core', 'state.ts'), 'utf8');
    expect(state).toContain('let lastTokensSnapshot: AiCmContextSnapshot | null = null;');
    expect(state).toContain("Object.defineProperty(Api, 'lastTokensSnapshot',");
    // widget-reset: снимок и процент гасятся ТОЛЬКО при чужом/пустом canonical convId
    const widget = readSource('core/widget.ts');
    expect(widget).toContain('var aiCmResetKeepSnap = !!(aiCmResetCid');
    expect(widget).toContain("if (!aiCmResetKeepSnap && typeof lastTokensSnapshot !== 'undefined') lastTokensSnapshot = null;");
    expect(widget).toContain("if (!aiCmResetKeepSnap) lastPercentage = -1;");
    // content.ts: условный сброс при смене convId + безусловные сбросы chatless-документа
    // и «нет тела» (это не сброс чата, а отсутствие снимка)
    expect(CONTENT).toContain('lastTokensSnapshot.convId !== aiCmSnapConvNow');
    // безусловный сброс остался только у chatless-документа (O-27c); «нет тела» гасит снимок
    // отдельным гейтом ctxSnapNoPayload
    expect(CONTENT.split("if (typeof lastTokensSnapshot !== 'undefined') lastTokensSnapshot = null;").length - 1).toBe(1);
    expect(CONTENT).toContain("if (ctxSnapNoPayload && typeof lastTokensSnapshot !== 'undefined') lastTokensSnapshot = null;");
  });

  test('D6: шапка файла экспорта берёт tokens/percent/limit из снимка, а не из maxTokenCount напрямую', () => {
    const mgr = readSource('core/export-manager.ts');
    const iAuto = mgr.indexOf('function aiCmWriteAutoExportFile(');
    const iNext = mgr.indexOf('\nfunction ', iAuto + 10);
    const body = mgr.slice(iAuto, iNext);
    expect(body).toContain("var snapR1Auto = (typeof lastTokensSnapshot !== 'undefined' && lastTokensSnapshot) ? lastTokensSnapshot : null;");
    expect(body).toContain("var snapTokens = (snapR1Auto && typeof snapR1Auto.tokens === 'number')");
    expect(body).toContain("var snapPercent = (snapR1Auto && typeof snapR1Auto.percent === 'number')");
    expect(body).toContain('tokens: snapTokens,');
    // история записи (aiCmWriteCurrentHistory) — тот же снимок
    const iHist = mgr.indexOf('function aiCmWriteCurrentHistory(');
    const histBody = mgr.slice(iHist, mgr.indexOf('\nfunction ', iHist + 10));
    expect(histBody).toContain("var histTokens = (snapR1Hist && typeof snapR1Hist.tokens === 'number') ? snapR1Hist.tokens : maxTokenCount;");
    expect(histBody).toContain('tokens: histTokens,');
    // и ни один путь не пишет в шапку сырой maxTokenCount, минуя снимок
    expect(body).not.toContain('var snapTokens = (typeof maxTokenCount === \'number\') ? maxTokenCount : 0;');
  });
});
