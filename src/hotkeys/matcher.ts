import type { KeyBinding, ParsedBinding } from './types';

/**
 * Detects whether the current platform is macOS. Used to expand the `mod`
 * token and to select the `mac` branch of a platform-aware `KeyBinding`.
 * Falls back to `navigator.platform` for broad compatibility; the newer
 * `userAgentData` API is preferred when available.
 * @returns `true` on macOS, `false` otherwise.
 * @example
 * ```ts
 * isMac(); // true on macOS
 * ```
 * @source
 */
export function isMac(): boolean {
  // `userAgentData` is a not-yet-standardized browser API absent from the DOM lib types;
  // widen the trusted `navigator` global to read it safely.
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  if (uaData?.platform) return /mac/i.test(uaData.platform);
  return /mac/i.test(navigator.platform);
}

/**
 * Resolves a platform-aware `KeyBinding` down to a single string for the
 * current platform. Pass-through when already a string.
 * @param binding - Shared binding string, or a `{ mac, other }` object.
 * @returns The platform-specific binding string.
 * @example
 * ```ts
 * resolveBinding("mod+s");                       // => "mod+s"
 * resolveBinding({ mac: "meta+s", other: "ctrl+shift+s" }); // => "meta+s" on macOS
 * ```
 * @source
 */
export function resolveBinding(binding: KeyBinding): string {
  if (typeof binding === 'string') return binding;
  return isMac() ? binding.mac : binding.other;
}

type ModifierFlag = 'meta' | 'ctrl' | 'alt' | 'shift';

const MOD_ALIASES: Record<string, ModifierFlag> = {
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
  ctrl: 'ctrl',
  control: 'ctrl',
  alt: 'alt',
  option: 'alt',
  shift: 'shift',
};

/**
 * Maps friendly key aliases used in sequential bindings to the lowercased
 * `KeyboardEvent.key` value they should match against. Anything not listed
 * matches its own lowercased token (e.g. `a` → `"a"`).
 */
const KEY_ALIASES: Record<string, string> = {
  up: 'arrowup',
  uparrow: 'arrowup',
  down: 'arrowdown',
  downarrow: 'arrowdown',
  left: 'arrowleft',
  leftarrow: 'arrowleft',
  right: 'arrowright',
  rightarrow: 'arrowright',
  esc: 'escape',
  enter: 'enter',
  return: 'enter',
  space: ' ',
  spacebar: ' ',
};

/** Display symbols for sequence keys that read better than the raw name. */
const SEQUENCE_SYMBOLS: Record<string, string> = {
  arrowup: '↑', // ⏶
  arrowdown: '↓', // ⏷
  arrowleft: '←', // ⏴
  arrowright: '→', // ⏵
  escape: '␛',
  enter: '⮐',
  backspace: '⌫',
  delete: '␡',
  ' ': 'Space',
};

/**
 * Parses a key-binding string such as `"mod+shift+r"` into a `ParsedBinding`.
 * The final `+`-separated token is treated as the key; earlier tokens are
 * modifiers. The `mod` token expands to `meta` on macOS and `ctrl` elsewhere.
 * @param binding - The key-binding string. Tokens are case-insensitive.
 * @returns The parsed binding, ready for matching against a `KeyboardEvent`.
 * @example
 * ```ts
 * parseBinding("mod+shift+r");
 * // => on macOS: { meta: true, ctrl: false, alt: false, shift: true, key: "r" }
 * // => on other: { meta: false, ctrl: true,  alt: false, shift: true, key: "r" }
 * ```
 * @source
 */
export function parseBinding(binding: string): ParsedBinding {
  const tokens = binding
    .split('+')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  const parsed: ParsedBinding = {
    meta: false,
    ctrl: false,
    alt: false,
    shift: false,
    key: '',
  };

  const mac = isMac();
  const last = tokens.pop() ?? '';

  for (const token of tokens) {
    if (token === 'mod') {
      if (mac) parsed.meta = true;
      else parsed.ctrl = true;
      continue;
    }
    const flag = MOD_ALIASES[token];
    if (flag) parsed[flag] = true;
  }

  parsed.key = normalizeKey(last);
  return parsed;
}

/**
 * Checks whether a `KeyboardEvent` matches a `ParsedBinding`. Matching is
 * strict on modifiers — any modifier that is not required in the binding
 * must not be held down, so `ctrl+s` will not also fire for `ctrl+shift+s`.
 * Key comparison is case-insensitive via `event.key`, falling back to the
 * physical key (`event.code`) for Alt combos.
 * @param event - The incoming keyboard event.
 * @param binding - Parsed binding returned from {@link parseBinding}.
 * @returns `true` if the event matches the binding.
 * @example
 * ```ts
 * const b = parseBinding("mod+shift+r");
 * matches(event, b); // true when ⌘⇧R (mac) or Ctrl+Shift+R (other)
 * ```
 * @source
 */
export function matches(event: KeyboardEvent, binding: ParsedBinding): boolean {
  if (event.metaKey !== binding.meta) return false;
  if (event.ctrlKey !== binding.ctrl) return false;
  if (event.altKey !== binding.alt) return false;
  // `?` is produced by Shift+/ — event.key is already "?", so don't require shift
  // separately. For other keys, enforce the shift flag strictly.
  if (binding.key !== '?' && event.shiftKey !== binding.shift) return false;
  if (normalizeKey(event.key) === binding.key) return true;
  // Alt/Option rewrites `event.key` on macOS (Option+T is "†"), so an Alt combo
  // also matches on the physical key.
  return event.altKey && keyFromCode(event.code) === binding.key;
}

/**
 * The unmodified character of a physical letter or digit key.
 * @param code - A `KeyboardEvent.code`, e.g. `"KeyT"` or `"Digit4"`.
 * @returns The lowercased letter or digit, or `undefined` for any other key.
 * @example
 * ```ts
 * keyFromCode("KeyT");   // "t"
 * keyFromCode("Digit4"); // "4"
 * keyFromCode("Comma");  // undefined
 * ```
 * @source
 */
function keyFromCode(code: string): string | undefined {
  return /^(?:Key|Digit)([A-Z0-9])$/.exec(code)?.[1].toLowerCase();
}

/**
 * Normalizes a single binding token (e.g. `"UpArrow"`, `"Esc"`, `"A"`) to the
 * lowercased `KeyboardEvent.key` value it should match. Unknown tokens map to
 * their own lowercased form.
 * @param token - A raw key token from a binding string.
 * @returns The normalized key, comparable against a lowercased `event.key`.
 * @example
 * ```ts
 * normalizeKey("UpArrow"); // "arrowup"
 * normalizeKey("Esc");     // "escape"
 * normalizeKey("A");       // "a"
 * ```
 * @source
 */
export function normalizeKey(token: string): string {
  const lower = token.trim().toLowerCase();
  return KEY_ALIASES[lower] ?? lower;
}

/**
 * Parses a sequential binding string such as `"up+up+down+down+left+right"`
 * into an ordered array of normalized keys. Unlike {@link parseBinding}, every
 * token is a key in the sequence — there are no modifiers.
 * @param binding - The sequence binding string. Tokens are case-insensitive.
 * @returns The ordered, normalized keys the user must press in turn.
 * @example
 * ```ts
 * parseSequence("up+up+down+down+left+right");
 * // => ["arrowup", "arrowup", "arrowdown", "arrowdown", "arrowleft", "arrowright"]
 * ```
 * @source
 */
export function parseSequence(binding: string): string[] {
  return binding
    .split('+')
    .map((t) => t.trim())
    .filter(Boolean)
    .map(normalizeKey);
}

/**
 * Formats a sequential binding into per-step display labels for the help
 * modal — arrows become `↑ ↓ ← →`, named keys are title-cased, and single
 * characters are upper-cased.
 * @param binding - The sequence binding string (same shape as in config).
 * @returns Labels in press order, e.g. `["↑", "↑", "↓", "↓", "←", "→"]`.
 * @example
 * ```ts
 * formatSequenceTokens("up+up+down+down+left+right"); // ["↑","↑","↓","↓","←","→"]
 * ```
 * @source
 */
export function formatSequenceTokens(binding: string): string[] {
  return parseSequence(binding).map((key) => {
    const symbol = SEQUENCE_SYMBOLS[key];
    if (symbol) return symbol;
    return key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1);
  });
}

/**
 * Formats a key-binding string into a human-readable label for display in
 * the help modal. Uses platform-appropriate symbols (⌘ ⌥ ⌃ ⇧) on macOS
 * and spelled-out names (Ctrl, Alt, Shift) elsewhere.
 * @param binding - The key-binding source (same shape as in config).
 * @returns A pretty label such as `"⌘⇧R"` or `"Ctrl+Shift+R"`.
 * @example
 * ```ts
 * formatBinding("mod+shift+r"); // "⌘⇧R" on macOS, "Ctrl+Shift+R" on other
 * formatBinding("shift+?");      // "⇧?" on macOS, "Shift+?" on other
 * ```
 * @source
 */
export function formatBinding(binding: KeyBinding): string {
  const tokens = formatBindingTokens(binding);
  return isMac() ? tokens.join('') : tokens.join('+');
}

/**
 * Like {@link formatBinding}, but returns the individual key / modifier
 * labels as an array instead of a pre-joined string. Useful when each token
 * should render as its own UI element (e.g. chip per key in the help modal)
 * so layout can flex or wrap.
 * @param binding - The key-binding source (same shape as in config).
 * @returns Array of labels in press order, e.g. `["⌘", "⇧", "R"]` or
 *   `["Ctrl", "Shift", "R"]`.
 * @example
 * ```ts
 * formatBindingTokens("mod+shift+r"); // ["⌘", "⇧", "R"] on macOS
 * formatBindingTokens("shift+?");      // ["⇧", "?"]
 * ```
 * @source
 */
export function formatBindingTokens(binding: KeyBinding): string[] {
  const mac = isMac();
  const resolved = resolveBinding(binding);
  const tokens = resolved.split('+').map((t) => t.trim().toLowerCase());
  const last = tokens.pop() ?? '';

  const symbols: Record<string, string> = mac
    ? {
        mod: '⌘',
        meta: '⌘',
        cmd: '⌘',
        command: '⌘',
        ctrl: '⌃',
        control: '⌃',
        alt: '⌥',
        option: '⌥',
        shift: '⇧',
      }
    : {
        mod: 'Ctrl',
        meta: 'Meta',
        cmd: 'Cmd',
        command: 'Cmd',
        ctrl: 'Ctrl',
        control: 'Ctrl',
        alt: 'Alt',
        option: 'Alt',
        shift: 'Shift',
      };

  const modifiers = tokens.map((t) => symbols[t] ?? t);
  const normalizedKey = normalizeKey(last);
  const keyLabel =
    SEQUENCE_SYMBOLS[normalizedKey] ??
    (last.length === 1 ? last.toUpperCase() : last.charAt(0).toUpperCase() + last.slice(1));
  return [...modifiers, keyLabel];
}
