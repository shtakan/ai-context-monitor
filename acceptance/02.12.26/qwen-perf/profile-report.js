'use strict';
/**
 * profile-report.js — self/inclusive time профиля Firefox для P1 (Qwen/Firefox).
 * Формат: processed profile (struct-of-arrays: shared.stackTable/frameTable/funcTable,
 * samples.stack + samples.timeDeltas в мс).
 *
 * Оптимизация: за один проход по stackTable предпосчитываются листовая функция, флаги
 * «стек содержит QwenAdapter/ext-скрипт» и список целевых функций; проход по samples —
 * только целочисленные lookup'ы (без строк и аллокаций на каждый сэмпл).
 *
 * usage: node profile-report.js <profile.json[.gz]> [--top N]
 */
const fs = require('fs');
const zlib = require('zlib');

const file = process.argv[2];
const topN = (() => {
  const i = process.argv.indexOf('--top');
  return i > 0 ? Number(process.argv[i + 1]) || 25 : 25;
})();
if (!file) {
  console.error('usage: node profile-report.js <profile.json[.gz]> [--top N]');
  process.exit(2);
}

let raw = fs.readFileSync(file);
if (/\.gz$/i.test(file)) raw = zlib.gunzipSync(raw);
const j = JSON.parse(raw.toString('utf8'));

const S = j.shared;
const str = S.stringArray;
const nStack = S.stackTable.length;
const stFrame = S.stackTable.frame;
const stPrefix = S.stackTable.prefixOffset;
const ftFunc = S.frameTable.func;
const ftCategory = S.frameTable.category;
const fnName = S.funcTable.name;
const fnSource = S.funcTable.source;
const sources = S.sources || { filename: [] };

const strOf = (i) => (i == null || i < 0 ? '' : String(str[i] || ''));
const funcName = (f) => strOf(fnName[f]) || '(anon)';
const funcSource = (f) => {
  const s = fnSource[f];
  if (s == null || s < 0) return '';
  return strOf(sources.filename[s]);
};
const shortSrc = (f) => {
  const s = funcSource(f);
  if (!s) return '';
  const parts = s.split(/[\\/]/);
  return parts[parts.length - 1].slice(0, 40);
};
const isExt = (f) => funcSource(f).indexOf('moz-extension') !== -1;
const isQwen = (f) => {
  const n = funcName(f);
  return n.indexOf('QwenAdapter') !== -1 || n.indexOf('extractMessages') !== -1 || n.indexOf('aiCmPerf') !== -1;
};

// ---- целевые функции для inclusive-времени -------------------------------------
const WANTED = /extractMessages|_textWithoutReasoning|_readableText|_innerTextFallback|_mcpPanelText|_reasoningText|_mcpPanelsOf|aiCmProcessPrelude|processAndSend|emitSnapshot|applyHistoryPayload|buildSnapshotData|countTokenizerFeatures|countTokens|sanitizeGeminiText|prepareExportMessages|dedupeIntraMessage|qfMarkerSectionsFor|qfSectionsFor|qfAttachTokensFor|buildSignature|userTextOf|recordTurn/;
const targetFuncs = new Set();
for (let f = 0; f < S.funcTable.length; f++) if (WANTED.test(funcName(f))) targetFuncs.add(f);
const targetIds = [...targetFuncs];

// ---- предпосчёт по стекам -------------------------------------------------------
const leafFunc = new Int32Array(nStack);
const extFlag = new Uint8Array(nStack);
const qwenFlag = new Uint8Array(nStack);
/** Маска целевых функций на стеке: Uint8Array по индексу в targetIds (короткий список). */
const targetMask = new Array(nStack);
const qIndex = new Map(targetIds.map((f, i) => [f, i]));

for (let s = 1; s < nStack; s++) {
  const f = ftFunc[stFrame[s]];
  const p = stPrefix[s];
  leafFunc[s] = f;
  extFlag[s] = (p > 0 && extFlag[p]) || (isExt(f) ? 1 : 0);
  qwenFlag[s] = (p > 0 && qwenFlag[p]) || (isQwen(f) ? 1 : 0);
  let mask = p > 0 ? targetMask[p] : null;
  const qi = qIndex.get(f);
  if (qi !== undefined) {
    mask = mask ? Uint8Array.from(mask) : new Uint8Array(targetIds.length);
    mask[qi] = 1;
  }
  targetMask[s] = mask;
}

const threads = (j.threads || []).filter((t) => t.samples && t.samples.stack && t.samples.stack.length);
const rows = [];
for (const t of threads) {
  const st = t.samples.stack;
  const dt = t.samples.timeDeltas || [];
  let total = 0, extMs = 0, qwenMs = 0;
  for (let i = 0; i < st.length; i++) {
    const d = dt[i] || 0;
    if (!d) continue;
    total += d;
    const s = st[i];
    if (extFlag[s]) extMs += d;
    if (qwenFlag[s]) qwenMs += d;
  }
  rows.push({ t, total, extMs, qwenMs });
}
rows.sort((a, b) => b.qwenMs - a.qwenMs || b.total - a.total);

console.log('profile: ' + file);
console.log('interval=' + (j.meta && j.meta.interval) + 'ms  startTime=' + (j.meta && j.meta.startTime));
console.log('threads with samples: ' + threads.length + ', stacks=' + nStack);
console.log('');
console.log('threads (top by extension time):');
for (const r of rows.slice(0, 6)) {
  console.log(
    '  ' + String(r.t.name).padEnd(10) + ' pid=' + String(r.t.pid).padEnd(7) +
    ' proc=' + String(r.t.processType || '').padEnd(8) +
    ' samples=' + String(r.t.samples.stack.length).padStart(7) +
    ' total=' + (r.total / 1000).toFixed(1) + 's' +
    ' ext=' + (r.extMs / 1000).toFixed(1) + 's' +
    ' qwenExtract=' + (r.qwenMs / 1000).toFixed(1) + 's'
  );
}

const main = rows[0];
if (!main || !main.qwenMs) {
  console.error('\nв профиле нет QwenAdapter/extractMessages — снят другой таб?');
  process.exit(1);
}
const t = main.t;
const st = t.samples.stack;
const dt = t.samples.timeDeltas || [];
const total = main.total;

const self = new Map();   // funcId → ms
const incl = new Map();   // funcId → ms (целевые)
let extSelf = 0;

for (let i = 0; i < st.length; i++) {
  const d = dt[i] || 0;
  if (!d) continue;
  const s = st[i];
  const f = leafFunc[s];
  self.set(f, (self.get(f) || 0) + d);
  if (extFlag[s]) extSelf += d;
  const mask = targetMask[s];
  if (mask) for (let k = 0; k < mask.length; k++) if (mask[k]) incl.set(targetIds[k], (incl.get(targetIds[k]) || 0) + d);
}

const fmt = (ms) => String(Math.round(ms)).padStart(7) + ' ms ' + ((ms * 100) / total).toFixed(1).padStart(5) + '%';
const label = (f) => {
  const src = shortSrc(f);
  return funcName(f) + (src ? '  [' + src + ']' : '');
};

console.log('');
console.log('thread: ' + t.name + ' pid=' + t.pid + ' processType=' + t.processType);
console.log('recorded: ' + (total / 1000).toFixed(1) + ' s, samples=' + st.length +
  ', extension self=' + (extSelf / 1000).toFixed(1) + ' s (' + ((extSelf * 100) / total).toFixed(1) + '%)');
console.log('');
console.log('TOP SELF TIME');
const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, topN);
const maxName = Math.max(...top.map(([f]) => label(f).length), 10);
for (const [f, v] of top) console.log('  ' + fmt(v) + '  ' + label(f).padEnd(Math.min(maxName, 100)));

console.log('');
console.log('INCLUSIVE (стек содержит функцию)');
const inclTop = [...incl.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30);
for (const [f, v] of inclTop) console.log('  ' + fmt(v) + '  ' + label(f));

console.log('');
console.log('CATEGORY (self по листу)');
const CAT = { 0: 'other', 1: 'idle', 2: 'other', 3: 'other', 4: 'layout', 5: 'script', 6: 'gc', 7: 'network' };
const cat = new Map();
for (let i = 0; i < st.length; i++) {
  const d = dt[i] || 0;
  if (!d) continue;
  const c = CAT[ftCategory[st[i]]] || 'other';
  cat.set(c, (cat.get(c) || 0) + d);
}
for (const [k, v] of [...cat.entries()].sort((a, b) => b[1] - a[1])) console.log('  ' + fmt(v) + '  ' + k);
