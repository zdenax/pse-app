// The place where the shell mounts the SVG topology canvas (src/canvas). The canvas itself owns
// all pointer, keyboard, wheel and drop handling; the shell only supplies the store, the shared
// viewport and the console service for the context menu.

import { useMemo } from "react";
import { CanvasView } from "../canvas/CanvasView";
import type { CanvasInputHost } from "../canvas/input";
import type { PacketSource, PortStateMap } from "../canvas/packet-animation";
import type { Project } from "../core/model";
import type { ProjectStoreAPI } from "../core/store-api";
import { templateDragType } from "./Palette";
import { findDevice } from "./project-helpers";
import { useApp, useObservable } from "./store-context";
import type { Viewport } from "./viewport";

export interface CanvasHostProps {
  store: ProjectStoreAPI;
  viewport: Viewport;
  packets?: PacketSource;
  animatePackets?: boolean;
  portStates?: (project: Project) => PortStateMap;
}

export function CanvasHost({ store, viewport, packets, animatePackets, portStates }: CanvasHostProps) {
  const app = useApp();
  const host = useMemo<CanvasInputHost>(
    () => ({
      openConsole: (deviceID) => app.openConsole(deviceID),
      canOpenConsole: (deviceID) => {
        const device = findDevice(store.project, deviceID);
        return device !== undefined && app.consoleUnavailableReason(device) === null;
      },
    }),
    [app, store],
  );
  const { folding } = app;
  useObservable(folding);
  useObservable(store);
  const foldAll = (expand: boolean) => {
    if (expand) folding.expandAll();
    else folding.collapseAll();
    viewport.fit();
  };
  return (
    <div className="canvas-host">
      <CanvasView
        store={store}
        viewport={viewport}
        host={host}
        templateDragType={templateDragType}
        packets={packets}
        animatePackets={animatePackets}
        portStates={portStates}
        folding={folding}
      />
      {store.project.room && store.viewMode === "physical" && (
        <div className="rack-controls" role="group" aria-label="Skříně a stoly">
          <button type="button" className="push-button" onClick={() => foldAll(true)}>
            Rozbalit vše
          </button>
          <button
            type="button"
            className="push-button"
            disabled={folding.expanded.size === 0}
            onClick={() => foldAll(false)}
          >
            Zabalit vše
          </button>
        </div>
      )}
    </div>
  );
}
