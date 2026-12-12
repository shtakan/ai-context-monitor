/**
 * H26 (аудит 2026-12-12, §6.4 Lifecycle): themeObserver H22 и matchMedia change-слушатель
 * создавались в createWidget() без ссылок и teardown. Повторное создание виджета
 * (showWidget=false → true, content.js:2434-2440 удаляет узел и зовёт createWidget)
 * оставляло старый MutationObserver на detached-контейнере и старый mql-слушатель.
 *
 * Фикс: ссылки aiCmThemeObserver / aiCmThemeMql / aiCmThemeMqlHandler, единый
 * aiCmWidgetTeardown() (disconnect + removeEventListener + остановка H25-poll и
 * safe-bottom сторожа), вызов teardown перед новым созданием и самогашение ресурсов,
 * если контейнер уже отвязан от DOM.
 *
 * Тела функций берутся из РЕАЛЬНОГО core/widget.ts и исполняются в песочнице
 * (конвенция H11/H22/H24/H25). MutationObserver и matchMedia — фейковые, поэтому
 * disconnect/removeEventListener наблюдаются напрямую.
 */
const WIDGET_SRC = require('./helpers/content-source.js').moduleSource('core/widget.ts');

// ---------- извлечение РЕАЛЬНЫХ тел функций из исходника ----------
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

function makeFakeMutationObserver() {
  const instances = [];
  function FakeMutationObserver(callback) {
    this.callback = callback;
    this.observed = [];
    this.disconnectCalls = 0;
    this.active = true;
    instances.push(this);
  }
  FakeMutationObserver.prototype.observe = function (target, options) {
    this.observed.push({ target: target, options: options });
  };
  FakeMutationObserver.prototype.disconnect = function () {
    this.disconnectCalls++;
    this.active = false;
  };
  FakeMutationObserver.prototype.trigger = function () {
    if (this.active) this.callback([], this);
  };
  return { instances: instances, ctor: FakeMutationObserver };
}

function makeFakeMql(matches) {
  return {
    matches: !!matches,
    listeners: [],
    addEventListener: function (type, fn) {
      if (type === 'change') this.listeners.push(fn);
    },
    removeEventListener: function (type, fn) {
      if (type !== 'change') return;
      const i = this.listeners.indexOf(fn);
      if (i !== -1) this.listeners.splice(i, 1);
    },
    dispatch: function (nextMatches) {
      this.matches = !!nextMatches;
      this.listeners.slice().forEach((fn) => fn({ matches: this.matches }));
    }
  };
}

// ---------- песочница createWidget + aiCmWidgetTeardown ----------
function widgetLifecycleSandbox() {
  const observers = makeFakeMutationObserver();
  const mql = makeFakeMql(false);
  const ctx = {
    document: document,
    window: {
      matchMedia: function () { return mql; }
    },
    MutationObserver: observers.ctor,
    swallowSoft: jest.fn(),
    applyNativeStyles: jest.fn(),
    updatePanel: jest.fn(),
    processAndSend: jest.fn(),
    snapCurrentPct: jest.fn(),
    resetSafePct: jest.fn(),
    setSafePctFromInput: jest.fn(),
    stepSafePct: jest.fn(),
    aiCmBadgeHoldActive: function () { return false; },
    aiCmUpdateWidgetSafeBottom: jest.fn(),
    aiCmStartWidgetSafeBottomWatch: jest.fn(),
    aiCmStopWidgetSafeBottomWatch: jest.fn(),
    aiCmBindWidgetA11y: jest.fn(),
    aiCmLoadRingThresholds: jest.fn(),
    aiCmStartThemePoll: jest.fn(),
    aiCmStopThemePoll: jest.fn(),
    __api: null
  };
  const src = [
    'let widgetElement = null;',
    'let aiCmThemeObserver = null;',
    'let aiCmThemeMql = null;',
    'let aiCmThemeMqlHandler = null;',
    extractFn(WIDGET_SRC, 'aiCmWidgetTeardown'),
    extractFn(WIDGET_SRC, 'createWidget'),
    'ctx.__api = { create: createWidget, teardown: aiCmWidgetTeardown,' +
    ' widget: function () { return widgetElement; },' +
    ' observer: function () { return aiCmThemeObserver; },' +
    ' mql: function () { return aiCmThemeMql; },' +
    ' handler: function () { return aiCmThemeMqlHandler; } };'
  ].join('\n');
  new Function('ctx', 'with (ctx) {\n' + src + '\n}')(ctx);
  return { ctx: ctx, api: ctx.__api, observers: observers, mql: mql };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('H26: teardown themeObserver/matchMedia при пересоздании и удалении виджета', () => {
  test('повторный createWidget: старый observer disconnect, старый mql-listener снят, новый активен', () => {
    const s = widgetLifecycleSandbox();

    s.api.create();
    const firstWidget = document.getElementById('ai-context-widget');
    expect(firstWidget).not.toBeNull();
    expect(s.observers.instances).toHaveLength(1);
    const firstObserver = s.observers.instances[0];
    expect(firstObserver.observed.length).toBeGreaterThanOrEqual(2); // html + body
    expect(s.mql.listeners).toHaveLength(1);
    const firstHandler = s.mql.listeners[0];

    // content.js: showWidget=false удаляет узел; showWidget=true снова зовёт createWidget.
    firstWidget.remove();
    s.api.create();

    expect(s.observers.instances).toHaveLength(2);
    expect(firstObserver.disconnectCalls).toBe(1);
    expect(firstObserver.active).toBe(false);
    expect(s.mql.listeners).toHaveLength(1);
    expect(s.mql.listeners[0]).not.toBe(firstHandler);

    const secondObserver = s.observers.instances[1];
    expect(secondObserver).not.toBe(firstObserver);
    expect(secondObserver.disconnectCalls).toBe(0);
    expect(secondObserver.observed.length).toBeGreaterThanOrEqual(2);
    expect(s.api.observer()).toBe(secondObserver);
    expect(s.api.handler()).toBe(s.mql.listeners[0]);

    // Новый слушатель живой: смена темы ОС перекрашивает ИМЕННО текущий контейнер.
    const secondWidget = document.getElementById('ai-context-widget');
    s.ctx.applyNativeStyles.mockClear();
    s.mql.dispatch(true);
    expect(s.ctx.applyNativeStyles).toHaveBeenCalledTimes(1);
    expect(s.ctx.applyNativeStyles).toHaveBeenCalledWith(secondWidget);

    // И новый observer тоже живой.
    s.ctx.applyNativeStyles.mockClear();
    secondObserver.trigger();
    expect(s.ctx.applyNativeStyles).toHaveBeenCalledTimes(1);
    expect(s.ctx.applyNativeStyles).toHaveBeenCalledWith(secondWidget);
  });

  test('виджет удалён: следующий theme-сигнал сам гасит observer и mql-listener (destroy path)', () => {
    const s = widgetLifecycleSandbox();
    s.api.create();
    const observer = s.observers.instances[0];
    expect(s.mql.listeners).toHaveLength(1);

    document.getElementById('ai-context-widget').remove();
    s.mql.dispatch(true); // смена темы ОС после удаления виджета

    expect(s.mql.listeners).toHaveLength(0);
    expect(observer.disconnectCalls).toBe(1);
    expect(s.api.observer()).toBeNull();
    expect(s.api.mql()).toBeNull();
    expect(s.api.handler()).toBeNull();

    // observer после teardown больше не стреляет
    s.ctx.applyNativeStyles.mockClear();
    observer.trigger();
    expect(s.ctx.applyNativeStyles).not.toHaveBeenCalled();
  });

  test('aiCmWidgetTeardown идемпотентен и гасит H25-poll/safe-bottom сторож', () => {
    const s = widgetLifecycleSandbox();
    s.api.create();
    const observer = s.observers.instances[0];

    s.api.teardown();
    expect(observer.disconnectCalls).toBe(1);
    expect(s.mql.listeners).toHaveLength(0);
    expect(s.api.observer()).toBeNull();
    expect(s.api.mql()).toBeNull();
    expect(s.api.handler()).toBeNull();
    expect(s.ctx.aiCmStopThemePoll).toHaveBeenCalled();
    expect(s.ctx.aiCmStopWidgetSafeBottomWatch).toHaveBeenCalled();

    expect(() => s.api.teardown()).not.toThrow(); // повторный teardown — no-op
    expect(observer.disconnectCalls).toBe(1);
  });
});

describe('H26: структурные пины lifecycle в core/widget.ts', () => {
  test('ссылки на observer/mql/handler объявлены рядом с темой', () => {
    expect(WIDGET_SRC).toContain('let aiCmThemeObserver = null;');
    expect(WIDGET_SRC).toContain('let aiCmThemeMql = null;');
    expect(WIDGET_SRC).toContain('let aiCmThemeMqlHandler = null;');
  });

  test('createWidget снимает прошлые ресурсы ДО создания нового observer', () => {
    const createSrc = extractFn(WIDGET_SRC, 'createWidget');
    const teardownCall = createSrc.indexOf('aiCmWidgetTeardown()');
    const observerCreate = createSrc.indexOf('new MutationObserver(');
    expect(teardownCall).toBeGreaterThan(-1);
    expect(observerCreate).toBeGreaterThan(-1);
    expect(teardownCall).toBeLessThan(observerCreate);
  });

  test('teardown отключает observer и снимает ИМЕННО сохранённый mql-обработчик', () => {
    const createSrc = extractFn(WIDGET_SRC, 'createWidget');
    const teardownSrc = extractFn(WIDGET_SRC, 'aiCmWidgetTeardown');
    expect(teardownSrc).toContain('aiCmThemeObserver.disconnect();');
    expect(teardownSrc).toContain("aiCmThemeMql.removeEventListener('change', aiCmThemeMqlHandler)");
    expect(teardownSrc).toContain('aiCmStopWidgetSafeBottomWatch()');
    expect(WIDGET_SRC).toContain('aiCmThemeObserver = themeObserver;');
    expect(WIDGET_SRC).toContain("mqlTheme.addEventListener('change', mqlHandler);");
    // HTML-шаблон виджета не тронут: на месте прежняя разметка и прежняя точка сборки.
    expect(createSrc).toContain('container.replaceChildren(');
    expect(createSrc).toContain('<style> #ai-context-widget { position: fixed;');
  });
});
