import { useSyncExternalStore } from 'react';

import { i18n as i18nConfig } from '@/../config.json';
import { CACHE } from '@/constants/common';
import { getErrorMessage } from '@/helpers/exceptions';
import { encodeKeyMarker } from '@/helpers/i18nMarkers';
import { Logger } from '@/utils/Logger';
import { cstorage } from '@/utils/storage';

/** A single translated message plus its optional positional placeholders. */
interface MessageEntry {
  message: string;
  placeholders?: Record<string, { content: string }>;
}

/** A locale's full key → entry table (the shape of a `messages.json`). */
type MessageTable = Record<string, MessageEntry>;

/**
 * A translator's replacement for one shipped message.
 * @category Helpers
 * @source
 */
export interface MessageOverride {
  /** The translator's text. */
  readonly message: string;
  /** The shipped text it replaced; a mismatch later means the override is stale. */
  readonly from: string;
  /** Whether this edit has already been sent to the maintainer. */
  readonly sent?: boolean;
}

/** Overrides keyed by locale code, then by message key. */
type OverrideTable = Record<string, Record<string, MessageOverride>>;

/**
 * Everything the translator UI shows about one message key.
 * @category Helpers
 * @source
 */
export interface MessageInfo {
  /** The message key. */
  readonly key: string;
  /** The English text, unsubstituted. */
  readonly source: string;
  /** The active locale's shipped text, unsubstituted. */
  readonly shipped: string;
  /** What currently renders: the override if there is one, else the shipped text. */
  readonly current: string;
  /** The `$name$` placeholder names the message may use. */
  readonly placeholders: readonly string[];
}

const logger = new Logger('i18n');

// Locale used for the initial render and as the fallback when a key is missing;
// sourced from `config.json` (i18n.defaultLocale). Its table is bundled eagerly (below).
const DEFAULT_LOCALE = i18nConfig.defaultLocale;

// The default locale's table, bundled with the app because every other locale falls
// back to it and the first render needs it synchronously. `import.meta.glob` patterns
// must be literals, so this names `en` directly; a unit test pins it to
// `i18n.defaultLocale` in config.json.
const defaultTables = import.meta.glob<MessageTable>('/src/_locales/en/messages.json', {
  eager: true,
  import: 'default',
});

// Every other `src/_locales/<code>/messages.json` as a lazy loader, so each locale is its
// own chunk fetched from the extension package only when selected — instead of all of
// them sitting in the startup bundle. Keys are the matched paths (e.g.
// "/src/_locales/pl/messages.json"). Locale switching stays in-memory, unlike
// `chrome.i18n`, which is fixed to the browser UI language.
const lazyTables = import.meta.glob<MessageTable>(
  ['/src/_locales/*/messages.json', '!/src/_locales/en/messages.json'],
  { import: 'default' },
);

/**
 * Extracts the locale code from a `_locales` glob path.
 * @param path - A glob key such as `"/src/_locales/pl/messages.json"`.
 * @returns The locale code (`"pl"`), or `undefined` if the path doesn't match.
 * @example
 * ```ts
 * localeCodeFromPath('/src/_locales/pl/messages.json'); // => "pl"
 * ```
 * @source
 */
function localeCodeFromPath(path: string): string | undefined {
  return /\/_locales\/([^/]+)\/messages\.json$/.exec(path)?.[1];
}

// Tables available synchronously: the default locale up front, others as they load.
const messageTables: Record<string, MessageTable> = {};
for (const [path, table] of Object.entries(defaultTables)) {
  const code = localeCodeFromPath(path);
  if (code) messageTables[code] = table;
}

// Loader per lazily-bundled locale code.
const localeLoaders: Record<string, () => Promise<MessageTable>> = {};
for (const [path, load] of Object.entries(lazyTables)) {
  const code = localeCodeFromPath(path);
  if (code) localeLoaders[code] = load;
}

// Every shipped locale, loaded or not.
const availableLocales = [
  ...new Set([...Object.keys(messageTables), ...Object.keys(localeLoaders)]),
].sort();

let currentLocale = DEFAULT_LOCALE;

// The most recent locale `setLocale` was asked for; lets a slow load be discarded when a
// newer request has superseded it.
let requestedLocale = DEFAULT_LOCALE;

const listeners = new Set<() => void>();

// Every message key, sorted; a key's position here is the index its marker encodes.
const messageKeys = Object.keys(messageTables[DEFAULT_LOCALE] ?? {}).sort();
const messageKeyIndexes = new Map(messageKeys.map((key, index) => [key, index]));

// Translator mode state: whether `i18n()` tags its results, and the live edits.
let markersEnabled = false;
let overrides: OverrideTable = {};

// Bumped whenever translator state changes what `i18n()` returns.
let revision = 0;

/**
 * Notifies every subscriber that translated output may have changed.
 * @source
 */
function notifyListeners(): void {
  for (const listener of listeners) listener();
}

/**
 * Bumps the revision and re-renders subscribers after a translator-mode change.
 * @source
 */
function bumpRevision(): void {
  revision += 1;
  notifyListeners();
}

/**
 * Substitutes `$name$` placeholders in a message using the entry's `placeholders`
 * map, whose `content` is a `$1`-style index into the substitutions array —
 * mirroring how `chrome.i18n.getMessage` fills named placeholders.
 * @param entry - The message entry to render.
 * @param substitutions - Positional substitution value(s), if any.
 * @returns The message with placeholders replaced.
 * @example
 * ```ts
 * applySubstitutions({ message: "Error: $error$", placeholders: { error: { content: "$1" } } }, ["boom"]);
 * // => "Error: boom"
 * ```
 * @source
 */
function applySubstitutions(entry: MessageEntry, substitutions?: string | string[]): string {
  if (!entry.placeholders || substitutions === undefined) return entry.message;
  const subs = Array.isArray(substitutions) ? substitutions : [substitutions];
  let message = entry.message;
  for (const [name, def] of Object.entries(entry.placeholders)) {
    const match = /^\$(\d+)$/.exec(def.content ?? '');
    if (!match) continue;
    message = message.replaceAll(`$${name}$`, subs[Number(match[1]) - 1] ?? '');
  }
  return message;
}

/**
 * Resolves a message key against a locale, falling back to the default locale,
 * then to `chrome.i18n` (for keys only present at runtime), then the raw key.
 * @param locale - The locale to resolve against.
 * @param key - The message key.
 * @param substitutions - Positional substitution value(s), if any.
 * @returns The resolved, substituted message.
 * @example
 * ```ts
 * resolveMessage("pl", "results_retry"); // => "Ponów"
 * ```
 * @source
 */
function resolveMessage(locale: string, key: string, substitutions?: string | string[]): string {
  const entry = messageTables[locale]?.[key] ?? messageTables[DEFAULT_LOCALE]?.[key];
  const override = overrides[locale]?.[key];
  if (entry && override) {
    return applySubstitutions({ ...entry, message: override.message }, substitutions);
  }
  if (entry) return applySubstitutions(entry, substitutions);
  if (typeof chrome !== 'undefined' && chrome.i18n?.getMessage) {
    return chrome.i18n.getMessage(key, substitutions);
  }
  return key;
}

/**
 * Translates a message key into the currently-active locale. Drop-in replacement
 * for `chrome.i18n.getMessage(key, subs)`, but reads the app's own locale so the
 * UI can switch language live (see {@link setLocale}).
 * @category Helpers
 * @param key - The message key, e.g. `"results_retry"`.
 * @param substitutions - Positional substitution value(s) for `$name$` placeholders.
 * @returns The translated, substituted string (or the key if unknown).
 * @example
 * ```ts
 * i18n("results_error", ["timeout"]); // => "Error: timeout" (en) / "Błąd: timeout" (pl)
 * ```
 * @source
 */
export function i18n(key: string, substitutions?: string | string[]): string {
  const message = resolveMessage(currentLocale, key, substitutions);
  if (!markersEnabled) return message;
  const index = messageKeyIndexes.get(key);
  return index === undefined ? message : message + encodeKeyMarker(index);
}

/**
 * The locale codes that ship a `messages.json`, sorted alphabetically.
 * @category Helpers
 * @returns The available locale codes, e.g. `["en", "pl"]`.
 * @example
 * ```ts
 * getAvailableLocales(); // => ["en", "pl"]
 * ```
 * @source
 */
export function getAvailableLocales(): string[] {
  return [...availableLocales];
}

/**
 * Maps a language tag to the shipped locale that best matches it. Shipped codes follow
 * Chrome's folder naming (`"zh_CN"`), while stored and browser languages are BCP 47
 * (`"zh-CN"`), so the match ignores case and the separator. Tries the full tag, then the
 * base language, then any regional variant of that language.
 * @category Helpers
 * @param tag - A language tag or locale code, e.g. `"en-US"`, `"zh-CN"` or `"pt_BR"`.
 * @returns The shipped locale code, or `undefined` when none matches.
 * @example
 * ```ts
 * resolveLocale("en-US"); // => "en"
 * resolveLocale("zh-CN"); // => "zh_CN"
 * resolveLocale("pt"); // => "pt_BR"
 * resolveLocale("xx"); // => undefined
 * ```
 * @source
 */
export function resolveLocale(tag: string): string | undefined {
  const wanted = tag.replace(/_/g, '-').toLowerCase();
  const base = wanted.split('-')[0];
  const normalized = availableLocales.map((code) => ({
    code,
    tag: code.replace(/_/g, '-').toLowerCase(),
  }));
  const match =
    normalized.find((locale) => locale.tag === wanted) ??
    normalized.find((locale) => locale.tag === base) ??
    normalized.find((locale) => locale.tag.split('-')[0] === base);
  return match?.code;
}

/**
 * The currently-active locale code that {@link i18n} resolves against.
 * @category Helpers
 * @returns The active locale code, e.g. `"en"`.
 * @example
 * ```ts
 * getLocale(); // => "en"
 * ```
 * @source
 */
export function getLocale(): string {
  return currentLocale;
}

/**
 * Switches the active UI locale and notifies subscribers so the React tree
 * re-renders with the new language. The locale is matched to a shipped one with
 * {@link resolveLocale}; one that doesn't ship a `messages.json` falls back to the default; a no-op when the locale is unchanged. Non-default locales
 * are loaded on demand, so the switch happens once the table has loaded; if another
 * `setLocale` call arrives meanwhile, the older one is dropped.
 * @category Helpers
 * @param locale - The target locale code or language tag (e.g. `"pl"` or `"pl-PL"`).
 * @returns A promise that resolves once the locale has been applied (or dropped).
 * @example
 * ```ts
 * await setLocale("pl"); // UI re-renders in Polish
 * ```
 * @source
 */
export async function setLocale(locale: string): Promise<void> {
  const next = resolveLocale(locale) ?? DEFAULT_LOCALE;
  requestedLocale = next;
  if (!messageTables[next]) {
    try {
      messageTables[next] = await localeLoaders[next]();
    } catch (error) {
      // A locale that can't load leaves the UI in its current language.
      logger.warn(`Failed to load locale "${next}": ${getErrorMessage(error)}`, { error });
      return;
    }
  }
  // A newer setLocale call superseded this one while the table was loading.
  if (requestedLocale !== next) return;
  if (next === currentLocale) return;
  currentLocale = next;
  notifyListeners();
}

/**
 * Subscribes a listener to locale changes.
 * @param listener - Called whenever the active locale changes.
 * @returns An unsubscribe function.
 * @source
 */
function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * React hook that re-renders the calling component whenever the active locale
 * changes. Subscribe near the app root so a language switch cascades to the
 * whole tree; bare `i18n()` calls in descendants then resolve to the new locale.
 * @category Helpers
 * @returns The active locale code.
 * @example
 * ```tsx
 * const locale = useLocale(); // re-renders on setLocale(...)
 * ```
 * @source
 */
export function useLocale(): string {
  useSyncExternalStore(subscribeLocale, getI18nRevision, getI18nRevision);
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}

/**
 * The current translator-mode revision; changes whenever an edit or the mode
 * itself changes what {@link i18n} returns.
 * @returns The revision counter.
 * @source
 */
function getI18nRevision(): number {
  return revision;
}

/**
 * React hook returning a counter that changes whenever translator mode alters
 * what {@link i18n} returns. Add it beside the locale in the dependency list of
 * any memo that captures translated text.
 * @category Helpers
 * @returns The revision counter.
 * @example
 * ```tsx
 * const locale = useLocale();
 * const revision = useI18nRevision();
 * const columns = useMemo(() => TableColumns(), [locale, revision]);
 * ```
 * @source
 */
export function useI18nRevision(): number {
  return useSyncExternalStore(subscribeLocale, getI18nRevision, getI18nRevision);
}

/**
 * Every message key, sorted. A key's position is the index its marker encodes.
 * @category Helpers
 * @returns The message keys.
 * @example
 * ```typescript
 * getMessageKeys()[0]; // 'about_description'
 * ```
 * @source
 */
export function getMessageKeys(): readonly string[] {
  return messageKeys;
}

/**
 * Describes one message key for the translator UI.
 * @category Helpers
 * @param key - The message key.
 * @returns The key's English source, shipped and current text, and placeholders;
 * `undefined` for an unknown key.
 * @example
 * ```typescript
 * getMessageInfo('results_error');
 * // { key: 'results_error', source: 'Error: $error$', shipped: 'Błąd: $error$',
 * //   current: 'Błąd: $error$', placeholders: ['error'] }
 * ```
 * @source
 */
export function getMessageInfo(key: string): MessageInfo | undefined {
  const sourceEntry = messageTables[DEFAULT_LOCALE]?.[key];
  if (!sourceEntry) return undefined;
  const shipped = (messageTables[currentLocale]?.[key] ?? sourceEntry).message;
  return {
    key,
    source: sourceEntry.message,
    shipped,
    current: overrides[currentLocale]?.[key]?.message ?? shipped,
    placeholders: Object.keys(sourceEntry.placeholders ?? {}),
  };
}

/**
 * The translator's live edits for one locale.
 * @category Helpers
 * @param locale - The locale code; defaults to the active locale.
 * @returns The overrides keyed by message key.
 * @example
 * ```typescript
 * getMessageOverrides('pl'); // { results_retry: { message: 'Spróbuj ponownie', from: 'Ponów' } }
 * ```
 * @source
 */
export function getMessageOverrides(
  locale: string = currentLocale,
): Readonly<Record<string, MessageOverride>> {
  return overrides[locale] ?? {};
}

/**
 * Writes the overrides to extension storage so they outlive the page.
 * @returns A promise that resolves once the write settles.
 * @source
 */
async function persistOverrides(): Promise<void> {
  try {
    await cstorage.local.set({ [CACHE.TRANSLATION_OVERRIDES]: overrides });
  } catch (error) {
    logger.warn(`Failed to save translation edits: ${getErrorMessage(error)}`, { error });
  }
}

/**
 * Sets, or with no message clears, the active locale's override for one key and
 * re-renders the UI. Text equal to the shipped message clears the override too.
 * @category Helpers
 * @param key - The message key.
 * @param message - The translator's text, or `undefined` to revert.
 * @returns Nothing.
 * @example
 * ```typescript
 * setMessageOverride('results_retry', 'Spróbuj ponownie');
 * setMessageOverride('results_retry', undefined); // revert
 * ```
 * @source
 */
export function setMessageOverride(key: string, message: string | undefined): void {
  const info = getMessageInfo(key);
  if (!info) return;
  const { [key]: _removed, ...rest } = overrides[currentLocale] ?? {};
  const next = message === undefined || message === info.shipped ? undefined : message;
  overrides = {
    ...overrides,
    [currentLocale]:
      next === undefined ? rest : { ...rest, [key]: { message: next, from: info.shipped } },
  };
  bumpRevision();
  void persistOverrides();
}

/**
 * Flags every override of the active locale as sent to the maintainer.
 * @category Helpers
 * @returns Nothing.
 * @example
 * ```typescript
 * markMessageOverridesSent();
 * ```
 * @source
 */
export function markMessageOverridesSent(): void {
  const sent: Record<string, MessageOverride> = {};
  for (const [key, override] of Object.entries(overrides[currentLocale] ?? {})) {
    sent[key] = { ...override, sent: true };
  }
  overrides = { ...overrides, [currentLocale]: sent };
  bumpRevision();
  void persistOverrides();
}

/**
 * Discards every translation edit, in every locale, from the page and from
 * storage, and re-renders the UI with the shipped text.
 * @category Helpers
 * @returns A promise that resolves once storage has been cleared.
 * @example
 * ```typescript
 * await clearMessageOverrides(); // UI shows the shipped translations again
 * ```
 * @source
 */
export async function clearMessageOverrides(): Promise<void> {
  overrides = {};
  bumpRevision();
  try {
    await cstorage.local.remove(CACHE.TRANSLATION_OVERRIDES);
  } catch (error) {
    logger.warn(`Failed to clear translation edits: ${getErrorMessage(error)}`, { error });
  }
}

/**
 * Narrows a stored value to a {@link MessageOverride}.
 * @param value - The value read from storage.
 * @returns `true` if it has the override shape.
 * @source
 */
function isMessageOverride(value: unknown): value is MessageOverride {
  if (typeof value !== 'object' || value === null) return false;
  return (
    typeof Reflect.get(value, 'message') === 'string' &&
    typeof Reflect.get(value, 'from') === 'string'
  );
}

/**
 * Reads the saved overrides, keeping only those whose recorded shipped text
 * still matches, so an edit that a later release adopted stops shadowing it.
 * @returns The still-valid overrides by locale.
 * @source
 */
async function readStoredOverrides(): Promise<OverrideTable> {
  const stored = (await cstorage.local.get([CACHE.TRANSLATION_OVERRIDES]))[
    CACHE.TRANSLATION_OVERRIDES
  ];
  if (typeof stored !== 'object' || stored === null) return {};

  const valid: OverrideTable = {};
  for (const [locale, entries] of Object.entries(stored)) {
    if (!availableLocales.includes(locale) || typeof entries !== 'object' || entries === null) {
      continue;
    }
    messageTables[locale] ??= await localeLoaders[locale]();
    const kept: Record<string, MessageOverride> = {};
    for (const [key, override] of Object.entries(entries)) {
      const shipped = (messageTables[locale][key] ?? messageTables[DEFAULT_LOCALE]?.[key])?.message;
      if (isMessageOverride(override) && override.from === shipped) kept[key] = override;
    }
    valid[locale] = kept;
  }
  return valid;
}

/**
 * Turns translator mode on or off. On: `i18n()` results carry an invisible key
 * marker and the saved edits are applied. Off: both are dropped from the running
 * page (the edits stay in storage for next time).
 * @category Helpers
 * @param enabled - Whether translator mode should be active.
 * @returns A promise that resolves once the mode has been applied.
 * @example
 * ```typescript
 * await setTranslatorMode(true); // UI re-renders with markers and saved edits
 * ```
 * @source
 */
export async function setTranslatorMode(enabled: boolean): Promise<void> {
  if (enabled === markersEnabled) return;
  markersEnabled = enabled;
  overrides = {};
  bumpRevision();
  if (!enabled) return;
  try {
    const stored = await readStoredOverrides();
    // The mode was switched off again while storage was being read.
    if (!markersEnabled) return;
    overrides = stored;
    bumpRevision();
  } catch (error) {
    logger.warn(`Failed to load translation edits: ${getErrorMessage(error)}`, { error });
  }
}
