// Model of the lab room (3D učebna): wall racks with U slots, outlet groups, desks and the fixed
// wiring outlet -> patch panel. Pure data and pure functions; the project keeps it in `Project.room`.

import type { DeviceCategory } from "./model";

/** Height of the wall racks in U (an estimate, to be checked on photos). */
export const defaultRackHeightU = 22;
/** Ports per patch panel side (the same number on the front and on the back). */
export const panelPortCount = 24;

export interface RackSlot {
  /** First occupied unit, 1 = top. The device occupies `u ... u + sizeU - 1`. */
  u: number;
  deviceID: string;
}

export interface Rack {
  id: string;
  wall: "north" | "south";
  /** Order from the left along the wall. */
  order: number;
  heightU: number;
  slots: RackSlot[];
  /** Loose devices lying on top of the rack. */
  top: string[];
}

/** The outlets of one desk ("PK7"). Group `i` belongs to desk `i`. */
export interface FloorBox {
  id: string;
  outlets: string[];
}

export interface Desk {
  id: string;
  x: number;
  z: number;
  rotation: number;
  seats: Seat[];
}

/** One place at a desk: the PC and the virtual machines running on it. From the left as the people sit. */
export interface Seat {
  outlet?: string;
  deviceID?: string;
  vms?: string[];
}

/** The fixed cable from an outlet to the BACK port `panelPort` of the panel in `rackID`. */
export interface OutletMapping {
  outlet: string;
  rackID: string;
  /** 1-based; the same number on the front and the back side. */
  panelPort: number;
  /**
   * The panel itself, for an outlet that does not end in the main panel of the rack (the second panel
   * of IDF70.6). Absent = the main panel, see `outletPanel` in desk-panel.ts.
   */
  panelDeviceID?: string;
  /** True while the mapping is a guess. */
  estimate: boolean;
}

export interface LabRoom {
  formatVersion: 1;
  presetID: string;
  racks: Rack[];
  floorBoxes: FloorBox[];
  desks: Desk[];
  outletMap: OutletMapping[];
  /** Devices that are in the project but in no slot (the inventory). */
  spares: string[];
}

// MARK: Heights

/** Height in U by template; everything else falls back to the category. */
export const unitHeightByTemplate: Record<string, number> = {
  "patch-panel-24-cat6a": 1,
  "patch-panel-24-cat6a-2s": 1,
  "netgear-fs726t": 1,
  "hp-procurve-2524": 1,
  "cisco-catalyst-2960-24": 1,
  "cisco-catalyst-2960-48": 1,
  "cisco-catalyst-3750-48ps": 1,
  "cisco-catalyst-3550-48": 1,
  "cisco-2811": 1,
  "dell-s3048-on": 1,
  "cisco-isr-4321": 1,
  "mikrotik-crs326-24g-2s": 1,
};

export const unitHeightByCategory: Partial<Record<DeviceCategory, number>> = { server: 2 };

export function unitHeight(device: { templateID: string; category: DeviceCategory }): number {
  return unitHeightByTemplate[device.templateID] ?? unitHeightByCategory[device.category] ?? 1;
}

/** Virtual machines and small desktop boxes: they have no 19" ears. */
const notRackMountable = new Set(["lab-pc", "hyperv-host", "hyperv-vswitch", "opnsense-vm", "mikrotik-hap-lite", "ubiquiti-edgerouter-x"]);

/** Whether the device may stand in a rack (or lie on top of one). `id` of a template = `templateID` of a device. */
export function isRackMountable(device: { templateID: string; category: DeviceCategory }): boolean {
  return device.category !== "AP" && device.category !== "PC" && !notRackMountable.has(device.templateID);
}

// MARK: Operations (pure: they return a new room)

type Heights = (deviceID: string) => number;

/** Free runs of units in the rack, top to bottom. */
export function freeSlots(rack: Rack, heightOf: Heights): { u: number; sizeU: number }[] {
  const used = new Array<boolean>(rack.heightU + 2).fill(false);
  for (const slot of rack.slots) {
    for (let i = 0; i < heightOf(slot.deviceID); i++) used[slot.u + i] = true;
  }
  const result: { u: number; sizeU: number }[] = [];
  for (let u = 1; u <= rack.heightU; u++) {
    if (used[u]) continue;
    const last = result[result.length - 1];
    if (last && last.u + last.sizeU === u) last.sizeU += 1;
    else result.push({ u, sizeU: 1 });
  }
  return result;
}

/**
 * First unit of the free place nearest to height `at` for a device of `sizeU`; null when the rack has none.
 * `at` is in units from the top of unit 1 (2.5 = the middle of unit 3), the device is centred on it.
 */
export function nearestFreeSlot(rack: Rack, at: number, sizeU: number, heightOf: Heights): number | null {
  const exact = at - sizeU / 2 + 1;
  const free = freeSlots(rack, heightOf)
    .filter((run) => run.sizeU >= sizeU)
    .map((run) => Math.min(run.u + run.sizeU - sizeU, Math.max(run.u, Math.round(exact))))
    .sort((a, b) => Math.abs(a - exact) - Math.abs(b - exact));
  return free[0] ?? null;
}

/** Removes the device from every slot, rack top and the inventory. */
export function removeFromRoom(room: LabRoom, deviceID: string): LabRoom {
  return {
    ...room,
    racks: room.racks.map((rack) => ({
      ...rack,
      slots: rack.slots.filter((slot) => slot.deviceID !== deviceID),
      top: rack.top.filter((id) => id !== deviceID),
    })),
    spares: room.spares.filter((id) => id !== deviceID),
  };
}

/**
 * Puts the device into units `u ... u + sizeU - 1` of the rack (it is moved when already in the room).
 * `heightOf` gives the height of the devices already in the rack, for the collision check.
 * Throws an Error with a Czech sentence for an unknown rack, a range outside the rack or a collision.
 */
export function placeInRack(
  room: LabRoom,
  rackID: string,
  u: number,
  deviceID: string,
  sizeU: number,
  heightOf: Heights,
): LabRoom {
  const target = room.racks.find((rack) => rack.id === rackID);
  if (!target) throw new Error(`Skříň ${rackID} neexistuje.`);
  if (!Number.isInteger(u) || !Number.isInteger(sizeU) || u < 1 || sizeU < 1 || u + sizeU - 1 > target.heightU) {
    throw new Error(`Zařízení (${sizeU} U) se od pozice ${u} do skříně ${rackID} (${target.heightU} U) nevejde.`);
  }
  const base = removeFromRoom(room, deviceID);
  const rack = base.racks.find((item) => item.id === rackID)!;
  for (const slot of rack.slots) {
    if (u < slot.u + heightOf(slot.deviceID) && slot.u < u + sizeU) {
      throw new Error(`Ve skříni ${rackID} je od pozice ${slot.u} obsazeno.`);
    }
  }
  return {
    ...base,
    racks: base.racks.map((item) =>
      item === rack ? { ...item, slots: [...item.slots, { u, deviceID }].sort((a, b) => a.u - b.u) } : item,
    ),
  };
}

/** Lays the device on top of the rack, above those already there (it is moved when already in the room). */
export function placeOnTop(room: LabRoom, rackID: string, deviceID: string): LabRoom {
  if (!room.racks.some((rack) => rack.id === rackID)) throw new Error(`Skříň ${rackID} neexistuje.`);
  const base = removeFromRoom(room, deviceID);
  return { ...base, racks: base.racks.map((rack) => (rack.id === rackID ? { ...rack, top: [...rack.top, deviceID] } : rack)) };
}

/** The device leaves its slot (or the rack top) and goes to the inventory. */
export function takeFromRack(room: LabRoom, deviceID: string): LabRoom {
  const base = removeFromRoom(room, deviceID);
  return { ...base, spares: [...base.spares, deviceID] };
}

// MARK: Validation

/** Problems of the room as Czech sentences; empty when it is consistent. */
export function validateRoom(room: LabRoom, deviceIDs: ReadonlySet<string>, heightOf: Heights): string[] {
  const issues: string[] = [];
  const seenRacks = new Set<string>();
  const seenDevices = new Set<string>();
  const place = (id: string, where: string) => {
    if (!deviceIDs.has(id)) issues.push(`${where}: zařízení ${id} v projektu není.`);
    if (seenDevices.has(id)) issues.push(`${where}: zařízení ${id} je v místnosti víckrát.`);
    seenDevices.add(id);
  };
  for (const rack of room.racks) {
    if (seenRacks.has(rack.id)) issues.push(`Skříň ${rack.id} je v místnosti víckrát.`);
    seenRacks.add(rack.id);
    const owner = new Array<string | undefined>(rack.heightU + 2);
    for (const slot of rack.slots) {
      place(slot.deviceID, `Skříň ${rack.id}`);
      const size = heightOf(slot.deviceID);
      if (slot.u < 1 || slot.u + size - 1 > rack.heightU) {
        issues.push(`Skříň ${rack.id}: zařízení ${slot.deviceID} (${size} U od ${slot.u}) přesahuje skříň.`);
        continue;
      }
      for (let i = 0; i < size; i++) {
        const other = owner[slot.u + i];
        if (other !== undefined && other !== slot.deviceID) {
          issues.push(`Skříň ${rack.id}: zařízení ${slot.deviceID} a ${other} se překrývají na pozici ${slot.u + i}.`);
        }
        owner[slot.u + i] = slot.deviceID;
      }
    }
    for (const id of rack.top) place(id, `Skříň ${rack.id} (nahoře)`);
  }
  for (const id of room.spares) place(id, "Inventář");
  const outlets = new Set(room.floorBoxes.flatMap((box) => box.outlets));
  const seenPorts = new Set<string>();
  const seenOutlets = new Set<string>();
  for (const map of room.outletMap) {
    if (!outlets.has(map.outlet)) issues.push(`Zásuvka ${map.outlet} není v žádné podlahové krabici.`);
    if (seenOutlets.has(map.outlet)) issues.push(`Zásuvka ${map.outlet} je namapovaná víckrát.`);
    seenOutlets.add(map.outlet);
    if (!seenRacks.has(map.rackID)) issues.push(`Zásuvka ${map.outlet}: skříň ${map.rackID} neexistuje.`);
    if (!Number.isInteger(map.panelPort) || map.panelPort < 1 || map.panelPort > panelPortCount) {
      issues.push(`Zásuvka ${map.outlet}: port ${map.panelPort} panelu neexistuje.`);
    }
    const key = `${map.rackID}/${map.panelDeviceID ?? "main"}/${map.panelPort}`;
    if (seenPorts.has(key)) issues.push(`Zadní port ${map.panelPort} panelu ${map.rackID} je obsazen víckrát.`);
    seenPorts.add(key);
  }
  return issues;
}
