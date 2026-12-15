// What the player's hands do: hold one device, or one end of a cable. No three.js and no React; every
// change goes through the store, so the 2D diagram, the simulation and undo see the same project.
//
// Only `held` lives here. A device in the hands is in the project without a place (`room.spares`),
// and the started cable is the store's own `pendingPort`, shared with the 2D canvas.

import type { Device, DeviceTemplate, PortRef, Project } from "../core/model";
import { patchPanel2s } from "../core/lab-707";
import { isVirtualPort } from "../core/lab-pc";
import { backPorts, consoleWiring, isFixedConsoleLink } from "../core/desk-panel";
import { linkAt, linksOfDevice, resolveRef } from "../core/project";
import { freeSlots, isRackMountable, placeInRack, placeOnTop, takeFromRack, unitHeight, type LabRoom, type Rack } from "../core/rack";
import type { ProjectStoreAPI } from "../core/store-api";
import { errorMessage } from "../ui/app-model";
import { plural } from "../ui/czech";
import { otherSide, portName } from "./port-info";

/** What the player aims at. */
export type Target =
  | { kind: "port"; ref: PortRef }
  | { kind: "device"; deviceID: string }
  | { kind: "pc"; deviceID: string }
  /** The box of the panel on a desk, beside its ports. */
  | { kind: "deskPanel"; deskID: string }
  /** A port of it; `ref` is what a cord in it is really plugged into (null = nothing behind it). */
  | { kind: "deskPort"; deskID: string; port: number; ref: PortRef | null }
  /** Only with a device in the hands: where it would go. */
  | { kind: "slot"; rackID: string; u: number; sizeU: number; ok: boolean }
  | { kind: "top"; rackID: string };

/** Result of an action: what to tell the player ("" = nothing to say). */
export interface Outcome {
  ok: boolean;
  message: string;
}
const done = (message = ""): Outcome => ({ ok: true, message });
const refused = (message: string): Outcome => ({ ok: false, message });

export type Place = "slot" | "top" | "desk" | "loose";

export function placeOf(room: LabRoom, deviceID: string): Place {
  if (room.racks.some((rack) => rack.slots.some((slot) => slot.deviceID === deviceID))) return "slot";
  if (room.racks.some((rack) => rack.top.includes(deviceID))) return "top";
  return room.desks.some((desk) => desk.seats.some((seat) => seat.deviceID === deviceID || seat.vms?.includes(deviceID))) ? "desk" : "loose";
}

/** The room without devices that were deleted from the project meanwhile (e.g. in 2D). */
export function liveRoom(project: Project): LabRoom | null {
  const room = project.room;
  if (!room) return null;
  const ids = new Set(project.devices.map((device) => device.id));
  return {
    ...room,
    racks: room.racks.map((rack) => ({
      ...rack,
      slots: rack.slots.filter((slot) => ids.has(slot.deviceID)),
      top: rack.top.filter((id) => ids.has(id)),
    })),
    spares: room.spares.filter((id) => ids.has(id)),
  };
}

const heights = (project: Project) => {
  const byID = new Map(project.devices.map((device) => [device.id, unitHeight(device)]));
  return (id: string) => byID.get(id) ?? 1;
};

/**
 * The unit where a device of `sizeU` goes when the player aims at height `at` (in units from the top
 * of unit 1, e.g. 2.5 = the middle of unit 3). Snaps to a free place at most one unit away; otherwise
 * the aimed units are returned with `ok: false`.
 */
export function slotTarget(rack: Rack, at: number, sizeU: number, heightOf: (id: string) => number): { u: number; ok: boolean } {
  const clamp = (u: number) => Math.min(rack.heightU - sizeU + 1, Math.max(1, u));
  const exact = at - sizeU / 2 + 1; // the first unit when the device is centred on the aim
  const aimed = clamp(Math.round(exact));
  const free = freeSlots(rack, heightOf)
    .filter((run) => run.sizeU >= sizeU)
    .map((run) => Math.min(run.u + run.sizeU - sizeU, Math.max(run.u, aimed)))
    .sort((a, b) => Math.abs(a - exact) - Math.abs(b - exact))[0];
  return free !== undefined && Math.abs(free - aimed) <= 1 ? { u: free, ok: true } : { u: aimed, ok: false };
}

/** Devices of the project that stand nowhere in the room and fit into a rack. */
export function looseDevices(project: Project): Device[] {
  const room = project.room;
  return room ? project.devices.filter((device) => placeOf(room, device.id) === "loose" && isRackMountable(device)) : [];
}

/** Templates for the storage: rack devices only; the two-sided patch panel instead of the 2D one (cables do not pass that). */
export function rackTemplates(templates: DeviceTemplate[]): DeviceTemplate[] {
  return [patchPanel2s, ...templates.filter((t) => t.category !== "patch panel" && isRackMountable({ templateID: t.id, category: t.category }))];
}

export class Interaction {
  private _held: string | null = null;
  /** The cabled device that a second press of F takes out. */
  private armed: string | null = null;

  constructor(private readonly store: ProjectStoreAPI) {}

  /** The device in the hands. It is dropped when undo or 2D put it somewhere or deleted it. */
  get held(): Device | null {
    const { project } = this.store;
    const device = this._held ? project.devices.find((item) => item.id === this._held) : undefined;
    if (!device || !project.room || placeOf(project.room, device.id) !== "loose") {
      this._held = null;
      return null;
    }
    return device;
  }

  get pending(): PortRef | null {
    return this.store.pendingPort;
  }

  /** Aiming elsewhere withdraws the question whether to unplug the cables. */
  aimChanged(deviceID: string | null): void {
    if (deviceID !== this.armed) this.armed = null;
  }

  /** Where the held device would go at this height of the rack. */
  slotFor(rackID: string, at: number): Target | null {
    const held = this.held;
    const room = liveRoom(this.store.project);
    const rack = room?.racks.find((item) => item.id === rackID);
    if (!held || !rack) return null;
    const sizeU = unitHeight(held);
    return { kind: "slot", rackID, sizeU, ...slotTarget(rack, at, sizeU, heights(this.store.project)) };
  }

  /**
   * Takes a device out of a rack or from its top. Cables are unplugged only after a second press; the hidden
   * console cable behind the rack does not count, it just goes away (and comes back in `place`).
   */
  take(deviceID: string): Outcome {
    const { project } = this.store;
    const room = liveRoom(project);
    const device = project.devices.find((item) => item.id === deviceID);
    if (!room || !device) return refused("Zařízení už v projektu není.");
    const busy = this.busy();
    if (busy) return refused(busy);
    if (placeOf(room, deviceID) === "desk") return refused("Počítače na stolech se nepřenášejí.");
    const links = linksOfDevice(project, deviceID);
    const n = links.filter((link) => !isFixedConsoleLink(project, link)).length;
    if (n > 0 && this.armed !== deviceID) {
      this.armed = deviceID;
      return refused(
        `${device.hostname} má zapojeno ${n} ${plural(n, "kabel", "kabely", "kabelů")}. Stiskněte F znovu: ${n === 1 ? "odpojí se" : "odpojí se všechny"} a zařízení vezmete.`,
      );
    }
    this.armed = null;
    const outcome = this.step(() => {
      for (const link of links) this.store.removeLink(link.id);
      this.store.setRoom(takeFromRack(room, deviceID));
    });
    if (outcome.ok) this._held = deviceID;
    return outcome;
  }

  /** Takes a device that stands nowhere (from the storage). One already held goes back there. */
  hold(deviceID: string): Outcome {
    if (this.pending) return refused(cableFirst);
    this._held = deviceID;
    return this.held ? done() : refused("Zařízení už není volné.");
  }

  /** A new device from the catalog, straight into the hands; in the 2D diagram it goes below everything else. */
  create(template: DeviceTemplate): Outcome {
    if (this.pending) return refused(cableFirst);
    const at = { x: 120, y: Math.max(0, ...this.store.project.devices.map((device) => device.position.y)) + 200 };
    let id = "";
    const outcome = this.step(() => {
      id = this.store.addDeviceFromTemplate(template, at).id;
      const room = liveRoom(this.store.project)!;
      this.store.setRoom({ ...room, spares: [...room.spares, id] });
    });
    if (outcome.ok) this._held = id;
    return outcome;
  }

  /**
   * Puts the held device where the player aims (a slot or the top of a rack). In a slot the fixed console cable
   * behind the rack is plugged back: of the switch, or of every switch there when it is the panel that came back.
   */
  place(target: Target | null): Outcome {
    const held = this.held;
    const room = liveRoom(this.store.project);
    if (!held || !room) return refused("V ruce nic není.");
    if (target?.kind !== "slot" && target?.kind !== "top") return refused("Namiřte na volné místo ve skříni.");
    const wired: string[] = [];
    const outcome = this.step(() => {
      if (target.kind === "top") return this.store.setRoom(placeOnTop(room, target.rackID, held.id));
      const next = placeInRack(room, target.rackID, target.u, held.id, unitHeight(held), heights(this.store.project));
      this.store.setRoom(next);
      const ids = backPorts(held).length > 0 ? next.racks.find((rack) => rack.id === target.rackID)!.slots.map((slot) => slot.deviceID) : [held.id];
      for (const id of ids) {
        const device = this.store.project.devices.find((item) => item.id === id);
        const ends = device && consoleWiring(this.store.project, target.rackID, device);
        if (!ends) continue;
        this.store.connect(...ends, "console");
        wired.push(`${device.hostname} na portu ${resolveRef(this.store.project, ends[0])!.port.name.slice(1)}`);
      }
    });
    if (!outcome.ok) return outcome;
    this._held = null;
    return done(wired.length > 0 ? `Konzole je vzadu zapojená na panel: ${wired.join(", ")}.` : "");
  }

  /** First click starts a cable (type from the toolbar), the second one plugs it in. */
  clickPort(ref: PortRef): Outcome {
    if (this.held) return refused("Máte plné ruce. Nejdřív vložte zařízení do skříně, nebo ho odložte do skladu.");
    const from = this.pending;
    try {
      const result = this.store.clickPort(ref);
      const { project } = this.store;
      if (result.kind === "pending") return done(); // the line at the bottom shows where it starts
      if (result.kind === "cancelled") return done("Kabel zrušen.");
      return done(`Zapojeno: ${portName(project, from!)} → ${portName(project, ref)}`);
    } catch (error) {
      return refused(errorMessage(error));
    }
  }

  /** Pulls the cable out of the port. */
  unplug(ref: PortRef): Outcome {
    const link = linkAt(this.store.project, ref);
    if (!link) return refused("V portu žádný kabel není.");
    const outcome = this.step(() => this.store.removeLink(link.id));
    return outcome.ok ? done("Kabel odpojen.") : outcome;
  }

  /** Z, Esc or the right button: drops the cable; a held device stays in the storage. */
  cancel(): Outcome {
    if (this.pending) {
      this.store.cancelPendingPort();
      return done("Kabel zrušen.");
    }
    const held = this.held;
    this._held = null;
    return held ? done(`${held.hostname} je odložené ve skladu.`) : done();
  }

  private busy(): string {
    if (this.pending) return cableFirst;
    return this.held ? "V ruce už jedno zařízení držíte." : "";
  }

  /** Runs the edits as ONE undo step; an error leaves the project as it was. */
  private step(body: () => void): Outcome {
    this.store.beginUndoGroup();
    try {
      body();
    } catch (error) {
      this.store.cancelUndoGroup();
      return refused(errorMessage(error));
    }
    this.store.endUndoGroup();
    return done();
  }
}

const cableFirst = "Nejdřív dokončete rozdělaný kabel, nebo ho zrušte klávesou Z.";

// MARK: Stepping back (Z or Esc)

/**
 * Z without Cmd, Ctrl or Alt, or Esc. Z goes by the typed letter: on a Czech QWERTZ keyboard it sits on
 * the physical key "KeyY". The other letters of the room (WASD, F, X, C, I, E, O) are on the same keys there.
 */
export function isBackKey(event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean }): boolean {
  return !event.metaKey && !event.ctrlKey && !event.altKey && (event.key === "Escape" || event.key.toLowerCase() === "z");
}

/** What one press steps back from: the dialog, then the started cable, then the locked mouse. A held device stays. */
export function backStep(state: { dialog: boolean; cable: boolean; locked: boolean }): "dialog" | "cable" | "mouse" | null {
  return state.dialog ? "dialog" : state.cable ? "cable" : state.locked ? "mouse" : null;
}

// MARK: Hints

export type ActionID = "primary" | "grab" | "console" | "unplug" | "storage" | "cancel";

export interface Hint {
  /** Keys or "klik". */
  key: string;
  label: string;
  action?: ActionID;
}

/** What can be done now, for the line at the bottom of the screen. */
export function hintsFor(project: Project, hands: Interaction, target: Target | null, hasConsole: (id: string) => boolean): Hint[] {
  const hints: Hint[] = [];
  if (hands.held) {
    if (target?.kind === "slot" && target.ok) hints.push({ key: "F / klik", label: `vložit do ${target.rackID}, U${target.u}`, action: "grab" });
    else if (target?.kind === "slot") hints.push({ key: "", label: `U${target.u} je obsazené` });
    else if (target?.kind === "top") hints.push({ key: "F / klik", label: `odložit na ${target.rackID}`, action: "grab" });
    else hints.push({ key: "", label: "namiřte na skříň" });
    hints.push({ key: "X / pravé tl.", label: "do skladu", action: "cancel" }, { key: "Tab", label: "sklad", action: "storage" });
    return hints;
  }
  const { pending } = hands;
  const ref = target?.kind === "port" || target?.kind === "deskPort" ? target.ref : null;
  const far = pending && otherSide(project, pending);
  if (far) hints.push({ key: "", label: far });
  if (ref) {
    const used = !!linkAt(project, ref);
    if (!used) hints.push({ key: "klik", label: pending ? "zapojit kabel" : "začít kabel", action: "primary" });
    else if (!pending) hints.push({ key: "X", label: "odpojit kabel", action: "unplug" });
  } else if (target?.kind === "deskPanel") hints.push({ key: "klik", label: "porty panelu", action: "primary" });
  else if (target?.kind === "pc") hints.push({ key: "klik", label: "porty počítače", action: "primary" });
  if (pending) {
    hints.push({ key: "Z / pravé tl.", label: "zrušit kabel", action: "cancel" });
    return hints;
  }
  const deviceID = target?.kind === "port" ? target.ref.deviceID : target?.kind === "device" || target?.kind === "pc" ? target.deviceID : null;
  if (deviceID) {
    if (target?.kind !== "pc") hints.push({ key: "F", label: "vzít", action: "grab" });
    if (hasConsole(deviceID)) hints.push({ key: "C", label: target?.kind === "pc" ? "sednout k počítači" : "konzole", action: "console" });
  }
  hints.push({ key: "Tab", label: "sklad", action: "storage" });
  return hints;
}

/** Serial ports and network cards of a desk PC (no port on its front); the ports of its virtual switches are inside it. */
export function listedPorts(project: Project, deviceID: string): PortRef[] {
  const device = project.devices.find((item) => item.id === deviceID);
  const ports = device?.ports.filter((port) => !isVirtualPort(device, port) && (device.templateID !== "hyperv-host" || port.groupIndex === 0)) ?? [];
  return ports.map((port) => ({ deviceID, portID: port.id }));
}
