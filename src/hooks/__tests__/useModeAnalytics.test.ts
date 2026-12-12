import { trackEvent } from '@/helpers/analytics';
import { useModeAnalytics } from '@/hooks/useModeAnalytics';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const track = vi.mocked(trackEvent);

/** Renders the hook with the given mode states, on the popup. */
function renderModes(initial: {
  advanced: boolean;
  translator: boolean;
  advancedSettings?: string[];
}) {
  return renderHook((modes) => useModeAnalytics(modes, 'popup'), { initialProps: initial });
}

describe('useModeAnalytics', () => {
  beforeEach(() => {
    track.mockClear();
  });

  it('does not report the state the page starts in', () => {
    renderModes({ advanced: true, translator: true });
    expect(track).not.toHaveBeenCalled();
  });

  it.for([
    { mode: 'advanced', from: { advanced: false, translator: false }, enabled: true },
    { mode: 'advanced', from: { advanced: true, translator: false }, enabled: false },
    { mode: 'translator', from: { advanced: true, translator: false }, enabled: true },
    { mode: 'translator', from: { advanced: true, translator: true }, enabled: false },
  ])('reports $mode mode switching to enabled=$enabled', ({ mode, from, enabled }) => {
    const { rerender } = renderModes(from);
    rerender({ ...from, [mode]: enabled });

    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith(
      'mode_changed',
      expect.objectContaining({ mode, enabled, surface: 'popup' }),
    );
  });

  it('reports both modes when leaving advanced mode ends translator mode too', () => {
    const { rerender } = renderModes({ advanced: true, translator: true });
    rerender({ advanced: false, translator: false });

    expect(track.mock.calls.map(([, params]) => [params?.mode, params?.enabled])).toEqual([
      ['advanced', false],
      ['translator', false],
    ]);
  });

  it('logs the automatic switch-off when advanced mode is left', () => {
    const advancedSettings = ['showSupplierStatus', 'translatorMode'];
    const { rerender } = renderModes({ advanced: true, translator: true, advancedSettings });
    // The settings are reset in the same update that leaves advanced mode.
    rerender({ advanced: false, translator: false, advancedSettings: [] });

    expect(track.mock.calls.map(([, params]) => params)).toEqual([
      expect.objectContaining({
        mode: 'advanced',
        automatic: false,
        reset_settings: advancedSettings,
      }),
      expect.objectContaining({ mode: 'translator', enabled: false, automatic: true }),
    ]);
  });

  it('marks a translator switch-off by the user as not automatic', () => {
    const { rerender } = renderModes({ advanced: true, translator: true });
    rerender({ advanced: true, translator: false });
    expect(track).toHaveBeenCalledWith(
      'mode_changed',
      expect.objectContaining({ mode: 'translator', automatic: false }),
    );
  });

  it('stays quiet on a re-render with nothing changed', () => {
    const { rerender } = renderModes({ advanced: true, translator: false });
    rerender({ advanced: true, translator: false });
    expect(track).not.toHaveBeenCalled();
  });
});
