// The classroom 7.07: the room itself (`buildClassroom`) and its furniture (`buildFurniture`, rebuilt
// with the project): double desks with monitors, cable trays, PCs (pickable devices) and floor boxes.
// Positions come from layout.ts and the preset; everything small is merged by Kit.

import { BoxGeometry, CanvasTexture, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, SRGBColorSpace, type Object3D } from "three";
import type { Device } from "../core/model";
import type { LabRoom } from "../core/rack";
import type { Bag } from "./bag";
import { Kit } from "./kit";
import {
  classroom,
  classroomCorridorDoor,
  classroomWindows,
  deskPlacements,
  deskSize,
  doorBetween,
  floorBoxPosition,
  floorBoxSize,
  monitorSize,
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
import { chair, coolingPanel, cord, deskCableColors, duct, flange, keyboardAndMouse, monitor, officeChair, panelLamp } from "./props";
import { boxPixels, maxBoxOutlets, outletRect } from "./port-pick";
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
  /** Solid things a ray from the eye must not pass through to reach a PC. */
  occluders: Mesh[];
}

export function buildFurniture(room: LabRoom, devices: Map<string, Device>, parent: Object3D, m: Materials, bag: Bag, anisotropy: number): Furniture {
  const kit = new Kit();
  const rand = random(99);
  const pcs: Mesh[] = [];
  const screens: Mesh[] = [];
  const screen = bag.add(new BoxGeometry(monitorSize.w + 0.01, monitorSize.h + 0.01, 0.12));
  const body = bag.add(new MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.55, metalness: 0.2 }));
  for (const desk of deskPlacements(room)) {
    kit.at(desk.x, 0, desk.z, desk.facing === 1 ? 0 : Math.PI, () => {
      if (desk.teacher) teacherDesk(kit, m);
      else studentDesk(kit, m, rand);
    });
    for (const seat of desk.seats) {
      const device = seat.deviceID ? devices.get(seat.deviceID) : undefined;
      if (!device) continue;
      pcs.push(pcMesh(device, desk, seat, body, bag, anisotropy, kit, m));
      // The PC hangs under the desk top, out of sight from the chair: aiming at its monitor means the PC.
      const target = new Mesh(screen);
      target.position.set(desk.teacher ? desk.x + desk.facing * 0.12 : seat.x, deskSize.h + 0.15 + monitorSize.h / 2, desk.z - desk.facing * (desk.teacher ? 0.14 : 0.2));
      target.visible = false;
      target.userData = { deviceID: device.id };
      screens.push(target);
    }
  }
  room.floorBoxes.forEach((box, i) => {
    if (i < room.desks.length) floorBox(parent, kit, m, bag, anisotropy, box.id, box.outlets, floorBoxPosition(i), i === 0);
  });
  // The occluders include the desk tops; cables and floor box pictures never block the pointer.
  const meshes = kit.build(parent, bag);
  return { pcs, screens, occluders: meshes.filter((mesh) => mesh.material === m.satin || mesh.material === m.matte || mesh.material === m.desktop) };
}

/** White top on a thin steel frame. Local frame: the people sit at +z. */
function deskTop(kit: Kit, m: Materials): void {
  const { w, d, h } = deskSize;
  kit.round(m.satin, 0xf6f5f2, w, 0.025, d, 0.004, 0, h - 0.0125, 0);
  const steel = 0xeeeeeb;
  for (const s of [-1, 1]) {
    kit.box(m.satin, steel, w - 0.08, 0.035, 0.03, 0, h - 0.043, s * (d / 2 - 0.05));
    kit.box(m.satin, steel, 0.03, 0.035, d - 0.1, s * (w / 2 - 0.035), h - 0.043, 0);
    for (const t of [-1, 1]) kit.box(m.satin, steel, 0.03, h - 0.03, 0.03, s * (w / 2 - 0.03), (h - 0.03) / 2, t * (d / 2 - 0.045));
  }
  floorShadow(kit, m, 0, 0, w + 0.35, d + 0.35, 0.42);
}

/** Black power strip with round sockets along x. */
function powerStrip(kit: Kit, m: Materials, x: number, y: number, z: number, len: number): void {
  kit.round(m.satin, 0x17181b, len, 0.045, 0.06, 0.006, x, y, z);
  const n = Math.floor(len / 0.062);
  for (let i = 0; i < n; i++) kit.bar(m.matte, 0x050506, [x - len / 2 + 0.05 + i * 0.06, y + 0.0215, z], [x - len / 2 + 0.05 + i * 0.06, y + 0.024, z], 0.021, 10);
  kit.box(m.satin, 0xc23a22, 0.022, 0.012, 0.03, x - len / 2 + 0.02, y + 0.022, z);
}

function studentDesk(kit: Kit, m: Materials, rand: () => number): void {
  const { d, h } = deskSize;
  deskTop(kit, m);
  const back = -d / 2;
  // Cable tray: a black box over the middle of the north edge, sockets on both sides of it.
  kit.round(m.satin, 0x222429, 0.46, 0.15, 0.17, 0.004, 0, h - 0.03, back - 0.035);
  kit.box(m.satin, 0x2b2d33, 0.47, 0.006, 0.18, 0, h + 0.047, back - 0.03);
  for (const s of [-1, 1]) powerStrip(kit, m, s * 0.49, h + 0.023, back + 0.035, 0.5);
  // White cable spine from the tray down to the floor box, yellow cables inside it and fanned out at the bottom.
  const spine: [number, number, number][] = [[-0.02, h - 0.1, back - 0.05], [-0.03, 0.48, back - 0.07], [0.02, 0.28, back - 0.12], [0.0, 0.12, back - 0.1], [-0.06, 0.01, back - 0.03]];
  kit.tube(m.cable, deskCableColors.yellow, spine, 0.019, 16, 6);
  for (let i = 0; i < 17; i++) {
    const t = (i / 17) * 4;
    const k = Math.min(3, Math.floor(t));
    const f = t - k;
    const p = (j: number) => spine[k][j] + (spine[k + 1][j] - spine[k][j]) * f;
    kit.bar(m.satin, 0xedece8, [p(0), p(1), p(2)], [p(0) + (spine[k + 1][0] - spine[k][0]) * 0.17, p(1) + (spine[k + 1][1] - spine[k][1]) * 0.17, p(2) + (spine[k + 1][2] - spine[k][2]) * 0.17], 0.03, 10);
  }
  for (let i = 0; i < 5; i++) cord(kit, m, deskCableColors.yellow, [[-0.05, 0.05, back - 0.04], [-0.1 - rand() * 0.06, 0.012, back + rand() * 0.04], [-0.2 + (rand() - 0.5) * 0.12, 0.01, back + 0.05 + (rand() - 0.5) * 0.08]], 0.005);

  for (const s of [-1, 1]) {
    const x = s * 0.4;
    const yaw = -s * 0.06 + (rand() - 0.5) * 0.14;
    monitor(kit, m, x, h, -0.2, yaw);
    floorShadow(kit, m, x, -0.16, 0.6, 0.42, 0.3, h + 0.001);
    keyboardAndMouse(kit, m, x - 0.03, h, 0.12 + rand() * 0.03, (rand() - 0.5) * 0.12);
    // Cables behind the monitor into the sockets.
    for (let i = 0; i < 3; i++) {
      const dx = (rand() - 0.5) * 0.16;
      cord(kit, m, deskCableColors.black, [[x + dx * 0.5, h + 0.19, -0.23], [x + dx, h + 0.05, -0.28], [x + dx * 1.8, h + 0.012, -0.3], [x + dx + s * 0.12, h + 0.05, back + 0.045]], 0.0036);
    }
    chair(kit, m, x + (rand() - 0.5) * 0.12, 0.56 + rand() * 0.08, (rand() - 0.5) * 0.35);
  }
  // Loose patch cables on the top between the monitors, as left after a lesson.
  for (let i = 0; i < 4; i++) {
    const c = [deskCableColors.yellow, deskCableColors.grey, deskCableColors.blue, deskCableColors.grey][i];
    const y = h + 0.006;
    cord(kit, m, c, [[-0.12 + i * 0.05, h + 0.05, back + 0.06], [-0.14 + rand() * 0.2, y, back + 0.16], [0.1 - rand() * 0.18, y, back + 0.26 + rand() * 0.08], [0.16 * (rand() - 0.2), y, back + 0.18], [-0.1 + rand() * 0.2, y + 0.004, back + 0.24]], 0.0032);
  }
}

/** Teacher's desk: closed panels toward the students and on the sides, one monitor, the blue chair. */
function teacherDesk(kit: Kit, m: Materials): void {
  const { w, d, h } = deskSize;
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
  monitor(kit, m, 0.12, h, -0.14, -0.1);
  floorShadow(kit, m, 0.12, -0.1, 0.6, 0.42, 0.3, h + 0.001);
  keyboardAndMouse(kit, m, 0.1, h, 0.16, 0.05);
  kit.round(m.satin, 0x1f6f94, 0.3, 0.03, 0.22, 0.006, -0.32, h + 0.015, -0.12, 0, 0.2); // case with tools
  kit.box(m.matte, 0xe0bd1c, 0.17, 0.02, 0.07, -0.45, h + 0.01, -0.26, 0, -0.3);
  for (const [x1, c] of [[0.3, deskCableColors.black], [-0.05, deskCableColors.black], [-0.2, deskCableColors.grey]] as const) {
    cord(kit, m, c, [[0.12, h + 0.15, -0.18], [x1, h + 0.006, -0.28], [x1 + 0.2, h + 0.006, -0.22], [x1 + 0.25, h + 0.006, -0.33]], 0.0036);
  }
  officeChair(kit, m, -0.22, 0.72, 0.5);
  floorShadow(kit, m, 0, 0, w + 0.3, d + 0.3, 0.5);
}

/** Hatch in the floor with sockets, its lid leaning open at the south edge with the name of the box. */
function floorBox(parent: Object3D, kit: Kit, m: Materials, bag: Bag, anisotropy: number, id: string, outlets: string[], at: { x: number; z: number }, plain: boolean): void {
  const { w, d } = floorBoxSize;
  const material = pictureMaterial(bag, floorBoxCanvas(id, outlets), anisotropy, { roughness: 0.6 });
  kit.box(m.satin, 0x3b3e43, w + 0.03, 0.006, d + 0.03, at.x, 0.004, at.z);
  // The picture: the lower half are the sockets, the upper half the lid. It reads from the north.
  kit.plane(material, colors.white, w, d, at.x, 0.0078, at.z, -Math.PI / 2, 0, [1, 0.5, 0, 0]);
  const tilt = 0.8;
  const lidZ = at.z + d / 2 + 0.02;
  kit.at(at.x, 0.01, lidZ, Math.PI, () => {
    kit.box(m.satin, 0x55595f, w, d, 0.008, 0, (d / 2) * Math.cos(tilt), -(d / 2) * Math.sin(tilt), -tilt);
    kit.plane(material, colors.white, w - 0.01, d - 0.01, 0, (d / 2) * Math.cos(tilt) + 0.0048 * Math.sin(tilt), -(d / 2) * Math.sin(tilt) + 0.0048 * Math.cos(tilt), -tilt, 0, [0, 0.5, 1, 1]);
  });
  // What the pointer hits: the hatch (first, its top carries the outlets) and the lid. Never drawn.
  const target = (h: number, depth: number, y: number, z: number, rx: number) => {
    const mesh = new Mesh(bag.add(new BoxGeometry(w, h, depth)));
    mesh.position.set(at.x, y, z);
    mesh.rotation.x = rx;
    mesh.visible = false;
    mesh.userData.floorBoxID = id;
    parent.add(mesh);
  };
  target(0.016, d, 0.0005, at.z, 0);
  target(d, 0.02, 0.01 + (d / 2) * Math.cos(tilt), lidZ + (d / 2) * Math.sin(tilt), tilt);
  if (plain) for (let i = 0; i < 3; i++) cord(kit, m, deskCableColors.yellow, [[at.x - 0.08 + i * 0.07, 0.02, at.z], [at.x + i * 0.05, 0.12, at.z + 0.06], [at.x + 0.25, 0.04, at.z + 0.12 + i * 0.02], [at.x + 0.45, 0.25, at.z + 0.1]], 0.005);
}

/** Lower half: two rows of double sockets with outlet numbers; upper half: the lid with "PK1" and the range. */
function floorBoxCanvas(id: string, outlets: string[]): HTMLCanvasElement {
  const H2 = boxPixels.h;
  return paint(boxPixels.w, H2 * 2, (ctx, W) => {
    ctx.fillStyle = "#5d6167";
    ctx.fillRect(0, 0, W, H2);
    ctx.fillStyle = "#e9eaeb";
    ctx.fillRect(26, 40, W - 52, H2 - 80);
    ctx.fillStyle = "#15171a";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "800 150px sans-serif";
    ctx.fillText(id, W / 2, H2 * 0.43, W - 80);
    ctx.font = "700 52px sans-serif";
    if (outlets.length) ctx.fillText(`${outlets[0]} – ${outlets[outlets.length - 1]}`, W / 2, H2 * 0.75, W - 80);
    ctx.fillStyle = "#26282c";
    ctx.fillRect(0, H2, W, H2);
    outlets.slice(0, maxBoxOutlets).forEach((name, i) => {
      const r = outletRect(i); // shared with the aiming (port-pick.ts)
      const y = H2 + r.y;
      ctx.fillStyle = "#f1f1ee";
      ctx.fillRect(r.x, y, r.w, r.h);
      ctx.fillStyle = "#101214";
      ctx.fillRect(r.x + 9, y + 14, r.w - 18, 44);
      ctx.fillStyle = "#b89a3e";
      ctx.fillRect(r.x + 14, y + 18, r.w - 28, 8);
      ctx.fillStyle = "#15171a";
      ctx.font = "700 25px sans-serif";
      ctx.fillText(name.replace(/^70\./, ""), r.x + r.w / 2, y + 92, r.w - 4);
    });
  });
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
  const outlet = seat.outlet ? `, zásuvka ${seat.outlet}` : "";
  const info: DeviceMeshInfo = {
    deviceID: device.id,
    hostname: device.hostname,
    model: `${device.vendor} ${device.model}`.trim(),
    location: `${desk.teacher ? "katedra" : `stůl ${desk.id}`}, ${desk.boxID}${outlet}`,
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
  for (let i = 0; i < 5; i++) {
    const cx = seat.pcX - w * 0.3 + i * w * 0.14;
    const cy = y - h * 0.1 + (i % 3) * 0.06;
    cord(kit, m, i < 3 ? deskCableColors.blue : deskCableColors.black, [[cx, cy, back], [cx, cy - 0.01, back + out * 0.05], [cx + 0.02, cy - 0.14, back + out * 0.055], [cx + (desk.x - seat.pcX) * 0.12, cy + 0.02, back + out * 0.04], [cx + (desk.x - seat.pcX) * 0.3, 0.63, back + out * 0.06]], 0.0038);
  }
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
    // Back: metal plate with slots, ports, fan and the same label.
    ctx.fillStyle = "#45494e";
    ctx.fillRect(w + 10, 10, w - 20, h - 20);
    ctx.fillStyle = "#1a1b1e";
    ctx.beginPath();
    ctx.arc(w + w * 0.62, 190, 66, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#5d6267";
    ctx.lineWidth = 4;
    for (let r = 14; r < 66; r += 13) {
      ctx.beginPath();
      ctx.arc(w + w * 0.62, 190, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = "#2b5f86";
    for (let i = 0; i < 3; i++) ctx.fillRect(w + 24, 130 + i * 34, 34, 22);
    ctx.fillStyle = "#111214";
    for (let i = 0; i < 3; i++) ctx.fillRect(w + 24, 232 + i * 30, 34, 20);
    ctx.fillStyle = "#2a2d30";
    for (let i = 0; i < 4; i++) ctx.fillRect(w + 24, 340 + i * 30, w - 90, 18);
    ctx.fillStyle = "#101113";
    ctx.fillRect(w + 24, 480, 90, 60);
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
