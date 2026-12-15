// Adding from the palette by double-click in a project with the lab room.

import { expect, test } from "vitest";
import { loadLab707 } from "../../src/core/lab-707";
import { AppModel } from "../../src/ui/app-model";
import { makeStore } from "../core/support";
import { FakeFiles, FakeSession } from "./fakes";

test("with a device of a cabinet selected the new one goes below it, otherwise beside the cards", () => {
  const store = makeStore();
  const app = new AppModel({
    store,
    consoles: { createSession: (deviceID) => new FakeSession(deviceID, () => "X"), supportsConsole: () => true },
    files: new FakeFiles(),
  });
  loadLab707(store);
  const uOf = (id: string) => store.project.room!.racks.find((r) => r.id === "IDF70.1")!.slots.find((s) => s.deviceID === id)?.u;
  const r1 = store.project.devices.find((d) => d.hostname === "IDF70.1-R1")!;
  store.select({ kind: "device", id: r1.id });
  app.addDevice("cisco-2811");
  const first = store.project.devices.at(-1)!;
  expect(uOf(first.id)).toBe(9); // U7 and U8 are taken
  app.addDevice("generic-server"); // the one just added is selected now
  expect(uOf(store.project.devices.at(-1)!.id)).toBe(10);
  store.undo();
  store.clearSelection();
  app.addDevice("cisco-2811");
  expect(uOf(store.project.devices.at(-1)!.id)).toBeUndefined();
});
