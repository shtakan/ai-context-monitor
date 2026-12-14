/**
 * Типы адаптера сайта (предметная область adapters/).
 *
 * Формы выведены из adapters/base-adapter.js: свойства конструктора и публичные методы
 * BaseAdapter. Внутренние underscore-хелперы (_getTextContent, _safeQuerySelector,
 * _safeQuerySelectorAll) — деталь реализации базового класса, в контракт не входят.
 *
 * Важно: extractMessages() возвращает ExtractedMessage (поле content), а не нормализованный
 * Message из types/message.d.ts (поле text) — это разные формы, поэтому импорта здесь нет.
 */

/** Сообщение в форме адаптера: возвращается BaseAdapter.extractMessages(). */
export interface ExtractedMessage {
  role: string;
  content: string;
}

/**
 * Сигнал платформы «контекст заполнен» (баннер/алерт), независимый от нашей
 * оценки токенов. `active=false` — сигнала нет; `reason` — машинная метка.
 */
export interface ContextSaturation {
  active: boolean;
  reason: string;
}

/** Публичный интерфейс адаптера сайта (паттерн Strategy). */
export interface Adapter {
  /** Название сайта (BaseAdapter: 'base', переопределяется в наследниках). */
  siteName: string;

  /** Селектор контейнера с диалогами. */
  dialogContainerSelector: string;

  /** Селектор сообщений пользователя. */
  userMessageSelector: string;

  /** Селектор сообщений модели. */
  modelMessageSelector: string;

  /** Находимся ли мы на странице диалога этого сайта. */
  isOnDialogPage(): boolean;

  /** Извлекает все сообщения из диалога. */
  extractMessages(): ExtractedMessage[];

  /**
   * Снимок сообщений для валидации сетевой базы (Gemini).
   * Optional: адаптеры без отдельного снимка не обязаны его реализовывать.
   */
  snapshotMessages?(): ExtractedMessage[];

  /**
   * Число сообщений в диалоге для путей, которым НЕ нужен текст.
   * База — extractMessages().length (полный обход). Наследники с дешёвым счётчиком
   * переопределяют (Qwen: countMessageNodes()); такое число — приближение СВЕРХУ:
   * служебные/пустые узлы могут считаться. Точное число для отображаемых метрик берётся
   * из baseCount/aiCmAdapterBaseCount, а count годится для «есть ли сообщения» и диагностики.
   */
  countMessages(): number;

  /** Собирает полный текст диалога для оценки токенов. */
  getFullDialogText(): string;

  /** Количество сообщений в диалоге. */
  getMessageCount(): number;

  /** Название модели ИИ по DOM (если возможно) или null. */
  detectModel(): string | null;

  /** Сигнал платформы «контекст заполнен»; null/undefined — адаптер не умеет. */
  detectContextSaturation?(): ContextSaturation | null;

  /** Текст последней отрендеренной реплики ассистента (DOM-перекрытие хвоста). */
  getLastAssistantText?(): string;

  /** Видимые реплики ленты (DOM-дополнение, когда сеть ещё без ответа). */
  getVisibleMessages?(): Array<{ role: string; text: string }>;
}
