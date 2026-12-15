// The device side of a terminal line: turns the characters PuTTY sends into calls of the line-based
// console sessions (src/cli) and answers with what a real device would print, echo included.

import type { ConsoleSession } from "../cli/session-api";
import { ConsoleModel } from "../ui/console-model";

const clearRest = "\x1b[J";
const newline = "\r\n";
const maxHistory = 100;

export class LineConsole {
  private session: ConsoleSession | null = null;
  private line = "";
  private cursor = 0;
  private history: string[] = [];
  private browsing: number | null = null;
  private stashed = "";
  /** A started escape sequence (an arrow key may come in pieces). */
  private escape = "";
  private lastWasCR = false;
  /** Output held back by Ctrl-S; null = flowing. */
  private held: string | null = null;

  /** `name` goes into the "con0 is now available" line after `exit`. */
  constructor(
    private readonly create: () => ConsoleSession,
    private readonly name: () => string,
  ) {}

  /** Between `exit` (or the first use) and the next Enter nobody listens on the line. */
  get isAwake(): boolean {
    return this.session !== null;
  }

  get prompt(): string {
    return this.session?.prompt ?? "";
  }

  /** Starts without waiting for Enter (the command prompt of Windows). */
  wake(): string {
    this.session = this.create();
    this.line = "";
    this.cursor = 0;
    return this.session.prompt;
  }

  /** What the device prints when `data` arrives. */
  write(data: string): string {
    let out = "";
    for (const ch of data) {
      if (ch === "\x13") this.held ??= "";
      else if (ch === "\x11") {
        out += this.held ?? "";
        this.held = null;
      } else if (this.held !== null) this.held += this.key(ch);
      else out += this.key(ch);
    }
    return out;
  }

  private key(ch: string): string {
    const afterCR = this.lastWasCR;
    this.lastWasCR = ch === "\r";
    if (ch === "\n" && afterCR) return "";
    const isEnter = ch === "\r" || ch === "\n";
    if (!this.session || this.session.isClosed) return isEnter ? newline + this.wake() : "";
    if (this.escape || ch === "\x1b") return this.escapeKey(ch);
    if (isEnter) return this.enter();
    const isHost = this.session.dialect === "host";
    switch (ch) {
      case "\x7f":
      case "\b":
        return this.cursor === 0 ? "\x07" : this.edit(this.line.slice(0, this.cursor - 1) + this.line.slice(this.cursor), this.cursor - 1);
      case "\t":
        return this.complete();
      case "\x03":
        return this.abandon();
      case "\x1a":
        if (isHost) return "";
        return "^Z" + this.run("end");
      case "\x01":
        return this.edit(this.line, 0);
      case "\x05":
        return this.edit(this.line, this.line.length);
      case "\x02":
        return this.edit(this.line, Math.max(0, this.cursor - 1));
      case "\x06":
        return this.edit(this.line, Math.min(this.line.length, this.cursor + 1));
      case "\x04":
        return this.edit(this.line.slice(0, this.cursor) + this.line.slice(this.cursor + 1), this.cursor);
      case "\x0b":
        return this.edit(this.line.slice(0, this.cursor), this.cursor);
      case "\x15":
      case "\x18":
        return this.edit(this.line.slice(this.cursor), 0);
      case "\x17": {
        const kept = this.line.slice(0, this.cursor).replace(/\S+\s*$/, "");
        return this.edit(kept + this.line.slice(this.cursor), kept.length);
      }
      case "\x10":
        return this.browse(-1);
      case "\x0e":
        return this.browse(1);
      case "\x0c":
        return newline + this.redraw();
      case "?":
        if (!isHost) return "?" + newline + block(this.session.help(this.line.slice(0, this.cursor))) + this.redraw();
    }
    if (ch < " ") return "";
    return this.edit(this.line.slice(0, this.cursor) + ch + this.line.slice(this.cursor), this.cursor + ch.length);
  }

  private escapeKey(ch: string): string {
    this.escape += ch;
    if (this.escape.length < 3 && /^\x1b[[O]?$/.test(this.escape)) return "";
    if (/^\x1b\[\d{1,3}$/.test(this.escape)) return "";
    const key = this.escape.slice(2);
    this.escape = "";
    switch (key) {
      case "A":
        return this.browse(-1);
      case "B":
        return this.browse(1);
      case "C":
        return this.edit(this.line, Math.min(this.line.length, this.cursor + 1));
      case "D":
        return this.edit(this.line, Math.max(0, this.cursor - 1));
      case "H":
      case "1~":
        return this.edit(this.line, 0);
      case "F":
      case "4~":
        return this.edit(this.line, this.line.length);
      case "3~":
        return this.edit(this.line.slice(0, this.cursor) + this.line.slice(this.cursor + 1), this.cursor);
    }
    return "";
  }

  private redraw(): string {
    return this.prompt + this.line + "\b".repeat(this.line.length - this.cursor);
  }

  /** Replaces the typed line on the screen and puts the cursor where it belongs. */
  private edit(line: string, cursor: number): string {
    let same = 0;
    while (same < this.cursor && same < line.length && line[same] === this.line[same]) same++;
    const changed = line !== this.line;
    const out =
      !changed && cursor >= this.cursor
        ? line.slice(this.cursor, cursor)
        : !changed
          ? "\b".repeat(this.cursor - cursor)
          : "\b".repeat(this.cursor - same) + line.slice(same) + (line.length < this.line.length ? clearRest : "") + "\b".repeat(line.length - cursor);
    this.line = line;
    this.cursor = cursor;
    return out;
  }

  private enter(): string {
    const { line } = this;
    const trimmed = line.trim();
    if (trimmed && this.history[this.history.length - 1] !== trimmed) this.history = [...this.history, trimmed].slice(-maxHistory);
    // The cursor may stand inside a long line: the answer starts under its end.
    return this.edit(line, line.length) + this.run(line);
  }

  private run(line: string): string {
    const session = this.session!;
    const isHost = session.dialect === "host";
    this.line = "";
    this.cursor = 0;
    this.browsing = null;
    const output = block(session.execute(line));
    if (session.isClosed) {
      this.session = null;
      return newline + output + (isHost ? "" : `${newline}${newline}${this.name()} con0 is now available${newline.repeat(3)}Press RETURN to get started.${newline}`);
    }
    if (isHost && line.trim().toLowerCase() === "cls") return "\x1b[H\x1b[2J\x1b[3J" + session.prompt;
    // Windows leaves an empty line between the answer and the next prompt.
    return newline + output + (isHost && output ? newline : "") + session.prompt;
  }

  private abandon(): string {
    this.line = "";
    this.cursor = 0;
    this.browsing = null;
    return "^C" + newline + this.prompt;
  }

  private complete(): string {
    const session = this.session!;
    const candidates = session.complete(this.line);
    if (candidates.length === 0) return "\x07";
    if (candidates.length > 1) return newline + block(candidates.join("  ")) + this.redraw();
    const line = ConsoleModel.applyingCompletion(candidates[0], this.line) + (candidates[0].endsWith("=") ? "" : " ");
    if (session.dialect === "host" || session.dialect === "routerOS") return this.edit(line, line.length);
    // IOS repeats the whole line on a new row.
    this.line = line;
    this.cursor = line.length;
    return newline + this.redraw();
  }

  private browse(step: -1 | 1): string {
    const at = this.browsing ?? this.history.length;
    const next = at + step;
    if (next < 0 || next > this.history.length) return "\x07";
    if (this.browsing === null) this.stashed = this.line;
    this.browsing = next === this.history.length ? null : next;
    const line = this.browsing === null ? this.stashed : this.history[next];
    return this.edit(line, line.length);
  }
}

/** Text of a session with the line ends of a terminal; not empty = ends with one. */
function block(text: string): string {
  const trimmed = text.replace(/\n+$/, "");
  return trimmed === "" ? "" : trimmed.replace(/\r?\n/g, newline) + newline;
}

const noise = "ÿþ€xàðø?üÀ¿~ýÃ¸|æ";

/**
 * What a line set to the wrong speed or frame shows instead of `text`. Always the same for the same input;
 * a PC faster than the device reads one character as several.
 */
export function garble(text: string, speed: number): string {
  const repeat = Math.min(3, Math.max(1, Math.round(speed / 9600)));
  let out = "";
  for (let i = 0; i < text.length; i++) {
    for (let k = 0; k < repeat; k++) out += noise[(text.charCodeAt(i) * 7 + i * 3 + k * 5 + (speed % 97)) % noise.length];
  }
  return out;
}
