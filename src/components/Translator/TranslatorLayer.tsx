import { getMessageOverrides, useLocale } from '@/helpers/i18n';
import { useEffect, useRef, useState, type FC } from 'react';
import { findMessageKeys, type MessageHit } from './findMessageKeys';
import { loadMessageDescriptions } from './messageDescriptions';
import { TranslationEditor } from './TranslationEditor';
import { TranslationsDialog } from './TranslationsDialog';
import { InspectorLabel, InspectorOutline } from './Translator.styled';
import { TranslatorBar } from './TranslatorBar';

/**
 * Props for {@link TranslatorLayer}.
 * @source
 */
interface TranslatorLayerProps {
  /** Leaves translator mode (switches the setting off). */
  readonly onExit: () => void;
}

/** The text currently outlined by the inspector, with its on-screen box. */
interface Inspected extends MessageHit {
  readonly rect: DOMRect;
}

/** An open editor popover. */
interface Editing {
  readonly keys: readonly string[];
  readonly anchor: { readonly top: number; readonly left: number };
}

/**
 * Translator mode's whole UI. While Alt (Option) is held, a thin outline follows
 * the translated text under the pointer and shows its message key; Alt-click
 * opens an editor for it. Without Alt the app behaves normally. Also renders the
 * bottom bar and the review dialog.
 * @component
 * @category Components
 * @param props - The exit callback.
 * @returns The layer.
 * @example
 * ```tsx
 * {userSettings.translatorMode && <TranslatorLayer onExit={exitTranslatorMode} />}
 * ```
 * @source
 */
export const TranslatorLayer: FC<TranslatorLayerProps> = ({ onExit }) => {
  // Re-render on every edit so the bar's count and the dialog stay current.
  useLocale();
  const [inspected, setInspected] = useState<Inspected>();
  const [editing, setEditing] = useState<Editing>();
  const [reviewing, setReviewing] = useState(false);
  const [descriptions, setDescriptions] = useState<Record<string, string>>({});
  const pointer = useRef({ x: 0, y: 0 });

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const loaded = await loadMessageDescriptions();
      if (!cancelled) setDescriptions(loaded);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const inspect = (target: EventTarget | null) => {
      const hit = findMessageKeys(target instanceof Element ? target : null);
      setInspected(hit && { ...hit, rect: hit.element.getBoundingClientRect() });
    };
    const clear = () => setInspected(undefined);

    const handleMove = (event: MouseEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY };
      if (event.altKey) {
        inspect(event.target);
      } else {
        clear();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Alt') return;
      inspect(document.elementFromPoint(pointer.current.x, pointer.current.y));
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Alt') clear();
    };
    // Swallow the whole Alt-press so the control under the text doesn't react.
    const handlePress = (event: MouseEvent) => {
      if (!event.altKey || event.button !== 0) return;
      const hit = findMessageKeys(event.target instanceof Element ? event.target : null);
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type !== 'click') return;
      const rect = hit.element.getBoundingClientRect();
      setEditing({ keys: hit.keys, anchor: { top: rect.bottom + 6, left: rect.left } });
      clear();
    };

    const pressEvents = ['pointerdown', 'mousedown', 'mouseup', 'click'] as const;
    document.addEventListener('mousemove', handleMove, true);
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('blur', clear);
    for (const name of pressEvents) document.addEventListener(name, handlePress, true);
    return () => {
      document.removeEventListener('mousemove', handleMove, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('blur', clear);
      for (const name of pressEvents) document.removeEventListener(name, handlePress, true);
    };
  }, []);

  return (
    <>
      {inspected && !editing && (
        <InspectorOutline
          style={{
            top: inspected.rect.top - 2,
            left: inspected.rect.left - 2,
            width: inspected.rect.width + 4,
            height: inspected.rect.height + 4,
          }}
        >
          <InspectorLabel>{inspected.keys.join(' · ')}</InspectorLabel>
        </InspectorOutline>
      )}
      {editing && (
        <TranslationEditor
          keys={editing.keys}
          anchor={editing.anchor}
          descriptions={descriptions}
          onClose={() => setEditing(undefined)}
        />
      )}
      <TranslatorBar
        editCount={Object.keys(getMessageOverrides()).length}
        onReview={() => setReviewing(true)}
        onExit={onExit}
      />
      {reviewing && (
        <TranslationsDialog descriptions={descriptions} onClose={() => setReviewing(false)} />
      )}
    </>
  );
};
