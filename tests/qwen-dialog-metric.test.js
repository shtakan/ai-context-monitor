/**
 * tests/qwen-dialog-metric.test.js — 2.4.1 (P2): метрика Qwen считает ОБЪЁМ ПЕРЕПИСКИ.
 *
 * Контракт (согласовано с владельцем):
 *   • основной бейдж = диалог + вложения, БЕЗ веб-панелей (web_search/web_extractor),
 *     bio и служебных ходов: перехватчик отдаёт clean-текст (detail.dialogText),
 *     собранный из detail.messages (assistant-текст уже без веб-панелей, BUG-27);
 *   • тултип показывает «в модель сейчас: N (по SSE)» из usage.input_tokens
 *     последнего запроса; число хранится per-conv (chrome.storage.local, TTL 24 ч);
 *   • риск сжатия: archiveTokens / providerInput > 3 → предупреждение.
 *
 * Стенд исполняет РЕАЛЬНЫЕ функции: core/content-metrics.ts:aiCmMetricTextForTokens,
 * core/widget.ts:aiCmQwenCompactionRatio и core/content-archive.ts (save/restore).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { loadAsClassic } = require('./helpers/load-esm.js');
const H = require('./helpers/content-source.js');
const { readCore } = require('./helpers/core-src.js');

const ROOT = path.join(__dirname, '..');
const CONTENT = H.contentSource;
const INTERCEPT_SRC = readCore('core/qwen/intercept.ts',
  fs.readFileSync(path.join(ROOT, 'core', 'qwen', 'intercept.ts'), 'utf8'));
const WIDGET_SRC = H.readSource('core/widget.ts');
const METRICS_SRC = H.readSource('core/content-metrics.ts');

const CHAT_ID = '56131c00-7acb-4314-9223-47ba1b9b4ed0';
const PROVIDER_INPUT = 24128;
const KEY = 'aiCmProviderUsage:qwen:' + CHAT_ID;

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

// =====================================================================================
// 1. Текст метрики: Qwen — диалоговый, прочие — прежний полный
// =====================================================================================
describe('P2: какой текст Qwen идёт в badge/pct', () => {
  const metricTextOf = (function () {
    const decl = fnDecl(METRICS_SRC, 'aiCmMetricTextForTokens');
    return new Function('return (function () { ' + decl + '\n return aiCmMetricTextForTokens; })();')();
  })();

  test('Qwen: при наличии dialogText метрика считает его, а не полный текст с веб-панелями', () => {
    const full = 'вопрос\nответ\n[WEB_SEARCH] 3 397 394 символа панелей';
    const dialog = 'вопрос\nответ';
    expect(metricTextOf('qwen', full, dialog)).toBe(dialog);
  });

  test('Qwen без dialogText (до первого снимка/старая сборка) → прежний fullText', () => {
    expect(metricTextOf('qwen', 'полный', '')).toBe('полный');
    expect(metricTextOf('qwen', 'полный', undefined)).toBe('полный');
  });

  test('прочие площадки не тронуты: dialogText игнорируется', () => {
    expect(metricTextOf('deepseek', 'полный', 'диалог')).toBe('полный');
    expect(metricTextOf('gemini', 'полный', 'диалог')).toBe('полный');
    expect(metricTextOf(null, 'полный', 'диалог')).toBe('полный');
  });

  test('content.ts зовёт хелпер и передаёт его результат в ЕДИНЫЙ aiCmTokenSnapshot', () => {
    expect(CONTENT).toContain('aiCmMetricTextForTokens(svc, fullText');
    expect(CONTENT).toContain('const tokenSnap = aiCmTokenSnapshot(metricTextForTokens, countForTokens, netAttachTokens, netAttachBreak, svc === \'qwen\');');
    // правило O-47 (серверный счётчик Qwen = 0) не переписано
    expect(fnDecl(CONTENT, 'aiCmMetricServerTokens')).toContain("if (svc === 'qwen') return 0;");
  });
});

// =====================================================================================
// 2. Перехватчик: dialogText строится из clean-сообщений снимка, providerInput — из usage
// =====================================================================================
describe('P2: перехватчик отдаёт dialogText и providerInput', () => {
  test('dialogText собирается из snap.messages (clean fileText), не из pieces', () => {
    const decl = fnDecl(INTERCEPT_SRC, 'emitSnapshot');
    expect(decl).toContain('var dialogPieces = [];');
    expect(decl).toContain('dialogPieces.push(String(messages[dpi] && messages[dpi].text != null ? messages[dpi].text : \'\'));');
    expect(decl).toContain('var dialogText = dialogPieces.join(\'\\n\');');
    expect(decl).toContain('dialogText: dialogText,');
    // full-text снимка не подменён: pieces по-прежнему уходят в text/messageTexts
    expect(decl).toContain('text: text,');
  });

  test('providerInput = usage.input и источник sse/history; SSE-путь помечает fromStream', () => {
    const decl = fnDecl(INTERCEPT_SRC, 'emitSnapshot');
    expect(decl).toContain('providerInput: (typeof usage.input === \'number\' && usage.input > 0) ? usage.input : 0,');
    expect(decl).toContain('providerInputSrc: (s.fromStream === true) ? \'sse\' : \'history\',');
    const end = fnDecl(INTERCEPT_SRC, 'endStream');
    expect(end).toContain('s.fromStream = true;');
    expect(end).toContain('emitSnapshot(s);');
  });

  test('content.ts принимает dialogText и сохраняет provider input per-conv только из SSE', () => {
    expect(CONTENT).toContain('aiCmQwenDialogText = (typeof detail.dialogText === \'string\') ? detail.dialogText : \'\';');
    expect(CONTENT).toContain("if (netProviderInputNow > 0 && detail.providerInputSrc === 'sse')");
    expect(CONTENT).toContain('netQwenProviderInput = netProviderInputNow;');
    expect(CONTENT).toContain('aiCmProviderUsageSave(detail.chatId || emitConvId');
    // вариант A: архив с веб-панелями считается ОТЛОЖЕННО (idle) и живёт отдельной строкой
    expect(CONTENT).toContain('function aiCmQwenArchiveSchedule(');
    expect(CONTENT).toContain('aiCmQwenArchiveSchedule(detail.text,');
    expect(CONTENT).toContain('requestIdleCallback(run, { timeout: 1500 })');
    expect(WIDGET_SRC).toContain('aiCmQwenArchiveTokens = 0;');
  });
});

// =====================================================================================
// 3. Риск сжатия: ratio архив/провайдер и порог 3
// =====================================================================================
describe('P2: индикатор сжатия контекста', () => {
  const ratioOf = (function () {
    const decl = fnDecl(WIDGET_SRC, 'aiCmQwenCompactionRatio');
    return new Function('return (function () { ' + decl + '\n return aiCmQwenCompactionRatio; })();')();
  })();
  test('ratio = archive/provider; нет числа — 0 (строка не показывается)', () => {
    expect(ratioOf(154000, PROVIDER_INPUT)).toBeCloseTo(6.38, 1);
    expect(ratioOf(154000, 0)).toBe(0);
    expect(ratioOf(0, PROVIDER_INPUT)).toBe(0);
    expect(ratioOf(154000, -1)).toBe(0);
  });

  test('порог показа строго > 3', () => {
    expect(ratioOf(3 * PROVIDER_INPUT, PROVIDER_INPUT)).toBe(3);
    expect(ratioOf(3 * PROVIDER_INPUT, PROVIDER_INPUT) > 3).toBe(false);
    expect(ratioOf(3 * PROVIDER_INPUT + 1, PROVIDER_INPUT) > 3).toBe(true);
  });

  test('widget: provider-строка вторая, предупреждение — первая secondary, разделитель по primaryLineCount', () => {
    expect(WIDGET_SRC).toContain('aiCmTtProvider > 0');
    expect(WIDGET_SRC).toContain('content_tooltip_provider_input');
    expect(WIDGET_SRC).toContain('if (aiCmTtRatio > 3');
    expect(WIDGET_SRC).toContain('content_tooltip_compaction');
    expect(WIDGET_SRC).toContain('content_tooltip_dialog');
    expect(WIDGET_SRC).toContain('content_tooltip_archive');
    expect(WIDGET_SRC).toContain('const primaryLineCount = (aiCmProviderInputShown > 0) ? 4 : 3;');
    expect(WIDGET_SRC).toContain('if (i === primaryLineCount) {');
    expect(WIDGET_SRC).toContain("(i < primaryLineCount) ? 'ai-widget-tt-primary' : 'ai-widget-tt-secondary'");
    // оранжевое кольцо при сжатии — переопределение ПОСЛЕ зонного цвета (пин зонного сохранён)
    expect(WIDGET_SRC).toContain('circle.style.stroke = zoneColor(percentage);');
    expect(WIDGET_SRC).toContain("if (aiCmTtRatio > 3) circle.style.stroke = '#f59e0b';");
  });

  test('локали: ключи есть в ru и en (паритет — общий сьют i18n)', () => {
    const ru = JSON.parse(fs.readFileSync(path.join(ROOT, '_locales', 'ru', 'messages.json'), 'utf8'));
    const en = JSON.parse(fs.readFileSync(path.join(ROOT, '_locales', 'en', 'messages.json'), 'utf8'));
    ['content_tooltip_dialog', 'content_tooltip_provider_input', 'content_tooltip_archive', 'content_tooltip_compaction'].forEach(function (k) {
      expect(typeof (ru[k] && ru[k].message)).toBe('string');
      expect(typeof (en[k] && en[k].message)).toBe('string');
      expect(en[k].message).not.toBe(ru[k].message);
    });
  });
});

// =====================================================================================
// 3b. Живая отрисовка тултипа: порядок строк, разделитель, предупреждение
// =====================================================================================
describe('P2: тултип updateWidget — provider второй строкой, предупреждение под разделителем', () => {
  function widgetSandbox() {
    const wrap = document.createElement('div');
    wrap.id = 'ai-context-widget';
    wrap.innerHTML = '<div class="ai-widget-circle"><svg viewBox="0 0 100 100">' +
      '<circle class="ai-widget-fill"></circle></svg><div class="ai-widget-text">-</div>' +
      '<div class="ai-widget-tooltip"></div></div>';
    document.body.appendChild(wrap);
    const ratioDecl = fnDecl(WIDGET_SRC, 'aiCmQwenCompactionRatio');
    const ratio = new Function('return (function () { ' + ratioDecl +
      '\n return aiCmQwenCompactionRatio; })();')();
    return {
      widgetElement: wrap,
      window: window,
      document: document,
      currentAdapter: { siteName: 'qwen' },
      debugLog: function () { },
      aiCmUpdateSourceIndicator: function () { },
      aiCmRefreshThemeIfNeeded: function () { },
      aiCmWidgetRedraw: function () { },
      zoneColor: function () { return '#22c55e'; },
      aiCmSetWidgetA11yLabel: function () { },
      aiCmDiagLine: function () { return false; },
      aiCmI18nMessage: function (key, fallback, subs) {
        return String(fallback).replace(/\$\d/g, function (m) {
          const idx = Number(m.slice(1)) - 1;
          return (subs && subs[idx] != null) ? String(subs[idx]) : m;
        });
      },
      aiCmActivePct: function () { return null; },
      aiCmSourceLabelNow: '',
      aiCmQwenCompactionRatio: ratio,
      AI_CM_QWEN_HISTORY_LOADING_MS: 20000,
      stale: false,
      baseSeen: true,
      baseComplete: true,
      baseCount: 1,
      aiCmQwenPartialSince: 0,
      lastBaseTexts: ['x'],
      adapterBaseSeen: true,
      lastWidgetData: null,
      lastTokensSnapshot: null,
      netQwenUsage: null,
      netQwenProviderInput: 0,
      aiCmQwenArchiveTokens: 1186431,
      attachBreak: null
    };
  }

  function draw(ctx, tokens) {
    const src = fnDecl(WIDGET_SRC, 'updateWidget');
    new Function('ctx', 'with (ctx) {\n' + src + '\nupdateWidget(15.4, ' + tokens +
      ', 1000000, 1000000, 1000000, \'Qwen3.7-Plus\', null);\n}')(ctx);
    const tooltip = ctx.widgetElement.querySelector('.ai-widget-tooltip');
    return Array.prototype.slice.call(tooltip.children).filter(function (el) {
      return el.tagName === 'SPAN';
    }).map(function (el) {
      return el.className === 'ai-widget-tt-sep' ? '<sep>' : normalizeSpace(el.textContent);
    });
  }
  function normalizeSpace(s) {
    // Локаль ICU различает разделители тысяч: Node 24/ru → «154 000» (NBSP),
    // Node 20/en (CI) → «154,000». Продукт печатает по локали пользователя,
    // поэтому тест сравнивает числа без разделителей тысяч.
    return String(s == null ? '' : s)
      .replace(/[\u00A0\u202F\u2009]/g, ' ')
      .replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1 ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  afterEach(function () {
    document.body.innerHTML = '';
  });

  test('без provider input: 3 primary, заглушка «—», архив под разделителем', () => {
    const ctx = widgetSandbox();
    const rows = draw(ctx, 154000);
    expect(rows[0]).toBe('Модель: Qwen3.7-Plus');
    expect(rows[1]).toBe('Переписка: 154 000 ток. (15.4 % окна)');
    expect(rows[2]).toBe('Предел: Авто = 1 000 000 ток');
    expect(rows[3]).toBe('<sep>');
    expect(rows[4]).toBe('В модель ушло: — (появится после ответа модели)');
    expect(rows[5]).toBe('Архив с веб-панелями: 1 186 431 (118.6 % окна)');
    expect(rows[6]).toBe('Окно модели: 1 000 000');
    expect(rows.some(function (r) { return r.indexOf('сжал переписку') !== -1; })).toBe(false);
    // риска сжатия нет — кольцо зонное (зелёное на 15.4 %)
    expect(ctx.widgetElement.querySelector('.ai-widget-fill').style.stroke).toBe('#22c55e');
  });

  test('с provider input: вторая строка «в модель ушло», сжатие и архив под разделителем, кольцо оранжевое', () => {
    const ctx = widgetSandbox();
    ctx.netQwenProviderInput = PROVIDER_INPUT;
    const rows = draw(ctx, 154000);
    expect(rows[0]).toBe('Модель: Qwen3.7-Plus');
    expect(rows[1]).toBe('Переписка: 154 000 ток. (15.4 % окна)');
    expect(rows[2]).toBe('В модель ушло: 24 128 (2.4 % окна, по SSE)');
    expect(rows[3]).toBe('Предел: Авто = 1 000 000 ток');
    expect(rows[4]).toBe('<sep>');
    // 154000 / 24128 = 6.38 → «в 6.4 раз», модель получила 16 % объёма
    expect(rows[5]).toBe('Qwen сжал переписку в 6.4 раз: модель получила 16 % объёма');
    expect(rows[6]).toBe('Архив с веб-панелями: 1 186 431 (118.6 % окна)');
    expect(rows[7]).toBe('Окно модели: 1 000 000');
    expect(ctx.widgetElement.querySelector('.ai-widget-fill').style.stroke).toBe('#f59e0b');
  });

  test('ratio ≤ 3: строка «в модель ушло» есть, предупреждения нет, кольцо зонное', () => {
    const ctx = widgetSandbox();
    ctx.netQwenProviderInput = 60000; // 154000 / 60000 = 2.57
    const rows = draw(ctx, 154000);
    expect(rows[2]).toBe('В модель ушло: 60 000 (6.0 % окна, по SSE)');
    expect(rows.some(function (r) { return r.indexOf('сжал переписку') !== -1; })).toBe(false);
    expect(ctx.widgetElement.querySelector('.ai-widget-fill').style.stroke).toBe('#22c55e');
  });

  test('не-Qwen площадка: прежние «Токены», без provider/архива/сжатия', () => {
    const ctx = widgetSandbox();
    ctx.currentAdapter = { siteName: 'gemini' };
    ctx.netQwenProviderInput = PROVIDER_INPUT;
    const rows = draw(ctx, 154000);
    expect(rows[1]).toBe('Токены: 154 000');
    expect(rows.some(function (r) { return r.indexOf('Переписка') !== -1; })).toBe(false);
    expect(rows.some(function (r) { return r.indexOf('В модель ушло') !== -1; })).toBe(false);
    expect(rows.some(function (r) { return r.indexOf('Архив с веб-панелями') !== -1; })).toBe(false);
  });

  test('загрузка полной истории: бейдж «…», тултип «Загрузка полной истории…» + счётчик', () => {
    const ctx = widgetSandbox();
    ctx.baseComplete = false;
    ctx.baseCount = 21;
    ctx.aiCmQwenPartialSince = Date.now();
    ctx.aiCmQwenArchiveTokens = 0;
    draw(ctx, 3224);
    const badge = ctx.widgetElement.querySelector('.ai-widget-text').textContent;
    expect(badge).toBe('…');
    const tooltip = ctx.widgetElement.querySelector('.ai-widget-tooltip');
    const rows = Array.prototype.slice.call(tooltip.children).filter(function (el) {
      return el.tagName === 'SPAN';
    }).map(function (el) { return el.className === 'ai-widget-tt-sep' ? '<sep>' : normalizeSpace(el.textContent); });
    expect(rows).toEqual([
      'Модель: Qwen3.7-Plus',
      '<sep>',
      'Загрузка полной истории…',
      'Получено сообщений: 21'
    ]);
    // кольцо пустое
    const fill = ctx.widgetElement.querySelector('.ai-widget-fill');
    expect(fill.style.strokeDashoffset).toBe(fill.style.strokeDasharray);
  });

  test('таймаут ожидания: частичное число с «~» и строка «история ещё загружается»', () => {
    const ctx = widgetSandbox();
    ctx.baseComplete = false;
    ctx.baseCount = 21;
    ctx.aiCmQwenPartialSince = Date.now() - 25000; // окно 20 с истекло
    ctx.aiCmQwenArchiveTokens = 0;
    draw(ctx, 3224);
    const badge = ctx.widgetElement.querySelector('.ai-widget-text').textContent;
    expect(badge.indexOf('~')).toBe(0);
    const tooltip = ctx.widgetElement.querySelector('.ai-widget-tooltip');
    const rows = Array.prototype.slice.call(tooltip.children).filter(function (el) {
      return el.tagName === 'SPAN';
    }).map(function (el) { return el.className === 'ai-widget-tt-sep' ? '<sep>' : normalizeSpace(el.textContent); });
    expect(rows[3]).toBe('<sep>');
    expect(rows[4]).toBe('История ещё загружается: частичная оценка (21 сообщений)');
    expect(rows.some(function (r) { return r.indexOf('В модель ушло: —') !== -1; })).toBe(false);
  });
});

// =====================================================================================
// 4. Хранение provider input per-conv (chrome.storage.local, TTL 24 ч)
// =====================================================================================
describe('P2: журнал provider input Qwen', () => {
  let store;
  let events;
  let api;

  beforeAll(function () {
    store = {};
    events = [];
    const fakeChrome = {
      storage: {
        local: {
          set: function (obj, cb) { Object.assign(store, obj); if (cb) cb(); },
          get: function (keys, cb) {
            const out = {};
            const list = Array.isArray(keys) ? keys : (keys === null ? Object.keys(store) : [keys]);
            for (const k of list) if (Object.prototype.hasOwnProperty.call(store, k)) out[k] = store[k];
            cb(out);
          },
          remove: function (key, cb) {
            const list = Array.isArray(key) ? key : [key];
            for (const k of list) delete store[k];
            if (cb) cb();
          }
        },
        onChanged: { addListener: function () { } }
      },
      runtime: { lastError: null }
    };
    const src = loadAsClassic('core/content-archive.ts') +
      '\nreturn { save: aiCmProviderUsageSave, restore: aiCmProviderUsageRestore };';
    api = new Function(
      'window', 'chrome', 'currentAdapter', 'getCurrentConvId',
      'debugLog', 'swallowSoft', 'setTimeout', 'aiCmStorageSet',
      src
    )(
      window, fakeChrome, { siteName: 'qwen' }, function () { return CHAT_ID; },
      function () { }, function () { }, setTimeout,
      function (obj, cb) { Object.assign(store, obj); if (cb) cb(null); }
    );
    window.addEventListener('ai-cm-qwen-provider-usage', function (ev) {
      events.push(JSON.parse(String(ev.detail)));
    });
  });

  beforeEach(function () {
    for (const k of Object.keys(store)) delete store[k];
    events.length = 0;
  });

  test('save: только число, ключ на разговор, без URL/токенов/текста', () => {
    api.save(CHAT_ID, PROVIDER_INPUT);
    const rec = store[KEY];
    expect(rec).toBeTruthy();
    expect(rec.inputTokens).toBe(PROVIDER_INPUT);
    expect(rec.site).toBe('qwen');
    expect(rec.chatId).toBe(CHAT_ID);
    expect(Object.keys(rec).sort()).toEqual(['chatId', 'inputTokens', 'site', 'ts', 'v']);
  });

  test('save: мусор/ноль/чужой сервис игнорируются', () => {
    api.save(CHAT_ID, 0);
    api.save(CHAT_ID, -5);
    api.save(CHAT_ID, NaN);
    expect(store[KEY]).toBeUndefined();
  });

  test('restore: свежая запись отдаётся событием с числом и источником cache', () => {
    api.save(CHAT_ID, PROVIDER_INPUT);
    api.restore();
    expect(events.length).toBe(1);
    expect(events[0].chatId).toBe(CHAT_ID);
    expect(events[0].inputTokens).toBe(PROVIDER_INPUT);
    expect(events[0].src).toBe('cache');
  });

  test('TTL 24 ч: старая запись не отдаётся и удаляется', () => {
    api.save(CHAT_ID, PROVIDER_INPUT);
    store[KEY].ts = Date.now() - (24 * 60 * 60 * 1000) - 1000;
    api.restore();
    expect(events).toEqual([]);
    expect(store[KEY]).toBeUndefined();
  });

  test('запись другого чата не отдаётся', () => {
    api.save(CHAT_ID, PROVIDER_INPUT);
    store[KEY].chatId = 'other-chat';
    api.restore();
    expect(events).toEqual([]);
  });
});
