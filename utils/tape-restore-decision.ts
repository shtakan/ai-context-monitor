/**
 * Решение «не применять restored tape поверх уже полной сетевой базы».
 *
 * Живой дефект 198 (2026-12-14): лента грузится асинхронно и после
 * `loader-done` снова даёт базу 125 788 при сетевой 122 908 (+2 880 символов).
 * Это возвращает бейдж 30.8 % вместо 29.9 % и расходится с hub.
 * Полная база (`baseComplete`) с уже принятой сетью (`baseSeen`) — авторитет:
 * лента нужна только для неполной/ещё не загруженной истории.
 */

/** Вход решения о пропуске tape-restore. */
export interface TapeRestoreSkipInput {
  /** Сеть отдала базу. */
  baseSeen?: boolean;
  /** База подтверждена полной. */
  baseComplete?: boolean;
}

/**
 * true — restored tape не применять: сеть уже дала полную базу.
 * @param input Состояние базы на момент завершения загрузки ленты.
 * @returns true — пропустить restore.
 */
export function shouldSkipTapeRestore(input: TapeRestoreSkipInput | null | undefined): boolean {
  var o = input || {};
  return o.baseSeen === true && o.baseComplete === true;
}
