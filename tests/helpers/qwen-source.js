'use strict';

/**
 * Исходник парсера истории Qwen для source-пинов после Stage 19.
 *
 * `parseQwenHistory` и helper-семейство (contentListOf/historyAnswerOf/...)
 * вынесены из `core/qwen-intercept.js` в `utils/qwen-history-parser.ts`.
 * Пин-тесты, которые режут объявления по имени, склеивают ядро с этим текстом:
 *
 *   const INTERCEPT_SRC = fs.readFileSync(..., 'qwen-intercept.js') +
 *     '\n' + require('./helpers/qwen-source.js').parserStripped;
 *
 * `.ts` отдаётся со снятыми типами и СОХРАНЁННЫМИ комментариями — той же
 * функцией, что tests/helpers/core-src.js использует для STRIPPED-модулей.
 * Сам `fs.readFileSync` в тесте остаётся прямым: behavior-gate (правило 3)
 * видит чтение кода и считает пины по-прежнему.
 */

const fs = require('fs');
const path = require('path');
const { stripTypesKeepComments } = require('./read-module-source.js');

const ROOT = path.join(__dirname, '..', '..');
const PARSER_REL = 'utils/qwen-history-parser.ts';

const parserSource = fs.readFileSync(path.join(ROOT, PARSER_REL), 'utf8');
const parserStripped = stripTypesKeepComments(parserSource, PARSER_REL);

module.exports = { ROOT, PARSER_REL, parserSource, parserStripped };
