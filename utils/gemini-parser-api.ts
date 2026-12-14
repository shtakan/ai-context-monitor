/**
 * Cross-world Gemini parser API selection.
 *
 * Extension: the full parser lives in the MAIN world, content.js runs in the
 * ISOLATED world and needs a two-field stub (version + sanitize helper).
 * Hub spike: everything is injected into one MAIN world, so the full parser is
 * already present when content.js runs. A blind stub assignment there replaced
 * `splitTurnMessages` and made ingest fall back to collectContent — the live
 * long chat produced 60 assistant-only messages (431K chars, no user turns) and
 * a poisoned floor. Keep the full API whenever it is available.
 */

/** Minimal shape of the parser API used by content.js. */
export interface GeminiParserApiLike {
  splitTurnMessages?: unknown;
  [key: string]: unknown;
}

/**
 * Returns the full parser when it already provides `splitTurnMessages`,
 * otherwise the stub created by content.js.
 * @param existing Parser API found on `window` (may be missing or partial).
 * @param stub Two-field stub (PARSER_VERSION + sanitizeGeminiText).
 * @returns Full API or the stub.
 */
export function pickGeminiParserApi<T extends GeminiParserApiLike>(
  existing: GeminiParserApiLike | null | undefined,
  stub: T
): GeminiParserApiLike | T {
  if (existing && typeof existing.splitTurnMessages === 'function') return existing;
  return stub;
}
