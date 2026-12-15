// The device in the player's hands (drawn over the picture, at its lower edge) and the outline of the
// place in the rack where it would go.

import { AmbientLight, DirectionalLight, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, type WebGLRenderer } from "three";
import type { Device, Project } from "../core/model";
import { unitHeight } from "../core/rack";
import { Bag } from "./bag";
import { topExtent } from "./cable-path";
import type { Target } from "./interaction";
import { rackFrame, rackPlacement, slotExtent } from "./layout";
import { buildDeviceMesh, createRackAssets } from "./rack-mesh";

export class HeldLayer {
  /** The outline; add it to the room. */
  readonly ghost = new Group();
  private readonly bag = new Bag();
  private readonly assets = createRackAssets(this.bag);
  private readonly deviceBag = new Bag();
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(50, 1, 0.05, 10);
  private readonly ambient = new AmbientLight(0xffffff);
  private readonly sun = new DirectionalLight(0xffffff);
  private readonly hands = new Group();
  private readonly fill = this.bag.add(new MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false }));
  private readonly edge = this.bag.add(new MeshBasicMaterial());
  private readonly parts: Mesh[];
  private shown: Device | null = null;

  constructor(private readonly anisotropy: number) {
    this.sun.position.set(0.3, 1, 1);
    this.scene.add(this.ambient, this.sun, this.hands);
    const unit = this.bag.add(new PlaneGeometry(1, 1));
    this.parts = [this.fill, this.edge, this.edge, this.edge, this.edge].map((material) => new Mesh(unit, material));
    this.ghost.add(...this.parts);
    this.ghost.visible = false;
  }

  setDevice(device: Device | null, project: Project): void {
    if (device === this.shown) return;
    this.shown = device;
    this.hands.clear();
    this.deviceBag.dispose();
    const rack = project.room?.racks[0];
    if (!device || !rack) return;
    const mesh = buildDeviceMesh(device, rackPlacement(rack), 1, this.assets, this.deviceBag, this.anisotropy);
    // Below the crosshair, the front turned up to the player.
    mesh.position.set(0, -0.37, -1.1);
    mesh.rotation.set(-0.35, -0.16, 0);
    this.hands.add(mesh);
  }

  /** Shows the outline of the target (green = free, red = taken); hides it for anything but a place in a rack. */
  setTarget(target: Target | null, project: Project): void {
    const rack = target?.kind === "slot" || target?.kind === "top" ? project.room?.racks.find((item) => item.id === target.rackID) : undefined;
    this.ghost.visible = !!rack && !!this.shown;
    if (!rack || !target || !this.shown || (target.kind !== "slot" && target.kind !== "top")) return;
    const p = rackPlacement(rack);
    const sizeU = unitHeight(this.shown);
    const below = rack.top.reduce((sum, id) => {
      const device = project.devices.find((item) => item.id === id);
      return sum + (device ? unitHeight(device) : 0);
    }, 0);
    const { top, bottom } = target.kind === "slot" ? slotExtent(p, target, sizeU) : topExtent(p, below, sizeU);
    const color = target.kind === "top" || target.ok ? 0x35ff6a : 0xff3b30;
    this.fill.color.setHex(color);
    this.edge.color.setHex(color);
    const [w, h, t] = [rackFrame.mountWidth, top - bottom, 0.004];
    const [fill, up, down, left, right] = this.parts;
    fill.scale.set(w, h, 1);
    for (const [bar, side] of [[up, 1], [down, -1]] as const) {
      bar.scale.set(w + 2 * t, t, 1);
      bar.position.set(0, (side * (h - t)) / 2, 0.001);
    }
    for (const [bar, side] of [[left, -1], [right, 1]] as const) {
      bar.scale.set(t, h, 1);
      bar.position.set((side * (w + t)) / 2, 0, 0.001);
    }
    this.ghost.position.set(p.centerX, (top + bottom) / 2, p.frontZ + p.facing * 0.006);
    this.ghost.rotation.y = p.facing === 1 ? 0 : Math.PI;
  }

  /** Draws the held device over the finished picture; `light` = how lit it is where the player stands (0...1). */
  render(renderer: WebGLRenderer, aspect: number, light: number): void {
    if (!this.shown) return;
    this.ambient.intensity = 1.4 * light;
    this.sun.intensity = 1.6 * light;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
  }

  dispose(): void {
    this.deviceBag.dispose();
    this.bag.dispose();
    this.ghost.removeFromParent();
  }
}
