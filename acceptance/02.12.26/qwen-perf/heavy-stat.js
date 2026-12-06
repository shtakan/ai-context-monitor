'use strict';
// heavy-stat.js — сколько «тяжёлых» (>1 c) обходов DOM и сколько времени они заняли.
const fs = require('fs');
const file = process.argv[2];
const rows = [];
for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
  if (line.indexOf('qwen.extract') === -1) continue;
  const m = /^(\d\d):(\d\d):(\d\d)\.(\d\d\d)/.exec(line);
  if (!m) continue;
  const t = ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4]);
  const ms = /(?:^|\s)ms=([\d.]+)/.exec(line);
  rows.push({ t: t, ms: ms ? +ms[1] : 0 });
}
const heavy = rows.filter((r) => r.ms > 1000);
const sum = heavy.reduce((a, r) => a + r.ms, 0);
const wall = rows.length ? rows[rows.length - 1].t - rows[0].t : 0;
console.log(file.replace(/^.*[\\/]/, '') + ': calls=' + rows.length +
  ' heavy=' + heavy.length + ' heavyMs=' + Math.round(sum) +
  ' wall=' + Math.round(wall / 1000) + 's share=' + (wall ? Math.round((sum * 100) / wall) : 0) + '%');
