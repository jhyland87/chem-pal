import { useAppContext } from '@/context';
import { setTranslatorMode } from '@/helpers/i18n';
import { useEffect, type FC } from 'react';
import { TranslatorLayer } from './TranslatorLayer';

// Imported statically on purpose: settings changes go through `useActionState`,
// and a `lazy` component that suspends inside that action mounts without its
// effects ever running, so the Alt-click listeners were never attached.
/**
 * Connects the persisted `translatorMode` setting to the i18n store and mounts
 * the translator UI while both it and advanced mode are on. Render once per page, inside the app context
 * and theme providers.
 * @component
 * @category Components
 * @returns The translator layer while the mode is on, otherwise `null`.
 * @example
 * ```tsx
 * <ThemeProvider>
 *   <TranslatorMount />
 * </ThemeProvider>
 * ```
 * @source
 */
export const TranslatorMount: FC = () => {
  const { advancedMode, userSettings, setUserSettings } = useAppContext();
  // Translator mode is an advanced-mode feature: without advanced mode it is dormant.
  const enabled = advancedMode && (userSettings.translatorMode ?? false);

  useEffect(() => {
    void setTranslatorMode(enabled);
  }, [enabled]);

  if (!enabled) return null;
  return (
    <TranslatorLayer onExit={() => setUserSettings({ ...userSettings, translatorMode: false })} />
  );
};
