// The fixed wiring of the room as pure functions: the outlet -> its back port on the patch panel of a
// cabinet, and the 24-port panel on every desk. The desk panel is NOT a device: each of its ports stands
// for a port somewhere else (the PC at the desk, or the back of a panel in a cabinet), because that is
// where it is wired. A patch cord on it is therefore an ordinary `Link` between the two targets.

import { labPCID } from "./lab-pc";
import type { Device, Link, PortRef, Project } from "./model";
import { linkAt, panelSides } from "./project";
import { panelPortCount, type OutletMapping } from "./rack";

/** The back ports of a two-sided patch panel (empty for anything else). */
export function backPorts(device: Device) {
  return panelSides(device)?.back ?? [];
}

/**
 * The main panel of the rack: the topmost two-sided one no outlet names, but a panel that already has
 * cables at the back keeps the role when another one is put above it.
 */
export function mainPanel(project: Project, rackID: string): Device | undefined {
  const named = new Set(project.room?.outletMap.map((item) => item.panelDeviceID));
  const own = rackPanels(project, rackID).filter((panel) => !named.has(panel.id));
  return own.find((panel) => backPorts(panel).some((port) => linkAt(project, { deviceID: panel.id, portID: port.id }))) ?? own[0];
}

function rackPanels(project: Project, rackID: string): Device[] {
  const slots = project.room?.racks.find((rack) => rack.id === rackID)?.slots ?? [];
  return slots.flatMap((slot) => {
    const device = project.devices.find((item) => item.id === slot.deviceID);
    return device && backPorts(device).length > 0 ? [device] : [];
  });
}

/** The panel the outlet ends in: the one `panelDeviceID` names, otherwise the main panel of the rack. */
export function outletPanel(project: Project, mapping: OutletMapping): Device | undefined {
  if (mapping.panelDeviceID === undefined) return mainPanel(project, mapping.rackID);
  return rackPanels(project, mapping.rackID).find((panel) => panel.id === mapping.panelDeviceID);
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

// MARK: Consoles of the switches

/** Ports of the main panel with the console of SW1, SW2 and SW3 at the back. */
export const consolePanelPorts = [24, 23, 22];

/** The hidden cable behind a rack between a console and the back of a panel (the back ports of outlets end at the desks). */
export function isFixedConsoleLink(project: Project, link: Link): boolean {
  return [[link.a, link.b], [link.b, link.a]].some(([at, far]) => {
    const panel = project.devices.find((device) => device.id === at.deviceID);
    const number = panel ? backPorts(panel).findIndex((port) => port.id === at.portID) + 1 : 0;
    const port = project.devices.find((device) => device.id === far.deviceID)?.ports.find((item) => item.id === far.portID);
    return consolePanelPorts.includes(number) && port?.connector === "console" && !outletOfPort(project, panel!.id, number);
  });
}

/** The outlet wired to port `number` of the panel. */
function outletOfPort(project: Project, panelID: string, number: number): OutletMapping | undefined {
  return project.room?.outletMap.find((item) => item.panelPort === number && outletPanel(project, item)?.id === panelID);
}

/**
 * The fixed console cable of a switch standing in the rack: from its Console port to a free back port of the
 * main panel, "SWn" to its own port when that one is free. Null when there is nothing to connect. Only Cisco
 * switches: they have the console at the back, everything else in the lab has it on the front.
 */
export function consoleWiring(project: Project, rackID: string, device: Device): [panel: PortRef, console: PortRef] | null {
  const panel = mainPanel(project, rackID);
  const port = device.ports.find((item) => item.connector === "console");
  if (!panel || !port || device.vendor !== "Cisco" || !device.category.includes("switch")) return null;
  const console = { deviceID: device.id, portID: port.id };
  if (linkAt(project, console)) return null;
  const free = consolePanelPorts.filter(
    (n) => !outletOfPort(project, panel.id, n) && !linkAt(project, { deviceID: panel.id, portID: backPorts(panel)[n - 1].id }),
  );
  const own = consolePanelPorts[Number(/SW(\d)$/.exec(device.hostname)?.[1]) - 1];
  const number = free.includes(own) ? own : free[0];
  return number === undefined ? null : [{ deviceID: panel.id, portID: backPorts(panel)[number - 1].id }, console];
}

/**
 * What the label strip of a two-sided panel says above ports 1...24, read from the wiring, so it is always
 * true: the outlet, the switch whose console is behind the port, the school backbone above 1...4. "" = no
 * label, null = a blank cover instead of a socket (the rest of a panel that only serves named outlets).
 */
export function panelLabels(project: Project, panel: Device): (string | null)[] {
  const room = project.room;
  const rack = room?.racks.find((item) => item.slots.some((slot) => slot.deviceID === panel.id));
  if (!room || !rack) return backPorts(panel).map(() => "");
  const own = room.outletMap.filter((item) => item.panelDeviceID === panel.id);
  const main = own.length === 0 && mainPanel(project, rack.id)?.id === panel.id;
  const mapped = main ? room.outletMap.filter((item) => item.rackID === rack.id && item.panelDeviceID === undefined) : own;
  const outlets = new Map(mapped.map((item) => [item.panelPort, item.rackID === rack.id ? item.outlet : ""]));
  const front = panelSides(panel)?.front ?? [];
  return backPorts(panel).map((port, i) => {
    const outlet = outlets.get(i + 1);
    if (outlet !== undefined) return outlet;
    const link = linkAt(project, { deviceID: panel.id, portID: port.id });
    if (link) {
      const far = link.a.portID === port.id && link.a.deviceID === panel.id ? link.b : link.a;
      const name = project.devices.find((device) => device.id === far.deviceID)?.hostname ?? "";
      return name.startsWith(`${rack.id}-`) ? name.slice(rack.id.length + 1) : name;
    }
    if (own.length > 0 && !linkAt(project, { deviceID: panel.id, portID: front[i].id })) return null;
    return main && i < 4 ? `IDF7.${i + 1}` : ""; // ESTIMATE: the backbone labels were not readable
  });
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

const pcLabels = ["Rack", "COM1", "COM2", "COM3"];
/**
 * Port names of the PC behind the four desk panel ports; a PC from an older project has no serial ports. The
 * card for the Internet is not on the panel, it has its own cable to the school network.
 */
const pcPortNames: Record<string, (string | null)[]> = {
  [labPCID]: ["LAN2", "COM1", "COM2", "COM3"],
  "hyperv-host": ["NIC Rack", null, null, null],
};
/** First panel port of the outlets and of the two PCs, from photos of the real panel. ESTIMATE: 17...20 is the left PC. */
const firstPort = { outlets: 1, left: 17, right: 21 };
const maxOutlets = firstPort.left - firstPort.outlets;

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

/** The seat (0 = left, 1 = right) whose PC belongs to the port; null for the outlets. */
export const seatOfPanelPort = (port: number): 0 | 1 | null => (port >= firstPort.right ? 1 : port >= firstPort.left ? 0 : null);

const deskPortsByTarget = new WeakMap<Project, Map<string, { deskID: string; port: number }>>();

/** The port of a desk panel that stands for `ref`: a COM or LAN port of a PC, or the back port behind an outlet. */
export function deskPortOf(project: Project, ref: PortRef): { deskID: string; port: number } | null {
  let byTarget = deskPortsByTarget.get(project);
  if (!byTarget) {
    byTarget = new Map();
    for (const desk of project.room?.desks ?? []) {
      for (const { port, target } of deskPanelPorts(project, desk.id)) {
        if (target) byTarget.set(`${target.deviceID}|${target.portID}`, { deskID: desk.id, port });
      }
    }
    deskPortsByTarget.set(project, byTarget);
  }
  return byTarget.get(`${ref.deviceID}|${ref.portID}`) ?? null;
}
