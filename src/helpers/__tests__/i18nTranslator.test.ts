import { CACHE } from '@/constants/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { localStore } = vi.hoisted(() => ({ localStore: {} as Record<string, unknown> }));
vi.mock('@/utils/storage', () => ({
  cstorage: {
    local: {
      get: async (keys: string[]) => Object.fromEntries(keys.map((key) => [key, localStore[key]])),
      set: async (items: Record<string, unknown>) => {
        Object.assign(localStore, items);
      },
      remove: async (key: string) => {
        delete localStore[key];
      },
    },
  },
}));

const {
  clearMessageOverrides,
  getMessageInfo,
  getMessageKeys,
  getMessageOverrides,
  i18n,
  markMessageOverridesSent,
  setLocale,
  setMessageOverride,
  setTranslatorMode,
} = await import('@/helpers/i18n');
const { decodeKeyMarkers, stripKeyMarkers } = await import('@/helpers/i18nMarkers');

describe('translator mode', () => {
  beforeEach(async () => {
    for (const key of Object.keys(localStore)) delete localStore[key];
    await setLocale('pl');
  });

  afterEach(async () => {
    await setTranslatorMode(false);
    await setLocale('en');
  });

  it('leaves i18n() output untouched while the mode is off', () => {
    expect(i18n('results_retry')).toBe('Ponów');
    expect(decodeKeyMarkers(i18n('results_retry'))).toEqual([]);
  });

  it('tags i18n() output with an invisible marker naming its key', async () => {
    await setTranslatorMode(true);

    const text = i18n('results_error', ['boom']);
    expect(stripKeyMarkers(text)).toBe('Błąd: boom');
    expect(decodeKeyMarkers(text).map((index) => getMessageKeys()[index])).toEqual([
      'results_error',
    ]);
  });

  it('returns unknown keys unmarked', async () => {
    await setTranslatorMode(true);
    expect(i18n('no_such_key_at_all')).toBe(stripKeyMarkers(i18n('no_such_key_at_all')));
  });

  it('describes a key: English source, shipped and current text, placeholders', () => {
    expect(getMessageInfo('results_error')).toEqual({
      key: 'results_error',
      source: 'Error: $error$',
      shipped: 'Błąd: $error$',
      current: 'Błąd: $error$',
      placeholders: ['error'],
    });
    expect(getMessageInfo('no_such_key_at_all')).toBeUndefined();
  });

  it('applies an edit live, keeps placeholder substitution, and persists it', async () => {
    await setTranslatorMode(true);
    setMessageOverride('results_error', 'Wystąpił błąd: $error$');

    expect(stripKeyMarkers(i18n('results_error', ['boom']))).toBe('Wystąpił błąd: boom');
    expect(getMessageInfo('results_error')?.current).toBe('Wystąpił błąd: $error$');
    expect(getMessageOverrides()).toEqual({
      results_error: { message: 'Wystąpił błąd: $error$', from: 'Błąd: $error$' },
    });
    await vi.waitFor(() =>
      expect(localStore[CACHE.TRANSLATION_OVERRIDES]).toEqual({ pl: getMessageOverrides() }),
    );
  });

  it('clears an edit when reverted or set back to the shipped text', async () => {
    await setTranslatorMode(true);
    setMessageOverride('results_retry', 'Jeszcze raz');
    setMessageOverride('results_retry', 'Ponów');
    expect(getMessageOverrides()).toEqual({});

    setMessageOverride('results_retry', 'Jeszcze raz');
    setMessageOverride('results_retry', undefined);
    expect(stripKeyMarkers(i18n('results_retry'))).toBe('Ponów');
  });

  it('keeps edits per locale', async () => {
    await setTranslatorMode(true);
    setMessageOverride('results_retry', 'Jeszcze raz');

    await setLocale('de');
    expect(getMessageOverrides()).toEqual({});
    expect(getMessageOverrides('pl')).toHaveProperty('results_retry');
  });

  it('restores saved edits when switched on, and drops them from the page when off', async () => {
    localStore[CACHE.TRANSLATION_OVERRIDES] = {
      pl: { results_retry: { message: 'Jeszcze raz', from: 'Ponów' } },
    };

    await setTranslatorMode(true);
    expect(stripKeyMarkers(i18n('results_retry'))).toBe('Jeszcze raz');

    await setTranslatorMode(false);
    expect(i18n('results_retry')).toBe('Ponów');
    expect(localStore[CACHE.TRANSLATION_OVERRIDES]).toHaveProperty('pl.results_retry');
  });

  it('drops a saved edit whose shipped text has since changed', async () => {
    localStore[CACHE.TRANSLATION_OVERRIDES] = {
      pl: {
        results_retry: { message: 'Jeszcze raz', from: 'An older shipped string' },
        results_error: { message: 'Wystąpił błąd: $error$', from: 'Błąd: $error$' },
      },
      xx: { results_retry: { message: 'x', from: 'y' } },
    };

    await setTranslatorMode(true);
    expect(Object.keys(getMessageOverrides())).toEqual(['results_error']);
    expect(getMessageOverrides('xx')).toEqual({});
  });

  it('clears every edit, in every locale, from the page and from storage', async () => {
    await setTranslatorMode(true);
    setMessageOverride('results_retry', 'Jeszcze raz');
    await setLocale('de');
    setMessageOverride('results_retry', 'Nochmal');
    await vi.waitFor(() => expect(localStore[CACHE.TRANSLATION_OVERRIDES]).toHaveProperty('de'));

    await clearMessageOverrides();
    expect(getMessageOverrides('pl')).toEqual({});
    expect(getMessageOverrides('de')).toEqual({});
    expect(localStore).not.toHaveProperty(CACHE.TRANSLATION_OVERRIDES);
    expect(stripKeyMarkers(i18n('results_retry'))).toBe('Wiederholen');
  });

  it('flags edits as sent', async () => {
    await setTranslatorMode(true);
    setMessageOverride('results_retry', 'Jeszcze raz');
    markMessageOverridesSent();
    expect(getMessageOverrides().results_retry.sent).toBe(true);

    // Editing again makes it unsent.
    setMessageOverride('results_retry', 'Spróbuj ponownie');
    expect(getMessageOverrides().results_retry.sent).toBeUndefined();
  });
});
