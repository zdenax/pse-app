// Front face of a device for the 3D room: a rectangle of pixels computed from the 2D panel grid
// (core/panel-layout). The computation is pure (and tested); `drawFace` only paints the result
// into any 2D context, so the three.js side just wraps a canvas in a CanvasTexture.

import type { ConnectorType, Device } from "../core/model";
import { devicePanelGrid } from "../core/panel-layout";
import { unitHeight } from "../core/rack";
import { rackFrame, unitM } from "./layout";

/** Texture width in pixels; the height follows the real 19" x U aspect ratio. */
export const faceWidthPx = 1024;
export const faceHeightPerUnitPx = Math.round((faceWidthPx * unitM) / rackFrame.mountWidth);

export interface FaceStyle {
  body: string;
  text: string;
  /** Dark hole of an RJ45 port. */
  port: string;
}

const panelStyle: FaceStyle = { body: "#17181a", text: "#f2f2f0", port: "#0b0b0c" };

/**
 * Colours by model (add a line here for a new look). First match wins; the category is the fallback.
 * Cisco 2960 dark blue-grey, 2811 light grey, Netgear dark blue, HP grey, patch panel black.
 */
export function faceStyle(device: Pick<Device, "templateID" | "vendor" | "category">): FaceStyle {
  const id = device.templateID;
  const vendor = device.vendor.toLowerCase();
  if (device.category === "patch panel") return panelStyle;
  if (id.includes("2960") || id.includes("catalyst")) return { body: "#3c4858", text: "#e8edf3", port: "#0c0f14" };
  if (id.includes("2811") || (vendor.includes("cisco") && device.category === "router")) {
    return { body: "#b8bdc5", text: "#1d2430", port: "#262b33" };
  }
  if (vendor.includes("netgear")) return { body: "#1f3a6b", text: "#e6edf8", port: "#080d18" };
  if (vendor.includes("hp") || vendor.includes("hewlett")) return { body: "#8c9096", text: "#101214", port: "#1b1d20" };
  return { body: "#5b6068", text: "#eceff3", port: "#101215" };
}

export interface FaceRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FacePort extends FaceRect {
  /** `Port.id`, so a hit on the face leads back to the project. */
  id: string;
  connector: ConnectorType;
  name: string;
  /** Number printed below the port (patch panels only), like on the real panel. */
  number?: string;
  /** Text of the label strip above it. */
  label?: string;
  /** A blank cover instead of a socket. */
  blank?: boolean;
}

export interface FaceLayout {
  width: number;
  height: number;
  style: FaceStyle;
  hostname: string;
  /** Left zone with the hostname. */
  labelZone: FaceRect;
  ports: FacePort[];
  /** Empty module bays and similar blank plates, with their label. */
  plates: (FaceRect & { label: string })[];
}

const labelFraction = 0.16;
const pad = 6;

/** Patch panels get a twice as large texture: the labels and numbers must stay readable close up. */
const panelScale = 2;

export function faceSize(device: Pick<Device, "templateID" | "category">): { width: number; height: number } {
  return { width: faceWidthPx, height: faceHeightPerUnitPx * unitHeight(device) };
}

/**
 * A 24-port panel as in the lab: the white label strip, the sockets and their numbers from top to bottom, in groups
 * of six. `labels` as from `panelLabels` (null = blank cover). Used for the racks and for the panels on the desks.
 */
export function panelFace(ports: Pick<FacePort, "id" | "name">[], labels: (string | null)[] = []): FaceLayout {
  const width = faceWidthPx * panelScale;
  const height = faceHeightPerUnitPx * panelScale;
  const [from, to] = [width * 0.07, width * 0.93];
  const gap = 0.3; // between the groups, in ports
  const pitch = (to - from) / (ports.length + gap * Math.floor((ports.length - 1) / 6));
  return {
    width,
    height,
    style: panelStyle,
    hostname: "",
    labelZone: { x: 0, y: 0, w: 0, h: 0 },
    plates: [],
    ports: ports.map(({ id, name }, i) => ({
      id,
      name,
      connector: "RJ45",
      x: from + (i + Math.floor(i / 6) * gap) * pitch + pitch * 0.07,
      y: height * 0.335,
      w: pitch * 0.86,
      h: height * 0.365,
      number: String(i + 1),
      label: labels[i] ?? "",
      blank: labels[i] === null,
    })),
  };
}

export function layoutFace(device: Device, labels?: (string | null)[]): FaceLayout {
  if (device.category === "patch panel") return panelFace(device.ports.filter((port) => port.groupIndex === 0), labels);
  const { width, height } = faceSize(device);
  const grid = devicePanelGrid(device);
  const rows = Math.max(1, grid.rows);
  const zoneX = Math.round(width * labelFraction) + pad;
  const zoneW = width - zoneX - pad;
  const zoneH = height - 2 * pad;
  const cell = Math.min(zoneW / Math.max(1, grid.width), zoneH / rows);
  // Centre the ports block vertically and keep it at the left edge of its zone.
  const top = pad + (zoneH - cell * rows) / 2;
  const ports: FacePort[] = [];
  device.ports.forEach((port, i) => {
    const slot = grid.slots[i];
    if (!slot) return;
    const sfp = port.connector !== "RJ45" && port.connector !== "console" && port.connector !== "mgmt";
    const w = cell * (sfp ? 0.86 : 0.8);
    const h = cell * (sfp ? 0.5 : 0.7);
    ports.push({
      id: port.id,
      x: zoneX + slot.x * cell + (cell - w) / 2,
      y: top + slot.row * cell + (cell - h) / 2,
      w,
      h,
      connector: port.connector,
      name: port.name,
    });
  });
  const plates = grid.sections
    .filter((section) => section.isPlaceholder)
    .map((section) => ({
      x: zoneX + section.x * cell,
      y: top,
      w: section.width * cell,
      h: cell * rows,
      label: section.label ?? "",
    }));
  return {
    width,
    height,
    style: faceStyle(device),
    hostname: device.hostname,
    labelZone: { x: pad, y: pad, w: zoneX - 2 * pad, h: height - 2 * pad },
    ports,
    plates,
  };
}

const connectorColor: Partial<Record<ConnectorType, string>> = {
  console: "#3fa7c9",
  mgmt: "#3fa7c9",
  SFP: "#c9a13f",
  "SFP+": "#c9a13f",
  "QSFP+": "#c9a13f",
};

/** A patch panel: cream sockets with a dark opening, blank covers, the label strip, numbers and the round "6A" mark. */
function drawPanel(ctx: CanvasRenderingContext2D, { width, height, style, ports }: FaceLayout): void {
  const [first, last] = [ports[0], ports[ports.length - 1]];
  const strip = { x: first.x - 8, y: height * 0.07, w: last.x + last.w - first.x + 16, h: height * 0.235 };
  ctx.fillStyle = "#f3f3f0";
  ctx.fillRect(strip.x, strip.y, strip.w, strip.h);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const { x, y, w, h, number, label, blank } of ports) {
    const mid = x + w / 2;
    if (blank) {
      ctx.fillStyle = "#232529";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#e9e9e6"; // the slit of the cover
      ctx.fillRect(mid - 4, y + h * 0.18, 8, h * 0.64);
    } else {
      ctx.fillStyle = "#d9d3c0";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = style.port;
      ctx.fillRect(x + w * 0.13, y + h * 0.26, w * 0.74, h * 0.46);
      ctx.fillRect(x + w * 0.32, y + h * 0.7, w * 0.36, h * 0.18); // the notch for the latch
      ctx.fillStyle = "#a08a45"; // contacts
      ctx.fillRect(x + w * 0.22, y + h * 0.27, w * 0.56, h * 0.09);
    }
    ctx.fillStyle = "#14161a";
    if (label) {
      ctx.font = `700 ${Math.round(strip.h * (label.length > 4 ? 0.52 : 0.6))}px "Barlow Semi Condensed", "Arial Narrow", sans-serif`;
      ctx.fillText(label, mid, strip.y + strip.h * 0.54, w * 1.12);
    }
    ctx.fillStyle = "rgba(20,22,26,0.22)";
    ctx.fillRect(x + w * 1.08, strip.y + 4, 1.5, strip.h - 8);
    ctx.fillStyle = style.text;
    ctx.font = `700 ${Math.round(height * 0.19)}px "Barlow Semi Condensed", "Arial Narrow", sans-serif`;
    ctx.fillText(number ?? "", mid, height * 0.83);
  }
  // Screws in the ears and the mark of the cable category.
  for (const x of [width * 0.018, width * 0.982]) for (const y of [0.24, 0.76]) {
    ctx.fillStyle = "#a9adb2";
    ctx.beginPath();
    ctx.arc(x, height * y, height * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#4a4d52";
    ctx.fillRect(x - height * 0.07, height * y - 2, height * 0.14, 4);
    ctx.fillRect(x - 2, height * (y - 0.07), 4, height * 0.14);
  }
  ctx.strokeStyle = ctx.fillStyle = "#e6e6e3";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(width * 0.952, height * 0.52, height * 0.15, 0, Math.PI * 2);
  ctx.stroke();
  ctx.font = `700 ${Math.round(height * 0.15)}px sans-serif`;
  ctx.fillText("6A", width * 0.952, height * 0.535);
  ctx.textAlign = "start";
}

/** Paints the layout into a 2D context (a canvas in the browser; a fake in tests, if ever needed). */
export function drawFace(ctx: CanvasRenderingContext2D, layout: FaceLayout): void {
  const { width, height, style } = layout;
  ctx.fillStyle = style.body;
  ctx.fillRect(0, 0, width, height);
  // Rack ears and a thin top highlight.
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.fillRect(0, 0, width, 2);
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.fillRect(0, height - 2, width, 2);
  if (layout.ports[0]?.number) return drawPanel(ctx, layout);
  ctx.fillStyle = style.text;
  ctx.textBaseline = "middle";
  const fontPx = Math.max(12, Math.min(26, layout.labelZone.w / Math.max(6, layout.hostname.length) * 1.7));
  ctx.font = `600 ${fontPx}px sans-serif`;
  ctx.fillText(layout.hostname, layout.labelZone.x, layout.labelZone.y + layout.labelZone.h / 2, layout.labelZone.w);
  for (const plate of layout.plates) {
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fillRect(plate.x, plate.y, plate.w, plate.h);
  }
  for (const port of layout.ports) {
    ctx.fillStyle = connectorColor[port.connector] ?? style.port;
    ctx.fillRect(port.x, port.y, port.w, port.h);
    if (connectorColor[port.connector] === undefined) {
      ctx.fillStyle = "rgba(255,255,255,0.35)"; // contacts
      ctx.fillRect(port.x + port.w * 0.2, port.y + port.h * 0.65, port.w * 0.6, Math.max(1, port.h * 0.12));
    }
  }
}
