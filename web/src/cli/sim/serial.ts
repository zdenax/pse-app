// Where a serial cable leads: from a COM port through the patch panels to the far end. The kind of the
// cable does not matter, on the panels the lab uses ordinary patch cords for the console as well.

import type { PortRef, Project } from "../../core/model";
import { resolveRef } from "../../core/project";
import { CLI } from "../session";
import { cablesByPort, followCable, panelPartners } from "./patch-panels";

/** `message` is a complete Czech sentence for the screen of the PC. */
export type SerialPeer =
  /** A console port of a device with a command line: open the console of `at.deviceID`. */
  | { kind: "console"; at: PortRef; message: string }
  /** Nothing is plugged into the port. */
  | { kind: "none"; message: string }
  /** The path ends in a port of a patch panel with nothing plugged in. */
  | { kind: "open"; at: PortRef; message: string }
  /** The path ends in a port where no serial line works (a network port). */
  | { kind: "notConsole"; at: PortRef; message: string }
  /** The path ends in a serial port of another PC. */
  | { kind: "com"; at: PortRef; message: string };

/** What the port `ref` (COM1 or COM2 of a PC) is connected to. */
export function serialPeer(project: Project, ref: PortRef): SerialPeer {
  const from = resolveRef(project, ref)?.port.name ?? "portu";
  const path = followCable(ref, panelPartners(project), cablesByPort(project));
  if (path.links.length === 0) return { kind: "none", message: `Do ${from} není zapojený žádný kabel.` };
  const at = path.end;
  const found = resolveRef(project, at);
  if (!found) return { kind: "none", message: `Kabel z ${from} nikam nevede.` };
  const { device, port } = found;
  const name = `${device.hostname} ${port.name}`;
  if (path.open || device.category === "patch panel") {
    return { kind: "open", at, message: `Kabel z ${from} končí na panelu ${device.hostname} v portu ${port.name}, ze kterého nic dál nevede.` };
  }
  if (port.connector !== "console") {
    return { kind: "notConsole", at, message: `Kabel z ${from} končí v ${name}, a to je síťový port. Sériová linka funguje jen s portem Console, ne se síťovým.` };
  }
  if (device.category === "PC" || device.category === "server") {
    return { kind: "com", at, message: `Na druhém konci je ${name}, tedy sériový port jiného počítače, ne konzole zařízení.` };
  }
  if (!CLI.supportsConsole(device)) return { kind: "notConsole", at, message: `${device.hostname} nemá příkazovou řádku.` };
  return { kind: "console", at, message: `${from} je připojený na konzoli zařízení ${device.hostname}.` };
}
