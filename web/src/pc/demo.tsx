// The screen of a lab PC without the 3D room, on the mock backend: for development and screenshots.
// Leaving the PC shows a button to sit down again, so sessions can be checked to survive.

import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { Catalog, ProjectStore } from "../core";
import { loadLab707 } from "../core/lab-707";
import { createDemoBackend } from "./mock-backend";
import { PcScreen } from "./PcScreen";

const store = new ProjectStore(new Catalog());
loadLab707(store);
const pcID = store.project.devices.find((device) => device.hostname === "PC01")!.id;

function Demo() {
  const [seated, setSeated] = useState(true);
  return seated ? (
    <PcScreen store={store} deviceID={pcID} onLeave={() => setSeated(false)} makeBackend={createDemoBackend} />
  ) : (
    <button type="button" style={{ margin: 40, font: "16px system-ui" }} autoFocus onClick={() => setSeated(true)}>
      Sednout k PC01
    </button>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);
