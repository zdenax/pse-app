// The category tree of the PuTTY dialog and moving in it with the keyboard.

export interface Category {
  name: string;
  children?: Category[];
}

export const categories: Category[] = [
  { name: "Session", children: [{ name: "Logging" }] },
  { name: "Terminal", children: [{ name: "Keyboard" }, { name: "Bell" }, { name: "Features" }] },
  { name: "Window", children: [{ name: "Appearance" }, { name: "Behaviour" }, { name: "Translation" }, { name: "Selection" }, { name: "Colours" }] },
  {
    name: "Connection",
    children: [
      { name: "Data" },
      { name: "Proxy" },
      { name: "SSH", children: [{ name: "Kex" }, { name: "Host keys" }, { name: "Cipher" }, { name: "Auth" }, { name: "TTY" }, { name: "X11" }, { name: "Tunnels" }, { name: "Bugs" }] },
      { name: "Serial" },
      { name: "Telnet" },
      { name: "Rlogin" },
      { name: "SUPDUP" },
    ],
  },
];

export interface TreeRow {
  name: string;
  depth: number;
  parent: string | null;
  hasChildren: boolean;
  open: boolean;
  /** The last child of its parent: its line ends here. */
  last: boolean;
  /** For each level above: the line of that level goes on below this row. */
  guides: boolean[];
}

/** Visible rows, top to bottom. */
export function treeRows(closed: ReadonlySet<string>, nodes = categories, depth = 0, parent: string | null = null, guides: boolean[] = []): TreeRow[] {
  return nodes.flatMap(({ name, children = [] }, i) => {
    const open = children.length > 0 && !closed.has(name);
    const last = i === nodes.length - 1;
    const row: TreeRow = { name, depth, parent, hasChildren: children.length > 0, open, last, guides };
    return [row, ...(open ? treeRows(closed, children, depth + 1, name, [...guides, !last]) : [])];
  });
}

/** What an arrow key does in a tree: another row, or opening and closing the current one. */
export function treeStep(rows: TreeRow[], current: string, key: string): { select?: string; toggle?: string } | null {
  const index = rows.findIndex((row) => row.name === current);
  const row = rows[index];
  if (!row) return null;
  switch (key) {
    case "ArrowDown":
      return { select: rows[Math.min(index + 1, rows.length - 1)].name };
    case "ArrowUp":
      return { select: rows[Math.max(index - 1, 0)].name };
    case "Home":
      return { select: rows[0].name };
    case "End":
      return { select: rows[rows.length - 1].name };
    case "ArrowRight":
      return !row.hasChildren ? {} : row.open ? { select: rows[index + 1].name } : { toggle: current };
    case "ArrowLeft":
      return row.open ? { toggle: current } : row.parent ? { select: row.parent } : {};
  }
  return null;
}
