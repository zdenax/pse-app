// What a port or a floor outlet is connected to, as data and as Czech text for the 3D room.
// An outlet is not a device: plugging into it means plugging into the BACK port B_N of the patch
// panel its fixed cable ends in (`LabRoom.outletMap`).

import type { Device, Link, PortRef, Project } from "../core/model";
import type { OutletMapping } from "../core/rack";
import { linkAt, otherEnd, resolveRef } from "../core/project";
import { cableName, connectorName } from "../ui/czech";

/** The back ports of a two-sided patch panel (empty for anything else). */
function backPorts(device: Device) {
  return device.category === "patch panel" ? device.ports.filter((port) => port.groupIndex === 1) : [];
}

/**
 * The panel the fixed wiring of the rack ends in: the topmost two-sided one, but a panel that
 * already has cables at the back keeps the role when another one is put above it.
 */
function wiredPanel(project: Project, rackID: string): Device | undefined {
  const rack = project.room?.racks.find((item) => item.id === rackID);
  const panels = (rack?.slots ?? []).flatMap((slot) => {
    const device = project.devices.find((item) => item.id === slot.deviceID);
    return device && backPorts(device).length > 0 ? [device] : [];
  });
  return panels.find((panel) => backPorts(panel).some((port) => linkAt(project, { deviceID: panel.id, portID: port.id }))) ?? panels[0];
}

export interface OutletTarget {
  mapping: OutletMapping;
  /** The back port of the panel; null when the rack has no two-sided patch panel (it was taken out). */
  ref: PortRef | null;
}

export function outletTarget(project: Project, outlet: string): OutletTarget | null {
  const mapping = project.room?.outletMap.find((item) => item.outlet === outlet);
  if (!mapping) return null;
  const panel = wiredPanel(project, mapping.rackID);
  const port = panel && backPorts(panel)[mapping.panelPort - 1];
  return { mapping, ref: panel && port ? { deviceID: panel.id, portID: port.id } : null };
}

/** The outlet behind a port of a patch panel (front F_N or back B_N), with the floor box it is in. */
export function outletBehind(project: Project, ref: PortRef): { outlet: string; boxID: string; index: number } | null {
  const room = project.room;
  const found = room && resolveRef(project, ref);
  if (!found || backPorts(found.device).length === 0) return null;
  const rack = room.racks.find((item) => item.slots.some((slot) => slot.deviceID === found.device.id));
  if (!rack || wiredPanel(project, rack.id)?.id !== found.device.id) return null;
  const number = found.device.ports.filter((port) => port.groupIndex === found.port.groupIndex).indexOf(found.port) + 1;
  const mapping = room.outletMap.find((item) => item.rackID === rack.id && item.panelPort === number);
  const box = mapping && room.floorBoxes.find((item) => item.outlets.includes(mapping.outlet));
  return mapping && box ? { outlet: mapping.outlet, boxID: box.id, index: box.outlets.indexOf(mapping.outlet) } : null;
}

/** True for the back side of a two-sided panel: it is reached through a floor outlet only. */
export function isBackPort(project: Project, ref: PortRef): boolean {
  const found = resolveRef(project, ref);
  return !!found && backPorts(found.device).includes(found.port);
}

/** "IDF70.2-SW1 Fa0/3", or "zásuvka 70.17" for the back port behind an outlet. */
export function portName(project: Project, ref: PortRef): string {
  const found = resolveRef(project, ref);
  if (!found) return "?";
  const outlet = isBackPort(project, ref) ? outletBehind(project, ref) : null;
  return outlet ? `zásuvka ${outlet.outlet}` : `${found.device.hostname} ${found.port.name}`;
}

function cableLine(project: Project, ref: PortRef, link: Link | undefined, live: ReadonlySet<string>): string {
  if (!link) return "volný";
  const far = otherEnd(link, ref);
  const passive = resolveRef(project, ref)?.device.category === "patch panel";
  const state = passive ? "" : live.has(`${ref.deviceID}|${ref.portID}`) ? ", linka běží" : ", linka neběží";
  return `→ ${far ? portName(project, far) : "?"} (${cableName(link.cableType).toLowerCase()} kabel${state})`;
}

/** The tooltip of a port: name, kind, what is plugged in, and for a panel the outlet behind it. */
export function portLines(project: Project, ref: PortRef, live: ReadonlySet<string>): string[] {
  const found = resolveRef(project, ref);
  if (!found) return [];
  const { device, port } = found;
  const kind = [connectorName(port.connector), port.speed].filter(Boolean).join(", ");
  const lines = [`${device.hostname} · ${port.name}`, `${kind} · ${cableLine(project, ref, linkAt(project, ref), live)}`];
  if (port.adminDown) lines.push("vypnutý (shutdown)");
  const behind = outletBehind(project, ref);
  if (behind) {
    const back = outletTarget(project, behind.outlet)?.ref;
    const link = back && linkAt(project, back);
    const far = link && otherEnd(link, back);
    lines.push(`vede do zásuvky ${behind.outlet} (${behind.boxID})${far ? `, tam je ${portName(project, far)}` : ", nic v ní není"}`);
  }
  return lines;
}

/** "70.17 → IDF70.2 port 1" and whether something is plugged in. */
export function outletLines(project: Project, outlet: string): string[] {
  const target = outletTarget(project, outlet);
  if (!target) return [`Zásuvka ${outlet}`, "nikam nevede"];
  const title = `${outlet} → ${target.mapping.rackID} port ${target.mapping.panelPort}`;
  if (!target.ref) return [title, "ve skříni není patch panel"];
  const link = linkAt(project, target.ref);
  const far = link && otherEnd(link, target.ref);
  return [title, far ? `zapojeno: ${portName(project, far)}` : "volná"];
}
