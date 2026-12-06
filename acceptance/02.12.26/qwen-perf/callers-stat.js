'use strict';
// callers-stat.js — сводка [AI CM][perf] по логу (P1 Qwen/Firefox).
const fs = require('fs');
const file = process.argv[2];
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
const rows = [];
for (const l of lines) {
  if (l.indexOf('qwen.extract') === -1) continue;
  const m = /^(\d\d):(\d\d):(\d\d)\.(\d\d\d)/.exec(l);
  if (!m) continue;
  const t = ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4]);
  const c = /caller=([^\s]+(?:\s+content\.js:\d+:\d+)?)/.exec(l);
  const caller = c ? c[1].replace(/\s+content\.js:\d+:\d+$/, '') : '?';
  const ms = /(?:^|\s)ms=([\d.]+)/.exec(l);
  rows.push({ t, caller, ms: ms ? +ms[1] : 0 });
}
const by = new Map();
for (const r of rows) by.set(r.caller, (by.get(r.caller) || 0) + 1);
console.log('file: ' + file);
console.log('calls: ' + rows.length);
for (const [k, v] of [...by.entries()].sort((a, b) => b[1] - a[1])) {
  console.log('  ' + String(v).padStart(3) + 'x  ' + k);
}
const sum = rows.reduce((a, r) => a + r.ms, 0);
const wall = rows.length ? rows[rows.length - 1].t - rows[0].t : 0;
console.log('sum extract: ' + Math.round(sum) + ' ms over ' + Math.round(wall / 1000) + ' s wall (' +
  (wall ? Math.round((sum * 100) / wall) : 0) + '%)');
const pre = rows.filter((r) => /aiCmProcessPrelude/.test(r.caller));
if (pre.length > 1) {
  const gaps = [];
  for (let i = 1; i < pre.length; i++) gaps.push(pre[i].t - pre[i - 1].t);
  gaps.sort((a, b) => a - b);
  console.log('prelude: ' + pre.length + ' calls, gap median=' + gaps[Math.floor(gaps.length / 2)] +
    'ms min=' + gaps[0] + 'ms max=' + gaps[gaps.length - 1] + 'ms');
}
