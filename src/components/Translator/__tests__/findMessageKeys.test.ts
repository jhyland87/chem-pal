import { getMessageKeys } from '@/helpers/i18n';
import { encodeKeyMarker } from '@/helpers/i18nMarkers';
import { afterEach, describe, expect, it } from 'vitest';
import { findMessageKeys } from '../findMessageKeys';

/** The invisible marker for a message key. */
function mark(key: string): string {
  return encodeKeyMarker(getMessageKeys().indexOf(key));
}

/** Mounts markup in the document and returns the element with the given id. */
function mount(html: string, id = 'target'): Element {
  document.body.innerHTML = html;
  return document.getElementById(id) as Element;
}

describe('findMessageKeys', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it("reads the key from an element's own text", () => {
    const target = mount(`<span id="target">Retry${mark('results_retry')}</span>`);
    expect(findMessageKeys(target)).toEqual({ element: target, keys: ['results_retry'] });
  });

  it.each(['aria-label', 'title', 'placeholder', 'alt'])('reads the key from %s', (attribute) => {
    const target = mount(
      `<input id="target" ${attribute}="Search${mark('search_placeholder')}" />`,
    );
    expect(findMessageKeys(target)?.keys).toEqual(['search_placeholder']);
  });

  it('climbs to a labelled ancestor, e.g. from an icon to its button', () => {
    const target = mount(
      `<button id="button" aria-label="Retry${mark('results_retry')}"><svg><path id="target" /></svg></button>`,
    );
    expect(findMessageKeys(target)?.element).toBe(document.getElementById('button'));
  });

  it('lists every key on an element holding several messages', () => {
    const target = mount(
      `<p id="target">a${mark('results_retry')} b${mark('search_placeholder')}</p>`,
    );
    expect(findMessageKeys(target)?.keys).toEqual(['results_retry', 'search_placeholder']);
  });

  it('ignores text that belongs to descendants, so a container is not a hit', () => {
    const target = mount(
      `<div id="target"><div><div><div><div><div><span>Retry${mark('results_retry')}</span></div></div></div></div></div></div>`,
    );
    expect(findMessageKeys(target)).toBeUndefined();
  });

  it("skips unmarked text, a missing target, and the translator's own UI", () => {
    expect(findMessageKeys(mount('<span id="target">Retry</span>'))).toBeUndefined();
    expect(findMessageKeys(null)).toBeUndefined();
    const own = mount(
      `<div data-translator-ui><span id="target">Retry${mark('results_retry')}</span></div>`,
    );
    expect(findMessageKeys(own)).toBeUndefined();
  });
});
