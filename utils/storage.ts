// utils/storage.ts — единая точка записи chrome.storage.local с проверкой lastError.
//
// Зачем: `chrome.storage.local.set(...)` без колбэка молча теряет данные при
// превышении квоты (QUOTA_BYTES) или сбое записи — ошибка видна только через
// chrome.runtime.lastError, который обязан быть прочитан синхронно в колбэке.
// Хелпер читает lastError, логирует его (aiCmDiagWarn / debugLog / console.warn)
// и отдаёт текст ошибки в колбэк; сайты без колбэка больше не «молчат».
//
// ESM: content-бандл втягивает модуль import'ом из core/content.ts, поэтому
// классические модули того же бандла вызывают aiCmStorageSet по имени без
// собственных import'ов. options.ts / background.ts импортируют его явно.
// В тестах без chrome хелпер возвращает false и не бросает.

export type AiCmStorageSetCallback = (errorText: string | null) => void;

/** Логирование сбоя: канал B (aiCmDiagWarn) → debugLog → console.warn. */
function aiCmStorageWarn(text: string, items: Record<string, unknown>): void {
  var keys = '';
  try { keys = Object.keys(items || {}).join(','); } catch (eKeys) { keys = '?'; }
  var message = text + (keys ? ' (keys: ' + keys + ')' : '');
  try {
    if (typeof aiCmDiagWarn === 'function') { aiCmDiagWarn('storage:set', message); return; }
    if (typeof debugLog === 'function') { debugLog('warn', '[AI CM][storage:set] ' + message); return; }
  } catch (eLog) { /* логгер не должен бросать */ }
  try {
    if (typeof console !== 'undefined' && console.warn) console.warn('[AI CM][storage:set] ' + message);
  } catch (eConsole) { /* консоль недоступна — молчим */ }
}

/**
 * Запись в chrome.storage.local с проверкой lastError.
 * @param items объект ключ→значение для chrome.storage.local.set
 * @param cb необязательный колбэк: errorText === null при успехе
 * @returns true — API было и вызов сделан; false — chrome недоступен или set бросил
 */
export function aiCmStorageSet(
  items: Record<string, unknown>,
  cb?: AiCmStorageSetCallback
): boolean {
  var done = false;
  try {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local ||
        typeof chrome.storage.local.set !== 'function') return false;
    chrome.storage.local.set(items, function () {
      if (done) return;
      done = true;
      var errorText: string | null = null;
      try {
        var lastError = (chrome.runtime && chrome.runtime.lastError) ? chrome.runtime.lastError : null;
        if (lastError) errorText = String(lastError.message || lastError);
      } catch (eLast) { errorText = null; }
      if (errorText) aiCmStorageWarn(errorText, items);
      if (typeof cb === 'function') {
        try { cb(errorText); } catch (eCb) { aiCmStorageWarn('callback: ' + String(eCb && eCb.message || eCb), items); }
      }
    });
    return true;
  } catch (eSet) {
    var thrown = String(eSet && eSet.message || eSet);
    aiCmStorageWarn(thrown, items);
    if (typeof cb === 'function') {
      try { cb(thrown); } catch (eCb2) { aiCmStorageWarn('callback: ' + String(eCb2 && eCb2.message || eCb2), items); }
    }
    return false;
  }
}
