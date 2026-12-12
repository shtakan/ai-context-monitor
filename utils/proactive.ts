/**
 * utils/proactive.ts — настраиваемые пороги proactive-уведомлений.
 *
 * Вынесено из utils/gemini-intercept-logic.ts (2026-12-12, Wave 2): SW нужны
 * только эти четыре символа, а импорт из 2 495-строчного модуля тянул в
 * background.js весь Gemini-кластер (43,5 % бандла).
 *
 * Контракт не менялся: дефолт [70, 85, 95], валидация low<medium<high,
 * чтение chrome.storage.local 'aiCmProactiveThresholds', чистая функция
 * выбора порога с анти-спам латчем у вызывающего.
 */

export var PROACTIVE_THRESHOLDS: number[] = [70, 85, 95];

/** Валидация [low, medium, high]; null — битое значение. */
export function normalizeProactiveThresholds(v: any): number[] | null {
  try {
    if (!Array.isArray(v) || v.length < 3) return null;
    var out = [];
    for (var i = 0; i < 3; i++) {
      var n = parseInt(v[i], 10);
      if (isNaN(n) || n < 1 || n > 100) return null;
      out.push(n);
    }
    if (!(out[0] < out[1] && out[1] < out[2])) return null;
    return out;
  } catch (e) { return null; }
}

/** Чтение настроенных порогов; битое/отсутствующее значение → дефолт. */
export function getProactiveThresholds(): Promise<number[]> {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local ||
      typeof chrome.storage.local.get !== 'function') {
    return Promise.resolve(PROACTIVE_THRESHOLDS);
  }
  try {
    return new Promise(function (resolve) {
      chrome.storage.local.get(['aiCmProactiveThresholds'], function (data: Record<string, any>) {
        try {
          var raw = (data && typeof data === 'object') ? data.aiCmProactiveThresholds : undefined;
          var t = normalizeProactiveThresholds(raw);
          if (!t && raw !== undefined) {
            try {
              console.warn('[AI CM][thresholds] битые aiCmProactiveThresholds → дефолт [70,85,95]', raw);
            } catch (eW) { t = null; }
          }
          resolve(t || PROACTIVE_THRESHOLDS);
        } catch (eInner) { resolve(PROACTIVE_THRESHOLDS); }
      });
    });
  } catch (e) { return Promise.resolve(PROACTIVE_THRESHOLDS); }
}

/** Максимальный порог T, который pct уже пересёк и который ещё не сработал. */
export function pickProactiveThreshold(pct: number, firedSet: any, thresholds: number[] | null | undefined): number | null {
  if (typeof pct !== 'number' || !isFinite(pct)) return null;
  var list = (thresholds && thresholds.length === 3) ? thresholds : PROACTIVE_THRESHOLDS;
  var t = null;
  for (var i = 0; i < list.length; i++) {
    var cand = list[i];
    if (pct >= cand && !(firedSet && typeof firedSet.has === 'function' && firedSet.has(cand))) {
      t = cand;
    }
  }
  return t;
}
