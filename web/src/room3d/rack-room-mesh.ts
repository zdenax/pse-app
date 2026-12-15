// The rack room 7.09: the room itself, the continuous white cabinets along both walls, the rods with
// hanging patch cables and the things lying around. The racks and devices are in rack-mesh.ts.

import type { Mesh, Object3D } from "three";
import type { Bag } from "./bag";
import { Kit } from "./kit";
import { classroom, counter, doorBetween, electroDoor, rackFrame, rackRoomCorridorDoor, rackRoomWindow, rackX, rod, roomBounds, roomSize, shaft, switches, unitM } from "./layout";
import { random, type Materials } from "./materials";
import { cableBundle, cord } from "./props";
import { colors, doorFrame, floorAndCeiling, floorShadow, rosettes, wall, windowWall } from "./shell";
import { doorwayToRackRoom } from "./classroom-mesh";

const { length: L, width: W, height: H } = roomSize;
const rackTop = counter.height + 22 * unitM + 2 * rackFrame.border;

/** Shell and fixed things of 7.09. Returns the meshes that hide what is behind them. */
export function buildRackRoom(parent: Object3D, m: Materials, bag: Bag): Mesh[] {
  const kit = new Kit();
  const rand = random(4);
  floorAndCeiling(kit, m, roomBounds, m.floorViolet);
  windowWall(kit, m, 0, W, [rackRoomWindow]);
  wall(kit, m, "s", 0, 0, shaft.minX);
  const door = { from: doorBetween.centerX - doorBetween.width / 2, to: doorBetween.centerX + doorBetween.width / 2, bottom: 0, top: doorBetween.height };
  wall(kit, m, "n", W, 0, L, [door]);
  wall(kit, m, "w", L, shaft.maxZ, W);
  // White shaft in the corner with a revision door.
  wall(kit, m, "w", shaft.minX, 0, shaft.maxZ);
  wall(kit, m, "s", shaft.maxZ, shaft.minX, L);
  kit.box(m.satin, 0xe6e5e1, 0.012, 0.3, 0.26, shaft.minX - 0.005, 2.75, 0.3);

  doorwayToRackRoom(kit, m, (W + classroom.minZ) / 2);
  electroLabDoor(kit, m);
  corridorDoor(kit, m);

  counters(kit, m, "north", counter.northToX);
  counters(kit, m, "south", counter.southToX);
  radiator(kit, m);
  airConditioner(kit, m);

  // Two tube lamps on a thin conduit in the axis of the room, smoke detector, cable duct along the south wall.
  const cz = W / 2;
  kit.box(m.satin, 0x8d8a84, L - 0.2, 0.025, 0.03, L / 2, H - 0.013, cz + 0.12);
  for (const x of [2.1, 5.2]) {
    kit.bar(m.lamp, 0xffffff, [x - 0.6, H - 0.17, cz], [x + 0.6, H - 0.17, cz], 0.042, 16);
    kit.box(m.satin, 0xdeddda, 1.24, 0.03, 0.06, x, H - 0.115, cz);
    for (const s of [-1, 1]) {
      kit.bar(m.satin, 0xd2d1cd, [x + s * 0.6, H - 0.17, cz], [x + s * 0.64, H - 0.17, cz], 0.044, 16);
      kit.bar(m.metal, 0x888c90, [x + s * 0.45, H - 0.1, cz], [x + s * 0.45, H, cz], 0.004, 5);
    }
  }
  kit.bar(m.satin, 0xeeeeea, [3.7, H - 0.07, cz + 0.12], [3.7, H - 0.02, cz + 0.12], 0.055, 16);
  kit.box(m.satin, 0xf1f0ed, 4.3, 0.08, 0.06, 5.35, 2.82, W - 0.03);
  kit.round(m.satin, 0xe9e9e6, 0.07, 0.07, 0.07, 0.02, L - 0.06, 2.6, W - 0.1);
  kit.bar(m.matte, 0x15161a, [L - 0.1, 2.59, W - 0.12], [L - 0.14, 2.56, W - 0.15], 0.025, 12);

  for (const s of switches) kit.at(s.x, s.y, s.z, s.ry, () => kit.round(m.satin, 0x141416, s.w, s.h, 0.012, 0.004, 0, 0, 0.005)); // of both rooms
  rodsAndCables(kit, m, rand);
  looseThings(kit, m, rand);
  const solid = new Set<unknown>([m.wall, m.concrete, m.wood, m.satin]);
  return kit.build(parent, bag).filter((mesh) => solid.has(mesh.material));
}

/** Locked white door to the electro lab in the north wall; its lever is in fixtures-mesh.ts. */
function electroLabDoor(kit: Kit, m: Materials): void {
  const { centerX, width, height } = electroDoor;
  doorFrame(kit, m.satin, 0xe4e3de, centerX, 0, width, height, 0.05);
  kit.box(m.satin, 0xf0efeb, width - 0.03, height - 0.01, 0.03, centerX, height / 2, 0.006);
  kit.box(m.matte, 0x8b8a86, width - 0.03, 0.006, 0.004, centerX, 0.004, 0.023);
  rosettes(kit, m, centerX - width / 2 + 0.07, 0.022, 1);
  for (const y of [0.25, 1.05, 1.85]) kit.bar(m.metal, 0xb3b7bb, [centerX + width / 2 - 0.012, y, 0.026], [centerX + width / 2 - 0.012, y + 0.08, 0.026], 0.007, 8);
}

/** Locked dark door to the corridor in the east wall. */
function corridorDoor(kit: Kit, m: Materials): void {
  const { z, width, height } = rackRoomCorridorDoor;
  kit.at(L, 0, z, -Math.PI / 2, () => {
    for (const s of [-1, 1]) kit.box(m.satin, 0x141518, 0.035, height + 0.03, 0.04, s * (width / 2 + 0.0175), (height + 0.03) / 2, 0.01);
    kit.box(m.satin, 0x141518, width + 0.07, 0.035, 0.04, 0, height + 0.0175, 0.01);
    kit.box(m.wood, 0xb9aaa4, width, height, 0.02, 0, height / 2, 0.008);
    rosettes(kit, m, 0.37, 0.018, 1);
    for (const y of [0.25, 1.05, 1.85]) kit.bar(m.metal, 0xb3b7bb, [-width / 2 + 0.004, y, 0.026], [-width / 2 + 0.004, y + 0.08, 0.026], 0.007, 8);
    kit.round(m.satin, 0xd3d8d5, 0.26, 0.2, 0.03, 0.004, 0, 2.42, 0.012); // exit light
    kit.round(m.satin, 0xf4f3f0, 0.075, 0.075, 0.012, 0.004, 0.6, 1.45, 0.006);
  });
}

/** A run of white cabinets with doors and steel handles. */
function counters(kit: Kit, m: Materials, side: "north" | "south", toX: number): void {
  const { fromX, depth: d, height: h } = counter;
  const len = toX - fromX;
  const north = side === "north";
  kit.at(fromX + len / 2, 0, north ? d : W - d, north ? 0 : Math.PI, () => {
    const white = 0xf4f3f0;
    kit.box(m.satin, 0x6f6e6a, len - 0.02, h - 0.1, d - 0.04, 0, h / 2 + 0.02, -d / 2 - 0.02); // carcass, seen as dark gaps
    kit.box(m.satin, 0xd9d8d4, len - 0.02, 0.06, d - 0.09, 0, 0.03, -d / 2 - 0.045);
    kit.round(m.satin, white, len, 0.028, d, 0.004, 0, h - 0.014, -d / 2);
    for (const s of [-1, 1]) kit.box(m.satin, white, 0.018, h - 0.03, d - 0.02, s * (len / 2 - 0.009), (h - 0.03) / 2, -d / 2 - 0.01);
    const n = Math.round(len / 0.475);
    const step = (len - 0.02) / n;
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + 0.01 + step * (i + 0.5);
      kit.round(m.satin, white, step - 0.006, h - 0.105, 0.018, 0.003, x, h / 2 + 0.018, -0.011);
      // Handles of a pair of doors meet in the middle.
      const hx = x + (i % 2 === 0 ? 1 : -1) * (step / 2 - 0.05);
      const top = h - 0.12;
      for (const y of [top, top - 0.16]) kit.box(m.metal, 0xc9c9c8, 0.012, 0.01, 0.03, hx, y, 0.013);
      kit.box(m.metal, 0xc9c9c8, 0.012, 0.17, 0.008, hx, top - 0.08, 0.029);
    }
    floorShadow(kit, m, 0, 0.02, len + 0.3, 0.4, 0.3);
    kit.plane(m.shadow, 0x000000, len, 0.22, 0, h + 0.001, -d + 0.11, -Math.PI / 2, 0, [0.2, 0.49, 0.8, 0.01], 0.22); // corner with the wall
  });
}

function radiator(kit: Kit, m: Materials): void {
  const z0 = 1.35;
  const z1 = W - counter.depth - 0.03;
  const mid = (z0 + z1) / 2;
  const w = z1 - z0;
  kit.round(m.satin, 0xf3f2ee, 0.07, 0.6, w, 0.008, 0.09, 0.45, mid);
  for (let z = z0 + 0.03; z < z1 - 0.02; z += 0.034) kit.box(m.satin, 0xe2e1dc, 0.008, 0.54, 0.014, 0.127, 0.45, z);
  for (let z = z0 + 0.02; z < z1; z += 0.02) kit.box(m.matte, 0x8f8e89, 0.05, 0.003, 0.008, 0.09, 0.7505, z);
  for (const dz of [0.04, 0.09]) kit.bar(m.satin, 0xdddcd7, [0.09, 0, z0 + dz], [0.09, 0.16, z0 + dz], 0.009, 8);
  kit.bar(m.metal, 0xc9a94a, [0.09, 0.7, z0], [0.09, 0.7, z0 - 0.025], 0.012, 10);
  floorShadow(kit, m, 0.1, mid, 0.3, w + 0.2, 0.4);
}

function airConditioner(kit: Kit, m: Materials): void {
  const x = 2.5;
  const y = 2.68;
  kit.round(m.satin, 0xf6f6f3, 1.0, 0.3, 0.22, 0.045, x, y, W - 0.11);
  kit.box(m.matte, 0x3a3b3c, 0.86, 0.012, 0.09, x, y - 0.142, W - 0.15, 0.25);
  kit.box(m.satin, 0xe7e7e3, 0.9, 0.006, 0.1, x, y - 0.153, W - 0.13, 0.12);
  kit.box(m.matte, 0xb8b8b4, 0.94, 0.003, 0.002, x, y + 0.02, W - 0.221);
  kit.box(m.satin, 0xf1f0ed, 0.12, 0.34, 0.07, x + 0.56, y - 0.02, W - 0.035);
  kit.plane(m.shadow, 0x000000, 1.35, 0.6, x, y - 0.06, W - 0.004, 0, Math.PI, [0.01, 0.51, 0.99, 0.99], 0.16);
}

const mixed = [0xbcbbb4, 0xa5a49e, 0xbcbbb4, 0x93928d, 0xd9b70f, 0xd9b70f, 0x2d74b8, 0xb92520, 0xbcbbb4, 0xa5a49e];
const blue = [0x1b5c9c, 0x216aab, 0x164f8a];
const black = [0x131417, 0x1c1d21];

function rodsAndCables(kit: Kit, m: Materials, rand: () => number): void {
  const half = rackFrame.outerWidth / 2;
  const zN = rackFrame.depth - rod.behindFront;
  const zS = W - zN;
  for (const [side, z] of [["north", zN], ["south", zS]] as const) {
    for (const i of [0, 1]) kit.bar(m.metal, 0xb9bcbf, [rackX(side, i) + half - 0.06, rod.y, z], [rackX(side, i + 1) - half + 0.06, rod.y, z], rod.radius, 12);
  }
  const north = { y: rod.y, z: zN, out: 1 as const };
  const south = { y: rod.y, z: zS, out: -1 as const };
  // North wall, from the window: a big mixed bundle, blue and black ones around 70.3, yellow and grey at 70.5.
  cableBundle(kit, m, rand, { ...north, x: 1.5, count: 50, width: 0.32, drop: [0.4, 1.4], colors: [...mixed, 0xb92520, 0xb92520, 0xa5a49e] });
  cableBundle(kit, m, rand, { ...north, x: 2.5, count: 12, width: 0.14, drop: [1.35, 1.6], colors: blue, straight: true, radius: 0.0042, plug: 0x2b6cc4 });
  cableBundle(kit, m, rand, { ...north, x: 3.25, count: 8, width: 0.05, drop: [0.7, 1.2], colors: black, radius: 0.0045, plug: 0x131417 });
  cableBundle(kit, m, rand, { ...north, x: 3.42, count: 10, width: 0.11, drop: [1.35, 1.55], colors: blue, straight: true, radius: 0.0042, plug: 0x2b6cc4 });
  cableBundle(kit, m, rand, { ...north, x: 4.3, count: 54, width: 0.4, drop: [0.4, 1.25], colors: [0xd9b70f, 0xd9b70f, 0xd9b70f, 0xb0afa8, 0xb0afa8, 0x2d5fa8, 0x26282c, 0xb92520] });
  // South wall: grey and mixed at 70.2, black power supplies at 70.4, mixed and blue toward 70.6.
  cableBundle(kit, m, rand, { ...south, x: 2.25, count: 54, width: 0.34, drop: [0.45, 1.35], colors: [...mixed, 0xbcbbb4, 0xa5a49e, 0x4a94c8] });
  cableBundle(kit, m, rand, { ...south, x: 3.04, count: 8, width: 0.12, drop: [0.9, 1.5], colors: black, radius: 0.005, plug: 0x131417 });
  for (let i = 0; i < 6; i++) kit.round(m.satin, 0x17181b, 0.045, 0.11, 0.032, 0.006, 2.98 + (i % 3) * 0.055, 1.72 - Math.floor(i / 3) * 0.1 - rand() * 0.04, zS - 0.045, 0, rand() - 0.5, (rand() - 0.5) * 0.3);
  cableBundle(kit, m, rand, { ...south, x: 4.12, count: 40, width: 0.3, drop: [0.45, 1.25], colors: [...mixed, 0xa5a49e] });
  cableBundle(kit, m, rand, { ...south, x: 4.84, count: 14, width: 0.16, drop: [1.3, 1.55], colors: blue, straight: true, radius: 0.0042, plug: 0x2b6cc4 });
}

/** A loose 1U device lying on something; the front looks to +z of the current frame. */
function looseDevice(kit: Kit, m: Materials, x: number, y: number, z: number, color: number, ry = 0, w = 0.44, h = 0.043): void {
  kit.at(x, y, z, ry, () => {
    kit.box(m.satin, color, w, h, 0.28, 0, h / 2, 0);
    const n = 12;
    for (let i = 0; i < n; i++) kit.box(m.matte, 0x0d0e10, 0.012, 0.011, 0.002, w * 0.02 + i * 0.0155, h * 0.64, 0.14);
    for (let i = 0; i < n; i++) kit.box(m.matte, 0x0d0e10, 0.012, 0.011, 0.002, w * 0.02 + i * 0.0155, h * 0.3, 0.14);
    kit.box(m.matte, 0xe8e8e4, 0.06, 0.014, 0.001, -w * 0.38, h * 0.6, 0.1405);
  });
}

function carton(kit: Kit, m: Materials, x: number, y: number, z: number, w: number, h: number, d: number, ry = 0, color = 0xb08a58): void {
  kit.at(x, y, z, ry, () => {
    kit.box(m.matte, color, w, h, d, 0, h / 2, 0);
    kit.box(m.matte, 0xc7a878, w + 0.002, 0.004, 0.05, 0, h + 0.001, 0); // tape
    kit.box(m.matte, 0xeeeeea, 0.09, 0.05, 0.002, w * 0.2, h * 0.55, d / 2);
    kit.box(m.matte, 0x4b3a24, w * 0.35, 0.02, 0.002, -w * 0.18, h * 0.62, d / 2);
  });
}

/** Decoration on top of one rack. The scene leaves it out once the player lays a real device there. */
export function rackTopThings(kit: Kit, m: Materials, wall: "north" | "south", order: number): void {
  const y = rackTop;
  const zn = 0.3;
  const zs = W - 0.3;
  const x = rackX(wall, order);
  const back = Math.PI; // south wall things look north
  switch (`${wall}${order}`) {
    case "north0": // 70.1: flat cartons
      carton(kit, m, x + 0.02, y, zn + 0.02, 0.5, 0.06, 0.44, 0.08, 0xa98457);
      carton(kit, m, x + 0.14, y + 0.06, zn - 0.08, 0.28, 0.05, 0.22, -0.2, 0xc9b48c);
      break;
    case "north1": // 70.3: two old switches
      looseDevice(kit, m, x + 0.02, y, zn + 0.08, 0x6d7176, 0.05);
      looseDevice(kit, m, x - 0.01, y + 0.046, zn + 0.07, 0xd8d8d2, -0.04, 0.44, 0.06);
      break;
    case "north2": // 70.5: a stack of dark routers
      for (let i = 0; i < 3; i++) looseDevice(kit, m, x + 0.02 * i, y + i * 0.05, zn + 0.06, [0x2b3845, 0x33414f, 0x26323d][i], (i - 1) * 0.06, 0.44, 0.047);
      break;
    case "south0": // 70.2: a blue appliance and two switches
      looseDevice(kit, m, x, y, zs - 0.07, 0x1f86bd, back + 0.03, 0.46, 0.045);
      looseDevice(kit, m, x + 0.02, y + 0.048, zs - 0.06, 0xbfc0bc, back - 0.03);
      looseDevice(kit, m, x - 0.01, y + 0.094, zs - 0.07, 0xc9c9c4, back + 0.05);
      break;
    case "south1": // 70.4: cartons
      carton(kit, m, x - 0.1, y, zs + 0.02, 0.36, 0.12, 0.36, back + 0.05);
      carton(kit, m, x - 0.08, y + 0.12, zs + 0.03, 0.34, 0.14, 0.32, back - 0.04, 0xb9935c);
      carton(kit, m, x + 0.19, y, zs + 0.06, 0.16, 0.24, 0.26, back, 0xdfe0de);
      break;
    case "south2": // 70.6: routers and a small carton
      looseDevice(kit, m, x - 0.02, y, zs - 0.04, 0xa9adb1, back, 0.44, 0.088);
      looseDevice(kit, m, x + 0.02, y + 0.09, zs - 0.02, 0x3a4048, back + 0.1);
      carton(kit, m, x + 0.04, y + 0.135, zs + 0.02, 0.26, 0.07, 0.2, back - 0.2);
      break;
  }
}

function looseThings(kit: Kit, m: Materials, rand: () => number): void {
  // Four small boxes on the north cabinet between 70.1 and 70.3 (one blue, three black).
  const t = counter.height;
  [1.62, 1.88, 2.1, 2.3].forEach((x, i) => {
    const w = i === 0 ? 0.26 : 0.17;
    kit.at(x, t, 0.2 + i * 0.012, (rand() - 0.5) * 0.12, () => {
      kit.round(m.satin, i === 0 ? 0x1d4f9a : 0xa7aaad, w, 0.04, 0.13, 0.006, 0, 0.02, 0, 0.12);
      kit.box(m.matte, i === 0 ? 0x163f80 : 0x101113, w - 0.02, 0.006, 0.11, 0, 0.041, 0, 0.12);
      for (let k = 0; k < 6; k++) kit.box(m.matte, 0x050607, 0.012, 0.003, 0.02, -w / 2 + 0.03 + (k * (w - 0.06)) / 5, 0.046, 0.02, 0.12);
    });
  });
  // Power strips with adapters behind the racks' sides.
  for (const [x, z, flip] of [[3.6, 0.14, 1], [1.28, 0.14, 1], [5.35, 0.16, 1], [2.62, W - 0.14, -1], [4.5, W - 0.14, -1], [1.02, W - 0.2, -1]] as const) {
    kit.box(m.satin, 0xe9e8e4, 0.5, 0.035, 0.06, x, t + 0.018, z);
    for (let i = 0; i < 6; i++) {
      const px = x - 0.19 + i * 0.075;
      kit.round(m.satin, 0x131417, 0.045, 0.05, 0.05, 0.008, px, t + 0.06, z, 0, 0, (rand() - 0.5) * 0.3);
      cord(kit, m, 0x131417, [[px, t + 0.075, z], [px + 0.02, t + 0.1, z + flip * 0.06], [px - 0.03 + rand() * 0.05, t + 0.006, z + flip * (0.1 + rand() * 0.05)], [px - 0.12, t + 0.006, z + flip * (0.14 + rand() * 0.08)]], 0.0038);
    }
  }
  kit.round(m.satin, 0xf4f3f0, 0.16, 0.02, 0.045, 0.006, 2.95, t + 0.01, W - 0.42, 0, 0.3); // remote of the air conditioner
}
