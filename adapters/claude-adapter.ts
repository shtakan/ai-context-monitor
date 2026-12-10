/**
 * Адаптер для Claude (claude.ai).
 * Основной источник данных — сетевой перехватчик (core/claude-intercept.js).
 * DOM-адаптер — запасной (страховка).
 *
 * Типизация (шаг 4 Фазы 1): формы — из types/adapter.d.ts. Литеральный `import type`
 * невозможен (файл — классический скрипт контента плюс склейка исходника в
 * new Function() песочницами тестов), поэтому типы подключены JSDoc-ссылкой import().
 */

class ClaudeAdapter extends BaseAdapter {
  /** Модель по умолчанию (фолбэк detectModel). */
  defaultModel: string;
  /** Последняя модель из сетевого ответа (событие ai-cm-full-history). */
  _lastNetworkModel: string;
  /** Антиспам строки «модель из сети» в консоли. */
  _modelLogSent: boolean;
  /** Разговор, для которого уже пояснили пустой DOM (v2.0.34). */
  _stubLogConvId: string;

  constructor() {
    super();
    this.siteName = 'claude';
    this.defaultModel = 'claude-sonnet-4-6';
    debugLog('debug', '[ClaudeAdapter] Инициализирован');

    // Последняя модель из сетевого ответа (заполняется событием из перехватчика)
    this._lastNetworkModel = '';
    this._modelLogSent = false;
    // v2.0.34: разговор, для которого уже пояснили пустой DOM (анти-спам при emit).
    this._stubLogConvId = '';

    // Слушаем модель из сетевого перехватчика
    if (typeof window !== 'undefined') {
      var self = this;
      try {
        window.addEventListener('ai-cm-full-history', function (ev) {
          // detail есть только у CustomEvent, а addEventListener типизирует аргумент
          // как Event (TS2339) — сужаем форму через промежуточную переменную, сохраняя
          // прежнюю null-защиту (событие без detail обязано остаться безопасным).
          var evt = (ev as CustomEvent);
          var detail = evt && evt.detail;
          if (detail && detail.modelSlug && self.siteName === 'claude') {
            self._lastNetworkModel = detail.modelSlug;
          }
        });
      } catch (e) {}
    }
  }

  /**
   * Находимся ли мы на диалоге claude.ai (хост + префикс пути /chat/).
   */
  isOnDialogPage(): boolean {
    try {
      var host = window.location.hostname;
      var path = window.location.pathname;
      var result = host === 'claude.ai' && path.indexOf('/chat/') === 0;
      debugLog('debug', '[ClaudeAdapter] isOnDialogPage: ' + result);
      return result;
    } catch (error) {
      debugLog('error', '[ClaudeAdapter] Ошибка в isOnDialogPage:', error);
      return false;
    }
  }

  /**
   * Запасной DOM-парсинг: всегда пустой (основной источник — сеть).
   */
  extractMessages(): Message[] {
    // Запасной DOM-парсинг. Селекторы claude.ai нестабильны (React, нет data-testid).
    // Основной источник — сеть (core/claude-intercept.js).
    // v2.0.34: пустой массив — штатное поведение, поэтому debug и один раз на разговор.
    var stubConvId = '';
    try {
      stubConvId = (typeof getCurrentConvId === 'function' ? getCurrentConvId() : '') ||
        (window.location && window.location.pathname) || '';
    } catch (eStub) { stubConvId = ''; }
    if (stubConvId !== this._stubLogConvId) {
      this._stubLogConvId = stubConvId;
      debugLog('debug', '[ClaudeAdapter] extractMessages: возвращаю пустой массив (основной источник — сеть)');
    }
    return [];
  }

  /**
   * Модель: сначала последняя из сети (точнее), иначе this.defaultModel.
   */
  detectModel(): string {
    try {
      // Модель из последнего сетевого ответа (наиболее точный источник)
      if (this._lastNetworkModel) {
        if (!this._modelLogSent) {
          this._modelLogSent = true;
          debugLog('debug', '[ClaudeAdapter] модель из сети: ' + this._lastNetworkModel);
        }
        return this._lastNetworkModel;
      }
    } catch (e) {}

    return this.defaultModel;
  }

  /**
   * Нормализация текста хода (схлопывание пробелов и пустых строк).
   */
  _cleanText(text: string): string {
    if (!text) return '';
    return text
      .replace(/\s+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
}

// Экспорт для direct-import unit-тестов: в браузере `module` нет — guard не срабатывает,
// classic-скрипт и общая лексическая область content-бандла не меняются.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = ClaudeAdapter;
}