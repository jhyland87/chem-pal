import { translator as translatorConfig } from '@/../config.json';
import { getMessageKeys } from '@/helpers/i18n';
import { decodeKeyMarkers } from '@/helpers/i18nMarkers';

/** Attributes that carry translated text, the visible ones first. */
const TEXT_ATTRIBUTES = ['placeholder', 'title', 'alt', 'aria-label'] as const;

/** How many ancestors to climb looking for a label (e.g. an icon inside a button). */
const MAX_ANCESTOR_DEPTH = translatorConfig.inspectAncestorDepth;

/** Marks the translator's own UI, which the inspector leaves alone. */
export const TRANSLATOR_UI_ATTRIBUTE = 'data-translator-ui';

/**
 * A piece of UI and the message keys that rendered its text.
 * @category Components
 * @source
 */
export interface MessageHit {
  /** The element whose own text or attributes carry the markers. */
  readonly element: Element;
  /** The message keys found on it, in order of appearance. */
  readonly keys: readonly string[];
}

/**
 * Collects the message keys marked on one element: its own text nodes (not its
 * descendants') and its text-bearing attributes.
 * @param element - The element to read.
 * @returns The message keys found, without duplicates.
 * @source
 */
function keysOnElement(element: Element): string[] {
  let text = '';
  for (const node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) text += node.nodeValue ?? '';
  }
  for (const attribute of TEXT_ATTRIBUTES) {
    text += element.getAttribute(attribute) ?? '';
  }
  const messageKeys = getMessageKeys();
  return decodeKeyMarkers(text).flatMap((index) => messageKeys[index] ?? []);
}

/**
 * Finds the translated text under a pointer target: the target itself, or the
 * nearest of a few ancestors, that carries key markers. The translator's own UI
 * is skipped.
 * @category Components
 * @param target - The element under the pointer.
 * @returns The element and its message keys, or `undefined` if none is marked.
 * @example
 * ```typescript
 * findMessageKeys(document.querySelector('button svg'));
 * // { element: <button aria-label="Retry">, keys: ['results_retry'] }
 * ```
 * @source
 */
export function findMessageKeys(target: Element | null): MessageHit | undefined {
  if (!target || target.closest(`[${TRANSLATOR_UI_ATTRIBUTE}]`)) return undefined;
  let element: Element | null = target;
  for (let depth = 0; element && depth <= MAX_ANCESTOR_DEPTH; depth += 1) {
    const keys = keysOnElement(element);
    if (keys.length > 0) return { element, keys };
    element = element.parentElement;
  }
  return undefined;
}
