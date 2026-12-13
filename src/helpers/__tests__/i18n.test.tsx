import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { i18n as i18nConfig } from '@/../config.json';
import {
  getAvailableLocales,
  getLocale,
  i18n,
  resolveLocale,
  setLocale,
  useLocale,
} from '@/helpers/i18n';

/** The shape of a single entry in a `messages.json` table. */
interface MessageEntry {
  message: string;
  placeholders?: Record<string, { content: string }>;
}

/** The locale used as the source of truth for key/placeholder parity. */
const REFERENCE_LOCALE = 'en';

// Load every `src/_locales/<code>/messages.json` the same way the runtime does,
// keyed by locale code, so the parity checks stay in sync with what actually ships.
const localeTables: Record<string, Record<string, MessageEntry>> = {};
for (const [path, table] of Object.entries(
  import.meta.glob<Record<string, MessageEntry>>('/src/_locales/*/messages.json', {
    eager: true,
    import: 'default',
  }),
)) {
  const code = /\/_locales\/([^/]+)\/messages\.json$/.exec(path)?.[1];
  if (code) localeTables[code] = table;
}

const referenceKeys = Object.keys(localeTables[REFERENCE_LOCALE]).sort();
const otherLocales = Object.keys(localeTables)
  .filter((code) => code !== REFERENCE_LOCALE)
  .sort();

/** A component that subscribes to the locale and renders a translated string. */
function Sample() {
  useLocale();
  return <span>{i18n('results_retry')}</span>;
}

describe('reactive i18n', () => {
  afterEach(async () => {
    await act(async () => setLocale('en'));
  });

  it('lists the locales that ship a messages.json', () => {
    expect(getAvailableLocales()).toEqual(expect.arrayContaining(['en', 'pl']));
  });

  it('keeps English bundled eagerly: it is the config default and works synchronously', () => {
    expect(i18nConfig.defaultLocale).toBe('en');
    expect(getLocale()).toBe('en');
    expect(i18n('results_retry')).toBe('Retry');
  });

  it('resolves and substitutes in the active locale', async () => {
    await setLocale('en');
    expect(i18n('results_retry')).toBe('Retry');
    expect(i18n('results_error', ['boom'])).toBe('Error: boom');

    await setLocale('pl');
    expect(i18n('results_retry')).toBe('Ponów');
    expect(i18n('results_error', ['boom'])).toBe('Błąd: boom');
  });

  it('stays in the current language until the requested locale has loaded', async () => {
    const pending = setLocale('de');
    expect(getLocale()).toBe('en');

    await pending;
    expect(getLocale()).toBe('de');
  });

  it('re-renders subscribed components when the locale changes (no refresh)', async () => {
    await setLocale('en');
    render(<Sample />);
    expect(screen.getByText('Retry')).toBeInTheDocument();

    await act(async () => setLocale('pl'));
    expect(screen.getByText('Ponów')).toBeInTheDocument();
    expect(screen.queryByText('Retry')).not.toBeInTheDocument();
  });

  it('keeps the latest request when an older, slower one resolves afterwards', async () => {
    const slower = setLocale('ru');
    const latest = setLocale('pl');
    await Promise.all([slower, latest]);

    expect(getLocale()).toBe('pl');
  });

  it('falls back to the default locale for an unknown locale', async () => {
    await setLocale('pl');
    await setLocale('xx');
    expect(getLocale()).toBe('en');
  });

  it('switches on a full language tag', async () => {
    await setLocale('zh-CN');
    expect(getLocale()).toBe('zh_CN');
  });

  it.each([
    ['a shipped code', 'pl', 'pl'],
    ['a region the locale does not ship', 'de-AT', 'de'],
    ['a BCP 47 tag for a regional locale', 'zh-CN', 'zh_CN'],
    ['a regional locale code', 'pt_BR', 'pt_BR'],
    ['a bare language that only ships regionally', 'pt', 'pt_BR'],
    ['another region of a regional locale', 'pt-PT', 'pt_BR'],
    ['upper-case input', 'FR-ca', 'fr'],
  ])('resolves %s', (_label, tag, expected) => {
    expect(resolveLocale(tag)).toBe(expected);
  });

  it.each([['xx'], ['']])('resolves no locale for "%s"', (tag) => {
    expect(resolveLocale(tag)).toBeUndefined();
  });
});

// Pure, read-only checks over the statically loaded locale tables — no rendering
// and no shared mutable state, so this block is safe to run concurrently.
describe.concurrent('locale key parity', () => {
  it('ships more than one locale to compare', ({ expect }) => {
    expect(otherLocales.length).toBeGreaterThan(0);
    expect(getAvailableLocales()).toEqual(
      expect.arrayContaining([REFERENCE_LOCALE, ...otherLocales]),
    );
  });

  // Object rows so `.for` exposes the TestContext (and its `expect`) as the
  // second arg — `.each` does not pass context, which concurrent tests need.
  const localeRows = otherLocales.map((code) => ({ code }));

  it.for(localeRows)(
    '$code defines exactly the same keys as en (no missing, no extra)',
    ({ code }, { expect }) => {
      const keys = Object.keys(localeTables[code]).sort();
      const missing = referenceKeys.filter((key) => !(key in localeTables[code]));
      const extra = keys.filter((key) => !(key in localeTables[REFERENCE_LOCALE]));

      expect({ locale: code, missing, extra }).toEqual({ locale: code, missing: [], extra: [] });
      expect(keys).toEqual(referenceKeys);
    },
  );

  it.for(localeRows)('$code has non-empty messages for every key', ({ code }, { expect }) => {
    const empty = referenceKeys.filter((key) => !localeTables[code][key]?.message?.trim());
    expect({ locale: code, empty }).toEqual({ locale: code, empty: [] });
  });

  it.for(localeRows)(
    "$code keeps each key's placeholders block identical to en",
    ({ code }, { expect }) => {
      const mismatched = referenceKeys.filter(
        (key) =>
          JSON.stringify(localeTables[REFERENCE_LOCALE][key].placeholders ?? null) !==
          JSON.stringify(localeTables[code][key].placeholders ?? null),
      );
      expect({ locale: code, mismatched }).toEqual({ locale: code, mismatched: [] });
    },
  );

  it.for(localeRows)(
    "$code only uses placeholder tokens declared in that key's placeholders",
    ({ code }, { expect }) => {
      const orphans: string[] = [];
      for (const key of referenceKeys) {
        const entry = localeTables[code][key];
        const declared = new Set(Object.keys(entry.placeholders ?? {}));
        for (const token of entry.message.match(/\$([a-zA-Z0-9_]+)\$/g) ?? []) {
          const name = token.slice(1, -1);
          if (!declared.has(name)) orphans.push(`${key}:${token}`);
        }
      }
      expect({ locale: code, orphans }).toEqual({ locale: code, orphans: [] });
    },
  );
});
