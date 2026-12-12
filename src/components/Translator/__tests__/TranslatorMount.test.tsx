import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { localStore, settings, advanced } = vi.hoisted(() => ({
  localStore: {} as Record<string, unknown>,
  advanced: { current: true },
  settings: { current: { translatorMode: true } as Record<string, unknown> },
}));
vi.mock('@/utils/storage', () => ({
  cstorage: {
    local: {
      get: async (keys: string[]) => Object.fromEntries(keys.map((key) => [key, localStore[key]])),
      set: async (items: Record<string, unknown>) => {
        Object.assign(localStore, items);
      },
    },
  },
}));

const setUserSettings = vi.fn();
vi.mock('@/context', () => ({
  useAppContext: () => ({
    advancedMode: advanced.current,
    userSettings: settings.current,
    setUserSettings,
  }),
}));

const { i18n, setLocale, setTranslatorMode, useLocale } = await import('@/helpers/i18n');
const { stripKeyMarkers } = await import('@/helpers/i18nMarkers');
const { TranslatorMount } = await import('../TranslatorMount');

/** A stand-in for app UI: one translated placeholder and one translated label. */
function Sample() {
  useLocale();
  return (
    <>
      <input data-testid="search" placeholder={i18n('search_placeholder')} />
      <button type="button">{i18n('results_retry')}</button>
      <TranslatorMount />
    </>
  );
}

/** The visible text of an element, without key markers. */
function visibleText(element: Element): string {
  return stripKeyMarkers(element.textContent ?? '');
}

describe('TranslatorMount', () => {
  beforeEach(async () => {
    for (const key of Object.keys(localStore)) delete localStore[key];
    settings.current = { translatorMode: true };
    advanced.current = true;
    setUserSettings.mockReset();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        json: async () => ({ results_retry: { message: 'Retry', description: 'Retry button.' } }),
      })),
    );
    await act(async () => setLocale('pl'));
  });

  afterEach(async () => {
    await act(async () => setTranslatorMode(false));
    await act(async () => setLocale('en'));
  });

  it('renders nothing and leaves text unmarked while the setting is off', async () => {
    settings.current = {};
    render(<Sample />);
    await act(async () => {});
    expect(screen.getByRole('button').textContent).toBe('Ponów');
    expect(screen.queryByText(/Przejrzyj/)).toBeNull();
  });

  it('stays dormant while advanced mode is off, even with the setting on', async () => {
    advanced.current = false;
    render(<Sample />);
    await act(async () => {});
    expect(screen.getByRole('button').textContent).toBe('Ponów');
    expect(screen.queryByText(/Przejrzyj/)).toBeNull();
  });

  it('ignores a plain click and opens the editor on Alt-click', async () => {
    render(<Sample />);
    const button = await screen.findByRole('button', { name: /Ponów/ });
    await screen.findByText(/Przejrzyj \(0\)/);

    fireEvent.click(button);
    expect(screen.queryByLabelText(/Tłumaczenie/)).toBeNull();

    fireEvent.click(button, { altKey: true });
    const field = await screen.findByLabelText(/Tłumaczenie/);
    expect(field).toHaveValue('Ponów');
    // Key, English description, and English source are all shown.
    expect(screen.getByText('results_retry')).toBeInTheDocument();
    expect(await screen.findByText(/Retry button\./)).toBeInTheDocument();
    expect(screen.getAllByText(/^Retry/).length).toBeGreaterThan(0);
  });

  it('applies a saved edit to the page and counts it in the bar', async () => {
    render(<Sample />);
    const button = await screen.findByRole('button', { name: /Ponów/ });
    await screen.findByText(/Przejrzyj \(0\)/);

    fireEvent.click(button, { altKey: true });
    fireEvent.change(await screen.findByLabelText(/Tłumaczenie/), {
      target: { value: 'Jeszcze raz' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Zapisz/ }));

    await waitFor(() => expect(visibleText(button)).toBe('Jeszcze raz'));
    expect(await screen.findByText(/Przejrzyj \(1\)/)).toBeInTheDocument();
  });

  it('works when the mode is switched on after the page has rendered', async () => {
    settings.current = {};
    const { rerender } = render(<Sample />);
    await act(async () => {});

    settings.current = { translatorMode: true };
    rerender(<Sample />);
    await screen.findByText(/Przejrzyj \(0\)/);

    fireEvent.click(screen.getByRole('button', { name: /Ponów/ }), { altKey: true });
    expect(await screen.findByLabelText(/Tłumaczenie/)).toHaveValue('Ponów');
  });

  it('finds text carried by a placeholder attribute', async () => {
    render(<Sample />);
    await screen.findByText(/Przejrzyj \(0\)/);

    fireEvent.click(screen.getByTestId('search'), { altKey: true });
    expect(await screen.findByLabelText(/Tłumaczenie/)).toHaveValue('Szukaj produktów...');
  });

  it('switches the setting off from the bar', async () => {
    render(<Sample />);
    fireEvent.click(await screen.findByRole('button', { name: /Wyjdź z trybu tłumacza/ }));
    expect(setUserSettings).toHaveBeenCalledWith({ translatorMode: false });
  });
});
