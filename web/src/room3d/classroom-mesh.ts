// The classroom 7.07: the room itself (`buildClassroom`) and its furniture (`buildFurniture`, rebuilt
// with the project): double desks with monitors, the patch panel with its sockets and PCs (pickable devices).
// Positions come from layout.ts and the preset; everything small is merged by Kit.

import { BoxGeometry, CanvasTexture, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, SRGBColorSpace, type Matrix4, type Object3D } from "three";
import { deskPanelPorts } from "../core/desk-panel";
import type { Device, Project } from "../core/model";
import type { Bag } from "./bag";
import { drawFace } from "./device-face";
import { Kit } from "./kit";
import {
  classroom,
  classroomCorridorDoor,
  classroomWindows,
  deskPanel,
  deskPlacements,
  deskSize,
  doorBetween,
  monitorOffsetX,
  monitorSize,
  monitorZ,
  pcBottomY,
  pcSize,
  roomSize,
  sink,
  tv,
  whiteboard,
  type DeskPlacement,
  type SeatPlacement,
} from "./layout";
import { paint, random, type Materials } from "./materials";
import { cableSnake, chair, coiledCord, coolingPanel, cord, deskCableColors, duct, flange, keyboardAndMouse, monitor, officeChair, panelLamp, phone, powerStrip } from "./props";
import { deskPanelFace } from "./port-pick";
import { splitFront, type DeviceMeshInfo } from "./rack-mesh";
import { colors, doorFrame, floorAndCeiling, floorShadow, lever, wall, windowWall } from "./shell";

const H = classroom.height;

// MARK: Room

/** Shell and fittings of 7.07. Returns the meshes that hide what is behind them. */
export function buildClassroom(parent: Object3D, m: Materials, bag: Bag, anisotropy: number): Mesh[] {
  const kit = new Kit();
  const { minX, maxX, minZ, maxZ } = classroom;
  floorAndCeiling(kit, m, classroom, m.floorLight);
  windowWall(kit, m, minZ, maxZ, classroomWindows);
  const door = { from: doorBetween.centerX - doorBetween.width / 2, to: doorBetween.centerX + doorBetween.width / 2, bottom: 0, top: doorBetween.height };
  wall(kit, m, "s", minZ, minX, maxX, [door]);
  wall(kit, m, "n", maxZ, minX, maxX);
  const cd = classroomCorridorDoor;
  wall(kit, m, "w", maxX, minZ, maxZ, [{ from: cd.z - cd.width / 2, to: cd.glassToZ, bottom: 0, top: cd.height }]);
  corridorSide(kit, m);

  // Front wall: TV, thermostat, switches. The frame of the door to 7.09 is built with 7.09.
  television(kit, m, bag, anisotropy);
  kit.round(m.satin, 0x141416, 0.08, 0.08, 0.012, 0.004, 5.95, 1.1, minZ + 0.006);
  kit.round(m.satin, colors.trim, 0.11, 0.15, 0.02, 0.005, 2.95, 2.2, minZ + 0.01);
  kit.round(m.satin, 0xe9e9e6, 0.09, 0.09, 0.07, 0.02, 0.22, 2.55, minZ + 0.05); // camera
  kit.bar(m.matte, 0x15161a, [0.22, 2.53, minZ + 0.08], [0.24, 2.5, minZ + 0.13], 0.026, 12);
  sinkCabinet(kit, m);

  // Back wall: whiteboard and coat hooks.
  board(kit, m, bag, anisotropy);
  for (const x of [1.1, 6.6]) {
    kit.box(m.matte, 0x17181a, 0.6, 0.035, 0.015, x, 1.75, maxZ - 0.008);
    for (let i = 0; i < 4; i++) kit.bar(m.matte, 0x17181a, [x - 0.21 + i * 0.14, 1.75, maxZ - 0.015], [x - 0.24 + i * 0.14, 1.82, maxZ - 0.09], 0.006, 6);
  }

  // Ceiling: three rows of lamps, two chilled panels, round ducts and black pipes.
  for (const z of [3.5, 5.75, 7.65]) for (const x of [0.95, 2.75, 4.55, 6.35]) panelLamp(kit, m, x, 2.62, z, H);
  coolingPanel(kit, m, 0.45, 6.6, 2.78, 4.5, 1.1, H);
  coolingPanel(kit, m, 0.9, 7.1, 2.78, 6.7, 1.1, H);
  const r = 0.085;
  duct(kit, m, [[0.3, 2.95, 3.83], [3, 2.95, 3.83], [6.75, 2.95, 3.83], [7.1, 2.95, 3.95], [7.2, 2.93, 4.3], [7.2, 2.93, 5.2], [7.1, 2.95, 5.9], [6.8, 2.98, 6.0], [3, 2.98, 6.0], [0.3, 2.98, 6.0]], r);
  for (let x = 1.2; x < 6.6; x += 1.5) for (const z of [3.83, 6.0]) kit.bar(m.metal, 0x8b9095, [x, 2.95, z], [x + 0.03, 2.95, z], r + 0.006, 16);
  duct(kit, m, [[7.2, 2.72, 3.9], [7.2, 2.72, 5.1]], 0.13); // silencer
  duct(kit, m, [[7.79, 2.7, 3.35], [7.4, 2.7, 3.35], [7.2, 2.72, 3.5], [7.2, 2.72, 3.95]], 0.09);
  flange(kit, m, [7.79, 2.7, 3.35], [-1, 0, 0], 0.125);
  duct(kit, m, [[7.79, 2.5, 5.5], [7.55, 2.5, 5.5], [7.45, 2.5, 5.7], [7.45, 2.5, 7.7]], 0.085);
  for (let z = 6; z < 7.6; z += 0.28) kit.box(m.matte, 0x24262a, 0.05, 0.03, 0.2, 7.4, 2.57, z, 0, 0, 0.6);
  flange(kit, m, [7.79, 2.5, 5.5], [-1, 0, 0], 0.12);
  const black = 0x18191c;
  for (const z of [5.2, 5.32]) kit.bar(m.matte, black, [1.2, 3.08, z], [7.0, 3.08, z], 0.028, 8);
  kit.bar(m.matte, black, [7.0, 3.08, 5.2], [7.0, 3.08, 7.4], 0.028, 8);
  kit.bar(m.matte, black, [7.12, 3.08, 5.32], [7.12, 3.08, 7.4], 0.028, 8);
  for (const z of [3.3, 5.55, 7.45]) {
    kit.bar(m.matte, 0x3a3630, [0.2, 3.17, z], [7.6, 3.17, z], 0.007, 5);
    for (const x of [1.4, 3.6, 5.6]) kit.round(m.satin, 0xdddcd8, 0.1, 0.05, 0.1, 0.01, x, 3.17, z);
  }
  kit.round(m.satin, 0xe7e6e2, 0.22, 0.22, 0.02, 0.005, maxX - 0.012, 2.5, 4.15, 0, Math.PI / 2); // exit sign / speaker
  const solid = new Set<unknown>([m.wall, m.concrete, m.wood, m.satin, m.matte]);
  return kit.build(parent, bag).filter((mesh) => solid.has(mesh.material));
}

/** The closed dark door with the glazed part, and the piece of the yellow corridor you see through the glass. */
function corridorSide(kit: Kit, m: Materials): void {
  const { z, width, height, glassToZ } = classroomCorridorDoor;
  const x = classroom.maxX;
  const z0 = z - width / 2;
  const z1 = z + width / 2;
  const frame = (cz: number, d: number, y0: number, y1: number) => kit.box(m.satin, 0x17181b, 0.09, y1 - y0, d, x + 0.03, (y0 + y1) / 2, cz);
  frame(z0 + 0.025, 0.05, 0, height);
  frame(z1 + 0.025, 0.06, 0, height);
  frame(glassToZ - 0.025, 0.05, 0, height);
  frame((z0 + glassToZ) / 2, glassToZ - z0, height - 0.06, height);
  frame((z1 + glassToZ) / 2, glassToZ - z1, 0, 0.06);
  kit.at(x, 0, z, -Math.PI / 2, () => {
    kit.box(m.wood, colors.white, width - 0.05, height - 0.07, 0.04, 0, (height - 0.07) / 2 + 0.005, -0.01);
    lever(kit, m, 0.36, 0.012, -1, 1);
    kit.box(m.satin, 0xeeeeea, 0.16, 0.04, 0.003, 0.05, 1.2, 0.012); // braille label
  });
  kit.plane(m.glass, 0xbfd0d8, glassToZ - z1, height - 0.12, x + 0.03, height / 2, (z1 + glassToZ) / 2, 0, -Math.PI / 2, "m", 0.14);
  for (const y of [1.0, 1.55]) for (let i = 0; i < 4; i++) kit.box(m.matte, 0xe4e7e8, 0.002, 0.07, 0.022, x + 0.026, y, z1 + 0.13 + i * 0.1, 0.6);
  // Corridor: ochre floor, white walls, light ceiling.
  const c0 = x + 0.1;
  const c1 = x + 2.1;
  const cz = 4.5;
  const len = 6;
  kit.plane(m.satin, 0xc99a3a, c1 - c0, len, (c0 + c1) / 2, 0.001, cz, -Math.PI / 2);
  for (let i = 0; i < 5; i++) kit.plane(m.matte, 0x8d6a24, c1 - c0, 0.006, (c0 + c1) / 2, 0.002, 2.2 + i * 1.1, -Math.PI / 2);
  kit.plane(m.matte, 0xf1f0ed, c1 - c0, len, (c0 + c1) / 2, 2.6, cz, Math.PI / 2);
  kit.plane(m.lamp, 0xffffff, 0.6, 1.2, (c0 + c1) / 2, 2.59, 4.6, Math.PI / 2);
  kit.plane(m.wall, colors.wall, len, 2.6, c1, 1.3, cz, 0, -Math.PI / 2);
  kit.box(m.matte, colors.skirting, 0.014, 0.08, len, c1 - 0.007, 0.04, cz);
  for (const s of [-1, 1]) kit.plane(m.wall, colors.wall, c1 - c0, 2.6, (c0 + c1) / 2, 1.3, cz + (s * len) / 2, 0, s === -1 ? 0 : Math.PI);
  // The same kind of door across the corridor.
  for (const [dz, w] of [[4.35, 0.05], [4.75, 0.05], [5.6, 0.05]]) kit.box(m.satin, 0x17181b, 0.05, 2.15, w, c1 - 0.02, 1.08, dz);
  kit.box(m.satin, 0x17181b, 0.05, 0.05, 1.3, c1 - 0.02, 2.13, 4.97);
  kit.box(m.wood, colors.white, 0.03, 2.08, 0.8, c1 - 0.012, 1.05, 5.17);
  kit.plane(m.screen, 0x8ba2ae, 0.36, 2.06, c1 - 0.006, 1.06, 4.55, 0, -Math.PI / 2);
}

function sinkCabinet(kit: Kit, m: Materials): void {
  const w = sink.maxX - sink.minX;
  const d = sink.maxZ - sink.minZ;
  const x = sink.minX + w / 2;
  const z = sink.minZ + d / 2;
  kit.box(m.satin, colors.trim, w - 0.02, 0.72, d - 0.03, x, 0.46, z - 0.01);
  for (const s of [-1, 1]) kit.box(m.metal, 0x9ea2a6, 0.03, 0.1, 0.03, x + s * 0.24, 0.05, z + 0.12);
  kit.box(m.matte, 0xb9b8b3, 0.004, 0.7, 0.002, x, 0.46, z + d / 2 - 0.024);
  kit.round(m.satin, 0xfafaf8, w, 0.07, d, 0.015, x, 0.86, z);
  kit.plane(m.satin, 0xcfcfcb, w - 0.16, d - 0.16, x, 0.8965, z + 0.02, -Math.PI / 2);
  kit.bar(m.metal, 0xd4d8db, [x, 0.89, z - 0.13], [x, 1.0, z - 0.13], 0.02, 12);
  kit.bar(m.metal, 0xd4d8db, [x, 0.99, z - 0.13], [x, 1.01, z + 0.02], 0.012, 10);
  kit.bar(m.metal, 0xd4d8db, [x, 1.0, z - 0.13], [x + 0.02, 1.06, z - 0.19], 0.009, 8);
  kit.bar(m.metal, 0x8e9296, [x + 0.12, 1.45, z - d / 2], [x + 0.12, 1.45, z - d / 2 + 0.012], 0.03, 12);
  floorShadow(kit, m, x, z + 0.1, w + 0.2, d + 0.3, 0.5);
}

function pictureMaterial(bag: Bag, canvas: HTMLCanvasElement, anisotropy: number, p: { roughness: number; emissive?: boolean }): MeshStandardMaterial {
  const map = bag.add(new CanvasTexture(canvas));
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = anisotropy;
  map.minFilter = LinearMipmapLinearFilter;
  return bag.add(new MeshStandardMaterial({ map, vertexColors: true, roughness: p.roughness, ...(p.emissive ? { emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.55 } : {}) }));
}

/** Big touch display on a wall mount; a switched-off screen with a dim reflection of the windows and lamps. */
function television(kit: Kit, m: Materials, bag: Bag, anisotropy: number): void {
  const { x, y, w, h } = tv;
  const z = classroom.minZ;
  const picture = paint(1024, 600, (ctx, cw, ch) => {
    const g = ctx.createLinearGradient(0, 0, cw, ch);
    g.addColorStop(0, "#41647c");
    g.addColorStop(0.45, "#263f50");
    g.addColorStop(1, "#131c23");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = "rgba(214,232,240,0.2)";
    ctx.fillRect(90, 110, 120, 270);
    ctx.fillRect(235, 110, 70, 270);
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    for (const [lx, ly, lw] of [[420, 70, 170], [640, 100, 140], [420, 150, 110], [600, 168, 90]]) ctx.fillRect(lx, ly, lw, 10);
    ctx.fillStyle = "rgba(5,9,12,0.4)";
    ctx.fillRect(0, ch * 0.74, cw, ch * 0.26);
  });
  const frame = 0x43383a;
  kit.box(m.matte, 0x1a1b1d, w * 0.5, h * 0.55, 0.06, x, y, z + 0.03);
  kit.box(m.matte, 0xd9d8d4, 0.12, h * 1.1, 0.03, x + w * 0.42, y - 0.05, z + 0.015);
  kit.round(m.satin, 0x202124, w - 0.02, h - 0.02, 0.05, 0.01, x, y, z + 0.085);
  const front = z + 0.13;
  for (const s of [-1, 1]) {
    kit.box(m.satin, frame, 0.035, h, 0.06, x + s * (w / 2 - 0.0175), y, front - 0.028);
    kit.box(m.satin, frame, w, s === 1 ? 0.035 : 0.075, 0.06, x, y + s * (h / 2) - (s === 1 ? 0.0175 : -0.0375), front - 0.028);
  }
  kit.plane(pictureMaterial(bag, picture, anisotropy, { roughness: 0.16 }), colors.white, w - 0.07, h - 0.11, x, y + 0.02, front - 0.006, 0, 0, [0, 0, 1, 1]);
  kit.box(m.satin, 0x1a1a1c, 0.3, 0.012, 0.012, x, y - h / 2 + 0.035, front + 0.006);
  // Cables at the corridor side of the display.
  const bx = x + w / 2;
  for (const [dx, drop] of [[0.02, 0.95], [0.05, 1.15], [-0.01, 0.75]]) {
    cord(kit, m, deskCableColors.black, [[bx - 0.05, y + h * 0.3, z + 0.06], [bx + dx + 0.05, y + h * 0.1, z + 0.05], [bx + dx + 0.06, y - drop * 0.4, z + 0.04], [bx + dx - 0.02, y - drop * 0.6, z + 0.05], [bx - 0.12, y - h * 0.46, z + 0.06]], 0.005);
  }
  kit.round(m.satin, 0x161719, 0.12, 0.2, 0.05, 0.02, bx + 0.02, y + h * 0.36, z + 0.06);
  kit.plane(m.shadow, 0x000000, w + 0.5, h + 0.6, x + 0.02, y - 0.1, z + 0.005, 0, 0, [0.01, 0.51, 0.99, 0.99], 0.38);
}

/** Whiteboard with our own network sketch (routers as crossed circles, switches as boxes, a VLAN list). */
function board(kit: Kit, m: Materials, bag: Bag, anisotropy: number): void {
  const { x, y, w, h } = whiteboard;
  const z = classroom.maxZ;
  const picture = paint(1536, 680, (ctx, cw, ch) => {
    const rand = random(17);
    const shine = ctx.createLinearGradient(0, 0, cw, ch);
    shine.addColorStop(0, "#f3f4f4");
    shine.addColorStop(1, "#e6e8e8");
    ctx.fillStyle = shine;
    ctx.fillRect(0, 0, cw, ch);
    for (let i = 0; i < 26; i++) { // wiped marks
      ctx.strokeStyle = `rgba(120,128,136,${0.03 + rand() * 0.04})`;
      ctx.lineWidth = 14 + rand() * 30;
      ctx.beginPath();
      const sx = rand() * cw;
      const sy = rand() * ch;
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + 100, sy + rand() * 60, sx + 180 + rand() * 120, sy - 20);
      ctx.stroke();
    }
    const pen = (color: string, width = 3) => {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = "round";
    };
    const line = (ax: number, ay: number, bx: number, by: number) => {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo((ax + bx) / 2 + (rand() - 0.5) * 10, (ay + by) / 2 + (rand() - 0.5) * 10, bx, by);
      ctx.stroke();
    };
    const text = (s: string, tx: number, ty: number, size = 26) => {
      ctx.font = `${size}px "Bradley Hand", "Comic Sans MS", cursive`;
      ctx.fillText(s, tx, ty);
    };
    const router = (cx: number, cy: number, name: string) => {
      ctx.beginPath();
      ctx.ellipse(cx, cy, 50, 46, 0.1, 0, Math.PI * 2);
      ctx.stroke();
      line(cx - 34, cy - 32, cx + 34, cy + 32);
      line(cx - 34, cy + 32, cx + 34, cy - 32);
      text(name, cx - 14, cy - 58);
    };
    const sw = (cx: number, cy: number, name: string) => {
      ctx.strokeRect(cx - 58, cy - 34, 116, 68);
      line(cx - 36, cy - 10, cx + 34, cy - 10);
      line(cx + 36, cy + 12, cx - 34, cy + 12);
      text(name, cx - 16, cy - 44);
    };
    const pc = (cx: number, cy: number) => {
      ctx.strokeRect(cx - 18, cy - 14, 36, 26);
      line(cx - 14, cy + 22, cx + 14, cy + 22);
    };
    pen("#50565e");
    const R: [number, number][] = [[560, 235], [760, 140], [575, 470]];
    const S: [number, number][] = [[390, 365], [800, 330], [1035, 330]];
    line(605, 215, 712, 160);
    line(562, 282, 572, 424);
    line(445, 345, 515, 265);
    line(605, 262, 745, 318);
    line(450, 385, 530, 450);
    line(620, 450, 745, 355);
    line(858, 316, 977, 316);
    line(858, 330, 977, 330);
    line(858, 344, 977, 344);
    router(...R[0], "R1");
    router(...R[1], "R2");
    router(...R[2], "R3");
    sw(...S[0], "SW1");
    sw(...S[1], "SW2");
    sw(...S[2], "SW3");
    for (const [cx, cy, sx, sy] of [[250, 500, 350, 400], [330, 520, 385, 400], [420, 515, 400, 400], [740, 480, 780, 365], [850, 480, 820, 365], [1010, 490, 1025, 365], [1110, 470, 1060, 365], [1170, 290, 1094, 320], [1175, 375, 1094, 340]]) {
      line(sx, sy, cx, cy - 18);
      pc(cx, cy);
    }
    text("10.0.12.0/30", 600, 168, 20);
    text("trunk", 892, 298, 20);
    text("OSPF area 0", 560, 350, 22);
    pen("#b4553f", 3);
    ctx.strokeRect(385, 210, 70, 46);
    text("DHCP", 388, 242, 20);
    ctx.strokeRect(860, 60, 100, 44);
    for (let i = 1; i < 4; i++) line(860 + i * 25, 60, 860 + i * 25, 104);
    line(812, 125, 858, 88);
    text("Fa0/1-12 access", 980, 560, 22);
    pen("#6d7379", 3);
    ["VLAN 10", "VLAN 20", "VLAN 30", "VLAN 99"].forEach((s, i) => text(s, 1270, 110 + i * 42, 28));
    pen("#4a7f62", 3);
    text("PC01 - PC12", 90, 80, 26);
    text("192.168.10.0/24", 90, 116, 24);
    ctx.beginPath();
    ctx.arc(160, 250, 20, -0.9, 0.9);
    ctx.arc(160, 250, 36, 0.8, -0.8, true);
    ctx.stroke();
    text("AP", 120, 262, 24);
  });
  kit.box(m.metal, 0xb9bdc1, w + 0.05, h + 0.05, 0.018, x, y, z - 0.01);
  kit.plane(pictureMaterial(bag, picture, anisotropy, { roughness: 0.22 }), colors.white, w, h, x, y, z - 0.02, 0, Math.PI, [0, 0, 1, 1]);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) kit.round(m.satin, 0x6f747a, 0.05, 0.05, 0.028, 0.006, x + (sx * w) / 2, y + (sy * h) / 2, z - 0.014);
  // Pen tray with markers.
  kit.box(m.metal, 0xb9bdc1, w * 0.96, 0.012, 0.07, x, y - h / 2 - 0.02, z - 0.045);
  [0x1d4e9e, 0xb7332b, 0x1c1d20, 0x2f8a4d, 0xb7332b, 0x1d4e9e, 0x2f8a4d].forEach((c, i) => {
    const mx = x + 0.9 - i * 0.27;
    kit.bar(m.matte, 0xf0f0ee, [mx, y - h / 2 - 0.004, z - 0.05], [mx - 0.1, y - h / 2 - 0.004, z - 0.052], 0.009, 8);
    kit.bar(m.matte, c, [mx - 0.1, y - h / 2 - 0.004, z - 0.052], [mx - 0.135, y - h / 2 - 0.004, z - 0.053], 0.0095, 8);
  });
  kit.plane(m.shadow, 0x000000, w + 0.3, h + 0.4, x, y - 0.06, z - 0.005, 0, Math.PI, [0.01, 0.51, 0.99, 0.99], 0.2);
}

// MARK: Furniture (rebuilt with the project)

export interface Furniture {
  /** PC meshes (pickable devices). */
  pcs: Mesh[];
  /** Invisible boxes around the monitors; `userData.deviceID` is the PC. */
  screens: Mesh[];
  /** Where the picture of every PC goes: the middle of the screen of its monitor, by device id. */
  pictures: Map<string, Matrix4>;
  /** Invisible: the face of the panel on each desk (`userData.panelOf` = desk id) and the box around it (`userData.panelBoxOf`). */
  panels: Mesh[];
  /** Solid things a ray from the eye must not pass through to reach a PC. */
  occluders: Mesh[];
}

export function buildFurniture(project: Project, devices: Map<string, Device>, parent: Object3D, m: Materials, bag: Bag, anisotropy: number): Furniture {
  const kit = new Kit();
  const rand = random(99);
  const pcs: Mesh[] = [];
  const screens: Mesh[] = [];
  const pictures = new Map<string, Matrix4>();
  const panels: Mesh[] = [];
  const screen = bag.add(new BoxGeometry(monitorSize.w + 0.01, monitorSize.h + 0.01, 0.12));
  const body = bag.add(new MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.55, metalness: 0.2 }));
  const desks = project.room ? deskPlacements(project.room) : [];
  const faces = pictureMaterial(bag, panelFacesCanvas(project, desks), anisotropy, { roughness: 0.5 });
  // What the pointer hits on the panels. Never drawn; a little larger than the visible box, which hides what is behind it.
  const { w, h, boxW, boxH, z: faceZ, back, tilt } = deskPanel;
  const hitFace = bag.add(new BoxGeometry(w, h, 0.004));
  const hitBox = bag.add(new BoxGeometry(boxW + 0.004, boxH + 0.004, faceZ - back - 0.004));
  desks.forEach((desk, i) => {
    const turn = desk.facing === 1 ? 0 : Math.PI;
    let monitors: Matrix4[] = [];
    kit.at(desk.x, 0, desk.z, turn, () => {
      monitors = desk.teacher ? teacherDesk(kit, m) : studentDesk(kit, m, rand);
      panelBox(kit, m);
      const v = (px: number) => 1 - (i + px / panelRow) / desks.length;
      kit.plane(faces, colors.white, w, h, 0, deskSize.h + boxH / 2, faceZ, -tilt, 0, [0, v(deskPanelFace.height), 1, v(0)]);
      // The taped label of the PC ports lies on the lid, right above them.
      const [from, to] = tapeSpan.map((px) => px / deskPanelFace.width);
      kit.plane(faces, colors.white, (to - from) * w, tapeM, ((from + to) / 2 - 0.5) * w, deskSize.h + boxH + 0.0015, faceZ - tapeM / 2, -1.45, 0, [from, v(panelRow), to, v(deskPanelFace.height)]);
    });
    const hit = (geometry: BoxGeometry, y: number, z: number, rx: number, data: object) => {
      const mesh = new Mesh(geometry);
      mesh.position.set(desk.x, y, desk.z + desk.facing * z);
      mesh.rotation.set(rx, turn, 0, "YXZ");
      mesh.visible = false;
      mesh.userData = data;
      panels.push(mesh);
    };
    hit(hitFace, deskSize.h + boxH / 2, faceZ, -tilt, { panelOf: desk.id });
    hit(hitBox, deskSize.h + boxH / 2, (faceZ + back) / 2 - 0.006, 0, { panelBoxOf: desk.id });
    for (const [n, seat] of desk.seats.entries()) {
      const device = seat.deviceID ? devices.get(seat.deviceID) : undefined;
      if (!device) continue;
      if (monitors[n]) pictures.set(device.id, monitors[n]);
      pcs.push(pcMesh(device, desk, seat, body, bag, anisotropy, kit, m));
      // The PC hangs under the desk top, out of sight from the chair: aiming at its monitor means the PC.
      const target = new Mesh(screen);
      target.position.set(seat.x, deskSize.h + 0.15 + monitorSize.h / 2, desk.z + desk.facing * monitorZ);
      target.visible = false;
      target.userData = { deviceID: device.id };
      screens.push(target);
    }
  });
  // The occluders include the desk tops; cables and the picture of the panels never block the pointer.
  const meshes = kit.build(parent, bag);
  return { pcs, screens, pictures, panels, occluders: meshes.filter((mesh) => mesh.material === m.satin || mesh.material === m.matte || mesh.material === m.screen || mesh.material === m.monitorOff) };
}

/** Depth of the taped label on the lid of the panel box, in metres and in pixels of the picture. */
const tapeM = 0.015;
const tapePx = Math.round((tapeM / deskPanel.w) * deskPanelFace.width);
const panelRow = deskPanelFace.height + tapePx;
/** The label reaches over the eight ports of the PCs. */
const tapeSpan = [deskPanelFace.ports[16].x - 10, deskPanelFace.ports[23].x + deskPanelFace.ports[23].w + 10];

/** The faces of the panels of all desks, each with its taped label below it, in one picture: one draw call for all. */
function panelFacesCanvas(project: Project, desks: DeskPlacement[]): HTMLCanvasElement {
  const { width, height, ports } = deskPanelFace;
  return paint(width, panelRow * Math.max(1, desks.length), (ctx) => {
    for (const desk of desks) {
      const labels = deskPanelPorts(project, desk.id);
      drawFace(ctx, { ...deskPanelFace, ports: ports.map((port, i) => ({ ...port, label: labels[i].kind === "outlet" ? labels[i].label : "", blank: labels[i].kind === "empty" })) });
      ctx.fillStyle = "#e9e6d8";
      ctx.fillRect(tapeSpan[0], height, tapeSpan[1] - tapeSpan[0], tapePx);
      ctx.fillStyle = "#1d1f22";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `600 ${Math.round(tapePx * 0.56)}px "Barlow Semi Condensed", "Arial Narrow", sans-serif`;
      ports.forEach(({ w }, i) => {
        if (labels[i].kind !== "pc") return;
        const cell = tapeSpan[0] + (i - 16) * ((tapeSpan[1] - tapeSpan[0]) / 8); // eight equal boxes, as printed
        ctx.fillText(labels[i].label, cell + (tapeSpan[1] - tapeSpan[0]) / 16, height + tapePx * 0.54, w * 0.95);
        if (i > 16) ctx.fillRect(cell - 1, height + tapePx * 0.2, 2, tapePx * 0.6);
      });
      ctx.textAlign = "start";
      ctx.translate(0, panelRow);
    }
  });
}

/** White top on a thin steel frame. Local frame: the people sit at +z. */
function deskTop(kit: Kit, m: Materials): void {
  const { w, d, h } = deskSize;
  kit.round(m.satin, 0xf6f5f2, w, 0.025, d, 0.004, 0, h - 0.0125, 0);
  const steel = 0xeeeeeb;
  for (const s of [-1, 1]) {
    kit.box(m.satin, steel, w - 0.08, 0.035, 0.03, 0, h - 0.043, s * (d / 2 - 0.05));
    kit.box(m.satin, steel, 0.03, 0.035, d - 0.1, s * (w / 2 - 0.035), h - 0.043, 0);
    for (const t of [-1, 1]) {
      kit.box(m.satin, steel, 0.035, h - 0.03, 0.035, s * (w / 2 - 0.03), (h - 0.03) / 2, t * (d / 2 - 0.045));
      kit.box(m.matte, 0x1a1b1e, 0.036, 0.012, 0.036, s * (w / 2 - 0.03), 0.006, t * (d / 2 - 0.045));
    }
  }
  floorShadow(kit, m, 0, 0, w + 0.35, d + 0.35, 0.42);
}

/** The black sheet-metal box of the panel between two socket strips, along the edge opposite to the people. */
function panelBox(kit: Kit, m: Materials): void {
  const { boxW: w, boxH, z: front, back, tilt } = deskPanel;
  const { h } = deskSize;
  const black = 0x1e2024; // powder-coated sheet metal: satin, the glossy screen material looked blue
  const top = h + boxH;
  const lean = Math.tan(tilt) * boxH; // the face leans back, the lid starts above it
  const lid = front - lean / 2 + 0.006;
  kit.box(m.satin, black, w, 0.003, lid - back, 0, top - 0.0015, (lid + back) / 2);
  for (const s of [-1, 1]) kit.box(m.satin, black, 0.003, boxH - 0.002, lid - 0.012 - back, s * (w / 2 - 0.0015), h + boxH / 2, (lid - 0.012 + back) / 2);
  // The plate behind the edge reaches below the desk top and covers where the cables go down.
  kit.box(m.satin, black, w, boxH + 0.12, 0.003, 0, top - (boxH + 0.12) / 2, back + 0.0015);
  kit.box(m.matte, 0x0c0d0f, w - 0.006, boxH - 0.004, 0.003, 0, h + boxH / 2, front - 0.016, -tilt); // dark behind the face
  for (const s of [-1, 1] as const) powerStrip(kit, m, s * (w / 2 + 0.248), h, -deskSize.d / 2 + 0.022, s);
  floorShadow(kit, m, 0, front + 0.01, w + 0.06, 0.1, 0.4, h + 0.0008);
}

/** Down from the box: the cable guide, two grommets where the yellow bundles leave the room and the closed floor box. */
function cablesToFloor(kit: Kit, m: Materials, rand: () => number, shiftZ = 0): void {
  const { h } = deskSize;
  const back = -deskSize.d / 2 + shiftZ;
  const foot: [number, number, number] = [0.17, 0.03, back - 0.07];
  cableSnake(kit, m, [[0, h - 0.04, back - 0.015], [-0.005, h - 0.24, back - 0.02], [0.02, 0.32, back - 0.03], [0.09, 0.14, back - 0.055], foot]);
  kit.bar(m.satin, 0xd6d6d2, [foot[0], 0, foot[2]], [foot[0], 0.012, foot[2]], 0.062, 20);
  for (const [gx, gz] of [[foot[0] - 0.12, foot[2] - 0.05], [foot[0] + 0.11, foot[2] - 0.02]]) {
    kit.bar(m.satin, 0xf1efe4, [gx, 0, gz], [gx, 0.007, gz], 0.055, 24);
    kit.bar(m.matte, 0x0d0d0c, [gx, 0, gz], [gx, 0.0078, gz], 0.045, 24);
    const [dx, dz] = [gx - foot[0], gz - foot[2]];
    for (let i = 0; i < 9; i++) {
      const j = () => (rand() - 0.5) * 0.045;
      cord(kit, m, deskCableColors.yellow, [[foot[0] + dx * 0.1 + j() * 0.5, 0.045, foot[2] + dz * 0.1 + j() * 0.5], [foot[0] + dx * 0.55 + j(), 0.036 + j() * 0.3, foot[2] + dz * 0.55 + j()], [gx + j(), 0.006, gz + j()]], 0.0045);
    }
  }
  // The closed floor box: a grey frame with a floor tile in it; a few cords come out of its slot.
  const [fx, fz, fw, fd, b] = [0.36, back + 0.3, 0.27, 0.36, 0.032];
  const grey = 0x53575d;
  for (const s of [-1, 1]) {
    kit.box(m.satin, grey, b, 0.006, fd, fx + s * (fw / 2 - b / 2), 0.003, fz);
    kit.box(m.satin, grey, fw, 0.006, s === 1 ? b : b * 2, fx, 0.003, fz + s * (fd / 2 - (s === 1 ? b / 2 : b)));
  }
  const slot = fz - fd / 2 + b;
  kit.box(m.matte, 0x0b0b0c, 0.11, 0.0066, 0.03, fx - 0.03, 0.0034, slot);
  for (const [i, c] of [0x141518, 0x141518, 0x1f6b4d, 0x1f6b4d, 0xd9d6cd].entries()) {
    const sx = fx - 0.07 + i * 0.019;
    cord(kit, m, c, [[sx, 0.004, slot], [sx - 0.01, 0.035 + (i % 3) * 0.015, slot - 0.05], [(sx + foot[0]) / 2, 0.03 + (i % 2) * 0.03, (slot + foot[2]) / 2], [foot[0] + (i - 2) * 0.014, 0.05 + i * 0.006, foot[2] + 0.03]], i < 2 ? 0.0052 : 0.0034);
  }
}

/** Cables of the monitor into the sockets and through the white grommet in the desk top behind it. */
function monitorCables(kit: Kit, m: Materials, rand: () => number, x: number, side: number): void {
  const { h } = deskSize;
  const back = -deskSize.d / 2;
  const hole: [number, number] = [side * 0.742, back + 0.09];
  kit.bar(m.satin, 0xf4f3f0, [hole[0], h, hole[1]], [hole[0], h + 0.003, hole[1]], 0.036, 24);
  kit.bar(m.matte, 0x0d0d0c, [hole[0], h, hole[1]], [hole[0], h + 0.0036, hole[1]], 0.014, 14);
  for (let i = 0; i < 5; i++) {
    const j = (k: number) => (rand() - 0.5) * k;
    const end: [number, number, number] = i < 3 ? [hole[0] + j(0.012), h - 0.01, hole[1] + j(0.012)] : [x + side * (0.02 + i * 0.03), h + 0.05, back + 0.024];
    cord(kit, m, deskCableColors.black, [[x + j(0.03), h + 0.19, monitorZ - 0.05], [x + j(0.06), h + 0.08, monitorZ - 0.085], [x + side * 0.05 + j(0.08), h + 0.008, monitorZ - 0.11 + j(0.02)], [(x + end[0]) / 2 + j(0.04), h + 0.02 + rand() * 0.02, (monitorZ - 0.1 + end[2]) / 2], end], 0.0034);
  }
}

/** Returns the screens of its monitors in the order of the seats. */
function studentDesk(kit: Kit, m: Materials, rand: () => number): Matrix4[] {
  const { h } = deskSize;
  const screens: Matrix4[] = [];
  deskTop(kit, m);
  cablesToFloor(kit, m, rand);
  for (const s of [-1, 1]) {
    const x = s * monitorOffsetX.student;
    screens.push(monitor(kit, m, x, h, monitorZ, -s * 0.05 + (rand() - 0.5) * 0.1));
    floorShadow(kit, m, x, monitorZ + 0.04, 0.6, 0.42, 0.3, h + 0.001);
    keyboardAndMouse(kit, m, x - (s === 1 ? 0.09 : 0.02), h, 0.14 + rand() * 0.03, (rand() - 0.5) * 0.12);
    monitorCables(kit, m, rand, x, s);
    chair(kit, m, x * 0.86 + (rand() - 0.5) * 0.12, 0.56 + rand() * 0.08, (rand() - 0.5) * 0.35);
  }
  // Patch cords left on the desk after a lesson: never at the panel, where only real cables are.
  const left = [deskCableColors.yellow, deskCableColors.grey, deskCableColors.red];
  const n = 1 + Math.floor(rand() * 2);
  for (let i = 0; i < n; i++) coiledCord(kit, m, left[Math.floor(rand() * left.length)], (i === 0 ? -1 : 1) * (0.06 + rand() * 0.06), h, 0.27 + (rand() - 0.5) * 0.06, rand);
  return screens;
}

/** Teacher's desk: closed panels toward the students and on the sides, one monitor, the phone, the blue chair. */
function teacherDesk(kit: Kit, m: Materials): Matrix4[] {
  const { w, d, h } = deskSize;
  const rand = random(7);
  const white = 0xf4f3f0;
  kit.round(m.satin, 0xf7f6f3, w, 0.028, d, 0.004, 0, h - 0.014, 0);
  kit.box(m.satin, white, w - 0.02, h - 0.03, 0.02, 0, (h - 0.03) / 2, -d / 2 + 0.012);
  for (const s of [-1, 1]) kit.box(m.satin, white, 0.022, h - 0.03, d - 0.03, s * (w / 2 - 0.013), (h - 0.03) / 2, 0.005);
  // Drawers at the corridor end (local -x because the desk is turned round).
  kit.box(m.satin, 0xeeedea, 0.4, 0.56, 0.5, -w / 2 + 0.23, 0.32, 0.08);
  for (let i = 0; i < 3; i++) {
    kit.box(m.matte, 0xa9a8a3, 0.39, 0.004, 0.002, -w / 2 + 0.23, 0.22 + i * 0.17, 0.331);
    kit.box(m.metal, 0xa3a7ab, 0.12, 0.012, 0.02, -w / 2 + 0.23, 0.3 + i * 0.15, 0.342);
  }
  cablesToFloor(kit, m, rand, 0.2); // behind the closed front
  const x = monitorOffsetX.teacher;
  const screen = monitor(kit, m, x, h, monitorZ, -0.12);
  floorShadow(kit, m, x, monitorZ + 0.04, 0.6, 0.42, 0.3, h + 0.001);
  keyboardAndMouse(kit, m, x - 0.2, h, 0.16, 0.05);
  monitorCables(kit, m, rand, x, 1);
  phone(kit, m, 0.68, h, 0.06, -0.5);
  // Things at the corridor end: the yellow cloth, the remote control of the TV and two pens.
  kit.round(m.matte, 0xd9a832, 0.2, 0.012, 0.15, 0.005, -0.58, h + 0.006, -0.2, 0, 0.25);
  kit.round(m.matte, 0xc7a22a, 0.17, 0.012, 0.1, 0.005, -0.59, h + 0.017, -0.21, 0, 0.05);
  kit.round(m.satin, 0x1a1b1e, 0.048, 0.018, 0.16, 0.006, -0.6, h + 0.01, 0.02, 0, 0.9);
  for (const [i, c] of [0xc0301f, 0x1d4e9e].entries()) kit.bar(m.satin, c, [-0.42 + i * 0.03, h + 0.006, -0.08], [-0.5 + i * 0.05, h + 0.006, 0], 0.0045, 6);
  officeChair(kit, m, 0.05, 0.72, 0.5);
  floorShadow(kit, m, 0, 0, w + 0.3, d + 0.3, 0.5);
  return [screen];
}

/** A PC hanging under the desk: the front looks to the seat, at the back are the ports with blue cables. */
function pcMesh(device: Device, desk: DeskPlacement, seat: SeatPlacement, body: MeshStandardMaterial, bag: Bag, anisotropy: number, kit: Kit, m: Materials): Mesh {
  const { w, h, d } = pcSize;
  const texture = bag.add(new CanvasTexture(pcCanvas(device.hostname)));
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  const face = bag.add(new MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0x000000, roughness: 0.5, metalness: 0.1 }));
  const geometry = splitFront(bag.add(new BoxGeometry(w, h, d)), true);
  // Left half of the picture = front (+z), right half = back (-z).
  const uv = geometry.attributes.uv;
  for (let i = 16; i < 24; i++) uv.setX(i, uv.getX(i) / 2 + (i < 20 ? 0 : 0.5));
  const mesh = new Mesh(geometry, [body, face]);
  const y = pcBottomY + h / 2;
  const z = seat.pcZ;
  mesh.position.set(seat.pcX, y, z);
  mesh.rotation.y = desk.facing === 1 ? 0 : Math.PI;
  const info: DeviceMeshInfo = {
    deviceID: device.id,
    hostname: device.hostname,
    model: `${device.vendor} ${device.model}`.trim(),
    location: `${desk.teacher ? "katedra" : `stůl ${desk.id}`}, ${desk.boxID}`,
    rackID: desk.boxID,
    u: 0,
    sizeU: 0,
    size: [w, h, d],
  };
  mesh.userData = info;
  // Holder under the desk top and the cables at the back.
  const back = z - desk.facing * (d / 2);
  const out = -desk.facing;
  kit.box(m.satin, 0xd9d9d5, w + 0.02, 0.02, 0.06, seat.pcX, y + h / 2 + 0.012, z);
  for (const s of [-1, 1]) kit.box(m.satin, 0xd9d9d5, 0.012, deskSize.h - 0.03 - (y + h / 2), 0.06, seat.pcX + s * (w / 2), (deskSize.h - 0.03 + y + h / 2) / 2, z);
  kit.at(seat.pcX, y, back, out === 1 ? 0 : Math.PI, () => { // seen from behind, +z is away from the PC
    const toPanel = (desk.x - seat.pcX) * out;
    const up = deskSize.h - 0.05 - y;
    // COM1 to COM3 with light blue DB9 plugs, then the network cords: all go up to the panel on the desk.
    for (const [i, [px, py]] of [[-0.035, 0.03], [-0.03, -0.045], [-0.033, -0.12]].entries()) {
      kit.round(m.satin, 0x7fc0e6, 0.036, 0.018, 0.035, 0.004, px, py, 0.018);
      kit.round(m.satin, 0x6db2dc, 0.022, 0.014, 0.02, 0.004, px, py, 0.042);
      cord(kit, m, 0x7fc0e6, [[px, py, 0.05], [px + 0.01, py - 0.02, 0.075], [px + 0.03, py + 0.06, 0.07 + i * 0.01], [toPanel * 0.2, up - 0.02, 0.04], [toPanel * 0.55, up, 0.02]], 0.0042);
    }
    for (const [i, c] of [0x1f6b4d, 0xdad7cf, 0x2c86b8, deskCableColors.black, deskCableColors.black].entries()) {
      const [px, py] = [0.045 - i * 0.012, 0.06 - i * 0.045];
      cord(kit, m, c, [[px, py, 0], [px, py - 0.005, 0.04], [px + 0.025, py - 0.05, 0.062], [px - 0.01, py + 0.07, 0.055], [toPanel * 0.15, up - 0.01 * i, 0.045], [toPanel * 0.5, up + 0.005, 0.02 + i * 0.004]], 0.0032);
    }
  });
  return mesh;
}

function pcCanvas(hostname: string): HTMLCanvasElement {
  return paint(512, 568, (ctx, W, h) => {
    const w = W / 2;
    ctx.fillStyle = "#1e1f22";
    ctx.fillRect(0, 0, W, h);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Front: honeycomb-like grille, ring with the power button, label.
    ctx.fillStyle = "#121315";
    for (let y = 0; y < 34; y++) for (let x = 0; x < 14; x++) ctx.fillRect(14 + x * 16.5 + (y % 2) * 8, 170 + y * 11, 9, 5);
    ctx.fillStyle = "#2c2e32";
    ctx.fillRect(16, 16, w - 32, 130);
    ctx.fillStyle = "#e8ebef";
    ctx.font = "700 44px sans-serif";
    ctx.fillText(hostname, w / 2, 62, w - 48);
    ctx.fillStyle = "#9aa0a8";
    ctx.font = "600 24px sans-serif";
    ctx.fillText("Hyper-V", w / 2, 108);
    ctx.fillStyle = "#7fb7d8";
    ctx.beginPath();
    ctx.arc(w / 2, 158, 5, 0, Math.PI * 2);
    ctx.fill();
    // Back: grey metal, the power supply, the connectors, the slots and the same label.
    ctx.fillStyle = "#8f9398";
    ctx.fillRect(w + 8, 8, w - 16, h - 16);
    ctx.fillStyle = "#26282c";
    ctx.fillRect(w + w * 0.62, 100, w * 0.3, 120);
    ctx.fillStyle = "#6d7176";
    for (let i = 0; i < 9; i++) for (let k = 0; k < 4; k++) ctx.fillRect(w + w * 0.65 + k * 16, 108 + i * 12, 9, 6);
    ctx.fillStyle = "#15161a";
    for (let i = 0; i < 4; i++) ctx.fillRect(w + w * 0.62, 240 + i * 26, 34, 18);
    ctx.fillStyle = "#2b5f86";
    for (let i = 0; i < 2; i++) ctx.fillRect(w + 40, 200 + i * 105, 56, 24);
    ctx.fillStyle = "#c3c6ca";
    for (let i = 0; i < 4; i++) ctx.fillRect(w + 24, 370 + i * 34, w - 110, 24);
    ctx.fillStyle = "#4c5055";
    for (let i = 0; i < 4; i++) ctx.fillRect(w + 34, 379 + i * 34, w - 150, 5);
    ctx.fillStyle = "#101113";
    ctx.fillRect(w + w - 74, 430, 46, 66);
    ctx.fillStyle = "#f2f2ef";
    ctx.fillRect(w + 24, 24, w - 48, 62);
    ctx.fillStyle = "#15171a";
    ctx.font = "700 40px sans-serif";
    ctx.fillText(hostname, w + w / 2, 57, w - 64);
  });
}

/** Frame of the door to 7.09 and its open white leaf (it stands in 7.09 beside the cabinets). */
export function doorToRackRoom(kit: Kit, m: Materials, leaf: { minX: number; maxX: number; minZ: number; maxZ: number }, midZ: number): void {
  const { centerX, width, height } = doorBetween;
  kit.plane(m.satin, 0xb9b6b0, width + 0.04, midZ * 2 - roomSize.width * 2, centerX, 0.001, midZ, -Math.PI / 2); // threshold
  doorFrame(kit, m.satin, 0xe6e5e0, centerX, midZ, width, height);
  kit.box(m.satin, 0xefeeea, leaf.maxX - leaf.minX, height - 0.03, leaf.maxZ - leaf.minZ, (leaf.minX + leaf.maxX) / 2, height / 2 - 0.005, (leaf.minZ + leaf.maxZ) / 2);
  for (const out of [-1, 1] as const) {
    kit.at(out === 1 ? leaf.maxX : leaf.minX, 0, leaf.minZ + 0.07, Math.PI / 2, () => lever(kit, m, 0, 0, -1, out));
  }
}
