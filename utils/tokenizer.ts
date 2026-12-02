/**
 * Приблизительный токенизатор для оценки количества токенов в тексте.
 *
 * Production-модель — линейная калибровка v3 по 18 живым замерам Gemini
 * countTokens (2026-11-24): 9 обычных чатов, полный Unicode-чат, 4 табличных
 * и 4 чата с высокой долей кириллицы.
 *
 *   tokens = cyr / 3.58
 *          + latin / 4.611
 *          + digit / 0.8045
 *          + punct * 0.78665
 *          + cjk / 1.8
 *          + other * 1.07511
 *
 * Свободный член 0: с CONST=-7.43 короткие тексты уходили в ноль.
 * Округление одно — в конце (никакого per-run Math.ceil).
 *
 * Точность на 18 точках: MAPE 3.08 %, max 7.38 %, LOO max 7.69 %.
 * Старая эвристика (3.3 / 4 / 3 / 0.43 + per-run ceil) давала MAPE 12.42 %,
 * max 44.18 % — в основном из-за плотных таблиц.
 *
 * Высококириллическая проза неоднородна (3.6–4.0 символа/токен), поэтому
 * на отдельных чатах возможен уход до ~8 %. Это осознанный компромисс:
 * таблицы и смешанные чаты выигрывают радикально.
 *
 * Пины: tests/tokenizer-v3-calibration.test.js (18 точек),
 * tests/tokenizer-cyrillic-calibration.test.js (живой замер 112 854),
 * tests/o23-tokens-calibration.test.js (O-23 fallback/инварианты).
 */

export const TOKENIZER_V3 = {
  CYRILLIC_CHARS_PER_TOKEN: 3.58,
  LATIN_CHARS_PER_TOKEN: 4.611,
  DIGIT_CHARS_PER_TOKEN: 0.8045,
  PUNCT_TOKENS_PER_CHAR: 0.78665,
  CJK_CHARS_PER_TOKEN: 1.8,
  OTHER_TOKENS_PER_CHAR: 1.07511,
  CONST_TOKENS: 0
} as const;

/** Агрегаты классов символов для линейной модели. */
export interface TokenizerFeatureCounts {
  cyr: number;
  latin: number;
  digit: number;
  cjk: number;
  punct: number;
  other: number;
}

/** Линейная оценка токенов по агрегатам классов (чистая функция). */
export function estimateTokensFromFeatures(f: TokenizerFeatureCounts): number {
  const raw =
    f.cyr / TOKENIZER_V3.CYRILLIC_CHARS_PER_TOKEN +
    f.latin / TOKENIZER_V3.LATIN_CHARS_PER_TOKEN +
    f.digit / TOKENIZER_V3.DIGIT_CHARS_PER_TOKEN +
    f.punct * TOKENIZER_V3.PUNCT_TOKENS_PER_CHAR +
    f.cjk / TOKENIZER_V3.CJK_CHARS_PER_TOKEN +
    f.other * TOKENIZER_V3.OTHER_TOKENS_PER_CHAR +
    TOKENIZER_V3.CONST_TOKENS;
  return Math.max(0, Math.ceil(raw));
}

/**
 * Белое пространство ровно в объёме JS `\s` (WhiteSpace + LineTerminator).
 * Нужен для побайтовой эквивалентности прежней regex-классификации.
 */
function isTokenizerWhitespace(code: number): boolean {
  if (code === 0x20 || (code >= 0x09 && code <= 0x0D)) return true;
  if (code === 0xA0 || code === 0x1680 || code === 0x2028 || code === 0x2029 ||
      code === 0x202F || code === 0x205F || code === 0x3000 || code === 0xFEFF) return true;
  return code >= 0x2000 && code <= 0x200A;
}

/** Пунктуация модели v3: . , ! ? ; : ( ) [ ] { } " ' « » - — */
function isTokenizerPunct(code: number): boolean {
  switch (code) {
    case 0x2E: case 0x2C: case 0x21: case 0x3F: case 0x3B: case 0x3A:
    case 0x28: case 0x29: case 0x5B: case 0x5D: case 0x7B: case 0x7D:
    case 0x22: case 0x27: case 0xAB: case 0xBB: case 0x2D: case 0x2014:
      return true;
    default:
      return false;
  }
}

/**
 * Классификация символов — ровно те же корзины, что пишет
 * `o23-calibration` в core/content.ts: полный кириллический блок,
 * CJK, ASCII-латиница/цифры, пробелы (бесплатны), пунктуация с «»/—,
 * остальное — other.
 *
 * P1 (производительность): сравнения кодов вместо regex на каждый символ.
 * На 4 МБ (история Qwen) прежняя версия стоила ~230 мс в Firefox на trace и
 * ~1 с в idle-архиве; разбиение то же — эквивалентность держит
 * tests/tokenizer-feature-equivalence.test.js (обход всех BMP-кодов против regex-оракула).
 */
export function countTokenizerFeatures(text: string): TokenizerFeatureCounts {
  const f: TokenizerFeatureCounts = { cyr: 0, latin: 0, digit: 0, cjk: 0, punct: 0, other: 0 };
  if (!text) return f;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x0400 && code <= 0x04FF) f.cyr++;
    else if ((code >= 0x4E00 && code <= 0x9FFF) || (code >= 0x3040 && code <= 0x30FF) ||
      (code >= 0xAC00 && code <= 0xD7AF)) f.cjk++;
    else if ((code >= 0x41 && code <= 0x5A) || (code >= 0x61 && code <= 0x7A)) f.latin++;
    else if (code >= 0x30 && code <= 0x39) f.digit++;
    else if (isTokenizerWhitespace(code)) continue;
    else if (isTokenizerPunct(code)) f.punct++;
    else f.other++;
  }
  return f;
}

export const Tokenizer = {
  /** Калиброванный делитель кириллицы (для фолбэка/диагностики). */
  CYRILLIC_CHARS_PER_TOKEN: TOKENIZER_V3.CYRILLIC_CHARS_PER_TOKEN,

  /** Приблизительный подсчёт токенов в тексте (production-модель v3). */
  countTokens(text: string): number {
    if (!text || text.length === 0) return 0;
    return estimateTokensFromFeatures(countTokenizerFeatures(text));
  },

  /** Агрегаты классов для диагностики/калибровки. */
  countTokenizerFeatures(text: string): TokenizerFeatureCounts {
    return countTokenizerFeatures(text);
  },

  /**
   * Оценивает токены в диалоге с учётом структуры чата:
   * текст плюс накладные расходы на форматирование сообщений.
   */
  estimateDialogTokens(dialogText: string, messageCount: number = 1): number {
    const textTokens = this.countTokens(dialogText);

    // Накладные расходы на форматирование чата (~4 токена на сообщение)
    const overhead = messageCount * 4;

    return textTokens + overhead;
  }
};

// --- Экспорт: ES-модуль (Roadmap Ph2) ----------------------------------------------
// UMD-хвост (CJS-экспорт) снят: модуль больше не classic-скрипт манифеста, его
// втягивает esbuild статическим import'ом из core/content.js. Публичный контракт:
// объект Tokenizer (countTokens/estimateDialogTokens/CYRILLIC_CHARS_PER_TOKEN)
// плюс named-экспорты для новых потребителей.

/** Приблизительный подсчёт токенов (named-экспорт, делегирует Tokenizer.countTokens). */
export function countTokens(text: string): number {
  return Tokenizer.countTokens(text);
}

/** Токены диалога с накладными расходами (named-экспорт, делегирует Tokenizer.estimateDialogTokens). */
export function estimateDialogTokens(dialogText: string, messageCount: number = 1): number {
  return Tokenizer.estimateDialogTokens(dialogText, messageCount);
}

export default Tokenizer;
