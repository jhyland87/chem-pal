/**
 * Shared pieces of the Konami-unlocked advanced mode, used by both entry points
 * (the popup in `App.tsx` and the standalone options page in `OptionsApp.tsx`).
 * @category Helpers
 * @group Advanced Mode
 * @showCategories
 * @categoryDescription Advanced-mode unlock helpers.
 * @source
 */

import { Logger } from '@/utils/Logger';
import { getErrorMessage } from '@/helpers/exceptions';

const logger = new Logger('advancedMode');

/** Bundled chimes for entering and leaving advanced mode. */
const ADVANCED_MODE_SOUNDS = {
  on: '/static/sounds/power-up.mp3',
  off: '/static/sounds/power-down.mp3',
} as const;

/** Playback volume for the chimes — half, so they're noticeable but not startling. */
const VOLUME = 0.5;

/**
 * Plays the advanced-mode chime at half volume: a power-up on unlock, a
 * power-down on exit. Failures are swallowed — autoplay policy or a missing asset
 * must never stop the mode from toggling.
 * @param enabled - `true` when advanced mode is being turned on, `false` when off.
 * @returns Nothing; resolves once playback starts (or fails).
 * @example
 * ```ts
 * void playAdvancedModeSound(true);  // power-up
 * void playAdvancedModeSound(false); // power-down
 * ```
 * @category Helpers
 * @source
 */
export async function playAdvancedModeSound(enabled: boolean): Promise<void> {
  try {
    const audio = new Audio(enabled ? ADVANCED_MODE_SOUNDS.on : ADVANCED_MODE_SOUNDS.off);
    audio.volume = VOLUME;
    await audio.play();
  } catch (error) {
    logger.warn(`Failed to play the advanced-mode sound: ${getErrorMessage(error)}`, { error });
  }
}

/**
 * Every setting that is only reachable in advanced mode. Add any new
 * advanced-only setting here.
 */
const ADVANCED_SETTING_KEYS = [
  'fuzzScorerOverride',
  'fuzzyFilteringDisabled',
  'remoteLogLevels',
  'showSupplierStatus',
  'translatorMode',
] as const satisfies ReadonlyArray<keyof UserSettings>;

/**
 * Lists the advanced-only settings that currently hold a value, i.e. the ones
 * leaving advanced mode would reset.
 * @param settings - The current user settings.
 * @returns The names of the advanced-only settings that are set.
 * @example
 * ```ts
 * activeAdvancedSettings({ currency: 'USD', translatorMode: true });
 * // => ['translatorMode']
 * ```
 * @category Helpers
 * @source
 */
export function activeAdvancedSettings(settings: UserSettings): string[] {
  return ADVANCED_SETTING_KEYS.filter((key) => settings[key] !== undefined);
}

/**
 * Clears every setting that is only reachable in advanced mode, so each falls
 * back to its default. Called when advanced mode is left: with their controls
 * hidden again, those settings could otherwise stay active with no way to change
 * them.
 * @param settings - The current user settings.
 * @returns A copy without the advanced-only settings.
 * @example
 * ```ts
 * resetAdvancedSettings({ currency: 'USD', translatorMode: true, fuzzScorerOverride: 'ratio' });
 * // => { currency: 'USD' }
 * ```
 * @category Helpers
 * @source
 */
export function resetAdvancedSettings(settings: UserSettings): UserSettings {
  const rest = { ...settings };
  for (const key of ADVANCED_SETTING_KEYS) {
    delete rest[key];
  }
  return rest;
}
