/**
 * Invisible markers that tag a translated string with the index of the message
 * key it came from. Translator mode appends one to every `i18n()` result so the
 * inspector can tell which key rendered any piece of UI text, with no change to
 * the call sites and nothing visible on screen.
 *
 * A marker is a delimiter, the index in base 4, and a closing delimiter. All of
 * the characters are default-ignorable code points that render as nothing; the
 * joiners that affect Indic shaping (U+200C / U+200D) are deliberately avoided.
 * @module i18nMarkers
 * @category Helpers
 * @source
 */

/** Opens and closes a marker (WORD JOINER). */
const DELIMITER = '⁠';

/** The four base-4 digits (U+2061 to U+2064, the invisible math operators). */
const DIGITS = ['⁡', '⁢', '⁣', '⁤'] as const;

/** Matches one whole marker, capturing its digits. */
const MARKER_PATTERN = /⁠([⁡-⁤]+)⁠/g;

/**
 * Encodes a message-key index as an invisible marker.
 * @category Helpers
 * @param index - A non-negative integer index into the message-key list.
 * @returns The marker string, which renders as nothing.
 * @example
 * ```typescript
 * decodeKeyMarkers(`Retry${encodeKeyMarker(42)}`); // [42]
 * ```
 * @source
 */
export function encodeKeyMarker(index: number): string {
  let digits = '';
  let rest = Math.max(0, Math.trunc(index));
  do {
    digits = DIGITS[rest % 4] + digits;
    rest = Math.floor(rest / 4);
  } while (rest > 0);
  return `${DELIMITER}${digits}${DELIMITER}`;
}

/**
 * Finds every marker in a piece of text and decodes it back to its index.
 * @category Helpers
 * @param text - Text that may contain markers.
 * @returns The decoded indexes, in order of appearance, without duplicates.
 * @example
 * ```typescript
 * decodeKeyMarkers(`Error: ${encodeKeyMarker(3)}${encodeKeyMarker(7)}`); // [3, 7]
 * decodeKeyMarkers('plain text'); // []
 * ```
 * @source
 */
export function decodeKeyMarkers(text: string): number[] {
  const indexes = new Set<number>();
  for (const match of text.matchAll(MARKER_PATTERN)) {
    let index = 0;
    for (const digit of match[1]) {
      index = index * 4 + (digit.charCodeAt(0) - DIGITS[0].charCodeAt(0));
    }
    indexes.add(index);
  }
  return [...indexes];
}

/**
 * Removes every marker from a piece of text.
 * @category Helpers
 * @param text - Text that may contain markers.
 * @returns The text as the user sees it.
 * @example
 * ```typescript
 * stripKeyMarkers(`Retry${encodeKeyMarker(42)}`); // 'Retry'
 * ```
 * @source
 */
export function stripKeyMarkers(text: string): string {
  return text.replaceAll(MARKER_PATTERN, '');
}
