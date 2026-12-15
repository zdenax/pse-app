// Cables, connectors, port lights and the marker of the aimed port, drawn over the room of scene.ts.
// Positions are read from the meshes of the devices and of the panels on the desks, so nothing here knows the layout.

import {
  AdditiveBlending,
  type Camera,
  CanvasTexture,
  Frustum,
  BoxGeometry,
  CatmullRomCurve3,
  Color,
  Group,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  TubeGeometry,
  Vector3,
} from "three";
import type { CableType, PortRef, Project } from "../core/model";
import { deskPortOf } from "../core/desk-panel";
import { findDevice } from "../core/project";
import { Bag } from "./bag";
import { cablePath, hashOf, livePath, roundCorners, type Anchor, type Vec } from "./cable-path";
import { ledOn } from "./led";
import { deskPlacements, rackPlacements } from "./layout";
import { isBackPort } from "./port-info";
import { deskPanelFace, faceOf, rectOnFace } from "./port-pick";
import { paint } from "./materials";
import type { DeviceMeshInfo } from "./rack-mesh";
import type { RoomScene } from "./scene";

/** Colours by cable type; the link id picks one of the row (patch cords in a lab are never all the same). */
const cordColors: Record<CableType, number[]> = {
  straight: [0x2f6fd6, 0xd9b51c, 0x3a9a4a, 0xc9ccd1, 0x7a4fb0, 0x1c9aa0],
  crossover: [0xe0562d, 0xc2342f, 0xe58a2b],
  console: [0x7cc4ee, 0x58b0e6],
  fiber: [0xf2a13a, 0x2fc7c9],
};
const cordRadius = 0.0026;
const lightColors = { up: new Color(0x35ff6a), dark: new Color(0x0c3a1a), blocked: new Color(0xffa02e) };
/** The lights blink only this close (metres): further away they are too small to see and would only cost drawing. */
const blinkReach = 6;

export function cordColor(type: CableType, id: string): number {
  const row = cordColors[type];
  return row[hashOf(id) % row.length];
}

interface Spot extends Anchor {
  /** Orientation of the surface (its +z is `normal`) and the size of the port on it. */
  quaternion: Quaternion;
  w: number;
  h: number;
  /** False for a port that is not on a face (a PC port that is not on the panel of the desk). */
  visible: boolean;
}

const forward = new Vector3(0, 0, 1);

/** The glow against its light: 4.5 cm wide, round, a little closer to the eye. */
const glowShape = new Matrix4().makeScale(6, 16, 1).setPosition(0, 0, 0.001);
function glowTexture(): CanvasTexture {
  return new CanvasTexture(paint(64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(255,255,255,${(1 - i / 8) ** 3})`);
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }));
}

export class CablesLayer {
  readonly group = new Group();
  private readonly bag = new Bag();
  private readonly cords = new Map<string, { key: string; group: Group; tube: TubeGeometry }>();
  private readonly materials = new Map<number, MeshStandardMaterial>();
  private readonly plug = this.bag.add(new BoxGeometry(0.0105, 0.0075, 0.02));
  private readonly plugMaterial = this.bag.add(new MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.3 }));
  private readonly unit = this.bag.add(new PlaneGeometry(1, 1));
  private readonly lightMaterial = this.bag.add(new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  private lights: InstancedMesh | null = null;
  /** Soft glow around the lights, seen only in the dark. */
  private readonly glowMaterial = this.bag.add(new MeshBasicMaterial({ map: this.bag.add(glowTexture()), blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
  private glow: InstancedMesh | null = null;
  /** The lights of running links; both ends of a cable share the seed, they see the same traffic. */
  private blinking: { index: number; seed: number; at: Vector3; on: boolean }[] = [];
  private readonly aimMarker = this.marker(0x39d5ff);
  private readonly pendingMarker = this.marker(0x35ff6a);
  private readonly started = new Mesh<TubeGeometry, Material>(new TubeGeometry(new CatmullRomCurve3([new Vector3(), new Vector3(0, 1, 0)]), 1));

  constructor(private readonly room: RoomScene) {
    this.started.visible = false;
    this.started.frustumCulled = false;
    this.group.add(this.started, this.aimMarker, this.pendingMarker);
    room.lamps.add(this.plugMaterial);
    room.scene.add(this.group);
  }

  private marker(color: number): Mesh {
    const mesh = new Mesh(this.unit, this.bag.add(new MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false })));
    mesh.renderOrder = 5;
    mesh.visible = false;
    return mesh;
  }

  private material(color: number): MeshStandardMaterial {
    let material = this.materials.get(color);
    if (!material) this.materials.set(color, (material = this.room.lamps.add(this.bag.add(new MeshStandardMaterial({ color, roughness: 0.55 })))));
    return material;
  }

  /**
   * Where the port is in the room; null when it cannot be seen: its device is elsewhere (2D only, in the hands), or it
   * is behind a rack. The ports of a desk PC and the outlets are on the panel of the desk.
   */
  private spot(project: Project, ref: PortRef): Spot | null {
    const device = findDevice(project, ref.deviceID);
    const mesh = this.room.mesh(ref.deviceID);
    if (!device || !mesh || !project.room) return null;
    const at = (parent: Mesh, local: Vector3, normal: Vector3, w: number, h: number, visible: boolean): Spot => {
      parent.updateWorldMatrix(true, false);
      const n = normal.transformDirection(parent.matrixWorld);
      const p = parent.localToWorld(local);
      return { pos: [p.x, p.y, p.z], normal: [n.x, n.y, n.z], quaternion: new Quaternion().setFromUnitVectors(forward, n), w, h, visible };
    };
    const onDesk = deskPortOf(project, ref);
    const panel = onDesk && this.room.deskPanels.get(onDesk.deskID);
    if (onDesk && panel) {
      const { width, height } = (panel.geometry as BoxGeometry).parameters;
      const r = rectOnFace(deskPanelFace, deskPanelFace.ports[onDesk.port - 1], width, height);
      const desk = deskPlacements(project.room).find((item) => item.id === onDesk.deskID);
      return { ...at(panel, new Vector3(r.x, r.y, 0.002), new Vector3(0, 0, 1), r.w, r.h, true), desk };
    }
    if (isBackPort(project, ref)) return null; // fixed wiring (the consoles of the switches) runs behind the rack
    const info = mesh.userData as DeviceMeshInfo;
    const [w, h, d] = info.size;
    const rack = rackPlacements(project.room).find((item) => item.id === info.rackID);
    if (!rack) {
      // A PC has its network cards at the back, one above the other.
      const index = device.ports.findIndex((port) => port.id === ref.portID);
      return at(mesh, new Vector3(-w * 0.2, h * 0.1 - index * 0.04, -d / 2), new Vector3(0, 0, -1), 0.012, 0.009, false);
    }
    const face = faceOf(device);
    const port = face.ports.find((item) => item.id === ref.portID);
    const r = port ? rectOnFace(face, port, w, h) : { x: w / 2 - 0.004, y: 0, w: 0.008, h: 0.008 };
    return { ...at(mesh, new Vector3(r.x, r.y, d / 2), new Vector3(0, 0, 1), r.w, r.h, !!port), rack };
  }

  /** Brings the cables and the lights up to date; a cable whose ends and type did not change is kept. */
  sync(project: Project, live: ReadonlySet<string>, portStates: ReadonlyMap<string, string>): void {
    const seen = new Set<string>();
    const lit: Matrix4[] = [];
    const colors: Color[] = [];
    this.blinking = [];
    for (const link of project.links) {
      const [a, b] = [this.spot(project, link.a), this.spot(project, link.b)];
      for (const [ref, s] of [[link.a, a], [link.b, b]] as const) {
        const key = `${ref.deviceID}|${ref.portID}`;
        if (!s?.visible || s.desk || !live.has(key)) continue; // the panel on a desk is passive
        // Upper edge of the port, so the connector does not cover it.
        const p = new Vector3(0, s.h * 0.5 + 0.0016, 0.0015).applyQuaternion(s.quaternion).add(new Vector3(...s.pos));
        lit.push(new Matrix4().compose(p, s.quaternion, new Vector3(0.0075, 0.0028, 1)));
        const blocked = portStates.get(key) === "blocking";
        if (!blocked) this.blinking.push({ index: lit.length - 1, seed: hashOf(link.id), at: p, on: true });
        colors.push(blocked ? lightColors.blocked : lightColors.up);
      }
      if (!a || !b) continue;
      seen.add(link.id);
      const key = [link.cableType, ...a.pos, ...a.normal, ...b.pos, ...b.normal].map((v) => (typeof v === "number" ? v.toFixed(4) : v)).join();
      const old = this.cords.get(link.id);
      if (old?.key === key) continue;
      if (old) this.drop(link.id);
      this.cords.set(link.id, { key, ...this.cord(a, b, link.id, this.material(cordColor(link.cableType, link.id))) });
    }
    for (const id of [...this.cords.keys()]) if (!seen.has(id)) this.drop(id);
    for (const mesh of [this.lights, this.glow]) {
      mesh?.removeFromParent();
      mesh?.dispose();
    }
    this.lights = this.glow = null;
    if (lit.length === 0) return;
    this.lights = new InstancedMesh(this.unit, this.lightMaterial, lit.length);
    this.glow = new InstancedMesh(this.unit, this.glowMaterial, lit.length);
    this.glow.visible = false;
    lit.forEach((matrix, i) => {
      this.lights!.setMatrixAt(i, matrix);
      this.lights!.setColorAt(i, colors[i]);
      this.glow!.setMatrixAt(i, matrix.multiply(glowShape));
    });
    this.glow.instanceColor = this.lights.instanceColor; // they blink together
    this.group.add(this.lights, this.glow);
  }

  /** How dark it is around the racks (0...1). */
  setDark(dark: number): void {
    if (this.glow) this.glow.visible = dark > 0;
    this.glowMaterial.opacity = dark * 0.5;
  }

  /** Traffic on the lights near the camera; true when one changed and the picture has to be drawn again. */
  blink(seconds: number, camera: Camera): boolean {
    if (!this.lights || this.blinking.length === 0) return false;
    const view = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let changed = false;
    for (const light of this.blinking) {
      if (light.at.distanceTo(camera.position) > blinkReach || !view.containsPoint(light.at)) continue;
      const on = ledOn(light.seed, seconds);
      if (on === light.on) continue;
      light.on = on;
      this.lights.setColorAt(light.index, on ? lightColors.up : lightColors.dark);
      changed = true;
    }
    if (changed) this.lights.instanceColor!.needsUpdate = true;
    return changed;
  }

  private tube(points: Vec[]): TubeGeometry {
    const smooth = roundCorners(points).map((p) => new Vector3(...p));
    return new TubeGeometry(new CatmullRomCurve3(smooth, false, "centripetal"), smooth.length * 3, cordRadius, 6);
  }

  private cord(a: Spot, b: Spot, id: string, material: MeshStandardMaterial): { group: Group; tube: TubeGeometry } {
    const group = new Group();
    const tube = this.tube(cablePath(a, b, hashOf(id)));
    group.add(new Mesh(tube, material));
    for (const end of [a, b]) {
      const plug = new Mesh(this.plug, this.plugMaterial);
      plug.position.set(...end.pos).addScaledVector(new Vector3(...end.normal), 0.007);
      plug.quaternion.copy(end.quaternion);
      group.add(plug);
    }
    this.group.add(group);
    return { group, tube };
  }

  private drop(id: string): void {
    const cord = this.cords.get(id);
    cord?.tube.dispose();
    cord?.group.removeFromParent();
    this.cords.delete(id);
  }

  /** Marks the aimed port and the port the started cable comes from. */
  mark(project: Project, aimed: PortRef | null, pending: PortRef | null): void {
    for (const [marker, ref] of [[this.aimMarker, aimed], [this.pendingMarker, pending]] as const) {
      const s = ref && this.spot(project, ref);
      marker.visible = !!s?.visible;
      if (!s) continue;
      marker.position.set(...s.pos).addScaledVector(new Vector3(...s.normal), 0.001);
      marker.quaternion.copy(s.quaternion);
      marker.scale.set(s.w + 0.002, s.h + 0.002, 1);
    }
  }

  /** The started cable from `from` to the aimed port or to the player's hand; null hides it. */
  showStarted(project: Project, type: CableType, from: PortRef | null, aimed: PortRef | null, hand: Vec): void {
    const a = from && this.spot(project, from);
    this.started.visible = !!a;
    if (!a || !from) return;
    const b = aimed && aimed.portID !== from.portID ? this.spot(project, aimed) : null;
    const seed = hashOf(from.portID);
    this.started.geometry.dispose();
    this.started.geometry = this.tube(b ? cablePath(a, b, seed) : livePath(a, hand, seed));
    this.started.material = this.material(cordColors[type][0]);
  }

  dispose(): void {
    for (const id of [...this.cords.keys()]) this.drop(id);
    this.lights?.dispose();
    this.glow?.dispose();
    this.started.geometry.dispose();
    this.bag.dispose();
    this.group.removeFromParent();
  }
}
