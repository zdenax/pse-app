// Materials of both rooms and their textures, all painted procedurally into canvases (no downloads, no
// photos). Every material multiplies the vertex colours of Kit, so one "satin" serves all plastics.
// One texture tile covers the number of metres given in `tiled(...)`.

import {
  CanvasTexture,
  EquirectangularReflectionMapping,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type MeshStandardMaterialParameters,
  type Texture,
} from "three";
import type { Bag } from "./bag";

export interface Materials {
  /** Painted walls. */
  wall: MeshStandardMaterial;
  concrete: MeshStandardMaterial;
  ceiling: MeshStandardMaterial;
  floorLight: MeshStandardMaterial;
  floorViolet: MeshStandardMaterial;
  wood: MeshStandardMaterial;
  matte: MeshStandardMaterial;
  satin: MeshStandardMaterial;
  metal: MeshStandardMaterial;
  duct: MeshStandardMaterial;
  grille: MeshStandardMaterial;
  screen: MeshStandardMaterial;
  /** Picture of a running monitor (UV 0..1). */
  desktop: MeshStandardMaterial;
  /** Cables and other small things that never hide a device from the pointer. */
  cable: MeshStandardMaterial;
  glass: MeshStandardMaterial;
  lamp: MeshBasicMaterial;
  /** View from the windows. */
  view: MeshBasicMaterial;
  /** Soft contact shadows: `shadowBlob` / `shadowEdge` are the parts of its texture. */
  shadow: MeshBasicMaterial;
}

export const shadowBlob: [number, number, number, number] = [0.01, 0.51, 0.99, 0.99];
/** Dark at v = 0, clear at v = 1. */
export const shadowEdge: [number, number, number, number] = [0.2, 0.01, 0.8, 0.49];

/** Deterministic random numbers (the rooms look the same every time). */
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function paint(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!, w, h);
  return canvas;
}

/** Blurry light and dark stains: random grey cells stretched over the canvas. */
function stains(ctx: CanvasRenderingContext2D, w: number, h: number, nx: number, ny: number, alpha: number, rand: () => number): void {
  const small = paint(nx, ny, (c) => {
    const data = c.createImageData(nx, ny);
    for (let i = 0; i < nx * ny; i++) {
      const v = rand();
      data.data.set([v > 0.5 ? 255 : 0, v > 0.5 ? 250 : 0, v > 0.5 ? 235 : 0, Math.abs(v - 0.5) * 2 * alpha * 255], i * 4);
    }
    c.putImageData(data, 0, 0);
  });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(small, 0, 0, nx, ny, 0, 0, w, h);
}

function specks(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, size: number, colors: string[], rand: () => number): void {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    const s = size * (0.5 + rand());
    ctx.fillRect(rand() * w, rand() * h, s, s * (0.6 + rand() * 0.8));
  }
}

/** Bare concrete: stains, pores, and the seams of the formwork at the edges and in the middle of the tile. */
function concreteCanvas(base: string, seam: string, seed: number): HTMLCanvasElement {
  return paint(1024, 1024, (ctx, w, h) => {
    const rand = random(seed);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    stains(ctx, w, h, 4, 5, 0.12, rand);
    stains(ctx, w, h, 14, 9, 0.05, rand);
    stains(ctx, w, h, 40, 200, 0.07, rand);
    stains(ctx, w, h, 300, 400, 0.06, rand);
    stains(ctx, w, h, 900, 900, 0.07, rand);
    specks(ctx, w, h, 420, 2.4, ["rgba(40,34,24,0.45)", "rgba(40,34,24,0.25)", "rgba(230,222,200,0.25)"], rand);
    for (let i = 0; i < 24; i++) { // rusty smears along the boards
      ctx.fillStyle = `rgba(92,66,30,${0.02 + rand() * 0.05})`;
      ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 4, 60 + rand() * 260);
    }
    ctx.fillStyle = seam;
    ctx.fillRect(0, 0, 4, h);
    ctx.fillRect(w / 2 - 1, 0, 3, h);
    ctx.fillRect(0, 0, w, 4);
    ctx.fillStyle = "rgba(255,250,235,0.16)";
    ctx.fillRect(4, 0, 3, h);
    ctx.fillRect(w / 2 + 2, 0, 2, h);
  });
}

/** 2 x 2 floor tiles with thin joints; `fibre` = streaks of linoleum instead of terrazzo specks. */
function tileCanvas(shades: string[], joint: string, flecks: string[], fibre: boolean, seed: number): HTMLCanvasElement {
  return paint(1024, 1024, (ctx, w, h) => {
    const rand = random(seed);
    const s = w / 2;
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = shades[i];
      ctx.fillRect((i % 2) * s, Math.floor(i / 2) * s, s, s);
    }
    stains(ctx, w, h, 9, 9, 0.05, rand);
    if (fibre) {
      for (let i = 0; i < 5200; i++) {
        ctx.fillStyle = flecks[Math.floor(rand() * flecks.length)];
        ctx.fillRect(rand() * w, rand() * h, 10 + rand() * 60, 1 + rand());
      }
    } else specks(ctx, w, h, 9000, 2.6, flecks, rand);
    ctx.fillStyle = joint;
    for (const p of [0, s]) {
      ctx.fillRect(p - 2, 0, 4, h);
      ctx.fillRect(0, p - 2, w, 4);
    }
    ctx.fillRect(w - 2, 0, 2, h);
    ctx.fillRect(0, h - 2, w, 2);
  });
}

function woodCanvas(): HTMLCanvasElement {
  return paint(512, 1024, (ctx, w, h) => {
    const rand = random(7);
    ctx.fillStyle = "#4a352b";
    ctx.fillRect(0, 0, w, h);
    stains(ctx, w, h, 7, 2, 0.18, rand);
    for (let i = 0; i < 520; i++) {
      const x = rand() * w;
      ctx.strokeStyle = rand() > 0.35 ? `rgba(22,12,8,${0.1 + rand() * 0.25})` : `rgba(140,102,78,${0.08 + rand() * 0.14})`;
      ctx.lineWidth = 0.6 + rand() * 2;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      const bend = (rand() - 0.5) * 22;
      ctx.bezierCurveTo(x + bend, h * 0.3, x - bend, h * 0.7, x + bend * 0.4, h);
      ctx.stroke();
    }
  });
}

/** What you see from the 7th floor: overcast evening sky, hills, trees, blocks of flats and the roof next door. */
function viewCanvas(): HTMLCanvasElement {
  return paint(2048, 1024, (ctx, w, h) => {
    const rand = random(21);
    const horizon = h * 0.52;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, "#7ea6c0");
    sky.addColorStop(0.6, "#a3c0cf");
    sky.addColorStop(1, "#cbd5d6");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon);
    ctx.globalAlpha = 0.55;
    stains(ctx, w, horizon, 9, 14, 0.14, rand);
    ctx.globalAlpha = 1;
    const ridge = (base: number, amp: number, color: string, step: number) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += step) ctx.lineTo(x, base - amp * (0.5 + 0.5 * Math.sin(x / 260 + base)) - rand() * amp * 0.16);
      ctx.lineTo(w, h);
      ctx.fill();
    };
    ridge(horizon + 8, 16, "#9fb1b9", 24);
    ridge(horizon + 18, 12, "#7d8f8b", 8);
    ctx.fillStyle = "#66705c";
    ctx.fillRect(0, horizon + 20, w, h);
    for (let i = 0; i < 3800; i++) { // trees and gardens, small at the horizon
      const y = horizon + 12 + (i / 3800) ** 1.6 * 200 + rand() * 6;
      const r = 1.5 + (y - horizon) * 0.045 + rand() * 2.5;
      ctx.fillStyle = ["#4f5f4a", "#5c6a4c", "#7b7348", "#8a6f45", "#46543f"][Math.floor(rand() * 5)];
      ctx.beginPath();
      ctx.arc(rand() * w, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 60; i++) { // houses
      const y = horizon + 22 + (i / 60) * 110;
      const bw = 18 + rand() * 44 + i * 0.4;
      const bh = 8 + rand() * 16;
      const x = rand() * w;
      ctx.fillStyle = ["#b9ab98", "#c9c4ba", "#a88d78", "#d3cec2", "#97908a"][Math.floor(rand() * 5)];
      ctx.fillRect(x, y - bh, bw, bh);
      ctx.fillStyle = "rgba(60,66,74,0.65)";
      for (let wx = 3; wx < bw - 3; wx += 5) for (let wy = 3; wy < bh - 2; wy += 5) ctx.fillRect(x + wx, y - bh + wy, 2, 2.5);
    }
    const haze = ctx.createLinearGradient(0, horizon, 0, horizon + 200);
    haze.addColorStop(0, "rgba(190,204,210,0.6)");
    haze.addColorStop(1, "rgba(190,204,210,0.05)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, horizon, w, 200);
    // The grey hall next door and its roof (lower part of the view).
    ctx.fillStyle = "#9a9b98";
    ctx.fillRect(w * 0.34, horizon + 60, w * 0.5, 330);
    ctx.fillStyle = "#b5b7b5";
    ctx.beginPath();
    ctx.moveTo(w * 0.34, horizon + 62);
    ctx.lineTo(w * 0.56, horizon + 34);
    ctx.lineTo(w * 0.84, horizon + 62);
    ctx.fill();
    ctx.strokeStyle = "rgba(70,74,76,0.35)";
    ctx.lineWidth = 2;
    for (let x = w * 0.34; x < w * 0.84; x += 16) ctx.strokeRect(x, horizon + 62, 16, 330);
    ctx.fillStyle = "#7d7f7d";
    ctx.fillRect(0, horizon + 260, w, h);
  });
}

/** Surroundings for reflections and soft light: grey-brown ceiling with bright lamps, light walls and floor, cool windows. */
function surroundingsCanvas(): HTMLCanvasElement {
  return paint(512, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#8d8679");
    g.addColorStop(0.33, "#9a9488");
    g.addColorStop(0.42, "#d9d6d0");
    g.addColorStop(0.6, "#cfcbc4");
    g.addColorStop(0.72, "#b9b4ac");
    g.addColorStop(1, "#a49f97");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#ffffff";
    for (let x = 14; x < w; x += 64) {
      ctx.fillRect(x, h * 0.1, 38, 13);
      ctx.fillRect(x + 20, h * 0.25, 34, 9);
    }
    ctx.fillStyle = "#bcd8ec";
    ctx.fillRect(0, h * 0.36, 30, h * 0.16);
    ctx.fillRect(w - 46, h * 0.36, 40, h * 0.16);
  });
}

function shadowCanvas(): HTMLCanvasElement {
  return paint(128, 256, (ctx, w) => {
    const image = ctx.createImageData(w, 256);
    const smooth = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < w; x++) {
        let a: number;
        if (y < 128) a = smooth(Math.min(1, 3 * Math.min(x, w - 1 - x) / w)) * smooth(Math.min(1, 3 * Math.min(y, 127 - y) / 128));
        else a = ((y - 128) / 127) ** 2; // v = 0 is the bottom row
        image.data[(y * w + x) * 4 + 3] = a * 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  });
}

/** A desktop with a terminal and the Hyper-V manager, the same on every monitor. */
function desktopCanvas(): HTMLCanvasElement {
  return paint(512, 300, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#1d4f7c");
    g.addColorStop(1, "#0d2740");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#101a24";
    ctx.fillRect(0, h - 16, w, 16);
    ctx.fillStyle = "#e9edf1";
    ctx.fillRect(36, 26, 236, 176);
    ctx.fillStyle = "#c9d5e0";
    ctx.fillRect(36, 26, 236, 14);
    ctx.fillStyle = "#8fa3b5";
    for (let i = 0; i < 9; i++) ctx.fillRect(i < 5 ? 46 : 112, 52 + i * 15, i < 5 ? 50 : 60 + ((i * 37) % 80), 5);
    ctx.fillStyle = "#0b0e12";
    ctx.fillRect(196, 92, 280, 178);
    ctx.fillStyle = "#27313c";
    ctx.fillRect(196, 92, 280, 13);
    ctx.font = "10px monospace";
    ctx.fillStyle = "#8fd19e";
    ["SW1# show vlan brief", "10   STUDENTI   active", "20   SERVERY    active", "99   MGMT       active", "SW1# show ip int brief", "Vlan99  192.168.99.11  up", "SW1# _"].forEach((s, i) => ctx.fillText(s, 206, 124 + i * 19));
  });
}

export function createMaterials(bag: Bag, anisotropy: number): Materials {
  const picture = (canvas: HTMLCanvasElement): Texture => {
    const t = bag.add(new CanvasTexture(canvas));
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = anisotropy;
    return t;
  };
  const tiled = (canvas: HTMLCanvasElement, metresX: number, metresY: number): Texture => {
    const t = picture(canvas);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(1 / metresX, 1 / metresY);
    return t;
  };
  const standard = (p: MeshStandardMaterialParameters) => bag.add(new MeshStandardMaterial({ vertexColors: true, ...p }));
  const basic = (p: ConstructorParameters<typeof MeshBasicMaterial>[0]) => bag.add(new MeshBasicMaterial({ vertexColors: true, ...p }));

  const plaster = paint(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#fbfaf8";
    ctx.fillRect(0, 0, w, h);
    stains(ctx, w, h, 128, 128, 0.018, random(3));
  });
  const dots = paint(64, 64, (ctx, w, h) => {
    ctx.fillStyle = "#e9e8e5";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#55544f";
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      ctx.beginPath();
      ctx.arc((x + (y % 2 ? 0.75 : 0.25)) * 16, (y + 0.5) * 16, 5.2, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const spiral = paint(32, 128, (ctx, w, h) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#a9afb4";
    ctx.fillRect(0, 60, w, 5);
    ctx.fillStyle = "#dde1e4";
    ctx.fillRect(0, 65, w, 9);
  });

  const desktop = picture(desktopCanvas());

  return {
    wall: standard({ map: tiled(plaster, 0.8, 0.8), roughness: 0.92 }),
    concrete: standard({ map: tiled(concreteCanvas("#b0ada7", "rgba(70,66,58,0.4)", 11), 2.4, 3.2), roughness: 0.9 }),
    ceiling: standard({ map: tiled(concreteCanvas("#998d77", "rgba(52,44,32,0.65)", 5), 2.5, 2.5), roughness: 0.95 }),
    floorLight: standard({
      map: tiled(tileCanvas(["#dbd3c9", "#d6cec4", "#d8d0c6", "#dcd5cb"], "#8d867b", ["#b4aa9c", "#c3baad", "#eee9e1", "#a1968a"], false, 31), 1.2, 1.2),
      roughness: 0.42,
    }),
    floorViolet: standard({
      map: tiled(tileCanvas(["#9c98a8", "#9793a3", "#9995a6", "#9f9bab"], "#5f5c69", ["rgba(120,116,134,0.5)", "rgba(184,180,196,0.4)", "rgba(96,92,110,0.35)"], true, 41), 1.2, 1.2),
      roughness: 0.45,
    }),
    wood: standard({ map: tiled(woodCanvas(), 0.9, 2.2), roughness: 0.5 }),
    matte: standard({ roughness: 0.85 }),
    satin: standard({ roughness: 0.42 }),
    metal: standard({ roughness: 0.32, metalness: 0.85 }),
    duct: standard({ map: tiled(spiral, 1, 0.13), roughness: 0.3, metalness: 0.8 }),
    grille: standard({ map: tiled(dots, 0.04, 0.04), roughness: 0.7 }),
    screen: standard({ roughness: 0.12, metalness: 0.1 }),
    desktop: standard({ map: desktop, emissiveMap: desktop, emissive: 0xffffff, emissiveIntensity: 0.45, roughness: 0.2 }),
    cable: standard({ roughness: 0.5 }),
    glass: standard({ roughness: 0.05, metalness: 0.2, transparent: true, depthWrite: false }),
    lamp: basic({ toneMapped: false }),
    view: basic({ map: picture(viewCanvas()), toneMapped: false }),
    shadow: basic({ map: picture(shadowCanvas()), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false }),
  };
}

/** Image based light and reflections for `scene.environment` (three turns it into a prefiltered map by itself). */
export function createSurroundings(bag: Bag): Texture {
  const texture = bag.add(new CanvasTexture(surroundingsCanvas()));
  texture.colorSpace = SRGBColorSpace;
  texture.mapping = EquirectangularReflectionMapping;
  return texture;
}
