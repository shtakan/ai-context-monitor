#!/usr/bin/env node
/**
 * perf-report.mjs — P1 (Qwen/Firefox): бюджет одного снимка истории по консольному логу.
 *
 * Вход:
 *   - текстовый экспорт консоли Firefox (строки "HH:MM:SS.mmm <text>"), или
 *   - JSON Chrome CDP ({entries:[{timestamp, text}]} — как tools/console dump).
 * Выход: таймлайн известных марок (offset + delta) и разложение бюджета
 * "qwen-payload-shape → qwen-history event=emit" по фазам.
 *
 * Марки не добавляют кода в content.ts/qwen-intercept.ts: они уже печатаются под гейтом
 * aiCmDebug (sessionStorage.aiCmDebug='1'). Единственная новая марка — [AI CM][perf]
 * qwen.extract из adapters/qwen-adapter.ts под отдельным гейтом aiCmPerf='1'.
 *
 * usage: node perf-report.mjs <console.log|console.json> [--all]
 */
import fs from 'node:fs';

const file = process.argv[2];
const all = process.argv.includes('--all');
if (!file) {
  console.error('usage: node perf-report.mjs <console.log|console.json> [--all]');
  process.exit(2);
}

function readEntries(p) {
  const raw = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
  if (/\.json$/i.test(p)) {
    const j = JSON.parse(raw);
    const list = Array.isArray(j) ? j : (Array.isArray(j.entries) ? j.entries : []);
    return list
      .map((e) => ({ t: Number(e && e.timestamp), text: String((e && e.text) || '') }))
      .filter((e) => isFinite(e.t) && e.text);
  }
  const out = [];
  let day = 0;
  let prev = -1;
  for (const line of raw.split(/\r?\n/)) {
    const m = /^(\d{2}):(\d{2}):(\d{2})\.(\d{3})\s+(.*)$/.exec(line);
    if (!m) continue;
    let t = ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4]);
    if (t < prev) day += 86400000;
    prev = t;
    out.push({ t: t + day, text: m[5] });
  }
  return out;
}

/** Порядок важен: первое совпадение даёт подпись марки. */
const MARKERS = [
  [/qwen-payload-shape/, 'parse end (payload-shape)'],
  [/qwen-mcp-diag/, 'snapshot built (mcp-diag)'],
  [/o22-listener-entry/, 'listener enter'],
  [/qwen-dom-diag/, 'dom-diag done'],
  [/badge-recv/, 'tokens~ trace done'],
  [/qwen-canonical/, 'canonical pick'],
  [/qwen-init .*event=tryinit-enter/, 'tryInit enter'],
  [/qwen-init .*event=tryinit-exit/, 'tryInit exit'],
  [/\[QwenAdapter\]\s+Извлечено/, 'adapter extract done'],
  [/\[AI CM\]\[perf\]/, 'PERF extract'],
  [/svc-emit-trace/, 'prelude pass'],
  [/qwen-export-snapshot/, 'export bridge'],
  [/badge-update/, 'badge update'],
  [/history-write/, 'history write'],
  [/o22-call725/, 'listener end'],
  [/qwen-emit\b/, 'emit main done'],
  [/qwen-history .*event=emit/, 'history emit (return)'],
  [/qwen-history .*event=full-history/, 'full-history page'],
  [/archive tokens=/, 'archive idle done'],
  [/qwen-chain\b/, 'parse qwen-chain'],
];

const entries = readEntries(file);
const marks = [];
for (const e of entries) {
  for (const [re, label] of MARKERS) {
    if (re.test(e.text)) {
      marks.push({ t: e.t, label, text: e.text });
      break;
    }
  }
}

if (!marks.length) {
  console.error('no known markers in: ' + file);
  process.exit(1);
}

const fmt = (n) => (Math.round(n * 10) / 10).toFixed(1);

function findAfter(label, t) {
  for (let i = 0; i < marks.length; i++) if (marks[i].label === label && marks[i].t >= t) return i;
  return -1;
}
function findBefore(label, idx) {
  for (let i = idx - 1; i >= 0; i--) if (marks[i].label === label) return i;
  return -1;
}

/**
 * Якорь отчёта — приход НЕПУСТОЙ истории (messages != 0): до него лог содержит прогрев
 * страницы и no-op проходы, которые к бюджету снимка не относятся.
 */
const anchors = marks.filter(
  (m) => m.label === 'parse end (payload-shape)' && !/(?:^|\s)messages=0(?:\s|$)/.test(m.text)
);
const anchor = anchors.length ? anchors[0].t : marks[0].t;

const iParsed = findAfter('parse end (payload-shape)', anchor);
const iChain = iParsed >= 0 ? findBefore('parse qwen-chain', iParsed) : -1;
const iSnap = findAfter('snapshot built (mcp-diag)', anchor);
const iEmit = findAfter('history emit (return)', anchor);
const iArchive = iEmit >= 0 ? findAfter('archive idle done', marks[iEmit].t) : -1;
const iListenerEnd = findAfter('listener end', anchor);

const windowEnd = iEmit >= 0 ? marks[iEmit].t + 2500 : anchor + 30000;
const windowMarks = all ? marks : marks.filter((m) => m.t >= anchor - 1000 && m.t <= windowEnd);
if (!windowMarks.length) windowMarks.push(...marks);

console.log('file: ' + file);
console.log(
  'anchor: first non-empty payload-shape; markers in window: ' + windowMarks.length +
  (all ? ' (--all)' : ' (pass --all for the whole log)')
);
console.log('');
console.log('      ms     d.ms  marker');
let prev = windowMarks[0].t;
for (const m of windowMarks) {
  const summary = m.text.length > 96 ? m.text.slice(0, 95) + '…' : m.text;
  console.log(
    String(fmt(m.t - anchor)).padStart(8) + ' ' + String(fmt(m.t - prev)).padStart(8) + '  ' +
    m.label.padEnd(26) + ' | ' + summary.replace(/\s+/g, ' ')
  );
  prev = m.t;
}


console.log('');
if (iParsed >= 0 && iEmit >= 0) {
  const total = marks[iEmit].t - marks[iParsed].t;
  console.log('budget  payload-shape → history emit: ' + fmt(total) + ' ms');
  if (iChain >= 0) {
    console.log('  main  parse chain → payload-shape:            ' +
      fmt(marks[iParsed].t - marks[iChain].t) + ' ms');
  }
  if (iSnap >= 0) {
    console.log('  main  parse-tail + apply + snapshot + detail: ' +
      fmt(marks[iSnap].t - marks[iParsed].t) + ' ms');
  }
  if (iSnap >= 0 && iListenerEnd >= 0) {
    console.log('  iso   listeners (sync CustomEvent dispatch):   ' +
      fmt(marks[iListenerEnd].t - marks[iSnap].t) + ' ms');
  }
  if (iListenerEnd >= 0) {
    console.log('  tail  after listener end → emit return:        ' +
      fmt(marks[iEmit].t - marks[iListenerEnd].t) + ' ms');
  }
  if (iArchive >= 0) {
    console.log('  idle  archive tokenization after emit:         ' +
      fmt(marks[iArchive].t - marks[iEmit].t) + ' ms');
  }
  const apply = /(?:^|\s)applyMs=([\d.]+)/.exec(marks[iEmit].text);
  if (apply) {
    console.log('  main  in-product applyMs (payload -> emit):    ' +
      fmt(Number(apply[1])) + ' ms');
  }
} else {
  console.log('budget: markers for the emit boundary not found (is aiCmDebug on?)');
}

const perf = marks.filter((m) => m.label === 'PERF extract');
if (perf.length) {
  console.log('');
  console.log('extractMessages calls ([AI CM][perf], gate aiCmPerf=1):');
  let sum = 0;
  const stepAgg = new Map();
  for (const p of perf) {
    const ms = /(?:^|\s)ms=([\d.]+)/.exec(p.text);
    const n = /(?:^|\s)n=(\d+)/.exec(p.text);
    const kept = /(?:^|\s)kept=(\d+)/.exec(p.text);
    const nodes = /(?:^|\s)nodes=(\d+)/.exec(p.text);
    const caller = /(?:^|\s)caller=(.*)$/.exec(p.text);
    const steps = /(?:^|\s)steps=(\S+)/.exec(p.text);
    const v = ms ? Number(ms[1]) : 0;
    sum += v;
    console.log(
      '  #' + String(n ? n[1] : '?').padEnd(3) +
      ' ms=' + String(fmt(v)).padStart(7) +
      ' nodes=' + String(nodes ? nodes[1] : '?').padStart(4) +
      ' kept=' + String(kept ? kept[1] : '?').padStart(4) +
      '  ' + (caller ? caller[1].trim() : '')
    );
    if (steps && steps[1]) {
      const parts = [];
      for (const item of steps[1].split(',')) {
        const m2 = /^([a-zA-Z]+):(-?[\d.]+)\/(\d+)$/.exec(item);
        if (!m2) continue;
        parts.push(m2[1] + ' ' + fmt(Number(m2[2])) + 'ms/' + m2[3] + 'x');
        const agg = stepAgg.get(m2[1]) || [0, 0];
        agg[0] += Number(m2[2]);
        agg[1] += Number(m2[3]);
        stepAgg.set(m2[1], agg);
      }
      if (parts.length) console.log('        steps: ' + parts.join(', '));
    }
  }
  console.log('  sum extract: ' + fmt(sum) + ' ms  (calls=' + perf.length + ')');
  if (stepAgg.size) {
    const agg = [...stepAgg.entries()].sort((a, b) => b[1][0] - a[1][0]);
    console.log('  steps sum: ' + agg.map(([k, v2]) => k + '=' + fmt(v2[0]) + 'ms/' + v2[1] + 'x').join(', '));
  }
} else {
  console.log('');
  console.log('PERF lines: none (gate aiCmPerf is off, or the build predates the gate).');
}

if (all) {
  console.log('');
  console.log('all matched lines:');
  for (const m of marks) console.log(String(fmt(m.t - t0)).padStart(8) + '  ' + m.text);
}
