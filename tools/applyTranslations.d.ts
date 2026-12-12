/**
 * Type declarations for the plain-JS `applyTranslations` tool, so tests and any
 * TypeScript caller can import it without `allowJs`.
 */

/** One translator-mode suggestion. */
export interface TranslationChange {
  key: string;
  from: string;
  to: string;
}

/** Rewrites the `"message"` of each changed key in a `messages.json` text. */
export function applyChanges(
  text: string,
  changes: TranslationChange[],
): { text: string; applied: string[]; skipped: Array<{ key: string; reason: string }> };

/** Reads a suggestions file: a bare list of changes or a copied bundle. */
export function readSuggestions(file: string): { locale?: string; changes: TranslationChange[] };
