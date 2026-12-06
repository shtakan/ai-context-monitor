'use strict';
// inspect-profile.js — структура Firefox-профиля (P1 Qwen/Firefox), вне репозитория.
// Профиль сохраняется как .json.gz (Windows показывает его «архивом»).
const fs = require('fs');
const zlib = require('zlib');

const p = process.argv[2];
let raw = fs.readFileSync(p);
if (/\.gz$/i.test(p)) raw = zlib.gunzipSync(raw);
const j = JSON.parse(raw.toString('utf8'));

const out = {
  topKeys: Object.keys(j),
  meta: j.meta && {
    interval: j.meta.interval, startTime: j.meta.startTime, product: j.meta.product,
    version: j.meta.version, platform: j.meta.platform, abi: j.meta.abi,
    processType: j.meta.processType,
  },
  counts: { libs: (j.libs || []).length, pages: (j.pages || []).length, processes: (j.processes || []).length },
  threads: (j.threads || []).map((t) => ({
    name: t.name, pid: t.pid, tid: t.tid, processType: t.processType,
    isMainThread: t.isMainThread,
    samples: t.samples && (Array.isArray(t.samples) ? t.samples.length : t.samples.data && t.samples.data.length),
    sampleSchema: t.samples && t.samples.schema,
    markers: t.markers && (t.markers.data ? t.markers.data.length : t.markers.length),
    frames: t.frameTable && (t.frameTable.data ? t.frameTable.data.length : t.frameTable.length),
    funcs: t.funcTable && (t.funcTable.data ? t.funcTable.data.length : t.funcTable.length),
    stackSchema: t.stackTable && t.stackTable.schema,
  })),
};
console.log(JSON.stringify(out, null, 2));
