// The moving parts of the room (rockers of the switches, the door leaf, window sashes, levers of the locked doors) and the
// light of the rooms, moved after the state of fixtures.ts. Each part is its own small mesh; everything that
// stays still is in the merged meshes of shell.ts and of the rooms.

import { BoxGeometry, Group, Mesh, type Object3D } from "three";
import type { Bag } from "./bag";
import { fixtures, onFixture, tvFixture, type Fixture } from "./fixtures";
import { Kit } from "./kit";
import {
  classroom,
  classroomCorridorDoor,
  classroomWindows,
  doorBetween,
  doorLeaf,
  electroDoor,
  rackRoomCorridorDoor,
  rackRoomWindow,
  roomCamera,
  roomSize,
  switches,
  tv,
  windowParts,
  windowX,
  type DoorState,
  type RoomID,
} from "./layout";
import type { Materials } from "./materials";
import type { RoomLight } from "./room-light";
import { lever, leverY, rosettes, windowSash } from "./shell";

/** How long the movements take, in seconds (nothing moves on the TV). */
export const fixtureSeconds = { light: 0.3, door: 0.6, window: 0.8, locked: 0.4, tv: 0, camera: 0.9 };
const windowTilt = (8 * Math.PI) / 180;

const ease = (t: number) => t * t * (3 - 2 * t);
/** The part `from ... to` of a movement, as its own 0...1. */
const during = (v: number, from: number, to: number) => ease(Math.min(1, Math.max(0, (v - from) / (to - from))));

/** One fixture: `value` goes to 1 (on) or 0; a locked handle jumps to 1 and returns. */
interface Mover {
  fixture: Fixture;
  value: number;
  apply: (value: number) => void;
}

export class FixturesLayer {
  /** What the pointer hits, never drawn; `userData.fixture` tells which. */
  readonly hits: Mesh[] = [];
  /** The door leaf hides what is behind it. */
  readonly occluders: Mesh[] = [];
  private readonly movers: Mover[] = [];
  private readonly door: Mover;
  private readonly unsubscribe: () => void;

  constructor(private readonly parent: Object3D, private readonly m: Materials, private readonly bag: Bag, light: RoomLight) {
    for (const id of ["7.07", "7.09"] as const) this.lamps(id, light);
    this.door = this.leaf(light);
    [rackRoomWindow, ...classroomWindows].forEach((opening, i) => this.sash(opening, i === 0 ? "7.09" : `7.07-${i}`));
    this.locked("7.09-electro", electroDoor, [electroDoor.centerX, 0.022], 0, 1, electroDoor.width / 2 - 0.07);
    this.locked("7.09-corridor", rackRoomCorridorDoor, [roomSize.length - 0.018, rackRoomCorridorDoor.z], -Math.PI / 2, -1, 0.37);
    this.locked("7.07-corridor", classroomCorridorDoor, [classroom.maxX - 0.012, classroomCorridorDoor.z], -Math.PI / 2, -1, 0.36);
    this.hit(parent, tvFixture, [tv.w, tv.h, 0.16], [tv.x, tv.y, classroom.minZ + 0.08]); // the picture is in monitors.ts
    this.camera();
    for (const mover of this.movers) mover.apply(mover.value);
    this.unsubscribe = onFixture((kind, id) => {
      if (kind === "locked") this.movers.find((mover) => mover.fixture.id === id)!.value = 1;
    });
  }

  private target(mover: Mover): number {
    return fixtures.isOn(mover.fixture) ? 1 : 0;
  }

  get moving(): boolean {
    return this.movers.some((mover) => mover.value !== this.target(mover));
  }

  get doorState(): DoorState {
    return this.door.value !== this.target(this.door) ? "moving" : this.door.value === 1 ? "open" : "closed";
  }

  /** Moves everything on by `seconds` (Infinity = to the end). */
  step(seconds: number): void {
    for (const mover of this.movers) {
      const target = this.target(mover);
      if (mover.value === target) continue;
      const step = Math.max(0, seconds) / fixtureSeconds[mover.fixture.kind];
      mover.value = mover.value < target ? Math.min(target, mover.value + step) : Math.max(target, mover.value - step);
      mover.apply(mover.value);
    }
  }

  dispose(): void {
    this.unsubscribe();
  }

  // MARK: Parts

  private mover(fixture: Fixture, apply: (value: number) => void): Mover {
    const mover = { fixture, value: fixtures.isOn(fixture) ? 1 : 0, apply };
    this.movers.push(mover);
    return mover;
  }

  /** A group at a place in the room, turned by `ry`, with what `build` puts into it (in its own frame). */
  private part(parent: Object3D, at: [number, number, number], ry: number, build?: (kit: Kit) => void): { group: Group; meshes: Mesh[] } {
    const group = new Group();
    group.position.set(...at);
    group.rotation.set(0, ry, 0, "YXZ");
    parent.add(group);
    const kit = new Kit();
    build?.(kit);
    return { group, meshes: kit.build(group, this.bag) };
  }

  private hit(parent: Object3D, fixture: Fixture, size: [number, number, number], at: [number, number, number]): void {
    const mesh = new Mesh(this.bag.add(new BoxGeometry(...size)));
    mesh.position.set(...at);
    mesh.visible = false;
    mesh.userData = { fixture };
    parent.add(mesh);
    this.hits.push(mesh);
  }

  /** The lamps of one room with all its switches: black plates with rockers. */
  private lamps(id: RoomID, light: RoomLight): void {
    const fixture: Fixture = { kind: "light", id };
    const rockers = switches.filter((s) => s.room === id).map((s) => {
      const plate = this.part(this.parent, [s.x, s.y, s.z], s.ry);
      this.hit(plate.group, fixture, [s.w + 0.05, s.h + 0.05, 0.05], [0, 0, 0.02]);
      return this.part(plate.group, [0, 0, 0.011], 0, (kit) => {
        const black = 0x17181b;
        const w = (s.w - 0.016) / s.rockers;
        for (let i = 0; i < s.rockers; i++) kit.round(this.m.satin, black, w - 0.003, s.h - 0.018, 0.009, 0.002, (i - (s.rockers - 1) / 2) * w, 0, 0);
      }).group;
    });
    this.mover(fixture, (value) => {
      light.setLamps(id, ease(value));
      for (const rocker of rockers) rocker.rotation.x = (value - 0.5) * 0.16;
    });
  }

  private leaf(light: RoomLight): Mover {
    const { hinge, fromHinge, width, front, back, gap } = doorLeaf;
    const fixture: Fixture = { kind: "door", id: "7.07-7.09" };
    const height = doorBetween.height - 0.02 - gap;
    const size: [number, number, number] = [width, height, front - back];
    const middle: [number, number, number] = [fromHinge + width / 2, gap + height / 2, -(front + back) / 2];
    const { group, meshes } = this.part(this.parent, [hinge.x, 0, hinge.z], 0, (kit) => {
      kit.box(this.m.satin, 0xefeeea, ...size, ...middle);
      for (const [z, out] of [[-front, -1], [-back, 1]] as const) {
        const x = fromHinge + width - 0.07;
        rosettes(kit, this.m, x, z, out);
        kit.at(x, leverY, z, 0, () => lever(kit, this.m, -1, out));
      }
    });
    this.occluders.push(...meshes.filter((mesh) => mesh.material === this.m.satin));
    this.hit(group, fixture, [size[0], size[1], size[2] + 0.004], middle);
    return this.mover(fixture, (value) => {
      group.rotation.y = (ease(value) * Math.PI) / 2;
      light.setDoor(Math.sin(group.rotation.y));
    });
  }

  private sash(opening: [number, number], id: string): void {
    const { opening: [z0, z1], y0, y1 } = windowParts(opening);
    const [w, h] = [z1 - z0, y1 - y0];
    const { group } = this.part(this.parent, [windowX, y0, (z0 + z1) / 2], 0, (kit) => windowSash(kit, this.m, w, h));
    const fixture: Fixture = { kind: "window", id };
    this.hit(group, fixture, [0.1, h, w], [0, h / 2, 0]);
    // The handle on the side of the post: down = closed, up = tilted.
    const handle = this.part(group, [0.0425, 1.5 - y0, w / 2 - 0.026], 0, (kit) => {
      kit.round(this.m.satin, 0xd9d8d4, 0.012, 0.07, 0.03, 0.003, 0.005, 0, 0);
      kit.round(this.m.satin, 0xd9d8d4, 0.03, 0.02, 0.018, 0.004, 0.022, 0, 0);
      kit.round(this.m.satin, 0xd9d8d4, 0.013, 0.13, 0.021, 0.004, 0.036, -0.055, 0);
    }).group;
    this.mover(fixture, (value) => {
      handle.rotation.x = -during(value, 0, 0.45) * Math.PI;
      group.rotation.z = -during(value, 0.35, 1) * windowTilt;
    });
  }

  /** The camera in the corner: a body with a lens on a joint, watching the room or turned to the window wall. */
  private camera(): void {
    const { x, y, z } = roomCamera;
    const { group } = this.part(this.parent, [x, y, z], 0, (kit) => {
      kit.round(this.m.satin, 0xe9e9e6, 0.06, 0.055, 0.12, 0.015, 0, 0, 0.035);
      kit.bar(this.m.satin, 0x15161a, [0, 0, 0.09], [0, 0, 0.102], 0.021, 16);
    });
    const fixture: Fixture = { kind: "camera", id: "7.07" };
    this.hit(this.parent, fixture, [0.24, 0.22, 0.24], [x, y, z + 0.02]);
    this.mover(fixture, (value) => {
      const turned = ease(value);
      group.rotation.y = 0.55 - turned * 2.3;
      group.rotation.x = 0.4 * (1 - turned);
    });
  }

  /** A locked door: its lever, `offset` from the middle of the leaf against the direction `side` in which it points. */
  private locked(id: string, size: { width: number; height: number }, [x, z]: [number, number], ry: number, side: 1 | -1, offset: number): void {
    const fixture: Fixture = { kind: "locked", id };
    const door = this.part(this.parent, [x, 0, z], ry).group;
    this.hit(door, fixture, [size.width, size.height, 0.02], [0, size.height / 2, 0]);
    const handle = this.part(door, [-side * offset, leverY, 0], 0, (kit) => lever(kit, this.m, side, 1)).group;
    this.mover(fixture, (value) => void (handle.rotation.z = -side * 0.45 * Math.abs(Math.sin(value * 2 * Math.PI))));
  }
}
