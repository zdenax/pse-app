// The screen of a terminal: characters in, rows of styled text out. Framework-free.
// shortcut: the subset of VT100 that consoles of network devices use (cursor moves, erasing, colours);
// no scroll regions and no alternate screen, add them when a real backend runs full-screen programs.

export interface Style {
  /** Index of an ANSI colour (0 to 15); null = the default of the terminal. */
  fg: number | null;
  bg: number | null;
  bold: boolean;
  inverse: boolean;
}

const plain: Style = { fg: null, bg: null, bold: false, inverse: false };

interface Line {
  chars: string[];
  styles: Style[];
  /** The text went on to the next row because the row was full. */
  wrapped: boolean;
}

export interface Run {
  text: string;
  style: Style;
}

/** A place between two characters; `row` counts from the first row ever printed. */
export interface Place {
  row: number;
  col: number;
}

export interface TerminalOptions {
  scrollback: number;
  autowrap: boolean;
  /** "Implicit CR in every LF" and the other way round. */
  crInLf: boolean;
  lfInCr: boolean;
  ansiColours: boolean;
}

export const defaultTerminalOptions: TerminalOptions = { scrollback: 2000, autowrap: true, crInLf: false, lfInCr: false, ansiColours: true };

const blank = (): Line => ({ chars: [], styles: [], wrapped: false });

export class Terminal {
  options: TerminalOptions;
  /** Scrollback and the screen; the screen is the last `rows` lines. */
  private lines: Line[];
  /** Rows thrown away at the top; keeps `Place.row` stable. */
  dropped = 0;
  private style = plain;
  /** Index into `lines`. */
  private row = 0;
  private col = 0;
  /** The last column is full; the next character starts a new row. */
  private wrapNext = false;
  private escape = "";
  bells = 0;

  constructor(
    public cols = 80,
    public rows = 24,
    options: Partial<TerminalOptions> = {},
  ) {
    this.options = { ...defaultTerminalOptions, ...options };
    this.lines = Array.from({ length: rows }, blank);
  }

  get lineCount(): number {
    return this.lines.length;
  }

  get cursor(): { row: number; col: number; char: string } {
    return { row: this.row, col: this.col, char: this.lines[this.row].chars[this.col] ?? " " };
  }

  private get top(): number {
    return this.lines.length - this.rows;
  }

  write(text: string): void {
    for (const ch of text) {
      if (this.escape) this.escapeChar(ch);
      else if (ch === "\x1b") this.escape = ch;
      else if (ch < " " || ch === "\x7f") this.control(ch);
      else this.print(ch);
    }
  }

  private print(ch: string): void {
    if (this.wrapNext && this.options.autowrap) {
      this.lines[this.row].wrapped = true;
      this.col = 0;
      this.lineFeed();
    }
    this.wrapNext = false;
    const line = this.lines[this.row];
    for (let i = line.chars.length; i < this.col; i++) {
      line.chars[i] = " ";
      line.styles[i] = plain;
    }
    line.chars[this.col] = ch;
    line.styles[this.col] = this.style;
    if (this.col < this.cols - 1) this.col++;
    else this.wrapNext = true;
  }

  private lineFeed(): void {
    this.wrapNext = false;
    if (this.row < this.lines.length - 1) {
      this.row++;
      return;
    }
    this.lines.push(blank());
    this.row++;
    this.trim();
  }

  private trim(): void {
    const extra = this.lines.length - this.rows - this.options.scrollback;
    if (extra <= 0) return;
    this.lines.splice(0, extra);
    this.row -= extra;
    this.dropped += extra;
  }

  private control(ch: string): void {
    switch (ch) {
      case "\r":
        this.col = 0;
        this.wrapNext = false;
        if (this.options.lfInCr) this.lineFeed();
        break;
      case "\n":
      case "\x0b":
      case "\x0c":
        if (this.options.crInLf) this.col = 0;
        this.lineFeed();
        break;
      case "\b":
        if (this.wrapNext) this.wrapNext = false;
        else if (this.col > 0) this.col--;
        else if (this.row > this.top && this.options.autowrap) {
          this.row--;
          this.col = this.cols - 1;
        }
        break;
      case "\t":
        this.wrapNext = false;
        this.col = Math.min(this.cols - 1, (Math.floor(this.col / 8) + 1) * 8);
        break;
      case "\x07":
        this.bells++;
        break;
    }
  }

  private escapeChar(ch: string): void {
    this.escape += ch;
    const { escape } = this;
    if (escape[1] === "[") {
      const csi = /^\x1b\[([0-?]*)[ -/]*([@-~])$/.exec(escape);
      if (csi) {
        this.escape = "";
        this.csi(csi[1], csi[2]);
      } else if (escape.length > 64) this.escape = "";
      return;
    }
    if (escape[1] === "]") {
      // A window title or similar: ends with BEL or ESC \.
      if (ch === "\x07" || escape.endsWith("\x1b\\") || escape.length > 512) this.escape = "";
      return;
    }
    if (/^\x1b[()#]$/.test(escape)) return;
    this.escape = "";
    if (escape === "\x1bc") this.reset();
  }

  private csi(text: string, final: string): void {
    if (text.startsWith("?")) return;
    const args = text.split(";").map((part) => Number(part) || 0);
    const n = Math.max(1, args[0]);
    this.wrapNext = false;
    switch (final) {
      case "A":
        this.row = Math.max(this.top, this.row - n);
        break;
      case "B":
        this.row = Math.min(this.lines.length - 1, this.row + n);
        break;
      case "C":
        this.col = Math.min(this.cols - 1, this.col + n);
        break;
      case "D":
        this.col = Math.max(0, this.col - n);
        break;
      case "G":
        this.col = Math.min(this.cols, n) - 1;
        break;
      case "H":
      case "f":
        this.row = this.top + Math.min(this.rows, n) - 1;
        this.col = Math.min(this.cols, Math.max(1, args[1] ?? 1)) - 1;
        break;
      case "J":
        if (args[0] === 3) this.clearScrollback();
        else if (args[0] === 2) this.eraseScreen();
        else if (args[0] === 1) {
          for (let i = this.top; i < this.row; i++) this.lines[i] = blank();
          this.erase(0, this.col + 1);
        } else {
          this.erase(this.col, this.cols);
          for (let i = this.row + 1; i < this.lines.length; i++) this.lines[i] = blank();
        }
        break;
      case "K":
        this.erase(args[0] === 0 ? this.col : 0, args[0] === 1 ? this.col + 1 : this.cols);
        break;
      case "m":
        this.sgr(args);
        break;
    }
  }

  private erase(from: number, to: number): void {
    const line = this.lines[this.row];
    line.wrapped = false;
    if (to >= line.chars.length) {
      line.chars.length = Math.min(line.chars.length, from);
      line.styles.length = line.chars.length;
      return;
    }
    for (let i = from; i < to; i++) {
      line.chars[i] = " ";
      line.styles[i] = plain;
    }
  }

  /** Like PuTTY, an erased screen moves to the scrollback. */
  private eraseScreen(): void {
    const below = this.row - this.top;
    for (let i = 0; i < this.rows; i++) this.lines.push(blank());
    this.row = this.top + below;
    this.trim();
  }

  private sgr(args: number[]): void {
    const style = { ...this.style };
    for (let i = 0; i < args.length; i++) {
      const code = args[i];
      if (code === 0) Object.assign(style, plain);
      else if (code === 1) style.bold = true;
      else if (code === 22) style.bold = false;
      else if (code === 7) style.inverse = true;
      else if (code === 27) style.inverse = false;
      else if (code === 38 || code === 48) {
        const index = args[i + 1] === 5 ? args[i + 2] : undefined;
        if (index !== undefined && index < 16) style[code === 38 ? "fg" : "bg"] = index;
        i += args[i + 1] === 2 ? 4 : 2;
      } else if (code === 39) style.fg = null;
      else if (code === 49) style.bg = null;
      else if (code >= 30 && code <= 37) style.fg = code - 30;
      else if (code >= 40 && code <= 47) style.bg = code - 40;
      else if (code >= 90 && code <= 97) style.fg = code - 82;
      else if (code >= 100 && code <= 107) style.bg = code - 92;
    }
    this.style = this.options.ansiColours || (style.fg === null && style.bg === null) ? style : { ...style, fg: null, bg: null };
  }

  /** Rows are cut or added at the bottom as in PuTTY; the text is not wrapped anew. */
  resize(cols: number, rows: number): void {
    for (let i = 0; i < this.rows - rows; i++) {
      if (this.lines.length - 1 > this.row && this.lines[this.lines.length - 1].chars.length === 0) this.lines.pop();
    }
    while (this.lines.length < rows) this.lines.push(blank());
    this.cols = cols;
    this.rows = rows;
    this.row = Math.max(this.top, Math.min(this.row, this.lines.length - 1));
    this.col = Math.min(this.col, cols - 1);
    this.wrapNext = false;
    this.trim();
  }

  clearScrollback(): void {
    const { top } = this;
    this.lines.splice(0, top);
    this.row -= top;
    this.dropped += top;
  }

  /** "Reset Terminal": the modes go back, the text stays. */
  reset(): void {
    this.style = plain;
    this.escape = "";
    this.wrapNext = false;
  }

  /** One row as runs of the same style. */
  runs(index: number): Run[] {
    const line = this.lines[index];
    const result: Run[] = [];
    if (!line) return result;
    for (let i = 0; i < Math.min(line.chars.length, this.cols); i++) {
      const last = result[result.length - 1];
      if (last && last.style === line.styles[i]) last.text += line.chars[i];
      else result.push({ text: line.chars[i], style: line.styles[i] });
    }
    return result;
  }

  /** The text between two places; a row that went on to the next one is not broken. */
  text(from: Place, to: Place): string {
    let out = "";
    for (let row = Math.max(from.row, this.dropped); row <= to.row; row++) {
      const line = this.lines[row - this.dropped];
      if (!line) break;
      const part = line.chars.slice(row === from.row ? from.col : 0, row === to.row ? to.col : undefined).join("");
      const goesOn = line.wrapped && row < to.row;
      out += goesOn ? part : part.replace(/ +$/, "");
      if (row < to.row && !goesOn) out += "\n";
    }
    return out;
  }

  /** Everything, without the empty rows at the end. */
  allText(): string {
    return this.text({ row: 0, col: 0 }, { row: this.dropped + this.lines.length - 1, col: this.cols }).replace(/\n*$/, "\n");
  }

  /** The word around a place (double click). */
  wordAt({ row, col }: Place): [Place, Place] {
    const chars = this.lines[row - this.dropped]?.chars ?? [];
    const isWord = (i: number) => /[^\s"'(),;[\]{}|]/.test(chars[i] ?? " ");
    if (!isWord(col)) return [{ row, col }, { row, col: col + 1 }];
    let start = col;
    let end = col + 1;
    while (start > 0 && isWord(start - 1)) start--;
    while (isWord(end)) end++;
    return [{ row, col: start }, { row, col: end }];
  }
}

export const ordered = (a: Place, b: Place): [Place, Place] => (a.row < b.row || (a.row === b.row && a.col <= b.col) ? [a, b] : [b, a]);
