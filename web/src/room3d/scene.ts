// The 3D scene of the rack room 7.09 and the classroom 7.07: the rooms, six wall racks and every device.
// No React here. `RoomScene` owns every geometry, material and texture it creates (see Bag), so
// `dispose()` frees them all. The renderer, the camera and the controls live in Room3DHost.

import {
  BufferGeometry,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineLoop,
  Scene,
  Vector3,
  type Mesh,
  type Object3D,
  type Raycaster,
} from "three";
import type { Project } from "../core/model";
import { Bag } from "./bag";
import { buildClassroom, buildFurniture } from "./classroom-mesh";
import { Kit } from "./kit";
import { classroom, deskPlacements, rackPlacements } from "./layout";
import { createMaterials, createSurroundings, type Materials } from "./materials";
import { buildDeviceMesh, buildRackFrames, buildRackPapers, createRackAssets, faceMaterial, type DeviceMeshInfo, type RackAssets } from "./rack-mesh";
import { buildRackRoom } from "./rack-room-mesh";
import { backdrop } from "./shell";

export class RoomScene {
  readonly scene = new Scene();
  private readonly shell = new Bag();
  private readonly dynamic = new Bag();
  private readonly assets: RackAssets;
  private readonly materials: Materials;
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
    this.materials = createMaterials(this.shell, anisotropy);
    const view = new Kit();
    backdrop(view, this.materials);
    view.build(this.scene, this.shell);
    this.wallOccluders = [
      ...buildRackRoom(this.scene, this.materials, this.shell),
      ...buildClassroom(this.scene, this.materials, this.shell, anisotropy),
    ];
    this.light();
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
          }).join(";"))
          .join("|")
      : "";
    const deskSig = room
      ? "#" + room.floorBoxes.map((b) => `${b.id}:${b.outlets.length}`).join(",") +
        deskPlacements(room).map((d) => `${d.id}@${d.x},${d.z}:` + d.seats.map((s) => {
          const dev = s.deviceID ? byDevice.get(s.deviceID) : undefined;
          return dev ? `${dev.id},${dev.hostname},${dev.templateID}` : "?";
        }).join("+")).join(";")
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
      const placements = rackPlacements(room);
      const frames = new Kit();
      buildRackFrames(frames, this.materials, placements);
      buildRackPapers(frames, this.dynamic, this.anisotropy, placements, room.outletMap);
      frames.build(this.racks, this.dynamic);
      for (const p of placements) {
        const rack = room.racks.find((r) => r.id === p.id)!;
        for (const slot of rack.slots) {
          const device = byDevice.get(slot.deviceID);
          if (!device) continue;
          const mesh = buildDeviceMesh(device, p, slot.u, this.assets, this.dynamic, this.anisotropy);
          this.devices.add(mesh);
          this.byID.set(device.id, mesh);
        }
      }
      const { pcs, occluders } = buildFurniture(room, byDevice, this.furniture, this.materials, this.dynamic, this.anisotropy);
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

  /** Id of the nearest device under the ray, or null (a wall, cabinet or desk top in front of it hides it). */
  pick(raycaster: Raycaster): string | null {
    const hit = raycaster.intersectObjects(this.devices.children, false)[0];
    if (!hit) return null;
    const blocker = raycaster.intersectObjects([...this.wallOccluders, ...this.occluders], false)[0];
    return blocker && blocker.distance < hit.distance ? null : (hit.object.userData as DeviceMeshInfo).deviceID;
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

  // MARK: Light

  /** Soft light from the surroundings picture (also the reflections), the sky-ground gradient and three weak directions. */
  private light(): void {
    this.scene.environment = createSurroundings(this.shell);
    this.scene.environmentIntensity = 0.5;
    this.scene.add(new HemisphereLight(0xfffbf2, 0xbcb3a8, 0.9));
    const from = (color: number, intensity: number, x: number, y: number, z: number) => {
      const light = new DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      light.target.position.set(classroom.maxX / 2, 0, classroom.minZ);
      this.scene.add(light, light.target);
    };
    from(0xfff5e6, 1.9, classroom.maxX / 2 + 0.8, 6, classroom.minZ + 2.4); // the lamps
    from(0xcfe3f5, 0.95, -6, 3, classroom.minZ + 0.8); // the windows
    from(0xfff1de, 0.75, classroom.maxX + 2, 4, classroom.minZ - 5); // bounce from the corridor side
  }
}
