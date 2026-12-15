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

/**
 * Colours by model (add a line here for a new look). First match wins; the category is the fallback.
 * Cisco 2960 dark blue-grey, 2811 light grey, Netgear dark blue, HP grey, patch panel black.
 */
export function faceStyle(device: Pick<Device, "templateID" | "vendor" | "category">): FaceStyle {
  const id = device.templateID;
  const vendor = device.vendor.toLowerCase();
  if (device.category === "patch panel") return { body: "#1b1b1d", text: "#d8d8d8", port: "#3b3d43" };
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
  /** Number printed above the port (patch panels only), like on the real panel. */
  number?: string;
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
const padBase = 6;

/** Patch panels show their front (row 0) only; the back ports are behind the cabinet. */
function frontOnly(device: Pick<Device, "category">): boolean {
  return device.category === "patch panel";
}

/** Patch panels get a twice as large texture: the port numbers above the ports must stay readable close up. */
const faceScale = (device: Pick<Device, "category">): number => (frontOnly(device) ? 2 : 1);

export function faceSize(device: Pick<Device, "templateID" | "category">): { width: number; height: number } {
  const k = faceScale(device);
  return { width: faceWidthPx * k, height: faceHeightPerUnitPx * unitHeight(device) * k };
}

export function layoutFace(device: Device): FaceLayout {
  const { width, height } = faceSize(device);
  const grid = devicePanelGrid(device);
  const pad = padBase * faceScale(device);
  const rows = frontOnly(device) ? 1 : Math.max(1, grid.rows);
  const zoneX = Math.round(width * labelFraction) + pad;
  const zoneW = width - zoneX - pad;
  const zoneH = height - 2 * pad;
  // A patch panel shows its front section only, so the front ports may use the whole width.
  const gridWidth = frontOnly(device) ? (grid.sections[0]?.width ?? grid.width) : grid.width;
  const cell = Math.min(zoneW / Math.max(1, gridWidth), zoneH / rows);
  // Centre the ports block vertically and keep it at the left edge of its zone.
  const top = pad + (zoneH - cell * rows) / 2;
  const ports: FacePort[] = [];
  device.ports.forEach((port, i) => {
    const slot = grid.slots[i];
    if (!slot || (frontOnly(device) && slot.row !== 0)) return;
    const sfp = port.connector !== "RJ45" && port.connector !== "console" && port.connector !== "mgmt";
    const w = cell * (sfp ? 0.86 : 0.8);
    const h = cell * (sfp ? 0.5 : frontOnly(device) ? 0.5 : 0.7);
    // On a patch panel the ports sit in the lower part of the cell, the number above them.
    const y = top + slot.row * cell + (frontOnly(device) ? cell - h - cell * 0.08 : (cell - h) / 2);
    ports.push({
      id: port.id,
      x: zoneX + slot.x * cell + (cell - w) / 2,
      y,
      w,
      h,
      connector: port.connector,
      name: port.name,
      ...(frontOnly(device) ? { number: port.name.replace(/^\D+/, "") } : {}),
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
  ctx.fillStyle = style.text;
  ctx.textBaseline = "middle";
  const scale = width / faceWidthPx;
  const fontPx = Math.max(12, Math.min(26, layout.labelZone.w / scale / Math.max(6, layout.hostname.length) * 1.7)) * scale;
  ctx.font = `600 ${fontPx}px sans-serif`;
  ctx.fillText(layout.hostname, layout.labelZone.x, layout.labelZone.y + layout.labelZone.h / 2, layout.labelZone.w);
  for (const plate of layout.plates) {
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fillRect(plate.x, plate.y, plate.w, plate.h);
  }
  for (const port of layout.ports) {
    ctx.fillStyle = connectorColor[port.connector] ?? style.port;
    ctx.fillRect(port.x, port.y, port.w, port.h);
    if (port.number) {
      ctx.strokeStyle = "#8a8d93"; // metal rim of the port
      ctx.lineWidth = Math.max(1, port.w * 0.05);
      ctx.strokeRect(port.x, port.y, port.w, port.h);
      ctx.fillStyle = "#ffffff";
      ctx.font = `700 ${Math.round(port.w * 0.7)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(port.number, port.x + port.w / 2, port.y - port.w * 0.38, port.w * 1.1);
      ctx.textAlign = "start";
    }
    if (connectorColor[port.connector] === undefined) {
      ctx.fillStyle = "rgba(255,255,255,0.35)"; // contacts
      ctx.fillRect(port.x + port.w * 0.2, port.y + port.h * 0.65, port.w * 0.6, Math.max(1, port.h * 0.12));
    }
  }
}
