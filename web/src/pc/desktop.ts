// The windows on the desktop of a lab PC: order, position, minimising. Framework-free; the content of a
// window is a render function, so this file does not care what is inside.

import type { ReactNode } from "react";

export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MenuItem {
  label: string;
  /** Left out = a line between groups. */
  run?: () => void;
  disabled?: boolean;
}

export interface WindowSpec {
  title: string;
  icon: "putty" | "hyperv" | "cmd" | "vm" | "none";
  width: number;
  height: number;
  minWidth?: number;
  minHeight?: number;
  /** Fixed windows (dialogs) have no maximise button and no edges to pull. */
  fixed?: boolean;
  /** The window this dialog blocks until it is closed. */
  owner?: number;
  look?: "dark";
  content: (id: number) => ReactNode;
  /** Items of the system menu above "Close". */
  menu?: () => MenuItem[];
  /** The X or Alt+F4; return false to keep the window (it asks first). */
  onClose?: () => boolean | void;
  /** Runs when the window is gone, however it was closed. */
  onClosed?: () => void;
}

export interface DesktopWindow extends WindowSpec, Frame {
  id: number;
  minimized: boolean;
  maximized: boolean;
  /** Bumped when the window should take the keyboard. */
  focusToken: number;
}

const titlebarHeight = 32;

export class Desktop {
  /** Back to front. */
  private stack: DesktopWindow[] = [];
  private count = 0;
  private area = { width: 1100, height: 560 };
  /** The open system menu, in the coordinates of the browser window. */
  menu: { id: number; x: number; y: number } | null = null;
  version = 0;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private set(stack: DesktopWindow[]): void {
    this.stack = stack;
    this.version += 1;
    for (const listener of [...this.listeners]) listener();
  }

  /** Size of the desktop without the taskbar. */
  get size(): { width: number; height: number } {
    return this.area;
  }

  /** Back to front. */
  get windows(): readonly DesktopWindow[] {
    return this.stack;
  }

  get(id: number): DesktopWindow | undefined {
    return this.stack.find((item) => item.id === id);
  }

  /** The window with the keyboard. */
  get active(): DesktopWindow | undefined {
    return [...this.stack].reverse().find((item) => !item.minimized);
  }

  /** The dialog that blocks this window. */
  private dialogOf(id: number): DesktopWindow | undefined {
    return this.stack.find((item) => item.owner === id);
  }

  /** The window with the dialogs standing over it. */
  private family(id: number): number[] {
    return [id, ...this.stack.filter((item) => item.owner === id).flatMap((item) => this.family(item.id))];
  }

  isBlocked(id: number): boolean {
    return this.dialogOf(id) !== undefined;
  }

  open(spec: WindowSpec): number {
    const id = ++this.count;
    const owner = spec.owner === undefined ? undefined : this.get(spec.owner);
    const width = Math.min(spec.width, this.area.width);
    const height = Math.min(spec.height, this.area.height);
    // A dialog stands over its window, the others cascade from the middle of the screen.
    const step = owner ? 0 : ((this.stack.filter((item) => item.owner === undefined).length % 5) - 1) * 26;
    const middle = owner && !owner.minimized ? owner : { x: 0, y: 0, ...this.area };
    const frame = this.fit({
      x: Math.round(middle.x + (middle.width - width) / 2 + step),
      y: Math.round(middle.y + (middle.height - height) / 2 + step),
      width,
      height,
    });
    this.set([...this.stack, { ...spec, ...frame, id, minimized: false, maximized: false, focusToken: 1 }]);
    return id;
  }

  /** Keeps the title bar within reach. */
  private fit(frame: Frame): Frame {
    return {
      ...frame,
      x: Math.max(Math.min(0, this.area.width - frame.width), Math.min(frame.x, this.area.width - frame.width)),
      y: Math.max(0, Math.min(frame.y, this.area.height - frame.height)),
    };
  }

  private change(id: number, part: Partial<DesktopWindow>): void {
    this.set(this.stack.map((item) => (item.id === id ? { ...item, ...part } : item)));
  }

  /** Brings a window (and the dialog that blocks it) to the front and gives it the keyboard. */
  focus(id: number): void {
    const own = this.get(id);
    if (!own) return;
    const dialog = this.dialogOf(id);
    const rest = this.stack.filter((item) => item.id !== id);
    this.set([...rest, { ...own, minimized: false, focusToken: own.focusToken + 1 }]);
    if (dialog) this.focus(dialog.id);
  }

  minimize(id: number): void {
    const family = this.family(id);
    this.set(this.stack.map((item) => (family.includes(item.id) ? { ...item, minimized: true } : item)));
    this.refocus();
  }

  openMenu(id: number, x: number, y: number): void {
    this.menu = { id, x, y };
    this.set(this.stack);
  }

  closeMenu(): void {
    if (!this.menu) return;
    this.menu = null;
    this.set(this.stack);
  }

  toggleMaximize(id: number): void {
    const item = this.get(id);
    if (item && !item.fixed) this.change(id, { maximized: !item.maximized });
  }

  /** The button in the taskbar: the active window goes down, any other comes to the front. */
  toggle(id: number): void {
    const active = this.active?.id;
    if (active !== undefined && this.family(id).includes(active)) this.minimize(id);
    else this.focus(id);
  }

  setTitle(id: number, title: string): void {
    if (this.get(id) && this.get(id)!.title !== title) this.change(id, { title });
  }

  setFrame(id: number, frame: Frame): void {
    const item = this.get(id);
    if (!item) return;
    this.change(id, {
      x: Math.round(Math.max(80 - frame.width, Math.min(frame.x, this.area.width - 80))),
      y: Math.round(Math.max(0, Math.min(frame.y, this.area.height - titlebarHeight))),
      width: Math.round(Math.max(item.minWidth ?? 240, frame.width)),
      height: Math.round(Math.max(item.minHeight ?? 120, frame.height)),
      maximized: false,
    });
  }

  /** The user wants to close the window; the window may ask first. */
  requestClose(id: number): void {
    const item = this.get(id);
    if (!item) return;
    if (this.isBlocked(id)) this.focus(id);
    else if (item.onClose?.() !== false) this.close(id);
  }

  close(id: number): void {
    const family = this.family(id);
    const gone = this.stack.filter((item) => family.includes(item.id));
    if (gone.length === 0) return;
    const owner = this.get(id)?.owner;
    this.set(this.stack.filter((item) => !gone.includes(item)));
    for (const item of gone) item.onClosed?.();
    if (owner !== undefined && this.get(owner)) this.focus(owner);
    else this.refocus();
  }

  private refocus(): void {
    const next = this.active;
    if (next) this.focus(next.id);
  }

  /** The screen has a new size: windows come back into view. */
  setArea(width: number, height: number): void {
    // A hidden screen measures 0; the windows keep their place for when it shows again.
    if (width < 100 || height < 100 || (width === this.area.width && height === this.area.height)) return;
    this.area = { width, height };
    this.set(
      this.stack.map((item) => ({ ...item, ...this.fit({ ...item, width: Math.min(item.width, width), height: Math.min(item.height, height) }) })),
    );
  }
}
