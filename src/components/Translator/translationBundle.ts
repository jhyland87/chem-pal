import { translator as translatorConfig } from '@/../config.json';
import { getLocale, getMessageOverrides } from '@/helpers/i18n';

/**
 * One suggested change to a shipped message.
 * @category Components
 * @source
 */
export interface TranslationChange {
  /** The message key. */
  readonly key: string;
  /** The shipped text being replaced. */
  readonly from: string;
  /** The translator's text. */
  readonly to: string;
}

/**
 * A translator's edits for one locale, ready to send or copy.
 * @category Components
 * @source
 */
export interface TranslationBundle {
  /** The locale the edits apply to. */
  readonly locale: string;
  /** The extension version the edits were made against. */
  readonly appVersion: string;
  /** The translator's optional note. */
  readonly note: string;
  /** The suggested changes, sorted by key. */
  readonly changes: readonly TranslationChange[];
}

/**
 * Bundles the active locale's edits with an optional note.
 * @category Components
 * @param note - Free text from the translator (trimmed and length-capped).
 * @returns The bundle for the active locale.
 * @example
 * ```typescript
 * buildTranslationBundle('Anna, native speaker');
 * // { locale: 'pl', appVersion: '1.9.0', note: 'Anna, native speaker',
 * //   changes: [{ key: 'results_retry', from: 'Ponów', to: 'Spróbuj ponownie' }] }
 * ```
 * @source
 */
export function buildTranslationBundle(note: string): TranslationBundle {
  const changes = Object.entries(getMessageOverrides())
    .map(([key, override]) => ({ key, from: override.from, to: override.message }))
    .sort((a, b) => a.key.localeCompare(b.key));
  return {
    locale: getLocale(),
    appVersion: __APP_VERSION__,
    note: note.trim().slice(0, translatorConfig.maxNoteChars),
    changes,
  };
}
