// Meshes of one wall rack (frame, label) and of one device in it (a box with the face texture).

import {
  BoxGeometry,
  CanvasTexture,
  Group,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Material,
} from "three";
import type { Device } from "../core/model";
import { unitHeight } from "../core/rack";
import type { Bag } from "./bag";
import { drawFace, layoutFace } from "./device-face";
import { deviceDepth, rackFrame, slotExtent, unitM, type RackPlacement } from "./layout";

/** Geometries and materials shared by every rack and device (created once per scene). */
export interface RackAssets {
  frameMaterial: MeshStandardMaterial;
  bodyMaterial: MeshStandardMaterial;
  labelGeometry: PlaneGeometry;
  /** Device boxes by height in U. */
  deviceGeometry(sizeU: number): BoxGeometry;
  box(w: number, h: number, d: number): BoxGeometry;
}

export function createRackAssets(bag: Bag): RackAssets {
  const boxes = new Map<string, BoxGeometry>();
  const box = (w: number, h: number, d: number) => {
    const key = `${w}|${h}|${d}`;
    let geometry = boxes.get(key);
    if (!geometry) {
      geometry = bag.add(new BoxGeometry(w, h, d));
      boxes.set(key, geometry);
    }
    return geometry;
  };
  return {
    frameMaterial: bag.add(new MeshStandardMaterial({ color: 0xdadde0, roughness: 0.6, metalness: 0.2 })),
    bodyMaterial: bag.add(new MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.7, metalness: 0.3 })),
    labelGeometry: bag.add(new PlaneGeometry(0.32, 0.08)),
    deviceGeometry: (sizeU) => box(rackFrame.mountWidth, sizeU * unitM - 0.002, deviceDepth),
    box,
  };
}

/** Frame of a rack: back, sides, top, bottom and the two front rails; the front stays open. */
export function buildRackFrame(p: RackPlacement, assets: RackAssets): Group {
  const group = new Group();
  const { outerWidth, depth, border } = rackFrame;
  const h = p.outerHeight;
  const midY = p.bottomY + h / 2;
  const part = (w: number, ph: number, d: number, x: number, y: number, z: number) => {
    const mesh = new Mesh(assets.box(w, ph, d), assets.frameMaterial);
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  part(outerWidth, h, 0.02, 0, midY, -depth + 0.01); // back
  for (const side of [-1, 1]) part(0.02, h, depth, side * (outerWidth / 2 - 0.01), midY, -depth / 2);
  part(outerWidth, border / 2, depth, 0, p.bottomY + h - border / 4, -depth / 2); // top
  part(outerWidth, border / 2, depth, 0, p.bottomY + border / 4, -depth / 2); // bottom
  for (const side of [-1, 1]) part(0.025, h - border, 0.02, side * (rackFrame.mountWidth / 2 + 0.0125), midY, -0.01);
  group.position.set(p.centerX, 0, p.frontZ);
  group.rotation.y = p.facing === 1 ? 0 : Math.PI;
  return group;
}

/** A small plate with the rack name standing on top of the cabinet. */
export function buildRackLabel(p: RackPlacement, assets: RackAssets, bag: Bag): Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4f4f2";
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = "#555";
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, 252, 60);
  ctx.fillStyle = "#111";
  ctx.font = "700 38px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(p.id, 128, 34);
  const texture = bag.add(new CanvasTexture(canvas));
  texture.colorSpace = SRGBColorSpace;
  const mesh = new Mesh(assets.labelGeometry, bag.add(new MeshStandardMaterial({ map: texture, roughness: 0.8 })));
  mesh.position.set(p.centerX, p.bottomY + p.outerHeight + 0.06, p.frontZ - p.facing * 0.03);
  mesh.rotation.y = p.facing === 1 ? 0 : Math.PI;
  mesh.userData.rackLabel = p.id;
  return mesh;
}

export interface DeviceMeshInfo {
  deviceID: string;
  hostname: string;
  model: string;
  /** Where it stands, for the tooltip ("IDF70.1, pozice U3", "stůl S3, PK2"). */
  location: string;
  rackID: string;
  u: number;
  sizeU: number;
  /** Size of the box (w, h, d); the front is the +z side, the hover frame lies in it. */
  size: [number, number, number];
}

/** The face material of a device mesh (index 4 = the +z side of the box). */
export function faceMaterial(mesh: Mesh): MeshStandardMaterial {
  return (mesh.material as Material[])[4] as MeshStandardMaterial;
}

/** A device in its slot, with the face painted from the panel grid. `bag` owns the texture and materials. */
export function buildDeviceMesh(
  device: Device,
  p: RackPlacement,
  u: number,
  assets: RackAssets,
  bag: Bag,
  anisotropy: number,
): Mesh {
  const sizeU = unitHeight(device);
  const layout = layoutFace(device);
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  drawFace(canvas.getContext("2d")!, layout);
  const texture = bag.add(new CanvasTexture(canvas));
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.minFilter = LinearMipmapLinearFilter;
  const face = bag.add(new MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0x000000, roughness: 0.55, metalness: 0.15 }));
  const mesh = new Mesh(assets.deviceGeometry(sizeU), [
    assets.bodyMaterial, assets.bodyMaterial, assets.bodyMaterial, assets.bodyMaterial, face, assets.bodyMaterial,
  ]);
  const extent = slotExtent(p, { u }, sizeU);
  mesh.position.set(p.centerX, extent.centerY, p.frontZ - (p.facing * deviceDepth) / 2);
  mesh.rotation.y = p.facing === 1 ? 0 : Math.PI;
  const info: DeviceMeshInfo = {
    deviceID: device.id,
    hostname: device.hostname,
    model: `${device.vendor} ${device.model}`.trim(),
    location: `${p.id}, pozice U${u}${sizeU > 1 ? `–U${u + sizeU - 1}` : ""}`,
    rackID: p.id,
    u,
    sizeU,
    size: [rackFrame.mountWidth, sizeU * unitM - 0.002, deviceDepth],
  };
  mesh.userData = info;
  return mesh;
}
