import { getLocale, i18n } from '@/helpers/i18n';
import { isMac } from '@/hotkeys/matcher';
import CloseIcon from '@mui/icons-material/Close';
import TranslateIcon from '@mui/icons-material/Translate';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import type { FC } from 'react';
import { TRANSLATOR_UI_ATTRIBUTE } from './findMessageKeys';
import { TranslatorBarPaper } from './Translator.styled';

/**
 * The name of the key that reveals the inspector on this platform.
 * @category Components
 * @returns `"Option"` on macOS, `"Alt"` elsewhere.
 * @example
 * ```typescript
 * inspectKeyName(); // 'Option' on a Mac
 * ```
 * @source
 */
export function inspectKeyName(): string {
  return isMac() ? 'Option' : 'Alt';
}

/**
 * Props for {@link TranslatorBar}.
 * @source
 */
interface TranslatorBarProps {
  /** How many edits the active locale has. */
  readonly editCount: number;
  /** Opens the review dialog. */
  readonly onReview: () => void;
  /** Leaves translator mode. */
  readonly onExit: () => void;
}

/**
 * The quiet pill shown while translator mode is on: the language being edited,
 * how to pick text, and the way to review, send, or leave.
 * @component
 * @category Components
 * @param props - The edit count and the review / exit callbacks.
 * @returns The bar.
 * @example
 * ```tsx
 * <TranslatorBar editCount={3} onReview={openDialog} onExit={exitMode} />
 * ```
 * @source
 */
export const TranslatorBar: FC<TranslatorBarProps> = ({ editCount, onReview, onExit }) => (
  <TranslatorBarPaper elevation={3} {...{ [TRANSLATOR_UI_ATTRIBUTE]: '' }}>
    <TranslateIcon sx={{ fontSize: 16, color: 'info.main' }} />
    <Box component="span" sx={{ fontWeight: 600 }}>
      {getLocale().toUpperCase()}
    </Box>
    <Box
      component="span"
      sx={{ color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis' }}
    >
      {i18n('translator_bar_hint', [inspectKeyName()])}
    </Box>
    <Button size="small" onClick={onReview} sx={{ textTransform: 'none', borderRadius: 999 }}>
      {i18n('translator_bar_review', [String(editCount)])}
    </Button>
    <IconButton size="small" onClick={onExit} aria-label={i18n('translator_bar_exit')}>
      <CloseIcon sx={{ fontSize: 16 }} />
    </IconButton>
  </TranslatorBarPaper>
);
