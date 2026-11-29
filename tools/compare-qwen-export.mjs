#!/usr/bin/env node
/**
 * tools/compare-qwen-export.mjs — воспроизводимое сравнение нашего экспорта
 * Qwen с нативным экспортом платформы.
 *
 * Зачем: приёмка «бегло сравнил» не ловит потерю хода/страницы. Инструмент
 * печатает таблицу: сообщения, символы, известные добавки (метки вложений,
 * цитаты, служебные ходы лимита) и необъяснённые расхождения.
 *
 * Форматы:
 *   --ours   .md | .txt | .json  (MD/TXT с ### USER/ASSISTANT или USER:/ASSISTANT:,
 *                                 JSON — { messages:[{role,text}] })
 *   --native .txt | .json        (нативный TXT Qwen или JSON chat-export-*.json)
 *
 * Запуск:
 *   node tools/compare-qwen-export.mjs --ours hand.md --native native.txt
 *   node tools/compare-qwen-export.mjs --ours hand.json --native chat-export.json --json
 *
 * Выход: 0 — расхождений сверх известных добавок нет; 1 — есть; 2 — ошибка входа.
 * Инструмент ничего не пишет на диск и не читает сеть.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SERVICE_NOTICE_RE = /(?:Вы достигли дневного лимита|Достигнут дневной лимит|You(?:'ve| have) reached (?:the|your) daily limit|Daily limit reached)[^\n]*/gi;
const FILE_MARKER_RE = /\[FILE:[^\]]*\]/g;
const CITATION_RE = /\[\[\d+\]\]/g;
const NON_DIALOG_PHASES = new Set(['web_search', 'web_extractor', 'bio']);

function normalizeForDiff(text) {
  return String(text || '')
    .replace(FILE_MARKER_RE, '')
    .replace(CITATION_RE, '')
    .replace(SERVICE_NOTICE_RE, '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function splitMd(text) {
  const body = String(text || '').replace(/^\uFEFF/, '');
  const parts = body.split(/^###\s+(USER|ASSISTANT)\s*$/m);
  const out = [];
  for (let i = 1; i < parts.length; i += 2) {
    out.push({ role: parts[i].toLowerCase(), text: parts[i + 1] || '' });
  }
  return out;
}

function splitRoleLines(text) {
  const body = String(text || '').replace(/^\uFEFF/, '');
  const parts = body.split(/^\s*(USER|ASSISTANT):\s*$/m);
  const out = [];
  for (let i = 1; i < parts.length; i += 2) {
    out.push({ role: parts[i].toLowerCase(), text: parts[i + 1] || '' });
  }
  return out;
}

function parseMessages(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const ext = path.extname(file).toLowerCase();
  if (ext === '.json') {
    const json = JSON.parse(raw);
    if (Array.isArray(json) && json[0] && json[0].chat && Array.isArray(json[0].chat.messages)) {
      // Нативный chat-export Qwen: ответы лежат в content_list, content часто пуст.
      return json[0].chat.messages.map((m) => {
        const list = Array.isArray(m.content_list) ? m.content_list : [];
        let text = '';
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          if (item.phase === 'thinking' || item.phase === 'thinking_summary') continue;
          if (NON_DIALOG_PHASES.has(item.phase)) continue;
          if (typeof item.content === 'string') text += item.content;
        }
        if (!text && typeof m.content === 'string') text = m.content;
        return { role: String(m.role || '').toLowerCase(), text };
      });
    }
    if (json && Array.isArray(json.messages)) {
      return json.messages.map((m) => ({
        role: String(m.role || '').toLowerCase(),
        text: String(m.text == null ? '' : m.text)
      }));
    }
    throw new Error('JSON: ожидался {messages:[...]} или нативный chat-export');
  }
  const md = splitMd(raw);
  if (md.length) return md;
  return splitRoleLines(raw);
}

function countMatches(text, re) {
  return (String(text || '').match(new RegExp(re.source, re.flags)) || []).length;
}

function summarize(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const messages = parseMessages(file);
  const markerCount = countMatches(raw, FILE_MARKER_RE);
  const citationCount = countMatches(raw, CITATION_RE);
  const noticeCount = countMatches(raw, SERVICE_NOTICE_RE);
  const webHints = countMatches(raw, /v2\.tauri\.app\/reference|Open Collective|CC-BY/g);
  let chars = 0;
  for (const m of messages) chars += String(m.text || '').length;
  return { file, messages, chars, markerCount, citationCount, noticeCount, webHints };
}

function compare(oursFile, nativeFile, minDiff) {
  const ours = summarize(oursFile);
  const native = summarize(nativeFile);
  const rows = [];
  const limit = Math.min(ours.messages.length, native.messages.length);
  for (let i = 0; i < limit; i++) {
    const a = ours.messages[i];
    const b = native.messages[i];
    if (a.role !== b.role) {
      rows.push({ index: i, reason: 'role', oursRole: a.role, nativeRole: b.role });
      continue;
    }
    const na = normalizeForDiff(a.text);
    const nb = normalizeForDiff(b.text);
    const diff = na.length - nb.length;
    if (Math.abs(diff) > minDiff) {
      rows.push({ index: i, reason: 'text', role: a.role, ours: a.text.length, native: b.text.length, diff });
    }
  }
  let oursBody = 0;
  let nativeBody = 0;
  for (const m of ours.messages) oursBody += normalizeForDiff(m.text).length;
  for (const m of native.messages) nativeBody += normalizeForDiff(m.text).length;

  const result = {
    ours: { file: ours.file, format: path.extname(ours.file).slice(1), messages: ours.messages.length, chars: ours.chars, markers: ours.markerCount, citations: ours.citationCount, notices: ours.noticeCount, webHints: ours.webHints },
    native: { file: native.file, format: path.extname(native.file).slice(1), messages: native.messages.length, chars: native.chars, markers: native.markerCount, citations: native.citationCount, notices: native.noticeCount, webHints: native.webHints },
    normalized: { oursChars: oursBody, nativeChars: nativeBody, diff: oursBody - nativeBody },
    unexplained: rows.slice(0, 50),
    unexplainedCount: rows.length,
    verdict: (ours.messages.length === native.messages.length && rows.length === 0 && ours.webHints === 0)
      ? 'OK: переписка совпадает, известные добавки учтены'
      : 'DIFF: есть необъяснённые расхождения'
  };
  return result;
}

function printHuman(r) {
  const pad = (v, n) => String(v).padEnd(n);
  console.log('Qwen export comparison');
  console.log('ours  :', r.ours.file, '|', r.ours.format, '| msgs', r.ours.messages, '| chars', r.ours.chars);
  console.log('native:', r.native.file, '|', r.native.format, '| msgs', r.native.messages, '| chars', r.native.chars);
  console.log('normalized body: ours', r.normalized.oursChars, 'native', r.normalized.nativeChars, 'diff', r.normalized.diff);
  console.log('known additions (ours): markers', r.ours.markers, 'citations', r.ours.citations, 'service-notices', r.ours.notices);
  console.log('web/bio panels in ours:', r.ours.webHints);
  console.log('unexplained diffs:', r.unexplainedCount);
  for (const row of r.unexplained) {
    console.log('  #' + row.index, row.reason, row.role || '', 'ours=' + (row.ours ?? '-'), 'native=' + (row.native ?? '-'), 'diff=' + (row.diff ?? '-'));
  }
  console.log('verdict:', r.verdict);
}

function parseArgs(argv) {
  const out = { ours: '', native: '', json: false, minDiff: 20 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--ours') out.ours = argv[++i] || '';
    else if (a === '--native') out.native = argv[++i] || '';
    else if (a === '--json') out.json = true;
    else if (a === '--min-diff') out.minDiff = Number(argv[++i]);
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.ours || !args.native) {
    console.error('usage: node tools/compare-qwen-export.mjs --ours <file> --native <file> [--json] [--min-diff N]');
    process.exit(2);
  }
  try {
    const result = compare(args.ours, args.native, Number.isFinite(args.minDiff) ? args.minDiff : 20);
    if (args.json) console.log(JSON.stringify(result, null, 2));
    else printHuman(result);
    process.exit(result.verdict.startsWith('OK') ? 0 : 1);
  } catch (e) {
    console.error('compare-qwen-export:', e && e.message ? e.message : e);
    process.exit(2);
  }
}

const invokedDirectly = (() => {
  try {
    return !!process.argv[1] &&
      import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  } catch (e) {
    return false;
  }
})();
if (invokedDirectly) main();

export { compare, parseMessages, normalizeForDiff, summarize };
