import { i18n as i18nConfig, translator as translatorConfig } from '@/../config.json';
import { getLocale, getMessageInfo, i18n, setMessageOverride } from '@/helpers/i18n';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FC, type KeyboardEvent } from 'react';
import { MessageKey } from './Translator.styled';

/**
 * Props for {@link TranslationForm}.
 * @source
 */
interface TranslationFormProps {
  /** The message key being edited. */
  readonly messageKey: string;
  /** The key's English description, when loaded. */
  readonly description?: string;
  /** Called after the edit is saved, reset, or cancelled. */
  readonly onDone: () => void;
}

/**
 * The editor for one message: its key, what the text is meant to convey (in
 * English), the English source, and a field holding the current translation.
 * Saving applies the edit to the live UI straight away. Mount it with a `key`
 * of the message key so the draft resets when the message changes.
 * @component
 * @category Components
 * @param props - The message key, its description, and a completion callback.
 * @returns The form, or `null` for an unknown key.
 * @example
 * ```tsx
 * <TranslationForm key="results_retry" messageKey="results_retry" onDone={close} />
 * ```
 * @source
 */
export const TranslationForm: FC<TranslationFormProps> = ({ messageKey, description, onDone }) => {
  const info = getMessageInfo(messageKey);
  const [draft, setDraft] = useState(info?.current ?? '');
  if (!info) return null;

  const missing = info.placeholders.filter((name) => !draft.includes(`$${name}$`));
  const canSave = draft.trim().length > 0 && missing.length === 0;
  const showSource = getLocale() !== i18nConfig.defaultLocale;

  const save = () => {
    if (!canSave) return;
    setMessageOverride(messageKey, draft);
    onDone();
  };
  const reset = () => {
    setMessageOverride(messageKey, undefined);
    onDone();
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    save();
  };

  let helperText: string | undefined;
  if (missing.length > 0) {
    helperText = i18n('translator_editor_missing_placeholder', [
      missing.map((name) => `$${name}$`).join(' '),
    ]);
  } else if (info.placeholders.length > 0) {
    helperText = i18n('translator_editor_placeholders', [
      info.placeholders.map((name) => `$${name}$`).join(' '),
    ]);
  }

  return (
    <Stack spacing={1}>
      <MessageKey>{messageKey}</MessageKey>
      <Typography variant="body2" color="text.secondary" sx={{ fontStyle: 'italic' }}>
        {description ?? i18n('translator_editor_no_description')}
      </Typography>
      {showSource && (
        <Box>
          <Typography variant="caption" color="text.secondary">
            {i18n('translator_editor_source')}
          </Typography>
          <Typography variant="body2">{info.source}</Typography>
        </Box>
      )}
      <TextField
        autoFocus
        multiline
        fullWidth
        size="small"
        label={i18n('translator_editor_translation')}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        error={missing.length > 0}
        helperText={helperText}
        slotProps={{ htmlInput: { maxLength: translatorConfig.maxMessageChars } }}
      />
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        {info.current !== info.shipped && (
          <Button size="small" color="inherit" onClick={reset} sx={{ mr: 'auto' }}>
            {i18n('translator_editor_reset')}
          </Button>
        )}
        <Button size="small" color="inherit" onClick={onDone}>
          {i18n('translator_editor_cancel')}
        </Button>
        <Button
          size="small"
          variant="contained"
          disableElevation
          onClick={save}
          disabled={!canSave}
        >
          {i18n('translator_editor_save')}
        </Button>
      </Stack>
    </Stack>
  );
};
