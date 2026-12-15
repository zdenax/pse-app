import { describe, expect, test } from "vitest";
import { keySequence, pasted } from "../../src/pc/keys";
import { Terminal } from "../../src/pc/terminal";
import { treeRows, treeStep } from "../../src/pc/putty-tree";

const screen = (term: Terminal) => Array.from({ length: term.lineCount }, (_, i) => term.runs(i).map((run) => run.text).join("")).join("|").replace(/\|+$/, "");

describe("Terminal", () => {
  test("prints, returns and feeds lines", () => {
    const term = new Terminal(10, 3);
    term.write("ab\r\ncd");
    expect(screen(term)).toBe("ab|cd");
    expect(term.cursor).toMatchObject({ row: 1, col: 2 });
  });

  test("wraps a full row and copies it back as one line", () => {
    const term = new Terminal(4, 3);
    term.write("abcdef\r\ngh");
    expect(screen(term)).toBe("abcd|ef|gh");
    expect(term.allText()).toBe("abcdef\ngh\n");
  });

  test("backspace and erase to the end of the line, as the consoles redraw", () => {
    const term = new Terminal(20, 2);
    term.write("show vlan\b\b\b\b\x1b[Jip");
    expect(screen(term)).toBe("show ip");
  });

  test("keeps only the scrollback it is allowed; rows stay addressable", () => {
    const term = new Terminal(10, 2, { scrollback: 3 });
    for (let i = 0; i < 10; i++) term.write(`${i}\r\n`);
    expect(term.lineCount).toBe(5);
    expect(term.dropped).toBe(6);
    expect(term.text({ row: 6, col: 0 }, { row: 8, col: 10 })).toBe("6\n7\n8");
    term.clearScrollback();
    expect(term.lineCount).toBe(2);
  });

  test("an erased screen goes to the scrollback, like PuTTY", () => {
    const term = new Terminal(10, 2);
    term.write("old\x1b[2J\x1b[Hnew");
    expect(term.allText()).toBe("old\n\nnew\n"); // the whole old screen, its empty row too
  });

  test("colours unless the settings forbid them", () => {
    const term = new Terminal(10, 1);
    term.write("\x1b[31mR\x1b[0mn");
    expect(term.runs(0).map((run) => run.style.fg)).toEqual([1, null]);
    const grey = new Terminal(10, 1, { ansiColours: false });
    grey.write("\x1b[31;1mR");
    expect(grey.runs(0)[0].style).toMatchObject({ fg: null, bold: true });
  });

  test("double click takes the word", () => {
    const term = new Terminal(30, 1);
    term.write("interface Fa0/1");
    expect(term.text(...term.wordAt({ row: 0, col: 12 }))).toBe("Fa0/1");
  });
});

describe("keys", () => {
  const options = { backspace: "del", homeEnd: "standard" } as const;
  const press = (key: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) =>
    keySequence({ key, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...mods }, options);

  test("Ctrl+C and Ctrl+Z go to the device", () => {
    expect(press("c", { ctrlKey: true })).toBe("\x03");
    expect(press("z", { ctrlKey: true })).toBe("\x1a");
    expect(press("6", { ctrlKey: true, shiftKey: true })).toBe("\x1e");
  });

  test("PuTTY defaults for the special keys", () => {
    expect(press("Enter")).toBe("\r");
    expect(press("Backspace")).toBe("\x7f");
    expect(keySequence({ key: "Backspace", ctrlKey: false, altKey: false, metaKey: false, shiftKey: false }, { ...options, backspace: "bs" })).toBe("\b");
    expect(press("ArrowUp")).toBe("\x1b[A");
    expect(press("Home")).toBe("\x1b[1~");
    expect(press("F1")).toBe("\x1b[11~");
  });

  test("characters of AltGr and Option stay characters; Cmd stays with the browser", () => {
    expect(press("@", { ctrlKey: true, altKey: true })).toBe("@");
    expect(press("@", { altKey: true })).toBe("@");
    expect(press("x", { altKey: true })).toBe("\x1bx");
    expect(press("c", { metaKey: true })).toBeNull();
    expect(press("Shift")).toBeNull();
  });

  test("pasted line ends become Enter", () => {
    expect(pasted("a\r\nb\nc")).toBe("a\rb\rc");
  });
});

describe("PuTTY category tree", () => {
  test("arrows walk, open and close the tree", () => {
    const closed = new Set(["SSH"]);
    const rows = treeRows(closed);
    expect(rows.map((row) => row.name).slice(0, 3)).toEqual(["Session", "Logging", "Terminal"]);
    expect(rows.some((row) => row.name === "Kex")).toBe(false);
    expect(treeStep(rows, "Session", "ArrowDown")).toEqual({ select: "Logging" });
    expect(treeStep(rows, "Logging", "ArrowLeft")).toEqual({ select: "Session" });
    expect(treeStep(rows, "Session", "ArrowLeft")).toEqual({ toggle: "Session" });
    expect(treeStep(rows, "SSH", "ArrowRight")).toEqual({ toggle: "SSH" });
    expect(treeRows(new Set()).some((row) => row.name === "Kex")).toBe(true);
  });
});
