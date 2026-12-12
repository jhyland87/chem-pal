import { getErrorMessage } from '@/helpers/exceptions';
import { Logger } from '@/utils/Logger';

const logger = new Logger('messageDescriptions');

/** Path of the packaged English table, which (unlike the bundled copy) keeps descriptions. */
const ENGLISH_MESSAGES_PATH = '/_locales/en/messages.json';

let descriptionsPromise: Promise<Record<string, string>> | undefined;

/**
 * Fetches and extracts the per-key descriptions from the packaged English table.
 * @returns Descriptions keyed by message key; empty if the file can't be read.
 * @source
 */
async function fetchDescriptions(): Promise<Record<string, string>> {
  const descriptions: Record<string, string> = {};
  try {
    const response = await fetch(ENGLISH_MESSAGES_PATH);
    const table: unknown = await response.json();
    if (typeof table !== 'object' || table === null) return descriptions;
    for (const [key, entry] of Object.entries(table)) {
      const description: unknown =
        typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'description') : undefined;
      if (typeof description === 'string') descriptions[key] = description;
    }
  } catch (error) {
    logger.warn(`Failed to load message descriptions: ${getErrorMessage(error)}`, { error });
  }
  return descriptions;
}

/**
 * Loads the English description of every message key. The bundled tables have
 * descriptions stripped, so this reads the copy shipped in the extension's
 * `_locales` folder, once, the first time translator mode needs it.
 * @category Components
 * @returns Descriptions keyed by message key.
 * @example
 * ```typescript
 * (await loadMessageDescriptions())['results_retry']; // 'Button: retry a failed search.'
 * ```
 * @source
 */
export function loadMessageDescriptions(): Promise<Record<string, string>> {
  descriptionsPromise ??= fetchDescriptions();
  return descriptionsPromise;
}
