/**
 * P1: эквивалентность классификатора токенизатора прежней regex-версии.
 *
 * production-путь считает признаки по КОДАМ символов (быстро на 4 МБ истории Qwen).
 * Здесь — оракул на тех же regex, что были раньше: обход всех BMP-кодов по одному и
 * их пачкой вперемешку. Любое расхождение в корзине/порядке веток — падение.
 */
'use strict';

const { countTokenizerFeatures } = require('./helpers/load-esm.js').loadEsmModule('utils/tokenizer.ts');

/** Оракул: дословно прежняя классификация (regex на каждый символ). */
function oracleFeatures(text) {
  const f = { cyr: 0, latin: 0, digit: 0, cjk: 0, punct: 0, other: 0 };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/[\u0400-\u04FF]/.test(ch)) f.cyr++;
    else if (/[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/.test(ch)) f.cjk++;
    else if (/[A-Za-z]/.test(ch)) f.latin++;
    else if (/[0-9]/.test(ch)) f.digit++;
    else if (/\s/.test(ch)) continue;
    else if (/[.,!?;:()\[\]{}"'«»\-—]/.test(ch)) f.punct++;
    else f.other++;
  }
  return f;
}

describe('P1: tokenizer features эквивалентны regex-оракулу', () => {
  test('все BMP-коды: те же корзины, тот же порядок веток', () => {
    let chunk = '';
    const codes = [];
    for (let c = 0; c < 0x10000; c++) {
      // Суррогаты — не символы текста, но прежний код их тоже классифицировал;
      // сравниваем и их (String.fromCharCode их допускает).
      codes.push(c);
    }
    // Пачками по 4096 кодов, чтобы не держать строку на 65 536 символов в одном вызове.
    for (let start = 0; start < codes.length; start += 4096) {
      chunk = '';
      for (let i = start; i < start + 4096 && i < codes.length; i++) chunk += String.fromCharCode(codes[i]);
      expect(countTokenizerFeatures(chunk)).toEqual(oracleFeatures(chunk));
    }
  });

  test('смешанный текст: кириллица, CJK, латиница, цифры, пунктуация, пробелы', () => {
    const text = 'Привет, мир! 123 Qwen3.7-Plus — «тест» [ok]\n日本語テキスト 한국어 0x1F † \u00A0\t';
    expect(countTokenizerFeatures(text)).toEqual(oracleFeatures(text));
  });

  test('пустой текст — нули', () => {
    expect(countTokenizerFeatures('')).toEqual({ cyr: 0, latin: 0, digit: 0, cjk: 0, punct: 0, other: 0 });
  });
});
