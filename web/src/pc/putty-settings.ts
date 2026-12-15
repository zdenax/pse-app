// The settings of one PuTTY session and the saved sessions (PuTTY keeps them in the registry, we in the
// browser). Only settings that do something are here; the rest of the dialog is disabled.

import type { FlowControl, NetworkTarget, Parity, SerialSettings } from "./backend";

export type PuttyProtocol = NetworkTarget["protocol"] | "serial";

export interface PuttySettings extends SerialSettings {
  protocol: PuttyProtocol;
  host: string;
  port: number;
  user: string;
  serialLine: string;
  closeOnExit: "always" | "never" | "clean";
  // Terminal
  autowrap: boolean;
  crInLf: boolean;
  lfInCr: boolean;
  localEcho: "auto" | "on" | "off";
  backspace: "bs" | "del";
  homeEnd: "standard" | "rxvt";
  bell: "none" | "visual";
  // Window
  cols: number;
  rows: number;
  scrollback: number;
  scrollbar: boolean;
  scrollOnKey: boolean;
  scrollOnOutput: boolean;
  cursor: "block" | "underline" | "vertical";
  cursorBlinks: boolean;
  font: string;
  fontSize: number;
  gap: number;
  windowTitle: string;
  warnOnClose: boolean;
  mouse: "windows" | "compromise";
  ansiColours: boolean;
  /** #rrggbb in the order of `colourNames`. */
  colours: string[];
}

export const colourNames = [
  "Default Foreground", "Default Bold Foreground", "Default Background", "Default Bold Background", "Cursor Text", "Cursor Colour",
  "ANSI Black", "ANSI Black Bold", "ANSI Red", "ANSI Red Bold", "ANSI Green", "ANSI Green Bold", "ANSI Yellow", "ANSI Yellow Bold",
  "ANSI Blue", "ANSI Blue Bold", "ANSI Magenta", "ANSI Magenta Bold", "ANSI Cyan", "ANSI Cyan Bold", "ANSI White", "ANSI White Bold",
];

/** Place of an ANSI colour (0 to 15) in `colours`. */
export const ansiColour = (index: number): number => 6 + (index % 8) * 2 + (index >= 8 ? 1 : 0);

export const fonts = ["Courier New", "Consolas", "Cascadia Mono", "Lucida Console", "Menlo"];
export const defaultPorts: Record<PuttyProtocol, number> = { ssh: 22, telnet: 23, rlogin: 513, supdup: 137, raw: 0, serial: 0 };

export const defaultSettings: PuttySettings = {
  protocol: "ssh",
  host: "",
  port: 22,
  user: "",
  serialLine: "COM1",
  speed: 9600,
  dataBits: 8,
  stopBits: 1,
  parity: "None",
  flow: "XON/XOFF",
  closeOnExit: "clean",
  autowrap: true,
  crInLf: false,
  lfInCr: false,
  localEcho: "auto",
  backspace: "del",
  homeEnd: "standard",
  bell: "visual",
  cols: 80,
  rows: 24,
  scrollback: 2000,
  scrollbar: true,
  scrollOnKey: false,
  scrollOnOutput: true,
  cursor: "block",
  cursorBlinks: false,
  font: "Courier New",
  fontSize: 10,
  gap: 1,
  windowTitle: "",
  warnOnClose: true,
  mouse: "compromise",
  ansiColours: true,
  colours: [
    "#bbbbbb", "#ffffff", "#000000", "#555555", "#000000", "#00ff00",
    "#000000", "#555555", "#bb0000", "#ff5555", "#00bb00", "#55ff55", "#bbbb00", "#ffff55",
    "#0000bb", "#5555ff", "#bb00bb", "#ff55ff", "#00bbbb", "#55ffff", "#bbbbbb", "#ffffff",
  ],
};

const choices: Partial<Record<keyof PuttySettings, readonly unknown[]>> = {
  protocol: Object.keys(defaultPorts),
  parity: ["None", "Odd", "Even", "Mark", "Space"] satisfies Parity[],
  flow: ["None", "XON/XOFF", "RTS/CTS", "DSR/DTR"] satisfies FlowControl[],
  closeOnExit: ["always", "never", "clean"],
  localEcho: ["auto", "on", "off"],
  backspace: ["bs", "del"],
  homeEnd: ["standard", "rxvt"],
  bell: ["none", "visual"],
  cursor: ["block", "underline", "vertical"],
  mouse: ["windows", "compromise"],
};

const limits: Partial<Record<keyof PuttySettings, [number, number]>> = {
  cols: [20, 250], rows: [4, 100], scrollback: [0, 20000], fontSize: [6, 36], gap: [0, 40],
};

/** Whatever was typed or stored, brought to settings the terminal can work with. */
export function sanitize(stored: unknown): PuttySettings {
  const result: Record<string, unknown> = { ...defaultSettings };
  for (const [name, value] of Object.entries(typeof stored === "object" && stored !== null ? stored : {})) {
    const key = name as keyof PuttySettings;
    if (!Object.hasOwn(defaultSettings, key) || typeof value !== typeof defaultSettings[key]) continue;
    if (choices[key] && !choices[key].includes(value)) continue;
    if (key === "colours" && !(Array.isArray(value) && value.length === colourNames.length && value.every((c) => /^#[0-9a-f]{6}$/i.test(String(c))))) continue;
    const limit = limits[key];
    if (typeof value === "number" && !Number.isFinite(value)) continue;
    result[key] = limit ? Math.min(limit[1], Math.max(limit[0], Math.round(value as number))) : value;
  }
  return result as unknown as PuttySettings;
}

/** "COM1" or the host: names the window and the messages. */
export const targetName = (settings: PuttySettings): string => (settings.protocol === "serial" ? settings.serialLine : settings.host);

// MARK: Saved sessions

export const defaultSessionName = "Default Settings";
const storageKey = "netsketch.putty.sessions";
type TextStorage = Pick<Storage, "getItem" | "setItem">;

export class SavedSessions {
  private readonly sessions: Map<string, PuttySettings>;

  constructor(private readonly storage: TextStorage | null = browserStorage()) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(storage?.getItem(storageKey) ?? "null");
    } catch {
      // Blocked or broken storage: start with the defaults.
    }
    this.sessions = new Map(Object.entries(typeof parsed === "object" && parsed !== null ? parsed : {}).map(([name, value]) => [name, sanitize(value)]));
  }

  /** "Default Settings" first, the rest by the alphabet. */
  get names(): string[] {
    return [defaultSessionName, ...[...this.sessions.keys()].filter((name) => name !== defaultSessionName).sort((a, b) => a.localeCompare(b))];
  }

  load(name: string): PuttySettings | null {
    return this.sessions.get(name) ?? (name === defaultSessionName ? defaultSettings : null);
  }

  save(name: string, settings: PuttySettings): void {
    this.sessions.set(name, sanitize(settings));
    this.store();
  }

  /** False for "Default Settings" and for a name that is not there. */
  delete(name: string): boolean {
    if (name === defaultSessionName || !this.sessions.delete(name)) return false;
    this.store();
    return true;
  }

  private store(): void {
    try {
      this.storage?.setItem(storageKey, JSON.stringify(Object.fromEntries(this.sessions)));
    } catch {
      // Storage full or blocked: the sessions live until the page is closed.
    }
  }
}

function browserStorage(): TextStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
