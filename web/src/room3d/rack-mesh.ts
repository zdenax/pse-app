// One wall rack (frame, name plate, port list on its side) and the devices in it: a box with the face texture.

import {
  BoxGeometry,
  CanvasTexture,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type BufferGeometry,
  type Material,
} from "three";
import type { Device } from "../core/model";
import { unitHeight, type OutletMapping } from "../core/rack";
import type { Bag } from "./bag";
import { drawFace, layoutFace } from "./device-face";
import type { Kit } from "./kit";
import { deviceDepth, rackFrame, slotExtent, unitM, type RackPlacement } from "./layout";
import { paint, type Materials } from "./materials";
import { selfLit } from "./room-light";

/** Geometries and materials shared by every device (created once per scene). */
export interface RackAssets {
  bodyMaterial: MeshStandardMaterial;
  /** Device boxes by height in U. */
  deviceGeometry(sizeU: number): BufferGeometry;
}

/**
 * Two draw groups instead of the six of a BoxGeometry: 0 = the body, 1 = the front (+z; with
 * `withBack` also the back, which then shares the picture).
 */
export function splitFront<T extends BufferGeometry>(geometry: T, withBack = false): T {
  const index = geometry.index!;
  geometry.clearGroups();
  if (!withBack) {
    // Swap the front (24-29) and the back (30-35) so the body is one run.
    for (let i = 24; i < 30; i++) {
      const front = index.getX(i);
      index.setX(i, index.getX(i + 6));
      index.setX(i + 6, front);
    }
  }
  const body = withBack ? 24 : 30;
  geometry.addGroup(0, body, 0);
  geometry.addGroup(body, 36 - body, 1);
  return geometry;
}

export function createRackAssets(bag: Bag): RackAssets {
  const boxes = new Map<number, BufferGeometry>();
  return {
    bodyMaterial: bag.add(new MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.6, metalness: 0.35 })),
    deviceGeometry: (sizeU) => {
      let geometry = boxes.get(sizeU);
      if (!geometry) {
        geometry = splitFront(bag.add(new BoxGeometry(rackFrame.mountWidth, sizeU * unitM - 0.002, deviceDepth)));
        boxes.set(sizeU, geometry);
      }
      return geometry;
    },
  };
}

/** Frames of all racks: light grey cabinets with the door taken off, dark inside, perforated rails. */
export function buildRackFrames(kit: Kit, m: Materials, placements: RackPlacement[]): void {
  const { outerWidth: w, depth: d, border, mountWidth } = rackFrame;
  const shell = 0xe6e6e3;
  for (const p of placements) {
    const h = p.outerHeight;
    kit.at(p.centerX, p.bottomY, p.frontZ, p.facing === 1 ? 0 : Math.PI, () => {
      const t = 0.018;
      for (const s of [-1, 1]) {
        kit.box(m.satin, shell, t, h, d, s * (w / 2 - t / 2), h / 2, -d / 2);
        kit.box(m.matte, 0x6c7074, 0.002, h - 0.05, d - 0.03, s * (w / 2 - t - 0.001), h / 2, -d / 2); // inner side
        kit.box(m.satin, shell, 0.04, h, 0.02, s * (w / 2 - 0.02), h / 2, -0.008); // front post
        kit.box(m.metal, 0x8d9297, 0.02, h - 2 * border, 0.015, s * (mountWidth / 2 + 0.012), h / 2, -0.03); // 19" rail
        for (let y = border + 0.02; y < h - border; y += unitM) kit.box(m.matte, 0x101113, 0.008, 0.01, 0.001, s * (mountWidth / 2 + 0.012), y, -0.022);
        for (const y of [0.02, h - 0.02]) kit.bar(m.metal, 0x777b80, [s * (w / 2 - 0.02), y, 0.002], [s * (w / 2 - 0.02), y, 0.005], 0.006, 8);
      }
      for (const y of [0.18, h / 2, h - 0.2]) kit.box(m.matte, 0x111214, 0.012, 0.15, 0.03, w / 2 - t - 0.007, y, -0.06); // foam seals
      kit.box(m.satin, shell, w - 0.002, border, d - 0.002, 0, h - border / 2, -d / 2);
      kit.box(m.satin, shell, w - 0.002, 0.03, d - 0.002, 0, 0.015, -d / 2);
      kit.box(m.matte, 0x54575b, w - 2 * t, 0.002, d - 0.03, 0, 0.032, -d / 2);
      kit.box(m.matte, 0x2c2e32, w - 2 * t, h - 2 * t, 0.01, 0, h / 2, -d + 0.01);
      // Power strip at the bottom with a few plugs and their cords.
      kit.box(m.satin, 0x17181a, mountWidth, 0.04, 0.05, 0, border + 0.012, -0.1);
      for (let i = 0; i < 7; i++) {
        kit.box(m.satin, 0x0e0f11, 0.03, 0.035, 0.045, -0.17 + i * 0.05, border + 0.018, -0.06);
        kit.tube(m.cable, 0x111214, [[-0.17 + i * 0.05, border + 0.02, -0.04], [-0.18 + i * 0.055, border + 0.005, -0.015], [-0.2 + i * 0.02, border + 0.02, -0.03], [-0.262, border + 0.1 + i * 0.03, -0.06]], 0.004, 10, 5);
      }
      kit.box(m.satin, 0xb5301f, 0.02, 0.025, 0.004, 0.2, border + 0.014, -0.073, 0, 0, 0, selfLit); // lit switch
    });
  }
}

/** Name plates on the racks and the port lists on their sides, all in one picture (one draw call). */
export function buildRackPapers(kit: Kit, bag: Bag, anisotropy: number, placements: RackPlacement[], outlets: OutletMapping[]): void {
  const cw = 256;
  const plateH = 56;
  const paperH = 372;
  const canvas = paint(cw * Math.max(1, placements.length), plateH + paperH, (ctx, w, h) => {
    ctx.fillStyle = "#f7f7f4";
    ctx.fillRect(0, 0, w, h);
    ctx.textBaseline = "middle";
    placements.forEach((p, i) => {
      const x = i * cw;
      ctx.fillStyle = "#111214";
      ctx.textAlign = "center";
      ctx.font = "700 46px sans-serif";
      ctx.fillText(p.id, x + cw / 2, plateH / 2 + 2, cw - 24);
      ctx.fillStyle = "#3f78b5";
      ctx.fillRect(x + 28, plateH + 18, cw - 56, 18);
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 13px sans-serif";
      ctx.fillText(`${p.id}   Port – zásuvka`, x + cw / 2, plateH + 28);
      ctx.fillStyle = "#2a2c30";
      ctx.font = "12px sans-serif";
      for (let n = 1; n <= 24; n++) {
        const y = plateH + 46 + (n - 1) * 13;
        ctx.textAlign = "left";
        ctx.fillText(`Port ${n}`, x + 48, y);
        ctx.textAlign = "right";
        ctx.fillText(outlets.find((o) => o.rackID === p.id && o.panelPort === n && o.panelDeviceID === undefined)?.outlet ?? "–", x + cw - 48, y);
        ctx.fillStyle = "rgba(60,70,90,0.18)";
        ctx.fillRect(x + 28, y + 6, cw - 56, 1);
        ctx.fillStyle = "#2a2c30";
      }
    });
  });
  const map = bag.add(new CanvasTexture(canvas));
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = anisotropy;
  const material = bag.add(new MeshStandardMaterial({ map, vertexColors: true, roughness: 0.75 }));
  const { outerWidth: w, depth: d, border } = rackFrame;
  const split = paperH / (plateH + paperH);
  placements.forEach((p, i) => {
    const u0 = i / placements.length;
    const u1 = (i + 1) / placements.length;
    kit.at(p.centerX, p.bottomY, p.frontZ, p.facing === 1 ? 0 : Math.PI, () => {
      kit.plane(material, 0xffffff, 0.2, 0.2 * (plateH / cw), 0, p.outerHeight - border / 2, 0.0005, 0, 0, [u0, split, u1, 1]);
      // On the side nearer to the corridor (world +x), where you come from.
      const s = p.facing;
      kit.plane(material, 0xffffff, 0.26, 0.26 * (paperH / cw), s * (w / 2 + 0.002), p.outerHeight * 0.58, -d * 0.42, 0, (s * Math.PI) / 2, [u0, 0, u1, split]);
    });
  });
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

/** The face material of a device mesh (group 1 of `splitFront`). */
export function faceMaterial(mesh: Mesh): MeshStandardMaterial {
  return (mesh.material as Material[])[1] as MeshStandardMaterial;
}

/** The faces sit this far behind the front plane of the rack. */
const deviceInset = 0.02;

/** A device in its slot, with the face painted from the panel grid (`labels`: the strip of a patch panel). `bag` owns the texture and materials. */
export function buildDeviceMesh(
  device: Device,
  p: RackPlacement,
  u: number,
  assets: RackAssets,
  bag: Bag,
  anisotropy: number,
  labels?: (string | null)[],
): Mesh {
  const sizeU = unitHeight(device);
  const layout = layoutFace(device, labels);
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  drawFace(canvas.getContext("2d")!, layout);
  const texture = bag.add(new CanvasTexture(canvas));
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.minFilter = LinearMipmapLinearFilter;
  const face = bag.add(new MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0x000000, roughness: 0.55, metalness: 0.15 }));
  const mesh = new Mesh(assets.deviceGeometry(sizeU), [assets.bodyMaterial, face]);
  const extent = slotExtent(p, { u }, sizeU);
  mesh.position.set(p.centerX, extent.centerY, p.frontZ - p.facing * (deviceDepth / 2 + deviceInset));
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
