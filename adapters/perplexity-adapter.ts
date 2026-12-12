/**
 * Адаптер для Perplexity (perplexity.ai).
 * Основной источник данных — сетевой перехватчик (core/perplexity/intercept.js).
 * DOM-адаптер — запасной (страховка).
 *
 * Типизация (шаг 4 Фазы 1): формы — из types/adapter.d.ts. Литеральный `import type`
 * невозможен (файл — классический скрипт контента плюс склейка исходника в
 * new Function() песочницами тестов), поэтому типы подключены JSDoc-ссылкой import().
 */

class PerplexityAdapter extends BaseAdapter {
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
    this.siteName = 'perplexity';
    this.defaultModel = 'turbo';
    debugLog('debug', '[PerplexityAdapter] Инициализирован');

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
          if (detail && detail.modelSlug && self.siteName === 'perplexity') {
            self._lastNetworkModel = detail.modelSlug;
          }
        });
      } catch (e) {}
    }
  }

  /**
   * Находимся ли мы на диалоге perplexity.ai (хост + префикс /search/, /thread/
   * или новый /session/).
   */
  isOnDialogPage(): boolean {
    try {
      var host = window.location.hostname;
      var path = window.location.pathname;
      // v2.0.35: /session/<uuid> — живая форма диалога на приёмке; без неё адаптер
      // считал страницу не-диалогом (бейдж «—», автоэкспорт не взводился).
      var result = (host === 'www.perplexity.ai' || host === 'perplexity.ai') &&
        (path.indexOf('/search/') === 0 || path.indexOf('/thread/') === 0 || path.indexOf('/session/') === 0);
      debugLog('debug', '[PerplexityAdapter] isOnDialogPage: ' + result);
      return result;
    } catch (error) {
      debugLog('error', '[PerplexityAdapter] Ошибка в isOnDialogPage:', error);
      return false;
    }
  }

  /**
   * Запасной DOM-парсинг: всегда пустой (основной источник — сеть).
   */
  extractMessages(): Message[] {
    // Запасной DOM-парсинг. Основной источник — сеть (core/perplexity/intercept.js).
    // v2.0.34: пустой массив — штатное поведение, поэтому debug и один раз на разговор.
    var stubConvId = '';
    try {
      stubConvId = (typeof getCurrentConvId === 'function' ? getCurrentConvId() : '') ||
        (window.location && window.location.pathname) || '';
    } catch (eStub) { stubConvId = ''; }
    if (stubConvId !== this._stubLogConvId) {
      this._stubLogConvId = stubConvId;
      debugLog('debug', '[PerplexityAdapter] extractMessages: возвращаю пустой массив (основной источник — сеть)');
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
          debugLog('debug', '[PerplexityAdapter] модель из сети: ' + this._lastNetworkModel);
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
  module.exports = PerplexityAdapter;
}