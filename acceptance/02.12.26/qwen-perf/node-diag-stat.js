'use strict';
// node-diag-stat.js — почему узлы не попадают в extractMessages (P1-1: дешёвый счётчик).
const fs = require('fs');
const raw = fs.readFileSync(process.argv[2], 'utf8');
const line = raw.split(/\r?\n/).find((l) => l.indexOf('[QwenAdapter][node-diag]') !== -1);
if (!line) { console.log('no node-diag line'); process.exit(1); }
const at = line.indexOf('{');
const j = JSON.parse(line.slice(at));
const verdicts = new Map();
for (const row of j.rows || []) {
  const v = row[8] || '?';
  verdicts.set(v, (verdicts.get(v) || 0) + 1);
}
console.log({
  nodes: j.nodes, beforeDrop: j.beforeDrop, afterDrop: j.afterDrop,
  sumTC: j.sumTC, sumIT: j.sumIT, sumKept: j.sumKept, verdicts: Object.fromEntries(verdicts),
});
