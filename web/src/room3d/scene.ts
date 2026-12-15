// The 3D scene of the rack room 7.09: shell of the room, six wall racks and the devices in them.
// No React here. `RoomScene` owns every geometry, material and texture it creates (see Bag), so
// `dispose()` frees them all. The renderer, the camera and the controls live in Room3DHost.

import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  DirectionalLight,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  Vector3,
  type Intersection,
  type Material,
  type Object3D,
  type Raycaster,
} from "three";
import type { Project } from "../core/model";
import { unitHeight } from "../core/rack";
import { Bag } from "./bag";
import { topExtent } from "./cable-path";
import { buildClassroomShell, buildFurniture, tileCanvas } from "./classroom-mesh";
import { baseCabinet, deskPlacements, rackPlacements, rod, roomSize, unitM, type RackPlacement } from "./layout";
import {
  buildDeviceMesh,
  buildRackFrame,
  buildRackLabel,
  createRackAssets,
  faceMaterial,
  type DeviceMeshInfo,
  type RackAssets,
} from "./rack-mesh";

const colors = { wall: 0xece9e2, floor: 0x8a8d90, ceiling: 0x8f8f8b, base: 0xf3f3f1, rod: 0x6e7378 };

export class RoomScene {
  readonly scene = new Scene();
  private readonly shell = new Bag();
  private readonly dynamic = new Bag();
  private readonly assets: RackAssets;
  private readonly devices = new Group();
  private readonly racks = new Group();
  private readonly byID = new Map<string, Mesh>();
  private readonly furniture = new Group();
  private readonly hoverOutline: LineLoop;
  private readonly selectionOutline: LineLoop;
  /** Solid things (walls, cabinets, desk tops) that hide a device from a ray. */
  private occluders: Object3D[] = [];
  private wallOccluders: Object3D[] = [];
  private signature = "";
  private hoverID: string | null = null;
  private selectedID: string | null = null;

  constructor(private readonly anisotropy = 1) {
    this.assets = createRackAssets(this.shell);
    this.buildShell();
    this.wallOccluders = buildClassroomShell(this.scene, this.shell, anisotropy);
    this.scene.add(this.racks, this.devices, this.furniture);
    // A unit rectangle in the plane of the device front; scaled to the face when shown.
    const rect = this.shell.add(new BufferGeometry());
    rect.setAttribute("position", new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    const line = (color: number) => {
      const material = this.shell.add(new LineBasicMaterial({ color, depthTest: false }));
      const outline = new LineLoop(rect, material);
      outline.renderOrder = 10;
      outline.visible = false;
      this.scene.add(outline);
      return outline;
    };
    this.hoverOutline = line(0xffe14d);
    this.selectionOutline = line(0xff7a1a);
  }

  /** Devices as meshes, for the raycaster. */
  get pickable(): Mesh[] {
    return [...this.byID.values()];
  }

  /** Rebuilds the devices when the room, a hostname or a model changed; otherwise does nothing. Returns true when rebuilt. */
  sync(project: Project): boolean {
    const room = project.room;
    const byDevice = new Map(project.devices.map((d) => [d.id, d]));
    const sig = room
      ? room.racks
          .map((r) => `${r.id}/${r.heightU}/${r.wall}/${r.order}:` + r.slots.map((s) => {
            const d = byDevice.get(s.deviceID);
            return d ? `${s.u}=${d.id},${d.hostname},${d.templateID},${d.ports.length}` : `${s.u}=?`;
          }).join(";") + "^" + r.top.map((id) => `${id},${byDevice.get(id)?.hostname}`).join(";"))
          .join("|")
      : "";
    const deskSig = room
      ? "#" + room.floorBoxes.map((b) => `${b.id}:${b.outlets.length}`).join(",") +
        deskPlacements(room).map((d) => {
          const dev = d.deviceID ? byDevice.get(d.deviceID) : undefined;
          return `${d.id}=${dev ? `${dev.id},${dev.hostname},${dev.templateID}` : "?"}`;
        }).join(";")
      : "";
    if (sig + deskSig === this.signature) return false;
    this.signature = sig + deskSig;
    this.dynamic.dispose();
    this.devices.clear();
    this.racks.clear();
    this.furniture.clear();
    this.occluders = [];
    this.byID.clear();
    this.hoverID = null;
    if (room) {
      this.buildRacks(rackPlacements(room));
      for (const p of rackPlacements(room)) {
        const rack = room.racks.find((r) => r.id === p.id)!;
        for (const slot of rack.slots) {
          const device = byDevice.get(slot.deviceID);
          if (!device) continue;
          const mesh = buildDeviceMesh(device, p, slot.u, this.assets, this.dynamic, this.anisotropy);
          this.devices.add(mesh);
          this.byID.set(device.id, mesh);
        }
        // Loose devices lie on top of the rack, its label stands on them.
        let below = 0;
        for (const id of rack.top) {
          const device = byDevice.get(id);
          if (!device) continue;
          const mesh = buildDeviceMesh(device, p, 1, this.assets, this.dynamic, this.anisotropy);
          mesh.position.y = topExtent(p, below, unitHeight(device)).centerY;
          (mesh.userData as DeviceMeshInfo).location = `${p.id}, na skříni`;
          below += unitHeight(device);
          this.devices.add(mesh);
          this.byID.set(device.id, mesh);
        }
        const label = this.racks.children.find((child) => child.userData.rackLabel === p.id);
        if (label) label.position.y += below * unitM;
      }
      const { group, pcs, occluders } = buildFurniture(room, byDevice, this.assets, this.dynamic, this.anisotropy);
      this.furniture.add(group);
      for (const pc of pcs) {
        this.devices.add(pc);
        this.byID.set((pc.userData as DeviceMeshInfo).deviceID, pc);
      }
      this.occluders.push(...occluders);
    }
    this.applyOutlines();
    return true;
  }

  setHover(id: string | null): boolean {
    if (id === this.hoverID) return false;
    this.hoverID = id;
    this.applyOutlines();
    return true;
  }

  setSelected(id: string | null): boolean {
    if (id === this.selectedID) return false;
    this.selectedID = id;
    this.applyOutlines();
    return true;
  }

  info(id: string): DeviceMeshInfo | null {
    return (this.byID.get(id)?.userData as DeviceMeshInfo | undefined) ?? null;
  }

  mesh(id: string): Mesh | undefined {
    return this.byID.get(id);
  }

  /** Nearest hit of the ray on a device or a floor box (`userData` tells which), or null when a wall or a desk top hides it. */
  pick(raycaster: Raycaster): Intersection | null {
    const hit = raycaster.intersectObjects([...this.devices.children, ...this.floorBoxes], false)[0];
    return hit && hit.distance < this.blockedAt(raycaster) ? hit : null;
  }

  /** Distance at which a wall, cabinet or desk top stops the ray (Infinity = free). */
  blockedAt(raycaster: Raycaster): number {
    return raycaster.intersectObjects([...this.wallOccluders, ...this.occluders], false)[0]?.distance ?? Infinity;
  }

  /** Floor boxes by `userData.floorBoxID`. */
  get floorBoxes(): Mesh[] {
    const boxes: Mesh[] = [];
    this.furniture.traverse((item) => item.userData.floorBoxID && boxes.push(item as Mesh));
    return boxes;
  }

  private applyOutlines(): void {
    for (const [outline, id] of [[this.hoverOutline, this.hoverID], [this.selectionOutline, this.selectedID]] as const) {
      const mesh = id ? this.byID.get(id) : undefined;
      for (const m of this.byID.values()) faceMaterial(m).emissive.setHex(0x000000);
      outline.visible = !!mesh;
      if (!mesh) continue;
      // Thin frame in the plane of the front only (the +z side of the box).
      const [w, h, d] = (mesh.userData as DeviceMeshInfo).size;
      outline.position.copy(mesh.localToWorld(new Vector3(0, 0, d / 2 + 0.004)));
      outline.rotation.copy(mesh.rotation);
      outline.scale.set(w + 0.012, h + 0.012, 1);
    }
    const lit = this.hoverID ? this.byID.get(this.hoverID) : undefined;
    if (lit) faceMaterial(lit).emissive.setHex(0x3a3a3a);
  }

  dispose(): void {
    this.dynamic.dispose();
    this.shell.dispose();
    this.devices.clear();
    this.furniture.clear();
    this.byID.clear();
    this.scene.clear();
  }

  // MARK: Static room

  private buildShell(): void {
    const bag = this.shell;
    const { length: L, width: W, height: H } = roomSize;
    const plane = (w: number, h: number, material: Material, x: number, y: number, z: number, rx = 0, ry = 0) => {
      const mesh = new Mesh(bag.add(new PlaneGeometry(w, h)), material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, 0);
      this.scene.add(mesh);
      return mesh;
    };
    const standard = (color: number, roughness = 0.9) => bag.add(new MeshStandardMaterial({ color, roughness }));

    const floorTex = bag.add(new CanvasTexture(tileCanvas("#8a8d90", "#6a6d70")));
    floorTex.colorSpace = SRGBColorSpace;
    floorTex.wrapS = floorTex.wrapT = RepeatWrapping;
    floorTex.repeat.set(L / 0.5, W / 0.5);
    floorTex.anisotropy = this.anisotropy;
    plane(L, W, bag.add(new MeshStandardMaterial({ map: floorTex, roughness: 0.55 })), L / 2, 0, W / 2, -Math.PI / 2);
    plane(L, W, standard(colors.ceiling), L / 2, H, W / 2, Math.PI / 2);
    const wall = standard(colors.wall);
    plane(L, H, wall, L / 2, H / 2, 0); // north
    // The south wall (door to 7.07) is built with the classroom (buildClassroomShell).
    plane(W, H, wall, 0, H / 2, W / 2, 0, Math.PI / 2); // west, window
    plane(W, H, wall, L, H / 2, W / 2, 0, -Math.PI / 2); // east, door

    // Window (west end) and door (east end).
    const sky = bag.add(new MeshBasicMaterial({ color: 0xcfe6f7 }));
    const dark = standard(0x4b4f55, 0.6);
    plane(1.5, 1.3, sky, 0.01, 1.75, W / 2, 0, Math.PI / 2);
    const bars: [number, number, number, number][] = [
      [0.05, 1.56, 1.1, W / 2], [0.05, 1.56, 2.4, W / 2], // sill and lintel (h, length along z, y, z)
      [1.3, 0.05, 1.75, W / 2 - 0.75], [1.3, 0.05, 1.75, W / 2 + 0.75], [1.3, 0.04, 1.75, W / 2],
    ];
    for (const [bh, bl, y, z] of bars) {
      const bar = new Mesh(bag.add(new BoxGeometry(0.03, bh, bl)), dark);
      bar.position.set(0.02, y, z);
      this.scene.add(bar);
    }
    plane(0.9, 2.05, standard(0x4a3a30, 0.7), L - 0.01, 1.025, W / 2, 0, -Math.PI / 2); // door to the corridor (prop)

    // Ceiling light panels.
    const lamp = bag.add(new MeshBasicMaterial({ color: 0xffffff }));
    for (const x of [1.2, 3, 4.8]) plane(0.25, 1.2, lamp, x, H - 0.01, W / 2, Math.PI / 2, Math.PI / 2);

    this.scene.add(new AmbientLight(0xffffff, 0.35));
    this.scene.add(new HemisphereLight(0xffffff, 0x8a8a8a, 1.0));
    const sun = new DirectionalLight(0xffffff, 1.3);
    sun.position.set(L / 2, H, W / 2 + 0.5);
    this.scene.add(sun);

    const rodGeometry = bag.add(new CylinderGeometry(rod.radius, rod.radius, rod.toX - rod.fromX, 12));
    const rodMat = standard(colors.rod, 0.4);
    for (const z of [rod.wallDistance, W - rod.wallDistance]) {
      const mesh = new Mesh(rodGeometry, rodMat);
      mesh.rotation.z = Math.PI / 2;
      mesh.position.set((rod.fromX + rod.toX) / 2, rod.y, z);
      this.scene.add(mesh);
    }
  }

  /** Base cabinets, frames and labels of the racks; owned by `dynamic` (rebuilt with the devices). */
  private buildRacks(placements: RackPlacement[]): void {
    const baseMat = this.dynamic.add(new MeshStandardMaterial({ color: colors.base, roughness: 0.5 }));
    for (const p of placements) {
      const base = new Mesh(this.assets.box(baseCabinet.width, baseCabinet.height, baseCabinet.depth), baseMat);
      base.position.set(p.base.minX + baseCabinet.width / 2, baseCabinet.height / 2, (p.base.minZ + p.base.maxZ) / 2);
      this.racks.add(base, buildRackFrame(p, this.assets), buildRackLabel(p, this.assets, this.dynamic));
    }
  }
}
