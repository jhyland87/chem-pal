import { CACHE } from '@/constants/common';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let advancedMode = false;
vi.mock('@/context', () => ({
  useAppContext: () => ({ advancedMode }),
}));

// In-memory stand-in for the extension's local storage.
const store = new Map<string, unknown>();
vi.mock('@/utils/storage', () => ({
  cstorage: {
    local: {
      get: async (keys: string[]) =>
        Object.fromEntries(
          keys.filter((key) => store.has(key)).map((key) => [key, store.get(key)]),
        ),
      set: async (items: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(items)) store.set(key, value);
      },
      clear: async () => store.clear(),
    },
  },
}));

import { AdvancedModeIntro } from '../AdvancedModeIntro';
import { cstorage } from '@/utils/storage';

const TITLE = 'Advanced mode unlocked';

describe('AdvancedModeIntro', () => {
  beforeEach(async () => {
    advancedMode = false;
    await cstorage.local.clear();
  });

  it('stays closed outside advanced mode', async () => {
    render(<AdvancedModeIntro />);
    await Promise.resolve();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('lists the features the first time advanced mode is entered', async () => {
    advancedMode = true;
    render(<AdvancedModeIntro />);
    expect(await screen.findByText(TITLE)).toBeTruthy();
    expect(screen.getByText('Translator mode')).toBeTruthy();
    expect(screen.getByText('Search statistics')).toBeTruthy();
  });

  it('records the dismissal and does not show again', async () => {
    advancedMode = true;
    const first = render(<AdvancedModeIntro />);
    fireEvent.click(await screen.findByRole('button', { name: 'Got it' }));
    await waitFor(async () => {
      const stored = await cstorage.local.get([CACHE.ADVANCED_INTRO_SEEN]);
      expect(stored[CACHE.ADVANCED_INTRO_SEEN]).toBe(true);
    });
    first.unmount();

    render(<AdvancedModeIntro />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('shows again once all stored data is cleared', async () => {
    await cstorage.local.set({ [CACHE.ADVANCED_INTRO_SEEN]: true });
    await cstorage.local.clear();
    advancedMode = true;
    render(<AdvancedModeIntro />);
    expect(await screen.findByText(TITLE)).toBeTruthy();
  });
});
