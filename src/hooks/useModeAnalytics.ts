import { trackEvent } from '@/helpers/analytics';
import { IS_DEV_BUILD } from '@/utils/isDevBuild';
import { useEffect, useRef } from 'react';

/** The special modes whose entry and exit are reported. */
interface ModeStates {
  /** Whether the Konami-unlocked advanced mode is on. */
  readonly advanced: boolean;
  /** Whether translator mode is active (its setting and advanced mode are both on). */
  readonly translator: boolean;
  /** Names of the advanced-only settings currently set (see `activeAdvancedSettings`). */
  readonly advancedSettings?: readonly string[];
}

/**
 * Reports to PostHog whenever a special mode is entered or left, as a
 * `mode_changed` event carrying the mode, its new state, the page it happened
 * on, and whether this is a dev build. It watches the resulting state rather
 * than the controls, so every route is covered: hotkey, settings switch, the
 * translator bar, and translator mode ending because advanced mode was left.
 * The state a page starts in is not reported, only later changes.
 *
 * Leaving advanced mode switches its dependents off automatically, and that is
 * reported too: the advanced event lists the settings that were reset in
 * `reset_settings`, and a translator event caused by it has `automatic: true`.
 * @category Hooks
 * @param modes - The current state of each mode.
 * @param surface - Which page this is, e.g. `"popup"` or `"options"`.
 * @returns Nothing.
 * @example
 * ```tsx
 * useModeAnalytics({ advanced: advancedMode, translator: translatorActive }, 'popup');
 * // entering advanced mode sends:
 * // mode_changed { mode: 'advanced', enabled: true, automatic: false, surface: 'popup', dev_build: false }
 * // leaving it with translator mode on sends:
 * // mode_changed { mode: 'advanced', enabled: false, automatic: false, reset_settings: ['translatorMode'], ... }
 * // mode_changed { mode: 'translator', enabled: false, automatic: true, ... }
 * ```
 * @source
 */
export function useModeAnalytics(modes: ModeStates, surface: string): void {
  const { advanced, translator, advancedSettings = [] } = modes;
  const settingsKey = advancedSettings.join(',');
  const previous = useRef({ advanced, translator, settingsKey });

  useEffect(() => {
    const before = previous.current;
    previous.current = { advanced, translator, settingsKey };
    const leftAdvanced = before.advanced && !advanced;

    if (advanced !== before.advanced) {
      void trackEvent('mode_changed', {
        mode: 'advanced',
        enabled: advanced,
        automatic: false,
        surface,
        dev_build: IS_DEV_BUILD,
        // The settings that leaving advanced mode switched back to their defaults.
        ...(leftAdvanced && {
          reset_settings: before.settingsKey === '' ? [] : before.settingsKey.split(','),
        }),
      });
    }
    if (translator !== before.translator) {
      void trackEvent('mode_changed', {
        mode: 'translator',
        enabled: translator,
        // Translator mode ended because advanced mode was left, not by the user.
        automatic: leftAdvanced && !translator,
        surface,
        dev_build: IS_DEV_BUILD,
      });
    }
  }, [advanced, translator, settingsKey, surface]);
}
