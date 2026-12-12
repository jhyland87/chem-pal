import { useAppContext } from '@/context';
import { CACHE } from '@/constants/common';
import { getErrorMessage } from '@/helpers/exceptions';
import { i18n } from '@/helpers/i18n';
import { Logger } from '@/utils/Logger';
import { cstorage } from '@/utils/storage';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Typography from '@mui/material/Typography';
import { useEffect, useState, type FC } from 'react';

const logger = new Logger('AdvancedModeIntro');

/** Message keys (name, description) for each feature the intro lists, in order. */
const FEATURES = [
  ['advanced_intro_stats', 'advanced_intro_stats_desc'],
  ['settings_translator_mode', 'settings_translator_mode_desc'],
  ['settings_show_supplier_status', 'settings_show_supplier_status_desc'],
  ['advanced_intro_matching', 'advanced_intro_matching_desc'],
  ['advanced_intro_logs', 'advanced_intro_logs_desc'],
  ['advanced_intro_console', 'advanced_intro_console_desc'],
  ['advanced_intro_hotkeys', 'advanced_intro_hotkeys_desc'],
] as const;

/**
 * One-time introduction to advanced mode: the first time it is unlocked, lists
 * what it adds. Closing it stores a flag, so it never shows again unless all
 * extension data is cleared. Render once per page, inside the app context.
 * @component
 * @category Components
 * @returns The intro dialog (closed unless this is the first unlock).
 * @example
 * ```tsx
 * <StatusBadges />
 * <AdvancedModeIntro />
 * ```
 * @source
 */
export const AdvancedModeIntro: FC = () => {
  const { advancedMode } = useAppContext();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!advancedMode) return;
    let cancelled = false;
    const check = async () => {
      try {
        const stored = await cstorage.local.get([CACHE.ADVANCED_INTRO_SEEN]);
        if (!cancelled && stored[CACHE.ADVANCED_INTRO_SEEN] !== true) setOpen(true);
      } catch (error) {
        logger.warn(`Failed to read the advanced intro flag: ${getErrorMessage(error)}`, {
          error,
        });
      }
    };
    void check();
    return () => {
      cancelled = true;
    };
  }, [advancedMode]);

  /**
   * Closes the intro and records that it has been seen.
   * @source
   */
  const handleClose = () => {
    setOpen(false);
    void cstorage.local.set({ [CACHE.ADVANCED_INTRO_SEEN]: true });
  };

  return (
    <Dialog open={open && advancedMode} onClose={handleClose} maxWidth="xs" fullWidth>
      <DialogTitle>{i18n('advanced_intro_title')}</DialogTitle>
      <DialogContent dividers sx={{ py: 1 }}>
        <Typography variant="body2" color="text.secondary">
          {i18n('advanced_intro_body')}
        </Typography>
        <List dense disablePadding>
          {FEATURES.map(([name, description]) => (
            <ListItem key={name} disableGutters>
              <ListItemText primary={i18n(name)} secondary={i18n(description)} />
            </ListItem>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} variant="contained" size="small" autoFocus>
          {i18n('advanced_intro_dismiss')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
