// Pass-through patch panels for the simulation: a panel with two port groups of the same size
// (front, back) connects front port N to back port N. `collapsePatchPanels` replaces every cable
// path `X - panel.front N ... panel.back N - Y` (also through several panels) by one virtual link
// `X - Y`, so the simulator needs no idea of panels. Panels with one group stay isolated, as before.

import type { Device, Link, LinkStatus, PortRef, Project } from "../../core/model";

const key = (ref: PortRef) => `${ref.deviceID}|${ref.portID}`;

/** The project for the simulator; the same object when it has no two-sided panel. */
export function collapsePatchPanels(project: Project): Project {
  // port key -> the port on the other side of the same panel
  const partner = new Map<string, PortRef>();
  for (const device of project.devices) addPartners(device, partner);
  if (partner.size === 0) return project;

  const byPort = new Map<string, Link>();
  for (const link of project.links) {
    for (const end of [link.a, link.b]) if (!byPort.has(key(end))) byPort.set(key(end), link);
  }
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
    let near = aPanel ? link.a : link.b; // the panel port this link ends in
    let last = link;
    consumed.add(link.id);
    const seen = new Set<string>();
    let end: PortRef | null = null;
    while (!seen.has(key(near))) {
      seen.add(key(near));
      const back = partner.get(key(near));
      const next = back ? byPort.get(key(back)) : undefined;
      if (!back || !next || next.id === last.id) break;
      consumed.add(next.id);
      const far = next.a.deviceID === back.deviceID && next.a.portID === back.portID ? next.b : next.a;
      last = next;
      if (!partner.has(key(far))) {
        end = far;
        break;
      }
      near = far;
    }
    if (end) links.push(virtualLink(link, start, last, end));
  }
  return { ...project, links };
}

function addPartners(device: Device, partner: Map<string, PortRef>): void {
  if (device.category !== "patch panel") return;
  const front = device.ports.filter((port) => port.groupIndex === 0);
  const back = device.ports.filter((port) => port.groupIndex === 1);
  if (front.length === 0 || front.length !== back.length || device.ports.length !== front.length * 2) return;
  front.forEach((port, i) => {
    partner.set(`${device.id}|${port.id}`, { deviceID: device.id, portID: back[i].id });
    partner.set(`${device.id}|${back[i].id}`, { deviceID: device.id, portID: port.id });
  });
}

function statusAt(link: Link, ref: PortRef): LinkStatus {
  return key(link.a) === key(ref) ? link.statusA : link.statusB;
}

/** `first` is the cable at the start end, `last` the one at the far end; cable type, note, delay and loss come from `first`. */
function virtualLink(first: Link, start: PortRef, last: Link, end: PortRef): Link {
  const { bundleID: _bundle, ...rest } = first;
  return { ...rest, a: start, b: end, statusA: statusAt(first, start), statusB: statusAt(last, end) };
}
