// Putting devices into the cabinets of the room and taking them out, shared by the 3D room and the 2D
// canvas, so both do the same with the fixed console cable behind the rack. Every call is one undo step
// (or part of an open one) and throws an Error with a Czech sentence, changing nothing, when it cannot.

import { backPorts, consoleWiring, isFixedConsoleLink } from "./desk-panel";
import type { Device, PortRef, Project } from "./model";
import { linksOfDevice } from "./project";
import { nearestFreeSlot, placeInRack, removeFromRoom, unitHeight, type LabRoom } from "./rack";
import type { ProjectStoreAPI } from "./store-api";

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

export const heightsOf = (project: Project) => {
  const byID = new Map(project.devices.map((device) => [device.id, unitHeight(device)]));
  return (id: string) => byID.get(id) ?? 1;
};

/** The cabinet with the device in one of its units. */
export const rackOf = (project: Project, deviceID: string) =>
  project.room?.racks.find((rack) => rack.slots.some((slot) => slot.deviceID === deviceID));

/**
 * Puts the device into unit `u` of the cabinet, wherever it was; its cables stay plugged in. The fixed console
 * cable goes away with a cabinet it leaves and is plugged into the panel of the new one: of the switch, or of
 * every switch there when the device is the panel. Returns the ends of the cables it plugged in.
 */
export function putInRack(store: ProjectStoreAPI, deviceID: string, rackID: string, u: number): [panel: PortRef, console: PortRef][] {
  return oneStep(store, () => {
    const device = need(store, deviceID);
    if (rackOf(store.project, deviceID)?.id !== rackID) dropFixedCables(store, deviceID);
    const next = placeInRack(needRoom(store), rackID, u, deviceID, unitHeight(device), heightsOf(store.project));
    store.setRoom(next);
    const ids = backPorts(device).length > 0 ? next.racks.find((rack) => rack.id === rackID)!.slots.map((slot) => slot.deviceID) : [deviceID];
    const wired: [PortRef, PortRef][] = [];
    for (const id of ids) {
      const ends = consoleWiring(store.project, rackID, need(store, id));
      if (!ends) continue;
      store.connect(...ends, "console");
      wired.push(ends);
    }
    return wired;
  });
}

export const noPlace = (rackID: string, sizeU: number) => `Ve skříni ${rackID} není ${sizeU} U volného místa.`;

/** A new device from the catalog straight into the cabinet; `u` null = it is full. */
export function addToRack(store: ProjectStoreAPI, templateID: string, { rackID, u }: { rackID: string; u: number | null }): Device {
  return oneStep(store, () => {
    // The logical view has no cabinets: there it goes below everything else.
    const lowest = Math.max(0, ...store.project.devices.map((device) => device.position.y));
    const device = store.addDevice(templateID, { x: 120, y: lowest + 200 });
    if (u === null) throw new Error(noPlace(rackID, unitHeight(device)));
    putInRack(store, device.id, rackID, u);
    return need(store, device.id);
  });
}

/** Takes the device out of the room to the point on the 2D canvas; only the fixed console cable goes away. */
export function takeOutOfRoom(store: ProjectStoreAPI, deviceID: string, at: { x: number; y: number }): void {
  oneStep(store, () => {
    const { position } = need(store, deviceID);
    dropFixedCables(store, deviceID);
    store.setRoom(removeFromRoom(needRoom(store), deviceID));
    store.drag([{ kind: "device", id: deviceID }], { x: at.x - position.x, y: at.y - position.y });
  });
}

/** The free place of the cabinet nearest to height `at` (see `nearestFreeSlot`); a device already there does not count. */
export function freePlace(project: Project, rackID: string, at: number, device: { id?: string; sizeU: number }): number | null {
  const rack = liveRoom(project)?.racks.find((item) => item.id === rackID);
  if (!rack) return null;
  return nearestFreeSlot({ ...rack, slots: rack.slots.filter((slot) => slot.deviceID !== device.id) }, at, device.sizeU, heightsOf(project));
}

function dropFixedCables(store: ProjectStoreAPI, deviceID: string): void {
  const { project } = store;
  for (const link of linksOfDevice(project, deviceID)) if (isFixedConsoleLink(project, link)) store.removeLink(link.id);
}

function need(store: ProjectStoreAPI, id: string): Device {
  const device = store.project.devices.find((item) => item.id === id);
  if (!device) throw new Error("Zařízení už v projektu není.");
  return device;
}

function needRoom(store: ProjectStoreAPI): LabRoom {
  const room = liveRoom(store.project);
  if (!room) throw new Error("Projekt nemá učebnu.");
  return room;
}

function oneStep<T>(store: ProjectStoreAPI, body: () => T): T {
  store.beginUndoGroup();
  let result: T;
  try {
    result = body();
  } catch (error) {
    store.cancelUndoGroup();
    throw error;
  }
  store.endUndoGroup();
  return result;
}
