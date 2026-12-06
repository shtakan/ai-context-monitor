'use strict';
// P1 smoke: гейт aiCmPerf в adapters/qwen-adapter.ts (временный скрипт, вне репозитория).
const path = require('path');
const fs = require('fs');
const { JSDOM } = require(path.join('C:', 'Users', 'oleg', 'Desktop', 'Prompts', 'ai-context-monitor-clean', 'node_modules', 'jsdom'));

const ROOT = path.join('C:', 'Users', 'oleg', 'Desktop', 'Prompts', 'ai-context-monitor-clean');
const { readModuleSource } = require(path.join(ROOT, 'tests', 'helpers', 'read-module-source.js'));
const BASE_SRC = readModuleSource(path.join(ROOT, 'adapters', 'base-adapter.ts'));
const QWEN_EXEC_SRC = readModuleSource(path.join(ROOT, 'adapters', 'qwen-adapter.ts'));

const html = '<!doctype html><html><body>' +
  '<div class="qwen-chat-message qwen-chat-message-user"><p>Привет</p></div>' +
  '<div class="qwen-chat-message qwen-chat-message-assistant"><p>Ответ</p></div>' +
  '</body></html>';

const dom = new JSDOM(html, { url: 'https://chat.qwen.ai/c/56131c00-aaaa' });
const storage = {};
const fakeSession = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
  setItem: (k, v) => { storage[k] = String(v); },
};
const lines = [];
const fakeConsole = { log: (...a) => lines.push(a.join(' ')), error: () => {}, warn: () => {} };

function load() {
  const sandbox = new Function(
    'document', 'location', 'debugLog', 'console', 'sessionStorage', 'performance',
    BASE_SRC.replace(/if \(typeof module[\s\S]*$/, '') + '\n' +
    QWEN_EXEC_SRC.replace(/if \(typeof module[\s\S]*$/, '') + '\nreturn QwenAdapter;'
  );
  return sandbox(dom.window.document, dom.window.location, () => {}, fakeConsole, fakeSession, dom.window.performance);
}

const Adapter = load();
const a = new Adapter();

// 1) гейт выключен — ни одной строки
const m1 = a.extractMessages();
console.log('gate off: msgs=' + m1.length + ' perfLines=' + lines.length);

// 2) гейт включён — ровно одна строка на вызов
fakeSession.setItem('aiCmPerf', '1');
const m2 = a.extractMessages();
const m3 = a.extractMessages();
console.log('gate on : msgs=' + m2.length + '/' + m3.length + ' perfLines=' + lines.length);
for (const l of lines) console.log('  ' + l);

// 3) гейт снова выключен — новых строк нет
fakeSession.setItem('aiCmPerf', '0');
const before = lines.length;
a.extractMessages();
console.log('gate off again: newLines=' + (lines.length - before));
