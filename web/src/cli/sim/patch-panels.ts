// Pass-through patch panels for the simulation: a panel with two port groups of the same size
// (front, back) connects front port N to back port N. `collapsePatchPanels` replaces every cable
// path `X - panel.front N ... panel.back N - Y` (also through several panels) by one virtual link
// `X - Y`, so the simulator needs no idea of panels. Panels with one group stay isolated, as before.

import type { Link, LinkStatus, PortRef, Project } from "../../core/model";
import { panelSides } from "../../core/project";

const key = (ref: PortRef) => `${ref.deviceID}|${ref.portID}`;

/** Port key -> the port on the other side of the same two-sided panel. */
export function panelPartners(project: Project): ReadonlyMap<string, PortRef> {
  const partner = new Map<string, PortRef>();
  for (const device of project.devices) {
    const sides = panelSides(device);
    sides?.front.forEach((port, i) => {
      partner.set(`${device.id}|${port.id}`, { deviceID: device.id, portID: sides.back[i].id });
      partner.set(`${device.id}|${sides.back[i].id}`, { deviceID: device.id, portID: port.id });
    });
  }
  return partner;
}

/** Port key -> the (first) cable plugged into it. */
export function cablesByPort(project: Project): ReadonlyMap<string, Link> {
  const byPort = new Map<string, Link>();
  for (const link of project.links) {
    for (const end of [link.a, link.b]) if (!byPort.has(key(end))) byPort.set(key(end), link);
  }
  return byPort;
}

export interface CablePath {
  /** The cables on the way, the one plugged into the start first; empty when nothing is plugged in. */
  links: Link[];
  /** The far end, or with `open` the panel port where the path stops because nothing is plugged into it. */
  end: PortRef;
  open: boolean;
}

/** Follows the cable plugged into `start` (by default the one in `byPort`) through any number of panels. */
export function followCable(
  start: PortRef,
  partner: ReadonlyMap<string, PortRef>,
  byPort: ReadonlyMap<string, Link>,
  first: Link | undefined = byPort.get(key(start)),
): CablePath {
  const links: Link[] = [];
  let near = start;
  let link = first;
  while (link && !links.includes(link)) {
    links.push(link);
    const far = key(link.a) === key(near) ? link.b : link.a;
    const back = partner.get(key(far));
    if (!back) return { links, end: far, open: false };
    near = back;
    link = byPort.get(key(near));
  }
  return { links, end: near, open: true };
}

/** The project for the simulator; the same object when it has no two-sided panel. */
export function collapsePatchPanels(project: Project): Project {
  const partner = panelPartners(project);
  if (partner.size === 0) return project;

  const byPort = cablesByPort(project);
  const consumed = new Set<string>();
  const links: Link[] = [];
  for (const link of project.links) {
    if (consumed.has(link.id)) continue;
    const aPanel = partner.has(key(link.a));
    const bPanel = partner.has(key(link.b));
    if (!aPanel && !bPanel) {
      links.push(link);
      continue;
    }
    if (aPanel && bPanel) continue; // reached from a terminal end, or dangling
    const start = aPanel ? link.b : link.a;
    const path = followCable(start, partner, byPort, link);
    for (const part of path.links) consumed.add(part.id);
    if (!path.open) links.push(virtualLink(link, start, path.links[path.links.length - 1], path.end));
  }
  return { ...project, links };
}

function statusAt(link: Link, ref: PortRef): LinkStatus {
  return key(link.a) === key(ref) ? link.statusA : link.statusB;
}

/** `first` is the cable at the start end, `last` the one at the far end; cable type, note, delay and loss come from `first`. */
function virtualLink(first: Link, start: PortRef, last: Link, end: PortRef): Link {
  const { bundleID: _bundle, ...rest } = first;
  return { ...rest, a: start, b: end, statusA: statusAt(first, start), statusB: statusAt(last, end) };
}
