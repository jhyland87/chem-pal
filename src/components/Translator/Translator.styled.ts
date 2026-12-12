import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import { alpha, styled } from '@mui/material/styles';

/**
 * The single outline that glides to whichever translated text is under the
 * pointer while Alt is held. Positioned by inline `top`/`left`/`width`/`height`.
 * @source
 */
export const InspectorOutline = styled(Box)(({ theme }) => ({
  position: 'fixed',
  zIndex: theme.zIndex.tooltip + 1,
  pointerEvents: 'none',
  boxSizing: 'border-box',
  border: `1px solid ${alpha(theme.palette.info.main, 0.7)}`,
  backgroundColor: alpha(theme.palette.info.main, 0.06),
  borderRadius: 4,
  transition: theme.transitions.create(['top', 'left', 'width', 'height'], { duration: 120 }),
}));

/**
 * The small key label attached to the top-left of the {@link InspectorOutline}.
 * @source
 */
export const InspectorLabel = styled(Box)(({ theme }) => ({
  position: 'absolute',
  left: -1,
  bottom: '100%',
  maxWidth: 320,
  padding: '1px 6px',
  borderRadius: '4px 4px 0 0',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: '0.65rem',
  lineHeight: 1.5,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  color: theme.palette.info.contrastText,
  backgroundColor: alpha(theme.palette.info.main, 0.9),
}));

/**
 * The compact translator-mode pill, fixed at the bottom centre of the page.
 * @source
 */
export const TranslatorBarPaper = styled(Paper)(({ theme }) => ({
  position: 'fixed',
  bottom: theme.spacing(1),
  left: '50%',
  transform: 'translateX(-50%)',
  zIndex: theme.zIndex.snackbar,
  display: 'flex',
  alignItems: 'center',
  gap: theme.spacing(1),
  maxWidth: 'calc(100% - 32px)',
  padding: theme.spacing(0.25, 0.5, 0.25, 1.5),
  borderRadius: 999,
  border: `1px solid ${theme.palette.divider}`,
  fontSize: '0.75rem',
  whiteSpace: 'nowrap',
}));

/**
 * Monospace text for a message key.
 * @source
 */
export const MessageKey = styled(Box)(({ theme }) => ({
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: '0.7rem',
  color: theme.palette.text.secondary,
  overflowWrap: 'anywhere',
}));
