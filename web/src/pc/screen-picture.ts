// The screen of a PC as a picture for its monitor in the 3D room: painted from the same state PcScreen
// shows (windows, terminals, saved drafts), in the same sizes as pc.css. Terminals have their real text;
// the other windows are simplified.

import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import type { VmInfo } from "./backend";
import type { DesktopWindow } from "./desktop";
import { HyperVManager, networkOf, stateNames } from "./HyperV";
import { PcIcon, type PcIconName } from "./icons";
import { apps, type LabPC } from "./lab-pc-screen";
import { draftOf, PuttyConfig } from "./PuttyConfig";
import { MessageBox } from "./PuttyDialogs";
import { defaultSessionName } from "./putty-settings";
import { treeRows } from "./putty-tree";
import { cellSize, fontOf, runStyle, TerminalView } from "./TerminalView";
import type { TerminalModel } from "./terminal-model";

/** Size of the picture; the screen is always 16:9. */
const pictureWidth = 1920;
const pictureHeight = 1080;
const taskbarHeight = 40;
const titlebarHeight = 31;
const family = '"Segoe UI", "Segoe UI Variable Text", Tahoma, system-ui, -apple-system, sans-serif';
const accent = "#005fb8";

export class ScreenPicture {
  readonly canvas = document.createElement("canvas");
  private vms: VmInfo[] = [];
  private painted = "";
  private readonly unsubscribe: () => void;

  constructor(readonly pc: LabPC) {
    this.canvas.width = pictureWidth;
    this.canvas.height = pictureHeight;
    const { vms } = pc.backend;
    const read = () => void vms.list().then((list) => (this.vms = list), () => (this.vms = []));
    this.unsubscribe = vms.subscribe(read);
    read();
  }

  /** Paints the screen again when something on it changed (or always with `force`). Returns true when it did. */
  update(force = false): boolean {
    const { desktop, backend } = this.pc;
    const { width, height } = desktop.size;
    const now = new Date();
    const key = JSON.stringify([desktop.version, width, height, clock(now), backend.hostname, this.vms, desktop.windows.map((item) => modelOf(item)?.version)]);
    if (key === this.painted && !force) return false;
    this.painted = key;
    const ctx = this.canvas.getContext("2d")!;
    ctx.setTransform(pictureWidth / width, 0, 0, pictureHeight / (height + taskbarHeight), 0, 0);
    paintScreen(ctx, this.pc, this.vms, now);
    return true;
  }

  dispose(): void {
    this.unsubscribe();
  }
}

const clock = (now: Date): string[] => [now.toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" }), `${now.getDate()}. ${now.getMonth() + 1}. ${now.getFullYear()}`];

/** What is in a window: its content is a plain element, so its type and props tell. */
const contentOf = (item: DesktopWindow) => item.content(item.id) as ReactElement;
function modelOf(item: DesktopWindow): TerminalModel | null {
  const content = contentOf(item);
  return content.type === TerminalView ? (content.props as { model: TerminalModel }).model : null;
}

// MARK: Screen

export function paintScreen(ctx: CanvasRenderingContext2D, pc: LabPC, vms: VmInfo[], now: Date): void {
  const { width: w, height: h } = pc.desktop.size;
  ctx.textBaseline = "middle";
  ctx.textAlign = "start";
  wallpaper(ctx, w, h);
  let y = 10;
  for (const app of apps) {
    icon(ctx, app.icon, 30, y + 7, 40);
    ctx.save();
    ctx.shadowColor = "rgb(0 0 0 / 85%)";
    ctx.shadowBlur = 4;
    const lines = wrap(ctx, app.name, 78);
    lines.forEach((line, i) => text(ctx, line, 50, y + 59 + i * 15, { color: "#fff", align: "center" }));
    ctx.restore();
    y += 64 + lines.length * 15;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  const active = pc.desktop.active?.id;
  for (const item of pc.desktop.windows) if (!item.minimized) paintWindow(ctx, pc, item, item.id === active, vms);
  ctx.restore();
  taskbar(ctx, pc, now);
}

function wallpaper(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  // linear-gradient(160deg): through the middle, as long as the box is in that direction.
  const [dx, dy] = [Math.sin(Math.PI * (160 / 180)), -Math.cos(Math.PI * (160 / 180))];
  const half = (w * dx + h * dy) / 2;
  const base = ctx.createLinearGradient(w / 2 - dx * half, h / 2 - dy * half, w / 2 + dx * half, h / 2 + dy * half);
  for (const [at, color] of [[0, "#0b2a5b"], [0.45, "#134a91"], [1, "#1d6dc2"]] as const) base.addColorStop(at, color);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  for (const [cx, cy, rx, ry, rgb, alpha] of [[0.38, 0.7, 0.45, 0.6, "92 225 230", 35], [0.72, 0.58, 0.6, 0.8, "116 186 255", 70]] as const) {
    ctx.save();
    ctx.translate(cx * w, cy * h);
    ctx.scale(rx * w, ry * h);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, `rgb(${rgb} / ${alpha}%)`);
    glow.addColorStop(0.7, `rgb(${rgb} / 0%)`);
    ctx.fillStyle = glow;
    ctx.fillRect(-cx / rx, -cy / ry, 1 / rx, 1 / ry);
    ctx.restore();
  }
}

function taskbar(ctx: CanvasRenderingContext2D, pc: LabPC, now: Date): void {
  const { desktop } = pc;
  const { width: w, height: y } = desktop.size;
  ctx.fillStyle = "#dbdfe3";
  ctx.fillRect(0, y, w, taskbarHeight);
  const middle = y + taskbarHeight / 2;
  const own = desktop.windows.filter((item) => item.owner === undefined).sort((a, b) => a.id - b.id);
  let front = desktop.active;
  while (front?.owner !== undefined) front = desktop.get(front.owner);
  const tray = 130;
  const starters = 4 * 42;
  const most = Math.min(190, (w - tray - starters - 20) / Math.max(1, own.length));
  const widths = own.map((item) => Math.min(most, width(ctx, item.title) + 43));
  let x = Math.max(6, (w - tray - starters - 11 - widths.reduce((sum, each) => sum + each + 2, 0)) / 2);
  for (const name of ["start", ...apps.map((app) => app.icon)] as PcIconName[]) {
    icon(ctx, name, x + 10, middle - 11, name === "start" ? 20 : 22);
    x += 42;
  }
  if (own.length) {
    ctx.fillStyle = "#c3c7cc";
    ctx.fillRect(x + 4, middle - 11, 1, 22);
    x += 11;
  }
  own.forEach((item, i) => {
    const pressed = front?.id === item.id;
    if (pressed) box(ctx, x, y + 3, widths[i], 34, "rgb(255 255 255 / 85%)", undefined, 4);
    const mark = pressed ? 16 : 6;
    box(ctx, x + (widths[i] - mark) / 2, y + 33, mark, 3, pressed ? accent : "#8a8f96", undefined, 1.5);
    icon(ctx, item.icon === "none" ? "putty" : item.icon, x + 9, middle - 9, 18);
    text(ctx, item.title, x + 34, middle, { max: widths[i] - 41 });
    x += widths[i] + 2;
  });
  icon(ctx, "serial", w - 117, middle - 9, 18);
  clock(now).forEach((line, i) => text(ctx, line, w - 14, middle - 8 + i * 16, { align: "right", size: 11.5 }));
}

// MARK: Windows

function paintWindow(ctx: CanvasRenderingContext2D, pc: LabPC, item: DesktopWindow, isActive: boolean, vms: VmInfo[]): void {
  const full = item.maximized;
  const { x, y, width: w, height: h } = full ? { x: 0, y: 0, ...pc.desktop.size } : item;
  const edge = full ? 0 : 1;
  const dark = item.look === "dark";
  const ink = dark ? (isActive ? "#fff" : "#9a9a9a") : isActive ? "#1a1a1a" : "#6d6d6d";
  const bar = dark ? (isActive ? "#202020" : "#2b2b2b") : isActive ? "#fff" : "#f3f3f3";
  ctx.save();
  ctx.shadowColor = `rgb(0 0 0 / ${isActive ? 40 : 28}%)`;
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  box(ctx, x, y, w, h, isActive ? "#6b6b6b" : "#8a8a8a", undefined, full ? 0 : 8);
  ctx.restore();

  ctx.save();
  ctx.translate(x + edge, y + edge);
  const [iw, ih] = [w - 2 * edge, h - 2 * edge];
  ctx.beginPath();
  ctx.roundRect(0, 0, iw, ih, full ? 0 : 7);
  ctx.clip();
  ctx.fillStyle = bar;
  ctx.fillRect(0, 0, iw, titlebarHeight);
  icon(ctx, item.icon, 9, 7.5, 16);
  const buttons = item.fixed ? 1 : 3;
  const left = item.icon === "none" ? 19 : 34;
  text(ctx, item.title, left, titlebarHeight / 2 + 0.5, { color: ink, max: iw - buttons * 46 - left });
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1;
  for (let i = 0; i < buttons; i++) { // close, maximise, minimise from the right
    const [cx, cy] = [iw - 46 * i - 28, titlebarHeight / 2 - 5];
    const path = [["M0 0l10 10M10 0L0 10"], [full ? "M2 .5h7.5V8M.5 2.5h7v7h-7z" : "M.5 .5h9v9h-9z"], ["M0 5h10"]][i][0];
    ctx.save();
    ctx.translate(cx, cy);
    ctx.stroke(new Path2D(path));
    ctx.restore();
  }

  ctx.translate(0, titlebarHeight);
  const bh = ih - titlebarHeight;
  ctx.beginPath();
  ctx.rect(0, 0, iw, bh);
  ctx.clip();
  const { type, props } = contentOf(item);
  ctx.fillStyle = "#f0f0f0";
  ctx.fillRect(0, 0, iw, bh);
  if (type === TerminalView) terminal(ctx, (props as Parameters<typeof TerminalView>[0]).model, isActive, iw, bh);
  else if (type === HyperVManager) hyperV(ctx, pc, vms, iw, bh);
  else if (type === MessageBox) message(ctx, props as Parameters<typeof MessageBox>[0], iw, bh);
  else if (type === PuttyConfig) puttyConfig(ctx, pc, item.id, props as Parameters<typeof PuttyConfig>[0]);
  else text(ctx, item.title, 16, 24, { size: 14, max: iw - 32 }); // a small dialog: the real one is at the PC
  ctx.restore();
}

/** The newest rows of a terminal, as the view shows them when the player comes back. */
function terminal(ctx: CanvasRenderingContext2D, { term, settings }: TerminalModel, isActive: boolean, w: number, h: number): void {
  const { colours, gap } = settings;
  const cell = cellSize(settings);
  const font = fontOf(settings);
  ctx.save();
  ctx.fillStyle = colours[2];
  ctx.fillRect(0, 0, w, h);
  ctx.font = `${font.px}px ${font.family}`;
  ctx.textBaseline = "alphabetic";
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ctx.measureText("W");
  const base = (cell.height - up - down) / 2 + up;
  const first = term.lineCount - term.rows;
  const put = (row: number, col: number, chars: string, color: string, back?: string) => {
    const [x, y] = [gap + col * cell.width, gap + row * cell.height];
    if (back) {
      ctx.fillStyle = back;
      ctx.fillRect(x, y, chars.length * cell.width, cell.height);
    }
    ctx.fillStyle = color;
    ctx.fillText(chars, x, y + base);
  };
  for (let row = 0; row < term.rows; row++) {
    let col = 0;
    for (const run of term.runs(first + row)) {
      const style = runStyle(run, colours);
      put(row, col, run.text, style?.color ?? colours[0], style?.background as string | undefined);
      col += run.text.length;
    }
  }
  const { row, col, char } = term.cursor;
  const [x, y] = [gap + col * cell.width, gap + (row - first) * cell.height];
  ctx.fillStyle = ctx.strokeStyle = colours[5];
  ctx.lineWidth = 1;
  if (!isActive) ctx.strokeRect(x + 0.5, y + 0.5, cell.width - 1, cell.height - 1);
  else if (settings.cursor === "underline") ctx.fillRect(x, y + cell.height - 2, cell.width, 2);
  else if (settings.cursor === "vertical") ctx.fillRect(x, y, 2, cell.height);
  else put(row - first, col, char, colours[4], colours[5]);
  ctx.restore();
  if (settings.scrollbar && first > 0) {
    const size = Math.max(20, (h * term.rows) / term.lineCount);
    box(ctx, w - 10, h - size - 2, 7, size, "#a3a3a3", undefined, 3.5);
  }
}

function message(ctx: CanvasRenderingContext2D, { text: words, kind, buttons }: Parameters<typeof MessageBox>[0], w: number, h: number): void {
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h - 44);
  ctx.fillStyle = kind === "error" ? "#c42b1c" : "#0f6cbd";
  ctx.beginPath();
  ctx.arc(36, 36, 14, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, kind === "error" ? "×" : kind === "question" ? "?" : "i", 36, 36.5, { color: "#fff", size: 20, bold: true, align: "center" });
  words.split("\n").flatMap((line) => wrap(ctx, line, w - 84)).forEach((line, i) => text(ctx, line, 64, 34 + i * 15.6));
  buttons.forEach((label, i) => button(ctx, label, w - 12 - 75 - (buttons.length - 1 - i) * 83, h - 34, i === 0));
}

// MARK: PuTTY Configuration

function puttyConfig(ctx: CanvasRenderingContext2D, pc: LabPC, id: number, { initial, running = false }: Parameters<typeof PuttyConfig>[0]): void {
  const { settings, category, closed, sessionName, picked } = draftOf(pc, id, initial, running);
  const field = (x: number, y: number, w: number, h: number, value = "") => {
    box(ctx, x, y, w, h, "#fff", "#7a7a7a");
    text(ctx, value, x + 5, y + 12, { max: w - 8 });
  };
  const group = (y: number, h: number, title: string) => {
    box(ctx, 154.5, y, 317, h, undefined, "#dcdcdc");
    ctx.fillStyle = "#f0f0f0";
    ctx.fillRect(163, y - 4, width(ctx, title) + 6, 8);
    text(ctx, title, 166, y);
  };
  const radio = (x: number, y: number, label: string, on: boolean) => {
    for (const [r, color] of on ? ([[6.5, accent], [2.8, "#fff"]] as const) : ([[6.5, "#767676"], [5.5, "#fff"]] as const)) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x + 6.5, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    text(ctx, label, x + 18, y);
  };
  text(ctx, "Category:", 7, 14);
  box(ctx, 7, 26, 139, 388, "#fff", "#828790");
  treeRows(closed).forEach((row, i) => {
    const [x, y] = [29 + row.depth * 16, 36 + i * 16];
    if (row.name === category) box(ctx, x - 3, y - 7.5, width(ctx, row.name) + 6, 15, "#d9d9d9");
    if (row.hasChildren) {
      box(ctx, x - 17, y - 4.5, 9, 9, "#fff", "#919191");
      ctx.fillStyle = "#444";
      ctx.fillRect(x - 15, y - 0.5, 5, 1);
      if (!row.open) ctx.fillRect(x - 13, y - 2.5, 1, 5);
    }
    text(ctx, row.name, x, y);
  });
  text(ctx, category === "Session" ? "Basic options for your PuTTY session" : category, 154, 15, { bold: true });
  ctx.fillStyle = "#a0a0a0";
  ctx.fillRect(154, 28, 317, 1);
  if (category === "Session") {
    const serial = settings.protocol === "serial";
    group(43, 112, "Specify the destination you want to connect to");
    text(ctx, serial ? "Serial line" : "Host Name (or IP address)", 163, 63);
    field(163.5, 75.5, 217, 22, serial ? settings.serialLine : settings.host);
    text(ctx, serial ? "Speed" : "Port", 389, 63);
    field(389.5, 75.5, 73, 22, String((serial ? settings.speed : settings.port) || ""));
    text(ctx, "Connection type:", 163, 113);
    radio(163, 135, "SSH", settings.protocol === "ssh");
    radio(215, 135, "Serial", serial);
    radio(274, 135, "Other:", !serial && settings.protocol !== "ssh");
    field(332.5, 124.5, 75, 22, "Telnet");
    group(170, 172, "Load, save or delete a stored session");
    text(ctx, "Saved Sessions", 163, 189);
    field(163.5, 200.5, 299, 22, sessionName);
    field(163.5, 228.5, 216, 105);
    pc.sessions.names.slice(0, 6).forEach((name, i) => {
      if (name === picked) box(ctx, 164, 229 + i * 17, 215, 17, "#d0d0d0");
      text(ctx, name, 168, 238 + i * 17, { max: 205 });
    });
    ["Load", "Save", "Delete"].forEach((label, i) => button(ctx, label, 388, 228 + i * 29, false, label === "Delete" && picked === defaultSessionName));
    text(ctx, "Close window on exit:", 154, 359);
    radio(154, 379, "Always", settings.closeOnExit === "always");
    radio(223, 379, "Never", settings.closeOnExit === "never");
    radio(285, 379, "Only on clean exit", settings.closeOnExit === "clean");
  }
  if (!running) ["About", "Help"].forEach((label, i) => button(ctx, label, 7 + i * 83, 423));
  button(ctx, running ? "Apply" : "Open", 314, 423, true);
  button(ctx, "Cancel", 397, 423);
}

// MARK: Hyper-V Manager

function hyperV(ctx: CanvasRenderingContext2D, pc: LabPC, vms: VmInfo[], w: number, h: number): void {
  const left = Math.max(150, w * 0.19);
  const right = w - Math.max(170, w * 0.22);
  const { hostname } = pc.backend;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#cce4f7";
  ctx.fillRect(0, 28, left, 22);
  icon(ctx, "hyperv", 8, 9, 16);
  text(ctx, "Správce technologie Hyper-V", 30, 17, { max: left - 34 });
  icon(ctx, "host", 26, 31, 16);
  text(ctx, hostname, 48, 39, { max: left - 52 });
  const pane = (x: number, to: number, title: string) => {
    ctx.fillStyle = "#ebf0f6";
    ctx.fillRect(x, 0, to - x, 24);
    ctx.fillStyle = "#d0d7e1";
    ctx.fillRect(x, 24, to - x, 1);
    ctx.fillRect(x, 0, 1, h);
    text(ctx, title, x + 9, 12, { color: "#1e395b", bold: true });
  };
  pane(left, right, "Virtuální počítače");
  pane(right, w, "Akce");
  const unit = (right - left - 8) / 6;
  const columns = [0, 2, 3, 4.4, 5.4].map((at) => left + 8 + at * unit);
  const row = (y: number, cells: string[], color?: string) => cells.forEach((cell, i) => text(ctx, cell, columns[i] + (i === 0 && !color ? 21 : 0), y, { color, max: (columns[i + 1] ?? right) - columns[i] - 8 - (i === 0 && !color ? 21 : 0) }));
  row(36, ["Název", "Stav", "Šablona", "Síť", "VLAN"], "#4c607a");
  vms.forEach((vm, i) => {
    icon(ctx, "vm", columns[0], 50 + i * 22, 16);
    row(58 + i * 22, [vm.name, stateNames[vm.state], vm.template, networkOf(vm), String(vm.vlan ?? "–")]);
  });
  if (vms.length === 0) wrap(ctx, "Na tomto počítači nejsou žádné virtuální počítače.", right - left - 24).forEach((line, i) => text(ctx, line, left + 12, 72 + i * 17, { color: "#5c5c5c" }));
  ctx.fillStyle = "#fbfcfd";
  ctx.fillRect(left + 1, h * 0.66, right - left - 1, h * 0.34);
  ctx.fillStyle = "#d0d7e1";
  ctx.fillRect(left, h * 0.66, right - left, 1);
  text(ctx, "Vyberte virtuální počítač.", left + 12, h * 0.66 + 20, { color: "#6b6b6b" });
  ctx.fillStyle = "#eef3f9";
  ctx.fillRect(right + 1, 25, w - right, 22);
  text(ctx, hostname, right + 9, 36, { bold: true });
  text(ctx, "Nový virtuální počítač...", right + 23, 58, { max: w - right - 27 });
}

// MARK: Drawing

interface TextStyle {
  color?: string;
  size?: number;
  bold?: boolean;
  align?: CanvasTextAlign;
  /** Longer text ends with three dots. */
  max?: number;
}

const setFont = (ctx: CanvasRenderingContext2D, size = 12, bold = false) => (ctx.font = `${bold ? "600 " : ""}${size}px ${family}`);

function text(ctx: CanvasRenderingContext2D, words: string, x: number, y: number, { color = "#1a1a1a", size, bold, align = "start", max }: TextStyle = {}): void {
  setFont(ctx, size, bold);
  let shown = words;
  if (max !== undefined && ctx.measureText(words).width > max) {
    while (shown && ctx.measureText(`${shown}…`).width > max) shown = shown.slice(0, -1);
    shown += "…";
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(shown, x, y);
}

function width(ctx: CanvasRenderingContext2D, words: string): number {
  setFont(ctx);
  return ctx.measureText(words).width;
}

function wrap(ctx: CanvasRenderingContext2D, words: string, max: number): string[] {
  const lines: string[] = [];
  for (const word of words.split(" ")) {
    const longer = `${lines[lines.length - 1]} ${word}`;
    if (lines.length && width(ctx, longer) <= max) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill?: string, stroke?: string, r = 0): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function button(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, isDefault = false, off = false): void {
  box(ctx, x + 0.5, y + 0.5, 74, 22, off ? "#ccc" : "#e1e1e1", isDefault ? "#0078d7" : off ? "#bfbfbf" : "#adadad");
  if (isDefault) box(ctx, x + 1.5, y + 1.5, 72, 20, undefined, "#0078d7");
  text(ctx, label, x + 37.5, y + 12, { align: "center", color: off ? "#838383" : "#000" });
}

/** The icons of the desktop are small SVG elements; their shapes are drawn directly. */
function icon(ctx: CanvasRenderingContext2D, name: PcIconName, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 32, size / 32);
  shapes(ctx, PcIcon({ name }), {});
  ctx.restore();
}

interface Shape {
  children?: ReactNode;
  fill?: string;
  stroke?: string;
  strokeWidth?: string;
  strokeLinecap?: CanvasLineCap;
  strokeLinejoin?: CanvasLineJoin;
  opacity?: string;
  [coordinate: string]: unknown;
}

function shapes(ctx: CanvasRenderingContext2D, node: ReactNode, inherited: Shape): void {
  Children.forEach(node, (child) => {
    if (!isValidElement<Shape>(child)) return;
    const { type, props } = child;
    if (type !== "path" && type !== "rect" && type !== "circle") return shapes(ctx, props.children, { fill: props.fill ?? inherited.fill });
    const n = (key: string) => Number(props[key] ?? 0);
    const path = new Path2D(type === "path" ? String(props.d) : undefined);
    if (type === "rect") path.roundRect(n("x"), n("y"), n("width"), n("height"), n("rx"));
    if (type === "circle") path.arc(n("cx"), n("cy"), n("r"), 0, Math.PI * 2);
    const ink = (color: string) => (color === "currentColor" ? "#1a1a1a" : color);
    const fill = props.fill ?? inherited.fill ?? "#000";
    ctx.globalAlpha = Number(props.opacity ?? 1);
    if (fill !== "none") {
      ctx.fillStyle = ink(fill);
      ctx.fill(path);
    }
    if (props.stroke) {
      ctx.strokeStyle = ink(props.stroke);
      ctx.lineWidth = Number(props.strokeWidth ?? 1);
      ctx.lineCap = props.strokeLinecap ?? "butt";
      ctx.lineJoin = props.strokeLinejoin ?? "miter";
      ctx.stroke(path);
    }
  });
}
