// The fixed wiring of the room as pure functions: the outlet -> its back port on the patch panel of a
// cabinet, and the 24-port panel on every desk. The desk panel is NOT a device: each of its ports stands
// for a port somewhere else (the PC at the desk, or the back of a panel in a cabinet), because that is
// where it is wired. A patch cord on it is therefore an ordinary `Link` between the two targets.

import { labPCID } from "./lab-pc";
import type { Device, PortRef, Project } from "./model";
import { linkAt, panelSides } from "./project";
import { panelPortCount, type OutletMapping } from "./rack";

/** The back ports of a two-sided patch panel (empty for anything else). */
export function backPorts(device: Device) {
  return panelSides(device)?.back ?? [];
}

/**
 * The panel the outlet ends in. `panelDeviceID` names it directly; otherwise it is the main panel of the
 * rack: the topmost two-sided one no outlet names, but a panel that already has cables at the back keeps
 * the role when another one is put above it.
 */
export function outletPanel(project: Project, mapping: OutletMapping): Device | undefined {
  const { room } = project;
  const slots = room?.racks.find((rack) => rack.id === mapping.rackID)?.slots ?? [];
  const panels = slots.flatMap((slot) => {
    const device = project.devices.find((item) => item.id === slot.deviceID);
    return device && backPorts(device).length > 0 ? [device] : [];
  });
  if (mapping.panelDeviceID !== undefined) return panels.find((panel) => panel.id === mapping.panelDeviceID);
  const named = new Set(room?.outletMap.map((item) => item.panelDeviceID));
  const own = panels.filter((panel) => !named.has(panel.id));
  return own.find((panel) => backPorts(panel).some((port) => linkAt(project, { deviceID: panel.id, portID: port.id }))) ?? own[0];
}

export interface OutletTarget {
  mapping: OutletMapping;
  /** The back port of the panel; null when the panel is not in the rack (it was taken out). */
  ref: PortRef | null;
}

export function outletTarget(project: Project, outlet: string): OutletTarget | null {
  const mapping = project.room?.outletMap.find((item) => item.outlet === outlet);
  if (!mapping) return null;
  const panel = outletPanel(project, mapping);
  const port = panel && backPorts(panel)[mapping.panelPort - 1];
  return { mapping, ref: panel && port ? { deviceID: panel.id, portID: port.id } : null };
}

// MARK: Panel on the desk

export interface DeskPanelPort {
  /** 1...24, from the left as seen by the people at the desk. */
  port: number;
  /** "70.101", "COM1", ... or "" for an empty port. */
  label: string;
  kind: "outlet" | "pc" | "empty";
  /** What a cord plugged in here is really plugged into. Missing for an empty port and for an outlet whose panel is not in the rack. */
  target?: PortRef;
}

const pcLabels = ["COM1", "COM2", "LAN1", "LAN2"];
/** Port names of the PC behind the four desk panel ports; a PC from an older project has no serial ports. */
const pcPortNames: Record<string, (string | null)[]> = {
  [labPCID]: pcLabels,
  "hyperv-host": [null, null, "NIC Internet", "NIC Rack"],
};
/** First panel port of the left PC, of the outlets and of the right PC. ESTIMATE: the labels on the real panel were not read. */
const firstPort = { left: 1, outlets: 5, right: 21 };
const maxOutlets = firstPort.right - firstPort.outlets;

/** Ports 1...24 of the panel on the desk; empty for an unknown desk. */
export function deskPanelPorts(project: Project, deskID: string): DeskPanelPort[] {
  const index = project.room?.desks.findIndex((desk) => desk.id === deskID) ?? -1;
  if (index < 0) return [];
  const { desks, floorBoxes } = project.room!;
  const ports = Array.from({ length: panelPortCount }, (_, i): DeskPanelPort => ({ port: i + 1, label: "", kind: "empty" }));
  floorBoxes[index]?.outlets.slice(0, maxOutlets).forEach((outlet, i) => {
    const target = outletTarget(project, outlet)?.ref;
    ports[firstPort.outlets - 1 + i] = { port: firstPort.outlets + i, label: outlet, kind: "outlet", ...(target ? { target } : {}) };
  });
  [firstPort.left, firstPort.right].forEach((first, seat) => {
    const pc = project.devices.find((device) => device.id === desks[index].seats[seat]?.deviceID);
    pcLabels.forEach((label, i) => {
      const name = pc && pcPortNames[pc.templateID]?.[i];
      const port = name ? pc.ports.find((item) => item.name === name) : undefined;
      if (pc && port) ports[first - 1 + i] = { port: first + i, label, kind: "pc", target: { deviceID: pc.id, portID: port.id } };
    });
  });
  return ports;
}
