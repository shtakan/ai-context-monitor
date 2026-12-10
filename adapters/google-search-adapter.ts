// ===== O-45: КОД-БЛОКИ (окна кода python/js) в DOM-пути адаптера =====
// Типизация (шаг 4 Фазы 1): формы — из types/adapter.d.ts. Литеральный `import type`
// невозможен (файл — классический скрипт контента плюс склейка исходника в
// new Function()/eval песочницами тестов), поэтому типы подключены JSDoc-ссылкой import().

/**
 * Узлы ответа, которые вернёт парсер: ровно то, что later-код умеет обходить
 * (for по длине + gsaAnswerText от Element).
 */
type GsaAnswerNodes = NodeListOf<Element> | Element[];

// Единственный источник правды — utils/google-search-folwr-parser.js (renderCodeBlock /
// answerTextOf / answerDomNodes): сетевой путь, DOM-добор перехватчика и DOM-путь адаптера
// обязаны давать ОДИН и тот же текст по коду, поэтому собственных правил адаптер не держит
// (тот же паттерн ленивого резолва общего хелпера, что у Qwen-адаптера в O-37). Хелпер
// резолвится лениво, на каждом вызове:
//   1) общий ISOLATED-мир — window.GoogleFolwrUtils (парсер загружен в этот мир);
//   2) Node-путь (require) — тесты и Node-песочницы;
//   3) ничего из этого нет → поведение ровно как до O-45: .n6owBd.awi2gc + голый textContent.

/**
 * Используемая поверхность общего хелпера рендера ответов AI-режима
 * (в бою — window.GoogleFolwrUtils; см. строки проверок выше).
 */
interface GsaFolwrUtils {
  /** Текст узла ответа общим рендером парсера. */
  answerTextOf(el: Element): string;
  /** Узлы ответа общим отбором парсера. */
  answerDomNodes(root: Document | Element): GsaAnswerNodes;
  /** BUG-G: вопрос A-only хода из DOM-пузыря (эхо h3.iMqumd — валидатор пары). */
  resolveUserQuestionForTurn?(doc: Document, turnEl: Element): string | null;
}

/**
 * Ленивый резолв общего хелпера рендера ответов AI-режима: общий мир, затем
 * Node-путь (require), иначе null.
 *
 * Тип global-а — `GoogleFolwrUtilsApi` из utils/google-search-folwr-parser
 * (см. types/globals.d.ts); здесь — узкий срез, который реально вызывает адаптер.
 */
function gsaFolwrUtils(): GsaFolwrUtils | null {
  try {
    if (typeof window !== 'undefined' && window.GoogleFolwrUtils &&
        typeof window.GoogleFolwrUtils.answerTextOf === 'function' &&
        typeof window.GoogleFolwrUtils.answerDomNodes === 'function') {
      return window.GoogleFolwrUtils;
    }
  } catch (e) { }
  try {
    if (typeof require === 'function') {
      var mod = require('../utils/google-search-folwr-parser.ts');
      if (mod && typeof mod.answerTextOf === 'function' && typeof mod.answerDomNodes === 'function') {
        return mod;
      }
    }
  } catch (e2) { }
  return null;
}

// Текст узла ответа общим рендером парсера (код-окна → ```lang … ```); без хелпера — прежний
// textContent, то есть байты DOM-пути не меняются.
/**
 * Текст узла ответа общим рендером парсера (код-окна → ```lang … ```); без хелпера —
 * прежний textContent клона без script/style/button/svg.
 */
function gsaAnswerText(el: Element): string {
  var util = gsaFolwrUtils();
  if (util) {
    try { return String(util.answerTextOf(el) || ''); } catch (e) { swallowSoft(e, 'adapter:google-search:answerText'); }
  }
  try {
    var clone = (el.cloneNode(true) as Element);
    clone.querySelectorAll('script, style, button, svg').forEach(function(n) { n.remove(); });
    return String(clone.textContent || '');
  } catch (e2) { return ''; }
}

/**
 * Узлы ответа общим отбором парсера (чанки прозы + самостоятельные код-окна между
 * ними); без хелпера — только чанки .n6owBd.awi2gc, как раньше.
 */
function gsaAnswerNodes(root: Document | Element): GsaAnswerNodes {
  var util = gsaFolwrUtils();
  if (util) {
    try {
      var nodes = util.answerDomNodes(root);
      if (nodes) return nodes;
    } catch (e) { swallowSoft(e, 'adapter:google-search:answerNodes'); }
  }
  try { return root.querySelectorAll('.n6owBd.awi2gc'); } catch (e2) { return []; }
}

class GoogleSearchAdapter extends BaseAdapter {
  /** Последняя модель из сетевого ответа (событие ai-cm-full-history). */
  _lastNetworkModel: string;
  /** Антиспам: последнее N в «Извлечено N сообщений». */
  _lastExtractedCount: number | null;
  /** O-45 (диагностика): антиспам строки структуры код-блока. */
  _lastCodeBlockSig: string | null;

  constructor() {
    super();
    this.siteName = 'google_search';
    this._lastNetworkModel = '';
    this._lastExtractedCount = null; // антиспам: последнее N в «Извлечено N сообщений»
    this._lastCodeBlockSig = null;   // O-45 (ДИАГНОСТИКА): антиспам строки структуры код-блока
    console.log('[GoogleSearchAdapter] Инициализирован (v2: AI-режим)');

    if (typeof window !== 'undefined') {
      var self = this;
      try {
        window.addEventListener('ai-cm-full-history', function (ev) {
          // detail есть только у CustomEvent, а addEventListener типизирует аргумент
          // как Event (TS2339) — сужаем форму через промежуточную переменную, сохраняя
          // прежнюю null-защиту (событие без detail обязано остаться безопасным).
          var evt = (ev as CustomEvent);
          var detail = evt && evt.detail;
          if (detail && detail.modelSlug) {
            self._lastNetworkModel = detail.modelSlug;
          }
        });
        // handshake: сигналим перехватчику (MAIN world), что content.js уже подписан на ai-cm-full-history
        window.dispatchEvent(new CustomEvent('ai-cm-google-search-ready'));
      } catch (e) {}
    }
  }

  /**
   * Находимся ли мы на странице диалога AI-режима: есть turn-контейнеры,
   * блок ответа aimfl или поле ввода.
   */
  isOnDialogPage(): boolean {
    var hasTurns = document.querySelector('[data-scope-id="turn"]') !== null;
    var hasAimfl = document.querySelector('[data-subtree="aimfl"]') !== null;
    var hasInput = document.querySelector('textarea, [contenteditable="true"]') !== null;
    var result = hasTurns || hasAimfl || hasInput;
    debugLog('log', '[GoogleSearchAdapter] Страница диалога: ' + result);
    return result;
  }

  /**
   * Ходы диалога: вопрос из заголовка turn'а, ответ — блоки ответа, отнесённые к
   * тому же turn'у. Пустые вопросы/ответы пропускаются; при ошибке — пустой массив.
   */
  extractMessages(): Message[] {
    try {
      var turns = document.querySelectorAll('[data-scope-id="turn"]');
      if (!turns || turns.length === 0) {
        debugLog('log', '[GoogleSearchAdapter] Turn-контейнеров не найдено');
        return [];
      }

      // Собираем вопросы из h2.iMqumd внутри turn'ов

      var questions: (string|null)[] = [];
      for (var i = 0; i < turns.length; i++) {
        var h2 = turns[i].querySelector('h2.iMqumd');
        var qText = null;
        if (h2) {
          // Подпись локализована: ru/en — в кавычках, de — без них (de-DE-снимок: 6/6).
          var raw = h2.textContent.trim();
          var match = raw.match(/^(?:Вы сказали|You said|You asked):\s*"([\s\S]*)"$/) ||
            raw.match(/^Du hast Folgendes (?:gesagt|gesendet):\s*([\s\S]*)$/);
          if (match) {
            qText = match[1].trim();
          } else { qText = raw; }
        } else {
          // BUG-G: A-only ход — h2.iMqumd нет, вопрос остался только в DOM-пузыре.
          // Берём его общим хелпером парсера (своей копии алгоритма адаптер не держит,
          // как и у отбора/рендера узлов ответа); без хелпера — прежнее null.
          var util = gsaFolwrUtils();
          if (util && typeof util.resolveUserQuestionForTurn === 'function') {
            try { qText = util.resolveUserQuestionForTurn(document, turns[i]); } catch (e) { qText = null; }
          }
        }
        questions.push(qText);
      }

      // Распределяем блоки .n6owBd.awi2gc по turn'ам

      var answerBlocks: string[][] = [];
      for (var ti = 0; ti < turns.length; ti++) {
        answerBlocks[ti] = [];
      }

      // O-45: узлы ответа — чанки прозы + САМОСТОЯТЕЛЬНЫЕ код-окна между ними (общий отбор
      // парсера answerDomNodes), текст узла — общим рендером answerTextOf: окно кода уезжает
      // в ```lang\n<код>\n``` целиком. Без доступного хелпера — прежний путь (только
      // .n6owBd.awi2gc и голый textContent), байты DOM-пути не меняются.
      var blocks = gsaAnswerNodes(document);
      for (var b = 0; b < blocks.length; b++) {
        var block = blocks[b];
        var assignedIdx = -1;
        for (var ti2 = 0; ti2 < turns.length; ti2++) {
          if (turns[ti2].compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) {
            assignedIdx = ti2;
          } else {
            break;
          }
        }
        if (assignedIdx >= 0 && assignedIdx < turns.length) {
          // gsaAnswerNodes отдаёт NodeList|Element[] — узлы ответа всегда элементы.
          var blockText = gsaAnswerText(((block as unknown) as Element)).trim();
          if (blockText) {
            answerBlocks[assignedIdx].push(blockText);
          }
        }
      }

      // O-45 (ДИАГНОСТИКА, только измерение): структура ПЕРВОГО найденного код-блока Gemini.
      // Гейт — aiCmDebug (utils/debug.ts: aiCmDiagOn/aiCmDiagLine, тот же ISOLATED-мир).
      // Печатается ОДИН раз на блок (антиспам: extractMessages зовётся в цикле оценки токенов),
      // только ЧИТАЕТ DOM: извлечение текста, байты экспорта, пороги и латчи не меняются.
      // В срез-песочницах тестов хелперов гейта нет — вызовы защищены typeof-гардом.
      try {
        if (typeof aiCmDiagOn === 'function' && aiCmDiagOn() && typeof aiCmDiagLine === 'function') {
          var codeSels = ['.n6owBd.awi2gc pre', '.n6owBd.awi2gc code',
            '[data-subtree="aimfl"] pre', '[data-subtree="aimfl"] code', 'pre', 'code'];
          var codeEl = null, codeVia = '';
          for (var cs = 0; cs < codeSels.length && !codeEl; cs++) {
            codeEl = document.querySelector(codeSels[cs]);
            if (codeEl) codeVia = codeSels[cs];
          }
          var codeSig = codeEl
            ? (codeVia + '|' + codeEl.tagName + '|' + String(codeEl.className || '') + '|' + codeEl.textContent.length)
            : 'none';
          if (codeSig !== this._lastCodeBlockSig) {
            this._lastCodeBlockSig = codeSig;
            if (!codeEl) {
              aiCmDiagLine('gsa-code-block', { found: 0, via: '(нет)', blocks: blocks.length, turns: turns.length });
            } else {
              var codeParent = codeEl.parentElement;
              aiCmDiagLine('gsa-code-block', {
                found: 1,
                via: codeVia,
                tag: codeEl.tagName,
                cls: String(codeEl.className || '').slice(0, 120),
                childs: codeEl.childNodes.length,
                textLen: codeEl.textContent.length,
                parentTag: (codeParent && codeParent.tagName) || '',
                parentCls: (codeParent && String(codeParent.className || '').slice(0, 120)) || '',
                // outerHTML.slice(0,500); переводы строк схлопнуты, чтобы строка лога осталась одной
                html500: String(codeEl.outerHTML || '').replace(/\s+/g, ' ').slice(0, 500)
              });
            }
          }
        }
      } catch (eCodeBlock) { }

      // Собираем ответы

      var answers: (string|null)[] = [];
      for (var ti3 = 0; ti3 < turns.length; ti3++) {
        var joined = answerBlocks[ti3].length > 0 ? answerBlocks[ti3].join('\n\n') : null;
        // Фолбэк: [data-subtree="aimfl"] по индексу
        if (!joined) {
          var allAimfl = document.querySelectorAll('[data-subtree="aimfl"]');
          if (allAimfl[ti3]) {
            var aimText = allAimfl[ti3].textContent.trim();
            if (aimText) joined = aimText;
          }
        }
        answers.push(joined);
      }

      // Формируем сообщения: user → assistant, по порядку

      var messages: Message[] = [];
      for (var k = 0; k < Math.min(questions.length, answers.length); k++) {
        const question = questions[k];
        if (question) {
          messages.push({ role: 'user', content: question });
        }
        const answer = answers[k];
        if (answer) {
          messages.push({ role: 'assistant', content: answer });
        }
      }

      // Антиспам: печатаем только при изменении N сообщений.
      if (messages.length !== this._lastExtractedCount) {
        this._lastExtractedCount = messages.length;
        debugLog('log', '[GoogleSearchAdapter] Извлечено ' + messages.length + ' сообщений');
      }
      return messages;
    } catch (error) {
      debugLog('error', '[GoogleSearchAdapter] Ошибка:', error);
      return [];
    }
  }

  /**
   * Полный текст диалога: содержимое ходов, склеенное переводом строки.
   */
  getFullDialogText(): string {
    return this.extractMessages().map(function(msg) { return msg.content; }).join('\n');
  }

  /**
   * Модель: ТОЛЬКО из сети (активный/пассивный ответ, detail.modelSlug), иначе ''.
   * DOM-догадка сознательно не возвращается — см. комментарий в теле метода.
   */
  detectModel(): string {
    // Модель берём ТОЛЬКО из сети (активный/пассивный ответ, detail.modelSlug).
    // Дефект: раньше фолбэк отдавал DOM-догадку gemini-2.5-flash, хотя в сети
    // ходит 1.5-pro/1.5-flash. Для GSA 2.5-flash не возвращаем никогда.
    if (this._lastNetworkModel) return this._lastNetworkModel;
    return '';
  }
}

// Экспорт для direct-import unit-тестов: в браузере `module` нет — guard не срабатывает,
// classic-скрипт и общая лексическая область content-бандла не меняются.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = GoogleSearchAdapter;
}