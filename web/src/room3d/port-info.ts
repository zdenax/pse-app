// What a port or an outlet on a desk is connected to, as data and as Czech text for the 3D room.
// An outlet is not a device: plugging into it means plugging into the BACK port B_N of the patch
// panel its fixed cable ends in (`LabRoom.outletMap`).

import { backPorts, deskPanelPorts, outletPanel, outletTarget, seatOfPanelPort, type DeskPanelPort } from "../core/desk-panel";
import type { Link, PortRef, Project } from "../core/model";
import { linkAt, otherEnd, resolveRef } from "../core/project";
import { cableName, connectorName } from "../ui/czech";

/** The outlet behind a port of a patch panel (front F_N or back B_N), with the outlet group (the desk) it is in. */
export function outletBehind(project: Project, ref: PortRef): { outlet: string; boxID: string; index: number } | null {
  const room = project.room;
  const found = room && resolveRef(project, ref);
  if (!found || backPorts(found.device).length === 0) return null;
  const rack = room.racks.find((item) => item.slots.some((slot) => slot.deviceID === found.device.id));
  if (!rack) return null;
  const number = found.device.ports.filter((port) => port.groupIndex === found.port.groupIndex).indexOf(found.port) + 1;
  const mapping = room.outletMap.find((item) => item.rackID === rack.id && item.panelPort === number && outletPanel(project, item)?.id === found.device.id);
  const box = mapping && room.floorBoxes.find((item) => item.outlets.includes(mapping.outlet));
  return mapping && box ? { outlet: mapping.outlet, boxID: box.id, index: box.outlets.indexOf(mapping.outlet) } : null;
}

/** True for the back side of a two-sided panel: it is reached through an outlet only. */
export function isBackPort(project: Project, ref: PortRef): boolean {
  const found = resolveRef(project, ref);
  return !!found && backPorts(found.device).includes(found.port);
}

/** "IDF70.2-SW1 Fa0/3", or "zásuvka 70.101" for the back port behind an outlet. */
export function portName(project: Project, ref: PortRef): string {
  const found = resolveRef(project, ref);
  if (!found) return "?";
  const outlet = isBackPort(project, ref) ? outletBehind(project, ref) : null;
  return outlet ? `zásuvka ${outlet.outlet}` : `${found.device.hostname} ${found.port.name}`;
}

function cableLine(project: Project, ref: PortRef, link: Link | undefined, live: ReadonlySet<string>): string {
  if (!link) return "volný";
  const far = otherEnd(link, ref);
  const near = resolveRef(project, ref);
  // No "link" on a panel and on a serial line.
  const passive = near?.device.category === "patch panel" || near?.port.connector === "console";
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
  } else if (device.category === "patch panel") {
    // Fixed wiring without an outlet: the consoles of the switches on F22...F24.
    const back = backPorts(device)[device.ports.filter((item) => item.groupIndex === 0).indexOf(port)];
    const backRef = back && { deviceID: device.id, portID: back.id };
    const link = backRef && linkAt(project, backRef);
    const far = link && otherEnd(link, backRef);
    if (far) lines.push(`vzadu pevně zapojeno: ${portName(project, far)}`);
    else lines.push("vzadu nic zapojeno není");
  }
  return lines;
}

/** "70.101 → IDF70.1 port 17" and whether something is plugged in. */
export function outletLines(project: Project, outlet: string): string[] {
  const target = outletTarget(project, outlet);
  if (!target) return [`Zásuvka ${outlet}`, "nikam nevede"];
  const title = `${outlet} → ${target.mapping.rackID} port ${target.mapping.panelPort}`;
  if (!target.ref) return [title, "ve skříni není patch panel"];
  const link = linkAt(project, target.ref);
  const far = link && otherEnd(link, target.ref);
  return [title, far ? `zapojeno: ${portName(project, far)}` : "volná"];
}

// MARK: Panel on a desk

/** "stůl S6 (PK7)" or "katedra (PK1)": desk `i` has outlet group `i`. */
export function deskName(project: Project, deskID: string): string {
  const room = project.room;
  const index = room?.desks.findIndex((desk) => desk.id === deskID) ?? -1;
  if (!room || index < 0) return `stůl ${deskID}`;
  const name = room.desks[index].rotation === 180 ? "katedra" : `stůl ${deskID}`;
  return room.floorBoxes[index] ? `${name} (${room.floorBoxes[index].id})` : name;
}

/** Title and state of a port of the desk panel; without a target the second line says why nothing can be plugged in. */
export function deskPortLines(project: Project, deskID: string, port: DeskPanelPort): [string, string] {
  if (port.kind === "outlet") {
    const [title, state] = outletLines(project, port.label);
    return [title, state];
  }
  const found = port.target && resolveRef(project, port.target);
  if (found) {
    const link = linkAt(project, port.target!);
    const far = link && otherEnd(link, port.target!);
    return [`${port.label} – ${found.device.hostname}`, far ? `zapojeno: ${portName(project, far)}` : "volný"];
  }
  const seat = project.room?.desks.find((desk) => desk.id === deskID)?.seats[seatOfPanelPort(port.port) ?? 2];
  const missing = seat && !project.devices.some((device) => device.id === seat.deviceID);
  return [`Port ${port.port}`, missing ? "počítač z tohoto místa v projektu není" : "na tento port není nic vyvedené"];
}

/** Ports of the desk panel as rows of the port picker; blank ones are left out. */
export function deskPanelRows(project: Project, deskID: string): { port: DeskPanelPort; lines: [string, string] }[] {
  return deskPanelPorts(project, deskID)
    .filter((port) => port.kind !== "empty")
    .map((port) => ({ port, lines: deskPortLines(project, deskID, port) }));
}

/** Where the fixed cable of an outlet comes out at its other side, for the player walking there with a cable; null for other ports. */
export function otherSide(project: Project, ref: PortRef): string | null {
  const behind = outletBehind(project, ref);
  const mapping = behind && project.room?.outletMap.find((item) => item.outlet === behind.outlet);
  if (!behind || !mapping) return null;
  if (isBackPort(project, ref)) {
    const second = mapping.panelDeviceID ? `panel ${resolveRef(project, ref)!.device.hostname.replace(`${mapping.rackID}-`, "")}, ` : "";
    return `V racku: ${mapping.rackID}, ${second}port ${mapping.panelPort}`;
  }
  const desk = project.room!.desks[project.room!.floorBoxes.findIndex((box) => box.id === behind.boxID)];
  return desk ? `Na stole: ${behind.outlet}, ${deskName(project, desk.id)}` : null;
}
