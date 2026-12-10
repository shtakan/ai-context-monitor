/**
 * adapters/qwen-adapter.js — DOM-адаптер chat.qwen.ai (O-35, вариант A + C-lite).
 *
 * РОЛЬ: ФОЛБЭК. Основной источник — live-SSE из core/qwen/intercept.js (точные токены и
 * тексты). Адаптер включается, когда сетевого снимка нет: clone() не удался, стрим оборвался,
 * либо страница отрисовала историю без нового запроса (открытие готового чата). Даёт базу
 * текстов/ходов, чтобы бейдж и экспорт не пустели (в content.js база ставится только при
 * непустом detail.text — см. гард `if (!detail || !detail.text) return;`).
 *
 * СЕЛЕКТОРЫ — ЖИВОЙ DOM (снимок chat.qwen.ai 2026-09-26, артефакт
 * tools/qwen-dom-snapshot-26.09.26.json; сниффер 2026-09-18 работал только по сети):
 *   - опорный признак ввода — textarea[placeholder*="Qwen"] («Спросить Qwen») и адрес /c/<id>;
 *   - реальные реплики — ТОЧНЫЕ классы `.qwen-chat-message.qwen-chat-message-user` и
 *     `.qwen-chat-message.qwen-chat-message-assistant` (по 47 узлов на снимке): они и есть
 *     первый непустой набор, поэтому широкие кандидаты (data-атрибуты → aria → *-message)
 *     остаются только наследием старых сборок и выигрывают ЛИШЬ при пустом точном наборе;
 *   - узлы-ОБЁРТКИ turn-selection (`.qwen-chat-message-select-turn`,
 *     `.qwen-chat-message-select-turn-message` — 47 + 94 узла на снимке) исключены ЯВНО
 *     (`:not()` в широком кандидате + фильтр `_dropTurnOnlyNodes`), иначе один ход давал бы
 *     до трёх «сообщений» с одним и тем же текстом;
 *   - роль реплики — ТОЛЬКО класс-токен (`qwen-chat-message-user` / `…-assistant`);
 *     data-* маркеров роли в живом DOM нет (0 совпадений в снимке), position-догадки нет;
 *   - блок размышлений («Завершено размышление» / thinking) лежит ВНУТРИ узла реплики
 *     (thinkingInsideOnlyFindable=true) и распознаётся по маркеру в НАЧАЛЕ текста (как
 *     _stripReasoningHeader у DeepSeek) → hiddenReasoning, а не content. Карточки
 *     инструментов (`qwen-chat-thinking-tool-status-card-wraper`, до 6 на реплику) — ШУМ:
 *     они несут подстроку «thinking» в классе, но размышлением не являются — исключены
 *     явно (`:not([class*="tool-status-card"])` + `_isToolStatusCard`), и их текст вырезан
 *     из реплики вместе со служебной обвязкой (`_noiseSelectors`). Селектор
 *     `[class*="reason"]` для панели не берётся: он матчит `…-card-wraper` (wraper ⊃ raper).
 *
 * Наследник BaseAdapter: isOnDialogPage / extractMessages / getFullDialogText обязательны
 * (базовый getFullDialogText склеивает content через '\n' — здесь явное переопределение).
 *
 * ДЕФЕКТ ТЕКСТА (ФИКС, снимок 2026-09-26): textContent реплики схлопнут (1-3 строки против
 * 7-85 у innerText) — многострочные ответы и код-блоки склеивались в одну строку. Текст
 * снимается `_readableText`: в браузере — живой `innerText`, в jsdom/срезе — тот же
 * алгоритм структурно (перевод строки после блочных элементов), затем нормализация
 * (пробелы перед '\n' убираются, серии '\n' схлопываются) — переводы строк СОХРАНЯЮТСЯ.
 *
 * O-36.2 (ФИКС): узлы-КОНТЕЙНЕРЫ всего чата снимаются ВНУТРИ extractMessages тем же
 * правилом, что уже экспортировано сборщиками (utils/export-text-builders.js:
 * aiCmDropContainerMessages/aiCmContainerRules) — ни логика, ни её пороги здесь не
 * дублируются. Вторая ступень (та же чистка на выходе экспорта) остаётся и идемпотентна.
 */

/** Блочные теги: на их границах структурный фолбэк innerText ставит перевод строки. */
const QWEN_BLOCK_TAGS = {
  ADDRESS: true, ARTICLE: true, ASIDE: true, BLOCKQUOTE: true, DD: true, DETAILS: true,
  DIALOG: true, DIV: true, DL: true, DT: true, FIELDSET: true, FIGCAPTION: true,
  FIGURE: true, FOOTER: true, FORM: true, H1: true, H2: true, H3: true, H4: true,
  H5: true, H6: true, HEADER: true, HR: true, LI: true, MAIN: true, NAV: true,
  OL: true, P: true, PRE: true, SECTION: true, TABLE: true, TD: true, TH: true,
  TR: true, UL: true
};

/** Маркер-комментарий на месте снятого служебного узла (граница текста не теряется). */
const QWEN_CUT_MARKER = 'ai-cm-qwen-cut';

/**
 * Запись журнала временного снятия узла с живого DOM: чем сняли и куда вернуть.
 * Живой узел снимается на время одного замера текста и возвращается в `finally`.
 */
type QwenDetached = { node: Element; parent: Node; marker: Comment; next: Node|null };

/*
 * Типизация (шаг 4 Фазы 1): формы — из types/adapter.d.ts. Литеральный `import type`
 * невозможен: файл — классический скрипт контента (manifest.json) плюс склейка исходника
 * в new Function()/eval песочницами тестов, а `import type` там — SyntaxError.
 * Поэтому типы подключены JSDoc-ссылкой import() (одна истина — types/adapter.d.ts).
 *
 * Имя с префиксом — по необходимости: файлы адаптеров не являются модулями, поэтому при
 * allowJs все typedef-имена попадают в одну общую область (одноимённые → TS2300).
 */

/**
 * Функция отбрасывания узлов-контейнеров из utils/export-text-builders.ts
 * (aiCmDropContainerMessages). Резолвится лениво, пороги живут в aiCmContainerRules.
 */
type QwenContainerDrop<T> = (messages: T[]) => T[];

class QwenAdapter extends BaseAdapter {
  /** Селекторы узлов сообщений: первый непустой набор выигрывает. */
  _messageSelectors: string[];
  /** Блок размышлений (панель thinking внутри узла реплики). */
  _reasoningSelectors: string;
  /** Служебные узлы интерфейса, чей текст сообщением не является. */
  _noiseSelectors: string;
  /**
   * Панели MCP-инструментов Qwen: результаты tool-call'ов (например, `read_text_file`).
   * Это РЕАЛЬНЫЙ расход контекста модели, хотя панель по умолчанию скрыта (`display:none`),
   * поэтому её текст снимается отдельно — см. `_textWithoutReasoning`.
   */
  _mcpPanelSelectors: string;

  constructor() {
    super();
    this.siteName = 'qwen';
    this.dialogContainerSelector = '#chat-container, [class*="chat-container"], main';

    // Фолбэк-маркеры роли (наследие старых сборок): используются только как признак
    // assistant-контейнера в _detectRole, когда класс-токена живой разметки нет.
    this.userMessageSelector = [
      '[data-message-role="user"]',
      '[data-role="user"]',
      '[class*="user-message"]',
      '[class*="message-user"]'
    ].join(', ');
    this.modelMessageSelector = [
      '[data-message-role="assistant"]',
      '[data-role="assistant"]',
      '[class*="assistant-message"]',
      '[class*="message-assistant"]'
    ].join(', ');

    // Узлы сообщений: список кандидатов, первый непустой набор выигрывает.
    // ПЕРВЫЙ (подтверждён снимком 2026-09-26) — ТОЧНЫЕ классы реплик; широкий
    // `[class*="chat-message"]` оставлен ПОСЛЕДНИМ и с явным исключением обёрток
    // turn-selection (`:not(.qwen-chat-message-select-turn)`): без исключения широкий
    // кандидат перекрывает живые контейнеры `chat-messages-container`/`chat-messages`
    // (O-39 16:53) и отдаёт по 3 узла на один ход с одинаковым текстом.
    this._messageSelectors = [
      '.qwen-chat-message.qwen-chat-message-user, .qwen-chat-message.qwen-chat-message-assistant',
      '[data-message-id]',
      '[data-message-role]',
      '[data-role][data-message-index]',
      '[class*="message-row"]',
      '[class*="message-item"]',
      '[class*="message-bubble"]',
      '[class*="chat-message"]:not(.qwen-chat-message-select-turn)'
    ];

    // Блок размышлений (панель «thinking» лежит ВНУТРИ узла реплики — снимок 2026-09-26).
    // Guard на карточки инструментов (`qwen-chat-thinking-tool-status-card-wraper`, до 6 на
    // реплику): их класс содержит подстроку «thinking», но размышлением они НЕ являются —
    // исключены ЯВНО (`:not()`), поэтому текст карточки не уезжает в hiddenReasoning.
    // Селектор `[class*="reason"]` НЕ берётся: он матчит `…-card-WRAPER` (wraper ⊃ raper),
    // то есть ту же карточку другим путём — панель размышления ищется по `thinking`/`thought`.
    this._reasoningSelectors = [
      '[class*="thinking"]:not([class*="tool-status-card"])',
      '[class*="thought"]:not([class*="tool-status-card"])',
      '[data-testid*="think"]:not([class*="tool-status-card"])'
    ].join(', ');

    // Служебные узлы интерфейса, чей текст сообщением не является. Карточки инструментов
    // Qwen сюда же: это UI-обвязка вызова инструмента, а не текст реплики.
    this._noiseSelectors = 'button, svg, textarea, [class*="toolbar"], [class*="action"],' +
      ' [class*="footer"], [class*="input"], [class*="avatar"], [class*="icon"], [class*="copy"],' +
      ' [class*="tool-status-card"]';

    // MCP-панели: класс подтверждён живой разметкой (`.qwen-mcp-tool-call-panel`); широкий
    // фолбэк — страховка на смену префикса. Пустой набор недопустим: панель MCP — это
    // единственный DOM-источник tool-results, которые сеть отдаёт в `extras`.
    this._mcpPanelSelectors = '.qwen-mcp-tool-call-panel, [class*="mcp-tool-call-panel"]';
  }

  /**
   * Блочные теги для структурного фолбэка innerText (перевод строки после элемента).
   */
  static get _BLOCK_TAGS(): Record<string, boolean> {
    return QWEN_BLOCK_TAGS;
  }

  /**
   * Живой признак ввода Qwen (подтверждён сниффером: textarea «Спросить Qwen»).
   */
  _hasComposer(): boolean {
    try {
      return !!document.querySelector('textarea[placeholder*="Qwen"], textarea[placeholder*="qwen"]') ||
        !!document.querySelector('textarea[placeholder*="Спросить"], textarea[placeholder*="Ask"]');
    } catch (e) { return false; }
  }

  /**
   * Находимся ли мы на странице чата Qwen: хост qwen.ai И (поле ввода ИЛИ узлы реплик
   * ИЛИ адрес вида /c/<id>). Иначе адаптер не считается активным.
   */
  isOnDialogPage(): boolean {
    try {
      if (!/chat\.qwen\.ai$/i.test(String(location.hostname || '')) &&
        String(location.hostname || '').indexOf('qwen.ai') === -1) return false;
      return this._hasComposer() || this._messageNodes().length > 0 || /\/c\//.test(location.pathname);
    } catch (e) { return false; }
  }

  /**
   * Узлы сообщений: первый непустой набор кандидатов (точные классы — первым, см. шапку),
   * с отсевом обёрток turn-selection. Пусто, если не отрисовано ни одной реплики.
   */
  _messageNodes(): Element[] {
    for (let i = 0; i < this._messageSelectors.length; i++) {
      const nodes = this._safeQuerySelectorAll(this._messageSelectors[i]);
      if (nodes && nodes.length > 0) {
        return this._visibleMessageNodes(this._dropTurnOnlyNodes(Array.prototype.slice.call(nodes)));
      }
    }
    return [];
  }

  /**
   * BUG-28 (Firefox): после нескольких SPA-переходов Qwen может держать в DOM
   * СКРЫТЫЙ контейнер покинутого чата. `_messageNodes` находил его первым и отдавал
   * старые 20 сообщений — сторож BUG-26 уходил в вечный hold, бейдж «—».
   * В живом браузере оставляем только узлы с ненулевым layout; в jsdom/срезах
   * (body 0x0) фильтр выключен — тесты и песочницы видят прежнее поведение.
   */
  _visibleMessageNodes(nodes: Element[]): Element[] {
    try {
      if (typeof document === 'undefined' || !document.body ||
          typeof document.body.getBoundingClientRect !== 'function') return nodes;
      const bodyRect = document.body.getBoundingClientRect();
      if (!bodyRect || (!bodyRect.width && !bodyRect.height)) return nodes;
      const out: Element[] = [];
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        let rect = null;
        try { rect = (typeof el.getBoundingClientRect === 'function') ? el.getBoundingClientRect() : null; } catch (eRect) { rect = null; }
        const visible = !!(rect && (rect.width > 0 || rect.height > 0)) ||
          !!(el as Element & {offsetParent?: Element | null}).offsetParent;
        if (visible) out.push(el);
      }
      return out.length ? out : nodes;
    } catch (eVis) { return nodes; }
  }

  /**
   * Обёртки turn-selection сообщениями НЕ являются (снимок 2026-09-26: 47 узлов
   * `.qwen-chat-message-select-turn` + 94 `.qwen-chat-message-select-turn-message` вокруг 94
   * реальных реплик). Широкий кандидат исключает их через `:not()`; здесь — второй,
   * класс-независимый барьер (страховка на случай смены класса обёртки): узлом-обёрткой
   * считается ТОЛЬКО тот, чей класс содержит `select-turn`, — реальные реплики
   * (`.qwen-chat-message.qwen-chat-message-user/assistant`) не содержат его никогда.
   */
  _dropTurnOnlyNodes(nodes: Element[]): Element[] {
    return nodes.filter(function (el) {
      const cls = String((el && el.className) || '').toLowerCase();
      return cls.indexOf('select-turn') === -1;
    });
  }

  /**
   * Читаемый текст узла (текст УЖЕ БЕЗ служебных элементов и без блока размышлений).
   * Живой браузер: `innerText` — 1:1 с тем, что видит пользователь (многострочность).
   * jsdom/срез: `innerText` не реализован → структурный фолбэк (тот же принцип: перевод
   * строки после блочного элемента), затем ОДНА нормализация для обоих путей.
   */
  _readableText(element: Element & {innerText?: string}): string {
    try {
      if (!element) return '';
      let raw = '';
      // В живом браузере innerText есть и многострочен; в jsdom/срезе его нет (или он ''),
      // тогда срабатывает проверка typeof ниже и текст идёт через структурный фолбэк.
      try { raw = element.innerText ?? ''; } catch (eInner) { raw = ''; }
      if (typeof raw !== 'string' || raw.length === 0) raw = this._innerTextFallback(element);
      return this._normalizeLines(raw);
    } catch (e) { return ''; }
  }

  /**
   * Структурный фолбэк innerText (jsdom/срез, где innerText не реализован): обход дерева,
   * перевод строки вокруг блочных элементов и на маркере среза; <br> — перевод строки.
   */
  _innerTextFallback(root: Element): string {
    try {
      let out = '';
      const block: Record<string, boolean> = QWEN_BLOCK_TAGS;
      const walk = function (node: Node) {
        const type = node.nodeType;
        if (type === 3) { out += node.nodeValue || ''; return; }
        if (type === 8) {                       // маркер снятого служебного узла → разделитель
          if (String(node.nodeValue || '') === QWEN_CUT_MARKER) out += '\n';
          return;
        }
        if (type !== 1) return;
        // nodeType === 1 — элемент, у него есть tagName (у Node в общем случае нет).
        const tag = String(((node as unknown) as Element).tagName || '').toUpperCase();
        if (tag === 'BR') { out += '\n'; return; }
        // Блок начинается с новой строки (если текст уже есть) и ею же заканчивается — так
        // разделяются соседние <p>/<div> и не склеиваются текст-узел и следующий блок.
        if (block[tag] === true && out.length > 0 && out.charAt(out.length - 1) !== '\n') out += '\n';
        const kids = node.childNodes || [];
        for (let i = 0; i < kids.length; i++) walk(kids[i]);
        if (block[tag] === true && out.length > 0 && out.charAt(out.length - 1) !== '\n') out += '\n';
      };
      walk(root);
      return out;
    } catch (e) { return ''; }
  }

  /**
   * Нормализация: пробелы перед переводом строки убираются, серии '\n' схлопываются в один.
   * Схлопывание — осознанный компромисс: пустые строки верстки (`\n\n` между абзацами) не
   * размножаются, многострочность и границы блоков при этом сохраняются (дефект textContent
   * был в ПОТЕРЕ переводов строк, а не в их количестве).
   */
  _normalizeLines(text: string): string {
    try {
      return String(text == null ? '' : text)
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{2,}/g, '\n')
        .trim();
    } catch (e) { return String(text == null ? '' : text).trim(); }
  }

  /**
   * Снятие служебного узла с сохранением границы: на месте узла остаётся маркер-комментарий,
   * который `_innerTextFallback` превращает в перевод строки. Без маркера соседние текст-узлы
   * склеились бы («привет» + снятая кнопка + «как дела» → «приветкак дела»).
   * Для ЖИВОГО узла использовать `_detachJournal` (с возвратом), здесь — клоны MCP-панелей.
   */
  _removeKeepingCut(nodes: NodeListOf<Element>|Element[]): void {
    Array.prototype.slice.call(nodes).forEach(function (el) {
      try {
        if (el.parentNode) el.parentNode.insertBefore(document.createComment(QWEN_CUT_MARKER), el);
      } catch (eMark) { }
      el.remove();
    });
  }

  /**
   * Снятие узлов с ЖИВОГО DOM на время замера: узел уходит, на его месте остаётся
   * маркер-комментарий, а запись журнала позволяет вернуть узел ровно на прежнее место.
   */
  _detachJournal(nodes: NodeListOf<Element>|Element[], journal: QwenDetached[]): void {
    Array.prototype.slice.call(nodes).forEach(function (el: Element) {
      try {
        const parent = el.parentNode;
        if (!parent) return;
        const marker = document.createComment(QWEN_CUT_MARKER);
        parent.insertBefore(marker, el);
        journal.push({ node: el, parent: parent, marker: marker, next: el.nextSibling });
        el.remove();
      } catch (eDetach) { swallowSoft(eDetach, 'adapter:qwen:mcp-detach'); }
    });
  }

  /** Возврат узлов из журнала в обратном порядке (вложенные — раньше объемлющих). */
  _restoreJournal(journal: QwenDetached[]): void {
    for (let i = journal.length - 1; i >= 0; i--) {
      const rec = journal[i];
      try {
        if (rec.marker && rec.marker.parentNode) rec.marker.parentNode.removeChild(rec.marker);
        if (rec.next && rec.next.parentNode === rec.parent) rec.parent.insertBefore(rec.node, rec.next);
        else rec.parent.appendChild(rec.node);
      } catch (eRestore) { swallowSoft(eRestore, 'adapter:qwen:mcp-restore'); }
    }
  }

  /**
   * Верхнеуровневые MCP-панели реплики в порядке документа: вложенные совпадения
   * отбрасываются (иначе текст одной панели считался бы дважды).
   */
  _mcpPanelsOf(element: Element): Element[] {
    const out: Element[] = [];
    try {
      const found = element.querySelectorAll(this._mcpPanelSelectors);
      for (let i = 0; i < found.length; i++) {
        const el = found[i];
        let nested = false;
        for (let j = 0; j < out.length; j++) {
          if (out[j].contains(el)) { nested = true; break; }
        }
        if (!nested) out.push(el);
      }
    } catch (ePanels) { swallowSoft(ePanels, 'adapter:qwen:mcp-panels'); }
    return out;
  }

  /**
   * Текст MCP-панели (tool-call/tool-result). Панель обычно свёрнута: у неё видна только шапка,
   * поэтому getClientRects() непустой, а живой innerText содержит шапку без скрытого payload.
   * Структурный фолбэк клона (innerText оффскрин-узла деградирует к textContent) читает тело
   * целиком. Берём более длинный вариант: раскрытая панель остаётся байт-в-байт, свёрнутая
   * не теряет результаты tool-call'ов (live-чат: 480 769 символов в 5 верхнеуровневых панелях).
   */
  _mcpPanelText(panel: Element): string {
    try {
      if (!panel) return '';
      const rendered = (typeof panel.getClientRects === 'function') && panel.getClientRects().length > 0;
      const live = rendered ? this._normalizeLines(this._readableText(panel)) : '';
      const copy = panel.cloneNode(true) as Element;
      this._removeKeepingCut(copy.querySelectorAll(this._noiseSelectors));
      const fallback = this._normalizeLines(this._innerTextFallback(copy));
      return (fallback.length > live.length) ? fallback : live;
    } catch (e) { return ''; }
  }

  /**
   * Текст узла БЕЗ служебных элементов, БЕЗ блока размышлений и БЕЗ MCP-панелей
   * (многострочность сохранена), плюс текст самих MCP-панелей в конце хода.
   *
   * Почему БЕЗ detached-клона (MCP-синк, v83): у detached-узла `innerText` деградирует к
   * `textContent` и приносит текст скрытых `display:none` элементов — счётчик завышался
   * (218k против реальных ~126k). Теперь шум и размышления снимаются с ЖИВОГО узла, а
   * `innerText` читается с отрендеренной ветки — ровно то, что видит пользователь.
   * MCP-панели снимаются первыми и добавляются отдельно: они скрыты, но их содержимое
   * (результаты tool-call'ов) реально уходит в контекст модели.
   */
  _textWithoutReasoning(element: Element): string {
    if (!element) return '';
    const journal: QwenDetached[] = [];
    try {
      const panels = this._mcpPanelsOf(element);
      const parts: string[] = [];
      for (let i = 0; i < panels.length; i++) {
        const part = this._mcpPanelText(panels[i]);
        if (part) parts.push(part);
      }
      this._detachJournal(panels, journal);
      this._detachJournal(element.querySelectorAll(this._noiseSelectors), journal);
      this._detachJournal(element.querySelectorAll(this._reasoningSelectors), journal);
      const body = this._readableText(element);
      const mcp = parts.join('\n');
      if (!mcp) return body;
      return body ? (body + '\n' + mcp) : mcp;
    } catch (e) { return ''; }
    finally { this._restoreJournal(journal); }
  }

  /**
   * Служебная шапка свёрнутой панели («Завершено размышление», «Thinking… 3s») — не текст.
   */
  _stripReasoningHeader(text: string): string {
    try {
      var s = String(text == null ? '' : text).trim();
      // Маркер панели в НАЧАЛЕ текста (у Qwen — «Завершено размышление», у англ. UI —
      // «Thinking…»/«Thought for 3s»). Многоточие и скобки/длительность — часть шапки,
      // а не рассуждения. Снимается ТОЛЬКО шапка, текст размышления остаётся как есть.
      var re = /^(?:завершено\s+размышлени[ея]|размышлени[ея]|размышляю|thinking|thought|思考)[\s.…·:•\-–—]*[\[(]?\s*(?:\d+\s*(?:с|s|sec|сек|seconds?)?)?\s*[\])]?\s*[·:•\-–—]?\s*/i;
      return s.replace(re, '').trim();
    } catch (e) { return String(text == null ? '' : text).trim(); }
  }

  /**
   * Текст панели размышлений реплики (сама панель либо вложенные think-узлы), без шапки,
   * без карточек инструментов; части склеены пустой строкой.
   */
  _reasoningText(element: Element): string {
    try {
      if (!element) return '';

      const nodes: Node[] = [];
      if (typeof element.matches === 'function' && element.matches(this._reasoningSelectors)) {
        nodes.push(element);
      } else if (typeof element.querySelectorAll === 'function') {
        const found = element.querySelectorAll(this._reasoningSelectors);
        for (let i = 0; i < found.length; i++) nodes.push(found[i]);
      }

      const parts: string[] = [];
      for (let j = 0; j < nodes.length; j++) {
        const node = ((nodes[j] as unknown) as Element);
        // Guard карточек инструментов (план замены, п. 3): текст карточки — служебный шум,
        // размышлением не является. Селекторы уже несут `:not([class*="tool-status-card"])`,
        // здесь — второй барьер (страховка от смены класса обёртки карточки).
        if (this._isToolStatusCard(node)) continue;
        const text = this._stripReasoningHeader(this._readableText(node));
        if (text && /[0-9A-Za-z\u00C0-\u024F\u0400-\u04FF\u4E00-\u9FFF]/.test(text)) parts.push(text);
      }
      return parts.join('\n\n').trim();
    } catch (e) { return ''; }
  }

  /**
   * Служебная карточка инструмента Qwen (не панель размышления) — по классу узла.
   * Вызывается только для элементов (узлы панели размышлений), поэтому className читаем
   * у узла как у Element.
   */
  _isToolStatusCard(node: Node): boolean {
    try {
      const el = ((node as unknown) as Element);
      const cls = String((node && el.className) || '').toLowerCase();
      return cls.indexOf('tool-status-card') !== -1;
    } catch (e) { return false; }
  }

  /**
   * Роль узла: ТОЛЬКО класс-токен живой разметки (`qwen-chat-message-user` →
   * `qwen-chat-message-assistant`), плюс классы старых сборок как фолбэк. data-* маркеров
   * роли в живом DOM нет (снимок 2026-09-26: `data-message-role`/`data-role` — 0 совпадений);
   * угадывание по позиции/«пузырю» убрано — неверная роль тише не становится.
   * Возвращает AdapterRole (включает 'unknown'): тип не сужает сверку ролей в
   * extractMessages, поэтому проверки дрейфа разметки остаются живыми.
   * Тип живёт в types/adapter-globals.d.ts (ambient: адаптеры — не модули).
   */
  _detectRole(element: Element): AdapterRole {
    try {
      const cls = String(element.className || '').toLowerCase();
      if (cls.indexOf('qwen-chat-message-user') !== -1) return 'user';
      if (cls.indexOf('qwen-chat-message-assistant') !== -1) return 'assistant';
      if (/user/.test(cls)) return 'user';
      if (/assistant|model|bot|answer/.test(cls)) return 'assistant';
      if (element.querySelector && element.querySelector(this.modelMessageSelector)) return 'assistant';
      if (element.querySelector && element.querySelector('[class*="markdown"], [class*="prose"]')) return 'assistant';
    } catch (e) { swallow(e, 'adapter:qwen:detectRole'); }
    return 'user';
  }

  /**
   * O-36.2 (ФИКС): контейнер-чистка базы адаптера. Живой артефакт 20-50: 75 узлов, из них
   * ДВА — узлы-КОНТЕЙНЕРЫ всего чата (по 91 595 знаков, cover=0.9999, внутри все 73 реплики):
   * база раздувалась до tokens=81672 / pct=63.8 при реальном тексте ~27-33k (~21-26%).
   * Правило — ОБЩЕЕ со сборщиками экспорта (utils/export-text-builders.js):
   * aiCmDropContainerMessages (пороги — в aiCmContainerRules, здесь НЕ повторяются).
   * Хелпер резолвится ЛЕНИВО на каждом вызове: файл сборщиков подключён в manifest.json ПОСЛЕ
   * адаптера, но к моменту extractMessages он уже загружен (общий ISOLATED-мир контент-скриптов).
   * Хелпера нет (Node/срез-песочница) → массив возвращается КАК ЕСТЬ: поведение 1:1, никакой
   * второй копии правил здесь нет.
   */
  _dropContainerNodes(messages: (Message & {hiddenReasoning?: string})[]): (Message & {hiddenReasoning?: string})[] {
    try {
      // Хелпер приходит из общего модуля без типовой информации (function(Array<any>)),
      // поэтому на границе он стирается до unknown: конкретный тип массива ходов
      // проверяет сам _dropContainerNodes по сигнатуре.
      var drop = (this._containerDrop() as QwenContainerDrop<unknown>|null);
      if (typeof drop === 'function') return ((drop(messages) as unknown) as (Message & {hiddenReasoning?: string})[]);
    } catch (eDrop) { swallow(eDrop, 'adapter:qwen:dropContainerNodes'); }
    return messages;
  }

  /**
   * Ленивый резолв общего хелпера контейнер-чистки, иначе null (правила не дублируются
   * локально). Боевой путь — ESM-биндинг AiCmExportBuilders, который сборка втягивает
   * в общий скоуп content-бандла (тот же модуль, что и остальные core/*.js); фолбэк на
   * window — для песочниц, где адаптер исполняется как сырой текст (new Function).
   * Node-путь (require) удалён вместе с UMD-хвостом сборщиков.
   */
  _containerDrop(): QwenContainerDrop<unknown>|null {
    try {
      if (typeof AiCmExportBuilders !== 'undefined' && AiCmExportBuilders &&
        typeof AiCmExportBuilders.aiCmDropContainerMessages === 'function') {
        return AiCmExportBuilders.aiCmDropContainerMessages;
      }
    } catch (eEsm) { }
    try {
      if (typeof window !== 'undefined' && window && window.AiCmExportBuilders &&
        typeof window.AiCmExportBuilders.aiCmDropContainerMessages === 'function') {
        return window.AiCmExportBuilders.aiCmDropContainerMessages;
      }
    } catch (eWin) { }
    return null;
  }

  /**
   * Ходы диалога из DOM (фолбэк к live-SSE, см. шапку файла).
   *
   * Пустые и «технические» тексты (артефакт свёрнутой панели) пропускаются; текст панели
   * размышлений у assistant-хода уходит в hiddenReasoning, а не в content. Метод
   * stateless — пересъём без перезагрузки (см. комментарий O-35 C в теле).
   */
  extractMessages(): Message[] {
    // P1-перф: замер одного обхода DOM (гейт sessionStorage.aiCmPerf='1', см. aiCmPerfStart).
    // Гейт выключен → 0. Сам флаг читается ниже, в уже запиненном try (см. diagOn): бросок
    // sessionStorage не должен менять поведение извлечения. Замер начинается после
    // _messageNodes() — селектор-запрос в бюджет не входит, он дешёвый и однократный.
    let perfT0 = 0;
    // O-35 C (ФИКС, пункт «в»): пересъём БЕЗ F5. Метод stateless: ни кэша, ни латча
    // «одного раза на документ» здесь нет — каждый вызов заново обходит узлы DOM. Поэтому
    // SPA-смена разговора (content.js: aiCmQwenSpaReshoot после сигнала
    // ai-cm-conversation-changed) получает базу НОВОГО чата тем же вызовом, что и холодное
    // открытие: перезагрузка страницы для повторного extractMessages() не нужна.
    try {
      /**
       * Поля hiddenReasoning нет в интерфейсе Message (форма {role, content}), поэтому
       * элементы накопления расширяют его на поле захвата reasoning.
       */
      const messages: (Message & { hiddenReasoning?: string })[] = [];
      const nodes = this._messageNodes();
      // v98 (диагностика, только измерение): по одному узлу — textContent/innerText,
      // число MCP-панелей, их textContent и прочитанный текст, длина content и вердикт
      // фильтров. Цель — объяснить расхождение суммы DOM и базы адаптера (646k/228k,
      // 88 узлов/86 сообщений) по КАЖДОМУ узлу, включая отброшенные. Печать только при
      // включённых подробных логах; на поведение и байты не влияет.
      let diagOn = false;
      try {
        diagOn = (typeof window !== 'undefined' && !!window &&
          (window as unknown as {__aiCmDebugLogs?: boolean}).__aiCmDebugLogs === true) ||
          (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('aiCmDebug') === '1');
        perfT0 = aiCmPerfStart();
        if (perfT0) aiCmPerfBegin();
      } catch (eDiagFlag) { swallowSoft(eDiagFlag, 'adapter:qwen:node-diag-flag'); }
      const diagRows: (string|number)[][] = [];
      let sumTC = 0, sumIT = 0, sumPanelRaw = 0, sumPanelRead = 0;
      for (let i = 0; i < nodes.length; i++) {
        const element = nodes[i];
        const role = this._detectRole(element);
        let tc = 0, it = 0, pn = 0, panelRaw = 0, panelRead = 0;
        if (diagOn) {
          try {
            tc = (element.textContent || '').length;
            it = (typeof (element as Element & {innerText?: string}).innerText === 'string')
              ? String((element as Element & {innerText?: string}).innerText).length : 0;
            const panels = this._mcpPanelsOf(element);
            pn = panels.length;
            for (let pj = 0; pj < panels.length; pj++) {
              panelRaw += (panels[pj].textContent || '').length;
              panelRead += this._mcpPanelText(panels[pj]).length;
            }
            sumTC += tc; sumIT += it; sumPanelRaw += panelRaw; sumPanelRead += panelRead;
          } catch (eNodeDiag) { swallowSoft(eNodeDiag, 'adapter:qwen:node-diag'); }
        }
        const content = this._textWithoutReasoning(element);
        if (!content || content.length === 0) {
          if (diagOn) diagRows.push([i, role === 'user' ? 'u' : 'a', tc, it, pn, panelRaw, panelRead, 0, 'empty']);
          continue;
        }
        if (!/[0-9A-Za-z\u00C0-\u024F\u0400-\u04FF\u4E00-\u9FFF]/.test(content)) {
          if (diagOn) diagRows.push([i, role === 'user' ? 'u' : 'a', tc, it, pn, panelRaw, panelRead, content.length, 'noalnum']);
          continue;   // «.» свёрнутой панели
        }

        const msg: Message & {hiddenReasoning?: string} = { role, content };
        if (role === 'assistant') {
          const reasoning = this._reasoningText(element);
          if (reasoning) msg.hiddenReasoning = reasoning;
        }
        messages.push(msg);
        if (diagOn) diagRows.push([i, role === 'user' ? 'u' : 'a', tc, it, pn, panelRaw, panelRead, content.length, 'kept']);
      }
      const beforeDrop = messages.slice();
      // O-36.2 (ФИКС, см. шапку файла): контейнер-узлы снимаются ЗДЕСЬ, до базы/бейджа/файла —
      // общим правилом сборщиков (логика не дублируется). Массив базы остаётся ОДНИМ объектом
      // (in-place), поэтому счётчик, лог и потребители (buildHistoryMessages → экспорт) видят
      // ровно реплики; вторая ступень в сборщиках идемпотентна.
      const keptNodes = this._dropContainerNodes(messages);
      const droppedContainers = messages.length - keptNodes.length;
      if (droppedContainers > 0) {
        messages.length = 0;
        Array.prototype.push.apply(messages, keptNodes);
      }
      if (messages.length > 0) {
        debugLog('log', `[QwenAdapter] Извлечено ${messages.length} сообщений, контейнеров отброшено: ${droppedContainers}, роли: ${messages.map(m => String(m.role).substring(0, 4)).join(', ')}`);
      }
      if (diagOn) {
        try {
          // Кто именно отброшен на второй ступени (dropContainerMessages): индекс в
          // beforeDrop, длина content и первые 60 символов. Без этого нельзя сказать,
          // ушли ли ходы с панелями (гипотеза 407 248 ≈ 422 460) или что-то другое.
          const droppedRows: (string|number)[][] = [];
          for (let mi = 0; mi < beforeDrop.length; mi++) {
            if (keptNodes.indexOf(beforeDrop[mi]) === -1) {
              const body = String(beforeDrop[mi].content || '');
              droppedRows.push([mi, body.length, body.slice(0, 60).replace(/[\r\n\t]+/g, ' ')]);
            }
          }
          let sumKept = 0;
          for (let mk = 0; mk < messages.length; mk++) sumKept += messages[mk].content.length;
          console.log('[QwenAdapter][node-diag] ' + JSON.stringify({
            nodes: nodes.length,
            beforeDrop: beforeDrop.length,
            afterDrop: messages.length,
            sumTC, sumIT, sumPanelRaw, sumPanelRead, sumKept,
            rows: diagRows,
            dropped: droppedRows
          }));
        } catch (eDumpDiag) { swallowSoft(eDumpDiag, 'adapter:qwen:node-diag-dump'); }
      }
      aiCmPerfEnd(perfT0, 'qwen.extract', {
        nodes: nodes.length, kept: messages.length, dropped: droppedContainers, diag: diagOn ? 1 : 0,
        steps: aiCmPerfStepsLine()
      });
      return messages;
    } catch (error) {
      aiCmPerfEnd(perfT0, 'qwen.extract', { nodes: -1, err: String((error && (error as Error).message) || error).slice(0, 60) });
      debugLog('error', '[QwenAdapter] Ошибка:', error);
      return [];
    }
  }

  /**
   * 2.2/фаза 3: сырой батч для шва messages (dual-run).
   * Контейнеры уже сняты extractMessages(); hiddenReasoning в контракт
   * RawMessage не входит — для сравнения состава берём role/text.
   */
  capture(): any {
    let path = '';
    try { path = String((typeof location !== 'undefined' && location && location.pathname) || ''); } catch (eCapPath) { path = ''; }
    const m = path.match(/\/c\/([A-Za-z0-9_-]+)/);
    const convId = m ? m[1] : null;
    const raw = this.extractMessages();
    return {
      v: 1,
      platform: 'qwen',
      kind: 'dom',
      convId: convId,
      routeKey: m ? ('c/' + m[1]) : path,
      capturedAt: Date.now(),
      complete: true,
      messages: raw.map((msg, i) => ({
        role: msg.role,
        text: msg.content,
        ordinal: i,
        nodeType: 'message'
      }))
    };
  }

  /**
   * Полный текст диалога: содержимое ходов, склеенное переводом строки.
   * Явное переопределение базового (у Qwen путь отбора узлов свой).
   */
  getFullDialogText(): string {
    try {
      return this.extractMessages().map(msg => msg.content).join('\n');
    } catch (e) { return ''; }
  }

  /**
   * Модель из UI. Живой id /chats/new — qwen3.8-max, но это НЕ дефолт: если в разметке
   * модели нет — возвращаем null («не определена»), как base-adapter.js:88-90.
   */
  detectModel(): string|null {
    try {
      const selectors = ['[class*="model"] [class*="name"]', '[class*="model-select"]', '[class*="modelName"]'];
      for (let i = 0; i < selectors.length; i++) {
        const el = this._safeQuerySelector(selectors[i]);
        if (!el) continue;
        const text = String(el.textContent || '').trim();
        if (!text) continue;
        const m = /qwen[0-9.]*-[a-z]+/i.exec(text);
        if (m) return m[0].toLowerCase();
      }
    } catch (e) { swallowSoft(e, 'adapter:qwen:detectModel'); }
    return null;
  }

  /**
   * P1-1: контракт Adapter.countMessages без полного обхода. Отдаёт тот же дешёвый
   * счётчик, что prelude (countMessageNodes), — на снимке 2026-09-26 (94 реплики,
   * 46 панелей размышлений) extract и count совпали: 77 = 77; в живом 376-чате
   * замеры дали 186/185 и 369/369.
   *
   * Это ПРИБЛИЖЕНИЕ СВЕРХУ, а не замена extract: узел, чей текст после снятия панелей и
   * фильтра «нет букв/цифр» отбрасывается («.» свёрнутой панели), здесь считается —
   * на такой разметке count=2 при extract=1. Поэтому число годится для «есть ли
   * сообщения» (stale/терминал) и диагностики; для отображаемого messageCount точный
   * размер берётся из baseCount/aiCmAdapterBaseCount (туда пишется extract).
   */
  countMessages(): number {
    return this.countMessageNodes();
  }

  /**
   * P1-1: дешёвый счётчик реплик для диагностической трассы и DOM-границы (потребитель читает
   * только .length). Считает видимые узлы реплик с непустым текстом — БЕЗ innerText, БЕЗ
   * detach/restore и без сборки сообщений. Причина: prelude звал extractMessages() на КАЖДЫЙ
   * processAndSend — ~3 с на истории 350+ сообщений в Firefox (acceptance/02.12.26/qwen-perf).
   * Это приближение к «сколько реплик отдаёт DOM»: пустые/служебные узлы не считаются.
   */
  countMessageNodes(): number {
    const nodes = this._messageNodes();
    let n = 0;
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const text = (el && typeof el.textContent === 'string') ? el.textContent : '';
      if (text && text.trim().length > 0) n++;
    }
    return n;
  }
}

// ===== P1-перф: временный гейт замеров Qwen/Firefox ==========================================
// Включается ТОЛЬКО явным флагом: sessionStorage.setItem('aiCmPerf','1') в консоли страницы,
// затем F5. Выключен → ни одной строки и ни одной дополнительной работы, кроме одного чтения
// флага на вызов extractMessages.
// Зачем здесь: адаптер — единственная точка, где видны ВСЕ вызовы extractMessages (в content.ts
// их 24 вызова на разных путях), а на истории 350 сообщений / 4 МБ именно они дают ~90 % бюджета
// (см. acceptance/02.12.26/qwen-perf/PLAN.md). Строку разбирает perf-report.mjs: префикс
// [AI CM][perf], тег, key=value, caller — 2 кадра стека без URL.
// Новый try/catch осознанно НЕ заводим: catch-hygiene пинует молчащие catch по file:line.
// Чтение флага идёт под уже существующим catch рядом с diagOn (см. extractMessages), поэтому
// недоступный sessionStorage просто не даёт марку и не меняет извлечение.
let aiCmPerfSeq = 0; // номер вызова extractMessages за жизнь документа

/** Агрегат внутренних шагов текущего extractMessages: key → [ms, calls]. Вне вызова — null. */
let aiCmPerfSteps: Record<string, number[]> | null = null;

/** Старт агрегата шагов (только под гейтом). Вне extractMessages обёртки — один null-check. */
function aiCmPerfBegin(): void {
  aiCmPerfSteps = Object.create(null);
}

/** Учёт шага: миллисекунды и число вызовов. */
function aiCmPerfAdd(key: string, ms: number): void {
  if (!aiCmPerfSteps) return;
  const slot = aiCmPerfSteps[key] || (aiCmPerfSteps[key] = [0, 0]);
  slot[0] += ms;
  slot[1] += 1;
}

/** Строка шагов для perf-марки: readable:2100/720,reasoning:180/49,… (и сброс агрегата). */
function aiCmPerfStepsLine(): string {
  if (!aiCmPerfSteps) return '';
  const parts: string[] = [];
  for (const k in aiCmPerfSteps) {
    if (!Object.prototype.hasOwnProperty.call(aiCmPerfSteps, k)) continue;
    parts.push(k + ':' + Math.round(aiCmPerfSteps[k][0]) + '/' + aiCmPerfSteps[k][1]);
  }
  aiCmPerfSteps = null;
  return parts.join(',');
}

/**
 * P1-перф: разложение extractMessages по внутренним шагам.
 * Обёртки ставятся на прототип ПОСЛЕ объявления класса: вставки внутрь методов сдвинули бы
 * запиненные catch'и (catch-hygiene пинует file:line), а этот блок лежит ниже последней
 * запиненной строки. Гейт выключен → обёртка делает один null-check и сразу зовёт оригинал.
 */
(function aiCmPerfWrapAdapter(): void {
  const proto = QwenAdapter.prototype as unknown as Record<string, (...a: any[]) => any>;
  const wrap = (name: string, label: string): void => {
    const orig = proto[name];
    if (typeof orig !== 'function') return;
    proto[name] = function (this: unknown, ...args: any[]): any {
      if (aiCmPerfSteps === null) return orig.apply(this, args);
      const t0 = aiCmPerfNow();
      const out = orig.apply(this, args);
      aiCmPerfAdd(label, aiCmPerfNow() - t0);
      return out;
    };
  };
  wrap('_readableText', 'readable');    // innerText/фолбэк по одному узлу
  wrap('_mcpPanelsOf', 'panels');       // querySelectorAll панелей реплики
  wrap('_mcpPanelText', 'panelText');   // clone + detach + обход текста панели
  wrap('_reasoningText', 'reasoning');  // текст панели размышлений
  wrap('_detachJournal', 'detach');     // снятие узлов с живого DOM
  wrap('_restoreJournal', 'restore');   // возврат узлов на место
})();

/** Гейт замеров: только явный флаг в sessionStorage страницы. */
function aiCmPerfOn(): boolean {
  return typeof sessionStorage !== 'undefined' && !!sessionStorage && sessionStorage.getItem('aiCmPerf') === '1';
}

/** Монотонные часы; Date.now() — фолбэк для песочниц без performance. */
function aiCmPerfNow(): number {
  return (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
    ? performance.now() : Date.now();
}

/** Старт замера: 0 — гейт выключен (aiCmPerfEnd тогда no-op). */
function aiCmPerfStart(): number {
  if (!aiCmPerfOn()) return 0;
  aiCmPerfSeq++;
  return aiCmPerfNow();
}

/** Два кадра стека без URL: кто позвал extractMessages (так ищется второй проход processAndSend). */
function aiCmPerfCaller(): string {
  const stack = String((new Error()).stack || '');
  const lines = stack.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length && out.length < 2; i++) {
    let f = lines[i].trim();
    if (!f) continue;
    if (f.indexOf('aiCmPerf') !== -1) continue;
    if (/^Error\b/.test(f) || f.indexOf('extractMessages') !== -1) continue;
    f = f.replace(/^at\s+/, '').replace(/\(.*\)$/, '').replace(/@.*$/, '');
    f = f.replace(/\s+/g, ' ').trim();
    if (f) out.push(f.slice(0, 60));
  }
  return out.join('<-');
}

/** Одна сводная строка на вызов. Вызывается только под гейтом (t0 !== 0). */
function aiCmPerfEnd(t0: number, tag: string, fields: Record<string, number | string>): void {
  if (!t0) return;
  const ms = Math.round((aiCmPerfNow() - t0) * 10) / 10;
  let tail = '';
  for (const k in fields) {
    if (!Object.prototype.hasOwnProperty.call(fields, k)) continue;
    tail += ' ' + k + '=' + String(fields[k]);
  }
  console.log('[AI CM][perf] ' + tag + ' n=' + aiCmPerfSeq + ' ms=' + ms + tail + ' caller=' + aiCmPerfCaller());
  aiCmPerfSteps = null; // агрегат шагов принадлежит ровно этому вызову
}

// Экспорт как у BaseAdapter: браузер — глобальный класс, Node/jest — module.exports.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = QwenAdapter;
}
