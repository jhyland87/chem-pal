import Chip from '@mui/material/Chip';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import { useState, type FC } from 'react';
import { TRANSLATOR_UI_ATTRIBUTE } from './findMessageKeys';
import { TranslationForm } from './TranslationForm';

/**
 * Props for {@link TranslationEditor}.
 * @source
 */
interface TranslationEditorProps {
  /** The message keys found on the clicked text; the first is edited by default. */
  readonly keys: readonly string[];
  /** Viewport point to anchor the popover to. */
  readonly anchor: { readonly top: number; readonly left: number };
  /** English descriptions keyed by message key. */
  readonly descriptions: Readonly<Record<string, string>>;
  /** Called when the popover should close. */
  readonly onClose: () => void;
}

/**
 * The popover opened by Alt-clicking translated text. When the clicked element
 * holds several messages, chips along the top switch between them.
 * @component
 * @category Components
 * @param props - The clicked text's keys, the anchor point, and descriptions.
 * @returns The editor popover.
 * @example
 * ```tsx
 * <TranslationEditor keys={['results_retry']} anchor={{ top: 120, left: 40 }}
 *   descriptions={descriptions} onClose={close} />
 * ```
 * @source
 */
export const TranslationEditor: FC<TranslationEditorProps> = ({
  keys,
  anchor,
  descriptions,
  onClose,
}) => {
  const [selected, setSelected] = useState(keys[0]);

  return (
    <Popover
      open
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={anchor}
      transitionDuration={120}
      {...{ [TRANSLATOR_UI_ATTRIBUTE]: '' }}
      slotProps={{ paper: { sx: { width: 340, maxWidth: 'calc(100% - 32px)', p: 1.5 } } }}
    >
      {keys.length > 1 && (
        <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap" sx={{ mb: 1 }}>
          {keys.map((key) => (
            <Chip
              key={key}
              size="small"
              label={key}
              variant={key === selected ? 'filled' : 'outlined'}
              onClick={() => setSelected(key)}
            />
          ))}
        </Stack>
      )}
      <TranslationForm
        key={selected}
        messageKey={selected}
        description={descriptions[selected]}
        onDone={onClose}
      />
    </Popover>
  );
};
