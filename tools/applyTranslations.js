/**
 * Applies translator-mode suggestions to a locale's `messages.json`.
 *
 * Translator mode sends a `translation_suggestion` event whose `changes`
 * property is a list of `{ key, from, to }`. Save that list (or the whole
 * copied bundle, which also names the locale) to a file and run:
 *
 * ```sh
 * node tools/applyTranslations.js changes.json       # locale read from the bundle
 * node tools/applyTranslations.js changes.json pl    # locale given explicitly
 * ```
 *
 * Only the `"message"` string of each named key is rewritten, as a text edit,
 * so the rest of the file keeps its formatting. A change whose `from` no longer
 * matches the file is skipped and reported, as is an unknown key.
 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LOCALES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
  "_locales",
);

/** A JSON string literal, including its quotes. */
const JSON_STRING = String.raw`"(?:[^"\\]|\\.)*"`;

/**
 * Escapes a string for literal use inside a regular expression.
 * @param text - The text to escape.
 * @returns The escaped text.
 * @example
 * escapeRegExp("a.b"); // "a\\.b"
 * @source
 */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Rewrites the `"message"` of each changed key in a `messages.json` text.
 * @param text - The contents of a `messages.json`.
 * @param changes - The `{ key, from, to }` suggestions to apply.
 * @returns The new text, the keys applied, and the keys skipped with a reason.
 * @example
 * applyChanges('{ "a": { "message": "Hi" } }', [{ key: "a", from: "Hi", to: "Hello" }]);
 * // { text: '{ "a": { "message": "Hello" } }', applied: ["a"], skipped: [] }
 * @source
 */
export function applyChanges(text, changes) {
  const applied = [];
  const skipped = [];
  let result = text;
  for (const { key, from, to } of changes) {
    const pattern = new RegExp(
      `(${escapeRegExp(JSON.stringify(key))}\\s*:\\s*\\{\\s*"message"\\s*:\\s*)(${JSON_STRING})`,
    );
    const match = pattern.exec(result);
    if (!match) {
      skipped.push({ key, reason: "key not found" });
      continue;
    }
    if (JSON.parse(match[2]) !== from) {
      skipped.push({ key, reason: "shipped text has changed" });
      continue;
    }
    // A function replacement keeps `$` in the new text literal.
    result = result.replace(pattern, (_whole, prefix) => prefix + JSON.stringify(to));
    applied.push(key);
  }
  return { text: result, applied, skipped };
}

/**
 * Reads a suggestions file: either a bare list of changes or a copied bundle.
 * @param file - Path to the JSON file.
 * @returns The changes and, when the file is a bundle, its locale.
 * @example
 * readSuggestions("changes.json"); // { locale: "pl", changes: [{ key: "a", from: "x", to: "y" }] }
 * @source
 */
export function readSuggestions(file) {
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  if (Array.isArray(parsed)) return { locale: undefined, changes: parsed };
  return { locale: parsed.locale, changes: parsed.changes ?? [] };
}

// CLI entry point; skipped when imported by tests.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , file, localeArg] = process.argv;
  if (!file) {
    console.error("Usage: node tools/applyTranslations.js <changes.json> [locale]");
    process.exit(2);
  }
  const { locale: bundleLocale, changes } = readSuggestions(file);
  const locale = localeArg ?? bundleLocale;
  if (!locale || !/^[a-z]{2,3}$/.test(locale)) {
    console.error("No valid locale given, and the file does not name one.");
    process.exit(2);
  }
  const target = path.join(LOCALES_DIR, locale, "messages.json");
  const { text, applied, skipped } = applyChanges(readFileSync(target, "utf8"), changes);
  writeFileSync(target, text);
  console.log(`${locale}: applied ${applied.length} of ${changes.length}`);
  for (const { key, reason } of skipped) console.warn(`  skipped ${key}: ${reason}`);
  if (skipped.length > 0) process.exitCode = 1;
}
