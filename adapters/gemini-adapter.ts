/**
 * Адаптер для Gemini (gemini.google.com).
 *
 * Типизация (шаг 4 Фазы 1): формы — из types/adapter.d.ts. Литеральный `import type`
 * невозможен (файл — классический скрипт контента плюс склейка исходника в
 * new Function() песочницами тестов), поэтому типы подключены JSDoc-ссылкой import().
 */

class GeminiAdapter extends BaseAdapter {
  /** Модель по умолчанию (наследуется AistudioAdapter). */
  defaultModel: string;

  constructor() {
    super();
    this.siteName = 'gemini';
    this.defaultModel = 'Gemini 2.5 Pro';
    debugLog('log', '[GeminiAdapter] Инициализирован');
  }

  /**
   * Находимся ли мы на диалоге (контейнер диалога ИЛИ поле ввода).
   */
  isOnDialogPage(): boolean {
    try {
      const hasMessages = document.querySelector('.conversation-container') !== null;
      const hasInput = document.querySelector('rich-textarea, .input-area') !== null;
      const result = hasMessages || hasInput;
      debugLog('log', `[GeminiAdapter] isOnDialogPage: ${result}`);
      return result;
    } catch (error) {
      debugLog('error', '[GeminiAdapter] Ошибка в isOnDialogPage:', error);
      return false;
    }
  }

  /**
   * Ходы диалога: сперва по turn-контейнерам, при пустом результате — общий запасной
   * отбор по классам/дата-атрибутам роли. При ошибке — пустой массив.
   */
  extractMessages(): Message[] {
    try {

      const messages: Message[] = [];

      const turnContainers = document.querySelectorAll('turn-container, .turn-container, [data-turn]');

      debugLog('log', `[GeminiAdapter] Найдено turn-контейнеров: ${turnContainers.length}`);

      if (turnContainers.length > 0) {
        turnContainers.forEach((turn, index) => {
          try {
            const userMessage = turn.querySelector('.user-query, [data-role="user"], .user-turn .query-text');
            if (userMessage) {
              const content = this._cleanText(userMessage.textContent);
              if (content.length > 0) {
                messages.push({ role: 'user', content });
              }
            }

            const assistantMessage = turn.querySelector('.model-response, [data-role="model"], .response-content, .assistant-turn .markdown');
            if (assistantMessage) {
              const content = this._cleanText(assistantMessage.textContent);
              if (content.length > 0) {
                messages.push({ role: 'assistant', content });
              }
            }
          } catch (turnError) {
            debugLog('error', `[GeminiAdapter] Ошибка обработки turn #${index}:`, turnError);
          }
        });
      }

      if (messages.length === 0) {
        debugLog('log', '[GeminiAdapter] Использую запасной метод поиска сообщений');

        const userMessages = document.querySelectorAll('.user-query, .query-text, [data-role="user"]');
        userMessages.forEach(msg => {
          const content = this._cleanText(msg.textContent);
          if (content.length > 0) {
            messages.push({ role: 'user', content });
          }
        });

        const assistantMessages = document.querySelectorAll('.model-response, .response-content, [data-role="model"]');
        assistantMessages.forEach(msg => {
          const content = this._cleanText(msg.textContent);
          if (content.length > 0) {
            messages.push({ role: 'assistant', content });
          }
        });
      }

      debugLog('log', `[GeminiAdapter] Всего извлечено сообщений: ${messages.length}`);
      return messages;

    } catch (error) {
      debugLog('error', '[GeminiAdapter] Ошибка в extractMessages:', error);
      return [];
    }
  }

  /**
   * Модель: из DOM (.model-name и т.п.), затем localStorage, затем this.defaultModel.
   */
  detectModel(): string {
    try {
      const modelIndicator = document.querySelector('.model-name, .current-model, [aria-label*="model"]');

      if (modelIndicator) {
        const modelText = modelIndicator.textContent.trim();
        debugLog('log', `[GeminiAdapter] Обнаружена модель: ${modelText}`);
        return modelText || '';
      }

      const savedModel = localStorage.getItem('gemini-selected-model');
      if (savedModel) {
        debugLog('log', `[GeminiAdapter] Модель из localStorage: ${savedModel}`);
        return savedModel;
      }

      debugLog('log', '[GeminiAdapter] модель не определена — отдаю пусто (решит content)');
      return '';

    } catch (error) {
      debugLog('error', '[GeminiAdapter] Ошибка в detectModel:', error);
      return '';
    }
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
  module.exports = GeminiAdapter;
}