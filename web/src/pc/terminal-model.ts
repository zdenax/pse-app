// One terminal window: the screen, the open session and what happens between them. Outlives the React
// view, so a session goes on while the player walks around the room.

import type { SessionEvents, TerminalSession } from "./backend";
import { targetName, type PuttySettings } from "./putty-settings";
import { Terminal } from "./terminal";

export type Opener = (events: SessionEvents) => Promise<TerminalSession>;

export interface TerminalHooks {
  /** The title or the state of the session changed. */
  changed(model: TerminalModel): void;
  /** Opening failed (`fatal: false`) or a running session broke. */
  failed(model: TerminalModel, message: string, fatal: boolean): void;
  /** The far end said goodbye. */
  ended(model: TerminalModel): void;
}

export class TerminalModel {
  readonly term: Terminal;
  state: "connecting" | "open" | "inactive" = "connecting";
  /** "Event Log" of the system menu. */
  readonly log: string[] = [];
  private session: TerminalSession | null = null;
  /** Events of an older session (before a restart) are ignored. */
  private generation = 0;

  version = 0;
  private listeners = new Set<() => void>();

  constructor(
    public settings: PuttySettings,
    private readonly opener: Opener,
    private readonly hooks: TerminalHooks,
    /** Fixed name of a window that is not PuTTY. */
    private readonly name?: string,
  ) {
    this.term = new Terminal(settings.cols, settings.rows);
    this.apply(settings);
  }

  get title(): string {
    const title = this.name ?? (this.settings.windowTitle || `${targetName(this.settings)} - PuTTY`);
    return this.state === "inactive" ? `${title} (inactive)` : title;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  changed(): void {
    this.version += 1;
    for (const listener of [...this.listeners]) listener();
  }

  /** "Change Settings...": everything that does not need a new connection. */
  apply(settings: PuttySettings): void {
    this.settings = settings;
    const { scrollback, autowrap, crInLf, lfInCr, ansiColours } = settings;
    this.term.options = { scrollback, autowrap, crInLf, lfInCr, ansiColours };
    this.hooks.changed(this);
    this.changed();
  }

  async connect(): Promise<void> {
    const generation = ++this.generation;
    const isCurrent = () => generation === this.generation;
    this.setState("connecting");
    const { protocol, speed, dataBits, stopBits, parity, flow, port } = this.settings;
    const target = targetName(this.settings);
    this.note(protocol === "serial" ? `Opening serial device ${target}` : `Connecting to ${target} port ${port}`);
    if (protocol === "serial") {
      for (const line of [`baud rate ${speed}`, `${dataBits} data bits`, `${stopBits} stop bits`, `${parity.toLowerCase()} parity`, `${flow} flow control`]) this.note(`Configuring ${line}`);
    }
    const end = (message: string) => {
      this.note(message);
      this.session = null;
      this.setState("inactive");
    };
    try {
      const session = await this.opener({
        data: (text) => {
          if (isCurrent()) this.print(text);
        },
        close: () => {
          if (!isCurrent()) return;
          end("Connection closed by remote host");
          this.hooks.ended(this);
        },
        error: (message) => {
          if (!isCurrent()) return;
          end(message);
          this.hooks.failed(this, message, true);
        },
      });
      if (!isCurrent()) return session.close();
      this.session = session;
      session.resize?.(this.term.cols, this.term.rows);
      this.setState("open");
    } catch (error) {
      if (!isCurrent()) return;
      const message = error instanceof Error ? error.message : String(error);
      end(message);
      this.hooks.failed(this, message, false);
    }
  }

  /** Keys and pasted text. An inactive window takes none, like the real one. */
  send(data: string): void {
    if (!this.session) return;
    if (this.settings.localEcho === "on") this.print(data.replace(/\r/g, "\r\n"));
    this.session.write(data);
  }

  private print(text: string): void {
    this.term.write(text);
    this.changed();
  }

  resize(cols: number, rows: number): void {
    if (cols === this.term.cols && rows === this.term.rows) return;
    this.term.resize(cols, rows);
    this.session?.resize?.(cols, rows);
    this.changed();
  }

  dispose(): void {
    this.generation++;
    this.session?.close();
    this.session = null;
  }

  private setState(state: TerminalModel["state"]): void {
    this.state = state;
    this.hooks.changed(this);
    this.changed();
  }

  private note(text: string): void {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    this.log.push(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}\t${text}`);
  }
}
