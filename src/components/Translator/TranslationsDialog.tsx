import { translator as translatorConfig } from '@/../config.json';
import { trackTranslationSuggestions } from '@/helpers/analytics';
import {
  getLocale,
  getMessageInfo,
  getMessageKeys,
  getMessageOverrides,
  i18n,
  markMessageOverridesSent,
  setMessageOverride,
} from '@/helpers/i18n';
import UndoIcon from '@mui/icons-material/Undo';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FC } from 'react';
import { TRANSLATOR_UI_ATTRIBUTE } from './findMessageKeys';
import { TranslationForm } from './TranslationForm';
import { MessageKey } from './Translator.styled';
import { inspectKeyName } from './TranslatorBar';
import { buildTranslationBundle } from './translationBundle';

/** How many rows the "All text" tab renders at once. */
const MAX_LISTED = translatorConfig.maxListedMessages;

/**
 * Props for {@link TranslationsDialog}.
 * @source
 */
interface TranslationsDialogProps {
  /** English descriptions keyed by message key. */
  readonly descriptions: Readonly<Record<string, string>>;
  /** Called when the dialog should close. */
  readonly onClose: () => void;
}

/**
 * Finds the message keys whose key, English text, or current text contains the
 * search text, capped at the configured list size.
 * @param search - The text to look for; empty matches everything.
 * @returns The first matching keys and whether more were left out.
 * @source
 */
function searchMessageKeys(search: string): { keys: string[]; truncated: boolean } {
  const needle = search.trim().toLowerCase();
  const keys: string[] = [];
  for (const key of getMessageKeys()) {
    const info = getMessageInfo(key);
    const haystack = `${key}\n${info?.source ?? ''}\n${info?.current ?? ''}`.toLowerCase();
    if (needle && !haystack.includes(needle)) continue;
    if (keys.length === MAX_LISTED) return { keys, truncated: true };
    keys.push(key);
  }
  return { keys, truncated: false };
}

/**
 * The review dialog: the translator's edits (each revertable), a searchable
 * list of every message for text that can't be clicked, and the controls that
 * send the edits to the maintainer or copy them.
 * @component
 * @category Components
 * @param props - The key descriptions and a close callback.
 * @returns The dialog.
 * @example
 * ```tsx
 * <TranslationsDialog descriptions={descriptions} onClose={close} />
 * ```
 * @source
 */
export const TranslationsDialog: FC<TranslationsDialogProps> = ({ descriptions, onClose }) => {
  const [tab, setTab] = useState<'edits' | 'all'>('edits');
  const [search, setSearch] = useState('');
  const [editingKey, setEditingKey] = useState<string>();
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);

  const overrides = getMessageOverrides();
  const editedKeys = Object.keys(overrides).sort();
  const unsentCount = editedKeys.filter((key) => !overrides[key].sent).length;
  const allSent = editedKeys.length > 0 && unsentCount === 0;
  const listed = tab === 'all' ? searchMessageKeys(search) : { keys: editedKeys, truncated: false };

  const handleSend = async () => {
    setSending(true);
    const attempted = await trackTranslationSuggestions(buildTranslationBundle(note));
    setSending(false);
    if (attempted) markMessageOverridesSent();
  };
  const handleCopy = async () => {
    await navigator.clipboard?.writeText(JSON.stringify(buildTranslationBundle(note), null, 2));
    setCopied(true);
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" {...{ [TRANSLATOR_UI_ATTRIBUTE]: '' }}>
      <Tabs
        value={tab}
        onChange={(_event, value: 'edits' | 'all') => {
          setTab(value);
          setEditingKey(undefined);
        }}
        sx={{ px: 2, borderBottom: 1, borderColor: 'divider' }}
      >
        <Tab
          value="edits"
          label={i18n('translator_dialog_tab_edits', [String(editedKeys.length)])}
          sx={{ textTransform: 'none' }}
        />
        <Tab value="all" label={i18n('translator_dialog_tab_all')} sx={{ textTransform: 'none' }} />
      </Tabs>
      <DialogContent sx={{ p: 0, maxHeight: 320 }}>
        {tab === 'all' && (
          <Box sx={{ px: 2, pt: 1.5 }}>
            <TextField
              fullWidth
              size="small"
              placeholder={i18n('translator_dialog_search')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </Box>
        )}
        {listed.keys.length === 0 && tab === 'edits' && (
          <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
            {i18n('translator_dialog_empty', [inspectKeyName()])}
          </Typography>
        )}
        <List dense disablePadding>
          {listed.keys.map((key) => {
            const info = getMessageInfo(key);
            const override = overrides[key];
            if (!info) return null;
            if (key === editingKey) {
              return (
                <ListItem key={key} divider sx={{ display: 'block', py: 1.5 }}>
                  <TranslationForm
                    key={key}
                    messageKey={key}
                    description={descriptions[key]}
                    onDone={() => setEditingKey(undefined)}
                  />
                </ListItem>
              );
            }
            return (
              <ListItem
                key={key}
                divider
                disablePadding
                secondaryAction={
                  override && (
                    <IconButton
                      edge="end"
                      size="small"
                      aria-label={i18n('translator_dialog_revert')}
                      onClick={() => setMessageOverride(key, undefined)}
                    >
                      <UndoIcon fontSize="small" />
                    </IconButton>
                  )
                }
              >
                <ListItemButton onClick={() => setEditingKey(key)} sx={{ display: 'block' }}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <MessageKey>{key}</MessageKey>
                    {override?.sent && (
                      <Chip
                        size="small"
                        variant="outlined"
                        label={i18n('translator_dialog_sent_chip')}
                        sx={{ height: 16, fontSize: '0.6rem' }}
                      />
                    )}
                  </Stack>
                  {override && (
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      sx={{ textDecoration: 'line-through' }}
                    >
                      {override.from}
                    </Typography>
                  )}
                  <Typography variant="body2">{info.current}</Typography>
                </ListItemButton>
              </ListItem>
            );
          })}
        </List>
        {listed.truncated && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', p: 2 }}>
            {i18n('translator_dialog_more', [String(MAX_LISTED)])}
          </Typography>
        )}
      </DialogContent>
      <Box sx={{ px: 2, pt: 1.5, borderTop: 1, borderColor: 'divider' }}>
        <TextField
          fullWidth
          size="small"
          label={i18n('translator_dialog_note')}
          helperText={i18n('translator_dialog_disclosure', [getLocale().toUpperCase()])}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          slotProps={{ htmlInput: { maxLength: translatorConfig.maxNoteChars } }}
        />
      </Box>
      <DialogActions sx={{ px: 2 }}>
        <Button color="inherit" onClick={onClose} sx={{ mr: 'auto' }}>
          {i18n('report_close')}
        </Button>
        <Button
          color="inherit"
          onClick={() => void handleCopy()}
          disabled={editedKeys.length === 0}
        >
          {copied ? i18n('report_copied') : i18n('translator_dialog_copy')}
        </Button>
        <Button
          variant="contained"
          disableElevation
          onClick={() => void handleSend()}
          disabled={editedKeys.length === 0 || allSent || sending}
        >
          {allSent ? i18n('translator_dialog_sent') : i18n('translator_dialog_send')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
