import { trackEvent } from '@/helpers/analytics';
import { IS_DEV_BUILD } from '@/utils/isDevBuild';
import { useEffect, useRef } from 'react';

/** The special modes whose entry and exit are reported. */
interface ModeStates {
  /** Whether the Konami-unlocked advanced mode is on. */
  readonly advanced: boolean;
  /** Whether translator mode is active (its setting and advanced mode are both on). */
  readonly translator: boolean;
}

/**
 * Reports to PostHog whenever a special mode is entered or left, as a
 * `mode_changed` event carrying the mode, its new state, the page it happened
 * on, and whether this is a dev build. It watches the resulting state rather
 * than the controls, so every route is covered: hotkey, settings switch, the
 * translator bar, and translator mode ending because advanced mode was left.
 * The state a page starts in is not reported, only later changes.
 * @category Hooks
 * @param modes - The current state of each mode.
 * @param surface - Which page this is, e.g. `"popup"` or `"options"`.
 * @returns Nothing.
 * @example
 * ```tsx
 * useModeAnalytics({ advanced: advancedMode, translator: translatorActive }, 'popup');
 * // entering advanced mode sends:
 * // mode_changed { mode: 'advanced', enabled: true, surface: 'popup', dev_build: false }
 * ```
 * @source
 */
export function useModeAnalytics(modes: ModeStates, surface: string): void {
  const { advanced, translator } = modes;
  const previous = useRef<ModeStates>({ advanced, translator });

  useEffect(() => {
    const before = previous.current;
    previous.current = { advanced, translator };
    const changes = [
      { mode: 'advanced', enabled: advanced, changed: advanced !== before.advanced },
      { mode: 'translator', enabled: translator, changed: translator !== before.translator },
    ];
    for (const { mode, enabled, changed } of changes) {
      if (!changed) continue;
      void trackEvent('mode_changed', { mode, enabled, surface, dev_build: IS_DEV_BUILD });
    }
  }, [advanced, translator, surface]);
}
