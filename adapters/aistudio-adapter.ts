/**
 * Адаптер для Google AI Studio (aistudio.google.com).
 *
 * Почему отдельный класс, а не ветка GeminiAdapter: разметка реплик у AI Studio
 * другая. Ходы диалога — это <ms-cmark-node class="cmark-node v3-font-body">,
 * роль закодирована классом `user-chunk` у реплики пользователя (у ответа модели
 * этого класса нет). Селекторы Gemini (.conversation-container, turn-container,
 * .user-query, .model-response) на этой странице не находятся, поэтому штатный
 * GeminiAdapter извлекал 0 сообщений — бейдж токенов молчал.
 *
 * Наследование от GeminiAdapter даёт контракт BaseAdapter и общую нормализацию
 * текста (_cleanText); переопределено только то, что у AI Studio другое.
 *
 * Типизация (шаг 4 Фазы 1): формы — из types/adapter.d.ts. Литеральный `import type`
 * невозможен (файл — классический скрипт контента плюс склейка исходника в
 * new Function() песочницами тестов), поэтому типы подключены JSDoc-ссылкой import().
 */

class AistudioAdapter extends GeminiAdapter {
  constructor() {
    super();
    this.siteName = 'aistudio';
    this.defaultModel = 'gemini-3.1-pro';
    debugLog('log', '[AistudioAdapter] Инициализирован');
  }

  /**
   * Находимся ли мы на диалоге: признак — узлы реплик ms-cmark-node.
   */
  isOnDialogPage(): boolean {
    try {
      const hasMessageNodes = document.querySelector('ms-cmark-node') !== null;
      debugLog('log', `[AistudioAdapter] isOnDialogPage: ${hasMessageNodes}`);
      if (hasMessageNodes) return true;
      // Виртуализированная лента: DOM может быть пуст, пока сеть уже отдала историю
      // ($rpc UpdatePrompt/Create → core/aistudio/intercept.js). Без этой ветки
      // processAndSend выходил по «не диалог» и бейдж молчал.
      const netCount = this._netMessages().length;
      if (netCount > 0) {
        debugLog('log', `[AistudioAdapter] isOnDialogPage: true (сеть: ${netCount} сообщений)`);
        return true;
      }
      return false;
    } catch (error) {
      debugLog('error', '[AistudioAdapter] Ошибка в isOnDialogPage:', error);
      return false;
    }
  }

  /**
   * Ходы диалога: все ms-cmark-node.v3-font-body, кроме вложенных в другой
   * ms-cmark-node (иначе текст реплики попал бы в счёт дважды — родитель и ребёнок).
   * Роль: класс user-chunk → 'user', иначе — 'assistant'.
   *
   * 2.2: сам разбор вынесен в _rawMessages(); extractMessages остаётся прежним
   * контрактом (уже склеенные assistant-сегменты) и обёрткой для dual-run.
   */
  extractMessages(): Message[] {
    try {
      const raw = this._rawMessages();
      return this._mergeAssistantRuns(raw.messages);
    } catch (error) {
      debugLog('error', '[AistudioAdapter] Ошибка в extractMessages:', error);
      return [];
    }
  }

  /**
   * Сырые сообщения источника ДО склейки assistant-сегментов (2.2, capture).
   * Приоритет: сеть → DOM → пик из sessionStorage. Возвращает канал, чтобы
   * CaptureBatch нёс правдивый провенанс (net/dom), а не «DOM по умолчанию».
   */
  _rawMessages(): { messages: Message[]; kind: string; source: string } {
    // Сеть главнее DOM: полная история из $rpc (включая виртуализированные ходы).
    // DOM остаётся фолбэком — как у Claude/Perplexity, где сеть и есть источник.
    const netMessages = this._netMessages();
    if (netMessages.length > 0) {
      debugLog('log', `[AistudioAdapter] История из сети: ${netMessages.length} сообщений (DOM не читаем)`);
      return { messages: netMessages, kind: 'net', source: 'net' };
    }

    const messages: Message[] = [];

    const nodes = document.querySelectorAll('ms-cmark-node.v3-font-body');

    debugLog('log', `[AistudioAdapter] Найдено узлов реплик: ${nodes.length}`);

    Array.prototype.forEach.call(nodes, (node, index) => {
      try {
        if (this._isNestedNode(node)) {
          debugLog('log', `[AistudioAdapter] Пропуск вложенного узла #${index}`);
          return;
        }

        const content = this._cleanText(this._readNodeText(node));
        if (content.length === 0) return;

        messages.push({ role: this._isUserChunk(node) ? 'user' : 'assistant', content });
      } catch (nodeError) {
        debugLog('error', `[AistudioAdapter] Ошибка обработки узла #${index}:`, nodeError);
      }
    });

    debugLog('log', `[AistudioAdapter] Всего извлечено сообщений: ${messages.length}`);
    // v2.0.34: виртуализированная лента после схлопывания короче уже виденного
    // пика. Пик пишет core/content.js (dom-peak/сетевой кэш) — берём его, иначе
    // экспорт теряет начало разговора.
    const peak = this._domPeakMessages();
    if (peak.length > messages.length) {
      debugLog('log', `[AistudioAdapter] DOM короче пика: ${messages.length} < ${peak.length} — берём sessionStorage`);
      return { messages: peak, kind: 'dom', source: 'peak' };
    }
    return { messages, kind: 'dom', source: 'dom' };
  }

  /**
   * 2.2 (ARCHITECTURE §3.1): сырой батч для шва messages. Не решает, что попадёт
   * в тело, — только классифицирует узлы (nodeType='message') и отдаёт провенанс.
   * Сеть и DOM возвращают один и тот же тред; какой источник полнее — решает
   * reconcile, а не адаптер.
   */
  capture(): any {
    const raw = this._rawMessages();
    const loc = (typeof window !== 'undefined' && window && window.location)
      ? window.location
      : ((typeof location !== 'undefined') ? location : null);
    const path = String((loc && loc.pathname) || '');
    const m = path.match(/prompts\/([A-Za-z0-9_-]+)/);
    const convId = (m && m[1] !== 'new_chat') ? m[1] : null;
    const routeKey = m ? ('prompts/' + m[1]) : path;
    return {
      v: 1,
      platform: 'aistudio',
      kind: raw.kind,
      convId,
      routeKey,
      capturedAt: Date.now(),
      complete: true,
      messages: raw.messages.map((msg, i) => ({
        role: msg.role,
        text: msg.content,
        ordinal: i,
        nodeType: 'message'
      }))
    };
  }

  /**
   * Модель AI Studio (v2.0.32).
   *
   * ДО ЧЕГО БЫЛО: константа 'gemini-3.1-pro'. Бейдж называл её и после того, как студия
   * переключилась на 'Gemini 3.8 Flash' — расхождение с самой студией читается как дефект.
   *
   * ОТКУДА ТЕПЕРЬ. Тело запроса GenerateContent всегда несёт model: models/<slug>, поэтому
   * перехватчик (core/aistudio/intercept.js:modelFromBody) присылает его мостом
   * ai-cm-model-slug, а core/content.js кладёт в window.__aiCmNetModelSlug (ISOLATED-мир
   * один, отдельного канала не нужно) и в кэш истории — значит после F5 фолбэка в константу
   * уже не будет.
   *
   * ПОЧЕМУ НЕ DOM. Индикатор модели в панели Run settings не имеет стабильного класса, а
   * текстовая догадка по «Gemini <версия> <семейство>» ловила бы упоминания модели в самой
   * реплике и подписывала чат чужой моделью. Сеть — единственный недвусмысленный источник.
   */
  detectModel(): string {
    const slug = this.detectModelSignal();
    if (slug) {
      debugLog('log', `[AistudioAdapter] Модель из сети: ${slug}`);
      return slug;
    }
    // Фолбэк прежний (ключ есть в utils/model-config.ts, окно 128k): сеть ещё не говорила.
    return 'gemini-3.1-pro';
  }

  /**
   * D4 (2026-12-11): честный сигнал модели — только DOM/сеть, БЕЗ фолбэк-константы.
   *
   * `detectModel()` обязан остаться контрактным (string, старый фолбэк пиннится тестами),
   * но потребителям, которые записывают модель в историю/экспорт, нужен ответ на вопрос
   * «модель реально известна?». Иначе после SPA-перехода эмит фиксирует выдуманный
   * 'gemini-3.1-pro' до отрисовки Run settings, и в снимке остаётся чужая модель.
   */
  detectModelSignal(): string {
    try {
      const slug = this._modelSlugFromDom() || ((typeof window !== 'undefined') ? window.__aiCmNetModelSlug : '');
      if (typeof slug === 'string' && slug) return slug;
    } catch (error) {
      debugLog('error', '[AistudioAdapter] Ошибка чтения модели из сети:', error);
    }
    return '';
  }

  /**
   * Сетевая история AI Studio: снимок, который MAIN-перехватчик
   * (core/aistudio/intercept.js) положил в ISOLATED-мир через core/content.js
   * (window.__aiCmNetMsgs = { msgs: [{role, text}], count, ts, href }).
   *
   * Снимок принимается только для ТЕКУЩЕГО пути (SPA: AI Studio меняет /prompts/<id>
   * без перезагрузки) — иначе история прошлого разговора питала бы счётчик нового.
   * Нет снимка/путь не тот → [] и обычный DOM-парсинг.
   */
  _netMessages(): Message[] {
    try {
      const raw = (typeof window !== 'undefined') ? window.__aiCmNetMsgs : null;
      if (!raw || !Array.isArray(raw.msgs) || raw.msgs.length === 0) return [];
      const here = String((window.location && window.location.pathname) || '');
      const there = String(raw.href || '');
      if (there && typeof URL === 'function') {
        let therePath = there; try { therePath = new URL(there).pathname; } catch (eUrl) { therePath = there; }
        var aiCmNormPromptPath = function (p: string) { var m = String(p || '').match(/(?:^|\/)prompts\/([A-Za-z0-9_-]+)/); return m ? ('prompts/' + m[1]) : String(p || ''); };
        if (therePath && here && aiCmNormPromptPath(therePath) !== aiCmNormPromptPath(here)) return [];
      }

      const messages: Message[] = [];
      Array.prototype.forEach.call(raw.msgs, (m) => {
        // sections/files не входят в ambient-тип __aiCmNetMsgs (types/ не трогаем).
        const rec = (m as any);
        if (!rec || typeof rec.text !== 'string') return;
        const sections = (typeof rec.sections === 'string') ? rec.sections : '';
        // Секции дописываются ПОСЛЕ _cleanText: иначе он схлопнет переводы
        // строк в теле markdown-файла (plan-aistudio-files.md §4).
        const content = this._cleanText(rec.text) + sections;
        if (content.length === 0) return;
        messages.push({ role: (rec.role === 'assistant' || rec.role === 'model') ? 'assistant' : 'user', content });
      });
      return messages;
    } catch (error) {
      debugLog('error', '[AistudioAdapter] Ошибка чтения сетевой истории:', error);
      return [];
    }
  }

  /**
   * Пик истории из sessionStorage (v2.0.34): после схлопывания виртуализированной
   * ленты DOM короче уже виденного снимка. core/content.js пишет пик в
   * ai_cm_aistudio_history_<convId> ({ v, href, msgs, count, ... }) — читаем его
   * только для ТЕКУЩЕГО пути (SPA-гард, как у _netMessages) и только как фолбэк.
   */
  _domPeakMessages(): Message[] {
    try {
      const storage = (typeof sessionStorage !== 'undefined' && sessionStorage)
        ? sessionStorage
        : ((typeof window !== 'undefined' && window && window.sessionStorage) ? window.sessionStorage : null);
      if (!storage) return [];
      const here = String((window.location && window.location.pathname) || '');
      const m = /\/prompts\/([^\/?#]+)/.exec(here);
      if (!m || !m[1]) return [];
      const raw = storage.getItem('ai_cm_aistudio_history_' + m[1]);
      if (!raw) return [];
      const cached = JSON.parse(raw);
      if (!cached || cached.v !== 1 || !Array.isArray(cached.msgs) || cached.msgs.length === 0) return [];
      // Запись обязана относиться к текущему пути, а не к прошлому чату (SPA).
      const there = String(cached.href || '');
      if (there && typeof URL === 'function') {
        let therePath = there; try { therePath = new URL(there).pathname; } catch (eUrl) { therePath = there; }
        var aiCmNormPromptPath = function (p: string) { var m = String(p || '').match(/(?:^|\/)prompts\/([A-Za-z0-9_-]+)/); return m ? ('prompts/' + m[1]) : String(p || ''); };
        if (therePath && here && aiCmNormPromptPath(therePath) !== aiCmNormPromptPath(here)) return [];
      }

      const messages: Message[] = [];
      Array.prototype.forEach.call(cached.msgs, (msg) => {
        // Пик истории — тот же формат, что и сетевой снимок: sections/files
        // не входят в ambient-тип, поэтому локальный any-каст.
        const rec = (msg as any);
        if (!rec || typeof rec.text !== 'string') return;
        const sections = (typeof rec.sections === 'string') ? rec.sections : '';
        const content = this._cleanText(rec.text) + sections;
        if (content.length === 0) return;
        messages.push({ role: (rec.role === 'assistant' || rec.role === 'model') ? 'assistant' : 'user', content });
      });
      return messages;
    } catch (error) {
      debugLog('error', '[AistudioAdapter] Ошибка чтения пика истории:', error);
      return [];
    }
  }

  /**
   * Текст узла реплики. innerText предпочтителен (видимый текст, как в браузере);
   * textContent — фолбэк для окружений без innerText (jsdom, песочницы тестов).
   */
  _readNodeText(node: Element): string {
    try {
      // innerText объявлен только у HTMLElement, а JSDoc-тип параметра — Element
      // (node приходит из querySelectorAll по ms-cmark-node): приводим тип, не меняя рантайм.
      const inner = ((node as HTMLElement)).innerText;
      if (typeof inner === 'string' && inner.length > 0) return inner;
      return typeof node.textContent === 'string' ? node.textContent : '';
    } catch (error) {
      debugLog('error', '[AistudioAdapter] Ошибка чтения текста узла:', error);
      return '';
    }
  }

  /**
   * Вложенный ли узел: у него есть предок ms-cmark-node (текст уже учтён предком).
   */
  _isNestedNode(node: Element): boolean {
    try {
      const parent = node && node.parentElement;
      if (!parent || typeof parent.closest !== 'function') return false;
      return parent.closest('ms-cmark-node') !== null;
    } catch (error) {
      debugLog('error', '[AistudioAdapter] Ошибка проверки вложенности:', error);
      return false;
    }
  }

  /**
   * Реплика пользователя? В AI Studio её единственный признак — класс user-chunk.
   */
  _isUserChunk(node: Element): boolean {
    try {
      return !!(node && node.classList && node.classList.contains('user-chunk'));
    } catch (error) {
      debugLog('error', '[AistudioAdapter] Ошибка чтения classList:', error);
      return false;
    }
  }

  /**
   * BIG-04 (2.1.5): один ответ AI Studio = один assistant-блок.
   * Платформа рендерит ответ несколькими ms-cmark-node (сегменты/слои) без user между
   * ними — склеиваем подряд идущие assistant-сообщения разделителем '\n\n'.
   */
  _mergeAssistantRuns(messages: Message[]): Message[] {
    if (!Array.isArray(messages) || messages.length === 0) return messages;
    const out: Message[] = [];
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (!m || typeof m.content !== 'string') continue;
      const prev = out.length ? out[out.length - 1] : null;
      if (prev && prev.role === 'assistant' && m.role === 'assistant') {
        prev.content = prev.content + '\n\n' + m.content;
      } else {
        out.push({ role: m.role, content: m.content });
      }
    }
    return out;
  }

  /**
   * BIG-17 (2.1.5): модель AI Studio из DOM. В Run settings печатается slug отдельной
   * строкой (`gemini-4-hydrogen`) под человекочитаемым именем — берём ЛИСТОВОЙ узел,
   * весь текст которого похож на slug. Сеть остаётся вторым источником.
   *
   * D4 (2026-12-11): сначала — кнопка выбора модели Run settings (`aria-label`
   * вида «Gemini 3.8 Flash gemini-3.8-flash …»), затем прежний листовой скан.
   * Скрытые узлы (закрытые меню, неактивные вкладки) пропускаются: после SPA-перехода
   * их slug иначе мог опередить реальную модель. В песочницах без layout (jsdom)
   * фильтр отключается — поведение прежних тестов сохраняется.
   */
  _modelSlugFromDom(): string {
    try {
      const buttons = document.querySelectorAll('button[aria-label]');
      for (let i = 0; i < buttons.length && i < 400; i++) {
        const el = buttons[i];
        const label = String(el.getAttribute('aria-label') || '');
        const m = label.match(/\b(gemini-[a-z0-9][a-z0-9.-]{1,40})\b/i);
        if (m && this._modelNodeVisible(el)) return m[1].toLowerCase();
      }
      const nodes = document.querySelectorAll('span, div');
      for (let i = 0; i < nodes.length && i < 3000; i++) {
        const el = nodes[i];
        if (el.children && el.children.length > 0) continue;
        if (!this._modelNodeVisible(el)) continue;
        const t = String(el.textContent || '').trim();
        if (!t || t.length > 48) continue;
        const m = t.match(/^(gemini-[a-z0-9][a-z0-9.-]{1,40})$/i);
        if (m) return m[1].toLowerCase();
      }
    } catch (e) { return ''; }
    return '';
  }

  /**
   * Узел реально виден? Нужен только как фильтр для slug-скана.
   * Без layout-информации (jsdom/песочницы) считаем видимым: иначе прежние
   * unit-тесты на разметку без стилей перестали бы находить модель.
   */
  _modelNodeVisible(el: Element): boolean {
    try {
      const doc = document.body;
      const docRect = (doc && typeof (doc as any).getBoundingClientRect === 'function')
        ? (doc as any).getBoundingClientRect() : null;
      const noLayoutInfo = !docRect || (docRect.width === 0 && docRect.height === 0);
      if (noLayoutInfo) return true;
      const rect = (typeof (el as any).getBoundingClientRect === 'function')
        ? (el as any).getBoundingClientRect() : null;
      return !!(rect && (rect.width > 0 || rect.height > 0));
    } catch (e) { return true; }
  }
}

// Экспортируем для использования в других скриптах
if (typeof module !== 'undefined' && module.exports) {
  module.exports = AistudioAdapter;
}
