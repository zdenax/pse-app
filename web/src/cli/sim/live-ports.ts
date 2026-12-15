// Which ports have a running link, for the lights on the devices in the 3D room.

import type { Project } from "../../core/model";
import { NetworkSimulator } from "./network-simulator";

/** Keys "deviceID|portID" of the cabled ports whose link is up (through patch panels, not shut down). */
export function livePorts(project: Project): Set<string> {
  const sim = new NetworkSimulator(project);
  const up = new Set<string>();
  // `sim.project` has the patch panels collapsed: every link joins two real devices.
  const devices = new Map(sim.project.devices.map((device) => [device.id, device]));
  for (const link of sim.project.links) {
    for (const end of [link.a, link.b]) {
      const device = devices.get(end.deviceID);
      const port = device?.ports.find((candidate) => candidate.id === end.portID);
      // A serial line brings no link up: neither on the Console port nor on a network port wrongly patched to it.
      const serial = port?.connector === "console" || (device && port && sim.peer(device.id, port.id)?.port.connector === "console");
      if (device && port && !serial && sim.isLinkUp(device, port)) up.add(`${device.id}|${port.id}`);
    }
  }
  return up;
}
