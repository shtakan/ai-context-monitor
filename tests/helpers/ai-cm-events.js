'use strict';

/**
 * P2-3: каталог имён cross-world событий для тестовых песочниц.
 *
 * Песочницы `with (ctx)` исполняют тела слушателей/диспатчеров из реальных
 * исходников (fnDecl → new Function). В собранном бандле `AI_CM_EVENTS` попадает
 * в тот же лексический скоуп из utils/events.ts, поэтому песочница обязана
 * предоставить этот идентификатор — иначе тело слушателя падает на
 * ReferenceError, а тест видит только `detail === undefined`.
 *
 * Значения берутся из настоящего каталога (не дублируются), имена заморожены
 * `tests/events-catalog.test.js`.
 */

const { AI_CM_EVENTS } = require('../../utils/events.ts');

module.exports = { AI_CM_EVENTS };
