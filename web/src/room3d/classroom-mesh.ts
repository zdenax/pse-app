// Meshes of the classroom 7.07 (shell, wall to the rack room with the open door) and its furniture:
// white desks with a monitor, the PC under each desk (a pickable device) and the floor boxes PK1...PK7.
// Everything is simple boxes with photo-like colours. `bag` owns the geometries, materials and textures.

import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  type Material,
  type Scene,
} from "three";
import type { Device } from "../core/model";
import type { LabRoom } from "../core/rack";
import type { Bag } from "./bag";
import {
  classroom,
  corridorDoor,
  deskPlacements,
  deskSize,
  doorBetween,
  floorBoxPosition,
  floorBoxSize,
  monitorSize,
  pcOffsetX,
  pcSize,
  roomSize,
  wallThickness,
  type DeskPlacement,
} from "./layout";
import { boxWidthPx, maxBoxOutlets, outletRect } from "./port-pick";
import type { DeviceMeshInfo, RackAssets } from "./rack-mesh";

export const classroomColors = { wall: 0xf4f3ef, floor: 0xd9d6cf, ceiling: 0x98978f, desk: 0xf7f7f5, legs: 0xe4e4e2, dark: 0x1b1c1f };

/** One floor tile with a darker joint (repeated by the texture). */
export function tileCanvas(fill: string, joint: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = joint;
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, 64, 64);
  return canvas;
}

/** Shell of 7.07 plus the wall between the rooms (both faces, with the opening and the open door). Returns the walls (occluders). */
export function buildClassroomShell(scene: Scene, bag: Bag, anisotropy: number): Mesh[] {
  const walls: Mesh[] = [];
  const { minX, maxX, minZ, maxZ, height: H } = classroom;
  const L = maxX - minX;
  const D = maxZ - minZ;
  const standard = (color: number, roughness = 0.9) => bag.add(new MeshStandardMaterial({ color, roughness }));
  const plane = (w: number, h: number, material: Material, x: number, y: number, z: number, rx = 0, ry = 0, wall = false) => {
    const mesh = new Mesh(bag.add(new PlaneGeometry(w, h)), material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, 0);
    scene.add(mesh);
    if (wall) walls.push(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, material: Material, x: number, y: number, z: number) => {
    const mesh = new Mesh(bag.add(new BoxGeometry(w, h, d)), material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };
  const wallMat = standard(classroomColors.wall);

  const floorTex = bag.add(new CanvasTexture(tileCanvas("#d9d6cf", "#b9b6af")));
  floorTex.colorSpace = SRGBColorSpace;
  floorTex.wrapS = floorTex.wrapT = RepeatWrapping;
  floorTex.repeat.set(L / 0.6, D / 0.6);
  floorTex.anisotropy = anisotropy;
  plane(L, D, bag.add(new MeshStandardMaterial({ map: floorTex, roughness: 0.6 })), (minX + maxX) / 2, 0, (minZ + maxZ) / 2, -Math.PI / 2);
  plane(L, D, bag.add(new MeshStandardMaterial({ color: classroomColors.ceiling, roughness: 0.9, emissive: 0x4f4e49 })), (minX + maxX) / 2, H, (minZ + maxZ) / 2, Math.PI / 2);
  plane(D, H, wallMat, minX, H / 2, (minZ + maxZ) / 2, 0, Math.PI / 2, true); // west, whiteboard
  plane(D, H, wallMat, maxX, H / 2, (minZ + maxZ) / 2, 0, -Math.PI / 2, true); // east, TV
  plane(L, H, wallMat, (minX + maxX) / 2, H / 2, maxZ, 0, Math.PI, true); // south, windows

  // The wall between the rooms: a face for each room with the same opening, plus the door frame.
  const doorMinX = doorBetween.centerX - doorBetween.width / 2;
  const doorMaxX = doorBetween.centerX + doorBetween.width / 2;
  const facing = (z: number, toX: number, ry: number) => {
    plane(doorMinX, H, wallMat, doorMinX / 2, H / 2, z, 0, ry, true);
    plane(toX - doorMaxX, H, wallMat, (doorMaxX + toX) / 2, H / 2, z, 0, ry, true);
    plane(doorBetween.width, H - doorBetween.height, wallMat, doorBetween.centerX, (doorBetween.height + H) / 2, z, 0, ry, true);
  };
  facing(roomSize.width, roomSize.length, Math.PI); // 7.09 side (faces -z)
  facing(minZ, maxX, 0); // 7.07 side (faces +z)
  const frame = standard(0xd4d4d1, 0.5);
  const midZ = (roomSize.width + minZ) / 2;
  box(0.05, doorBetween.height, wallThickness, frame, doorMinX - 0.025, doorBetween.height / 2, midZ);
  box(0.05, doorBetween.height, wallThickness, frame, doorMaxX + 0.025, doorBetween.height / 2, midZ);
  box(doorBetween.width + 0.1, 0.05, wallThickness, frame, doorBetween.centerX, doorBetween.height + 0.025, midZ);
  // The leaf stands open (swung 90 degrees into 7.09, against the east jamb, out of the way of 7.07).
  box(0.04, doorBetween.height - 0.02, doorBetween.width - 0.04, standard(0xe9e7e1, 0.6), doorMaxX + 0.02, doorBetween.height / 2, roomSize.width - (doorBetween.width - 0.04) / 2);

  // The door of 7.09 to the corridor (a prop): dark door and frame on the east wall.
  const ex = roomSize.length;
  box(0.06, corridorDoor.height + 0.05, corridorDoor.width + 0.1, frame, ex - 0.03, (corridorDoor.height + 0.05) / 2, corridorDoor.z);

  // Windows on the south wall.
  const sky = bag.add(new MeshBasicMaterial({ color: 0xcfe6f7 }));
  plane(5.9, 1.5, sky, (minX + maxX) / 2, 1.85, maxZ - 0.01, 0, Math.PI);
  const dark = standard(0x4b4f55, 0.6);
  for (const x of [0.55, 2.0, 3.5, 5.0, 6.45]) box(0.07, 1.6, 0.06, dark, x, 1.85, maxZ - 0.03);
  box(5.95, 0.06, 0.06, dark, (minX + maxX) / 2, 1.08, maxZ - 0.03);
  box(5.95, 0.06, 0.06, dark, (minX + maxX) / 2, 2.62, maxZ - 0.03);

  // Whiteboard (west wall) and the big TV (east wall).
  const zBoard = minZ + 4.4;
  box(0.03, 1.3, 2.5, standard(0x9a9da2, 0.5), minX + 0.015, 1.55, zBoard);
  plane(2.4, 1.2, bag.add(new MeshStandardMaterial({ color: 0xfbfbfa, roughness: 0.3 })), minX + 0.032, 1.55, zBoard, 0, Math.PI / 2);
  const zTv = minZ + 6.6;
  box(0.05, 1.0, 1.7, standard(0x2a2b2e, 0.4), maxX - 0.025, 1.5, zTv);
  plane(1.62, 0.92, bag.add(new MeshStandardMaterial({ color: 0x1d2a38, roughness: 0.2, emissive: 0x0b121a })), maxX - 0.052, 1.5, zTv, 0, -Math.PI / 2);

  // Ceiling light strips (long, along z) and lights.
  const lamp = bag.add(new MeshBasicMaterial({ color: 0xffffff }));
  for (const x of [1.2, 3.5, 5.8]) for (const z of [minZ + 2.2, minZ + 6.2]) plane(0.22, 2.6, lamp, x, H - 0.01, z, Math.PI / 2, 0);
  scene.add(new AmbientLight(0xffffff, 0.3));
  scene.add(new HemisphereLight(0xffffff, 0xb0aea8, 0.9));
  const sun = new DirectionalLight(0xffffff, 1.0);
  sun.position.set((minX + maxX) / 2, H, minZ + 5);
  scene.add(sun);
  return walls;
}

/** Everything standing in 7.07 (rebuilt with the room): desks with monitors, PCs and floor boxes. */
export interface Furniture {
  group: Group;
  /** PC meshes (pickable devices). */
  pcs: Mesh[];
  /** Big solid things a ray from the eye must not pass through to reach a PC. */
  occluders: Mesh[];
}

export function buildFurniture(
  room: LabRoom,
  devices: Map<string, Device>,
  assets: RackAssets,
  bag: Bag,
  anisotropy: number,
): Furniture {
  const group = new Group();
  const pcs: Mesh[] = [];
  const occluders: Mesh[] = [];
  const mat = (color: number, roughness = 0.6, metalness = 0) => bag.add(new MeshStandardMaterial({ color, roughness, metalness }));
  const deskMat = mat(classroomColors.desk, 0.45);
  const legMat = mat(classroomColors.legs, 0.5, 0.2);
  const monitorMat = mat(0x17181b, 0.5);
  const screenMat = bag.add(new MeshStandardMaterial({ color: 0x0d141c, roughness: 0.15, emissive: 0x070c12 }));
  const standMat = mat(0x2a2c30, 0.4, 0.4);
  const keyMat = mat(0x202226, 0.7);
  const place = (parent: Group, geometry: BoxGeometry, material: Material | Material[], x: number, y: number, z: number) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  room.floorBoxes.forEach((fb, i) => {
    const c = floorBoxPosition(i);
    const top = bag.add(new CanvasTexture(floorBoxCanvas(fb.id, fb.outlets)));
    top.colorSpace = SRGBColorSpace;
    top.anisotropy = anisotropy;
    top.minFilter = LinearMipmapLinearFilter;
    const side = mat(0x6d7075, 0.5, 0.3);
    place(group, assets.box(floorBoxSize.w, 0.02, floorBoxSize.d), [side, side, bag.add(new MeshStandardMaterial({ map: top, roughness: 0.5 })), side, side, side], c.x, 0.01, c.z).userData = { floorBoxID: fb.id };
  });

  for (const desk of deskPlacements(room)) {
    const g = new Group();
    g.position.set(desk.x, 0, desk.z);
    g.rotation.y = desk.facing === 1 ? 0 : Math.PI; // local +z = toward the student
    const { w, d, h } = deskSize;
    const topMesh = place(g, assets.box(w, 0.03, d), deskMat, 0, h - 0.015, 0);
    occluders.push(topMesh);
    for (const sx of [-1, 1]) place(g, assets.box(0.04, h - 0.03, d - 0.1), legMat, sx * (w / 2 - 0.08), (h - 0.03) / 2, 0);
    // Monitor on the far side of the desk (toward the floor box), screen toward the student.
    const mz = -0.2;
    place(g, assets.box(0.24, 0.015, 0.17), standMat, 0, h + 0.008, mz);
    place(g, assets.box(0.05, 0.18, 0.03), standMat, 0, h + 0.1, mz - 0.03);
    place(g, assets.box(monitorSize.w, monitorSize.h, monitorSize.d), monitorMat, 0, h + 0.1 + monitorSize.h / 2, mz);
    place(g, assets.box(monitorSize.w - 0.04, monitorSize.h - 0.04, 0.004), screenMat, 0, h + 0.1 + monitorSize.h / 2, mz + monitorSize.d / 2 + 0.001);
    place(g, assets.box(0.42, 0.015, 0.14), keyMat, -0.1, h + 0.008, 0.18);
    group.add(g);

    const device = desk.deviceID ? devices.get(desk.deviceID) : undefined;
    if (device) pcs.push(buildPcMesh(device, desk, bag, anisotropy, group));
  }
  return { group, pcs, occluders };
}

function buildPcMesh(device: Device, desk: DeskPlacement, bag: Bag, anisotropy: number, parent: Group): Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = Math.round((256 * pcSize.h) / pcSize.w);
  drawPcFace(canvas.getContext("2d")!, canvas.width, canvas.height, device.hostname);
  const texture = bag.add(new CanvasTexture(canvas));
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  const body = bag.add(new MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.6, metalness: 0.3 }));
  const face = bag.add(new MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0x000000, roughness: 0.55, metalness: 0.15 }));
  const mesh = new Mesh(bag.add(new BoxGeometry(pcSize.w, pcSize.h, pcSize.d)), [body, body, body, body, face, body]);
  mesh.position.set(desk.x + pcOffsetX * (desk.facing === 1 ? 1 : -1), pcSize.h / 2 + 0.03, desk.z);
  mesh.rotation.y = desk.facing === 1 ? 0 : Math.PI;
  const info: DeviceMeshInfo = {
    deviceID: device.id,
    hostname: device.hostname,
    model: `${device.vendor} ${device.model}`.trim(),
    location: `stůl ${desk.id}, ${desk.boxID}`,
    rackID: desk.boxID,
    u: 0,
    sizeU: 0,
    size: [pcSize.w, pcSize.h, pcSize.d],
  };
  mesh.userData = info;
  parent.add(mesh);
  return mesh;
}

function drawPcFace(ctx: CanvasRenderingContext2D, w: number, h: number, hostname: string): void {
  ctx.fillStyle = "#2b2d31";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.fillRect(0, 0, w, 3);
  ctx.fillStyle = "#9aa0a8";
  ctx.beginPath();
  ctx.arc(w / 2, h * 0.14, w * 0.07, 0, Math.PI * 2); // power button
  ctx.fill();
  ctx.fillStyle = "#0c0d0f";
  for (let i = 0; i < 2; i++) ctx.fillRect(w * 0.3 + i * w * 0.22, h * 0.26, w * 0.14, h * 0.025); // USB
  ctx.fillStyle = "#e8ebef";
  ctx.font = "700 42px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(hostname, w / 2, h * 0.55, w * 0.9);
  ctx.font = "600 24px sans-serif";
  ctx.fillStyle = "#9aa0a8";
  ctx.fillText("Hyper-V", w / 2, h * 0.7, w * 0.9);
}

/** Top of a floor box: label PK1, the outlet range and a grid of double sockets. Drawn upside down: the box top reads from the 7.09 side. */
function floorBoxCanvas(id: string, outlets: string[]): HTMLCanvasElement {
  const W = boxWidthPx;
  const H = Math.round((W * floorBoxSize.d) / floorBoxSize.w);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(W, H);
  ctx.rotate(Math.PI);
  ctx.fillStyle = "#c9ccd0";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#3a3d42";
  ctx.fillRect(14, 14, W - 28, H - 28);
  ctx.fillStyle = "#f2f2f0";
  ctx.font = "700 64px sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(id, 34, 62);
  ctx.font = "600 30px sans-serif";
  ctx.fillStyle = "#b5b9bf";
  ctx.textAlign = "right";
  if (outlets.length) ctx.fillText(`${outlets[0]}–${outlets[outlets.length - 1]}`, W - 34, 62);
  ctx.textAlign = "start";
  outlets.slice(0, maxBoxOutlets).forEach((_, i) => {
    const r = outletRect(i); // shared with the aiming (port-pick.ts)
    ctx.fillStyle = "#101214";
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = "#8a8f96";
    ctx.fillRect(r.x + 8, r.y + r.h * 0.6, r.w - 16, 4);
  });
  return canvas;
}
