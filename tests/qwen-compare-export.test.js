'use strict';
/**
 * tools/compare-qwen-export.mjs — приёмочный компаратор «наш экспорт vs нативный Qwen».
 *
 * Пины: известные добавки (метки вложений, цитаты, служебные ходы лимита)
 * снимаются перед сравнением; реальная потеря/лишний ход дают exit 1.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const TOOL = path.join(__dirname, '..', 'tools', 'compare-qwen-export.mjs');

function run(args) {
  return spawnSync(process.execPath, [TOOL].concat(args), { encoding: 'utf8' });
}

function writeTmp(dir, name, text) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

describe('compare-qwen-export: наш vs нативный', function () {
  let dir;
  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qwen-compare-'));
  });
  afterEach(function () {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { void e; }
  });

  test('известные добавки снимаются: нормализованные тела равны, exit 0', function () {
    const ours = writeTmp(dir, 'ours.md',
      '# шапка\n\n### USER\n\nВопрос\n\n### ASSISTANT\n\nОтвет [[1]].\n\n' +
      'Вы достигли дневного лимита для Qwen3.8-Max. Обновите подписку.\n\n' +
      '[FILE: image.png — image/png, 10 Б; изображение не выгружается]\n');
    const native = writeTmp(dir, 'native.txt', '### USER\n\nВопрос\n\n### ASSISTANT\n\nОтвет .\n');
    const r = run(['--ours', ours, '--native', native]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('unexplained diffs: 0');
    expect(r.stdout).toContain('normalized body: ours');
    expect(r.stdout).toContain('verdict: OK');
  });

  test('лишний/потерянный ход — exit 1 и адрес расхождения', function () {
    const ours = writeTmp(dir, 'ours.md', '### USER\n\nВопрос\n\n### ASSISTANT\n\nОтвет\n');
    const native = writeTmp(dir, 'native.txt', '### USER\n\nВопрос\n');
    const r = run(['--ours', ours, '--native', native]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('msgs 2');
    expect(r.stdout).toContain('msgs 1');
    expect(r.stdout).toContain('verdict: DIFF');
  });

  test('JSON: наш {messages} vs нативный chat-export.content_list', function () {
    const ours = writeTmp(dir, 'ours.json', JSON.stringify({
      messages: [{ role: 'user', text: 'Вопрос' }, { role: 'assistant', text: 'Ответ [[2]]' }]
    }));
    const native = writeTmp(dir, 'native.json', JSON.stringify([{
      chat: {
        messages: [
          { role: 'user', content_list: [{ phase: 'answer', content: 'Вопрос' }] },
          { role: 'assistant', content_list: [{ phase: 'answer', content: 'Ответ ' }, { phase: 'web_extractor', content: 'СТРАНИЦА' }] }
        ]
      }
    }]));
    const r = run(['--ours', ours, '--native', native, '--json']);
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.ours.messages).toBe(2);
    expect(out.native.messages).toBe(2);
    expect(out.normalized.diff).toBe(0);
    expect(out.unexplainedCount).toBe(0);
  });
});
