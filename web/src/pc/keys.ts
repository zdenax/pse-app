// What a key press sends down the line, with the defaults of PuTTY.

export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export interface KeyOptions {
  /** Control-H or Control-? (127) */
  backspace: "bs" | "del";
  homeEnd: "standard" | "rxvt";
}

const fixed: Record<string, string> = {
  Enter: "\r",
  Tab: "\t",
  Escape: "\x1b",
  ArrowUp: "\x1b[A",
  ArrowDown: "\x1b[B",
  ArrowRight: "\x1b[C",
  ArrowLeft: "\x1b[D",
  Insert: "\x1b[2~",
  Delete: "\x1b[3~",
  PageUp: "\x1b[5~",
  PageDown: "\x1b[6~",
  ...Object.fromEntries([11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 23, 24].map((code, i) => [`F${i + 1}`, `\x1b[${code}~`])),
};

/**
 * null = not for the line: a modifier alone, a dead key, a shortcut of the browser (Cmd).
 * Ctrl-C and Ctrl-Z belong to the device, they never copy or undo.
 */
export function keySequence(press: KeyPress, { backspace, homeEnd }: KeyOptions): string | null {
  const { key, ctrlKey, altKey, metaKey, shiftKey } = press;
  if (metaKey) return null;
  const isPrintable = [...key].length === 1;
  // AltGr arrives as Ctrl+Alt; Option on a Mac types characters like @ as well.
  if (isPrintable && (ctrlKey === altKey || (altKey && !/^[a-z]$/i.test(key)))) return key;
  if (isPrintable && altKey) return "\x1b" + key;
  if (isPrintable) {
    const code = key.toUpperCase().charCodeAt(0);
    if (code >= 64 && code <= 95) return String.fromCharCode(code - 64);
    return key === " " || key === "2" ? "\0" : key === "/" || key === "-" ? "\x1f" : key === "6" ? "\x1e" : null;
  }
  if (key === "Backspace") return (backspace === "del") !== shiftKey ? "\x7f" : "\b";
  if (key === "Home") return homeEnd === "standard" ? "\x1b[1~" : "\x1b[7~";
  if (key === "End") return homeEnd === "standard" ? "\x1b[4~" : "\x1b[8~";
  return fixed[key] ?? null;
}

/** Line ends of pasted text become Enter, as the terminal would type them. */
export const pasted = (text: string): string => text.replace(/\r\n|\n/g, "\r");
