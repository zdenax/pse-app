// The canvas exporters for AppProps.exporters (pass `canvasExporters` in ui/wiring.ts).
// The export code (and react-dom/server, which serializes the SVG) loads on first use only.

import type { ProjectStoreAPI } from "../core/store-api";
import type { ExportHandlers } from "../ui/app-model";

const load = () => import("./export");

export const canvasExporters: ExportHandlers = {
  png: async (store: ProjectStoreAPI, expanded) => (await load()).diagramPNG(store.project, store.viewMode, 2, expanded),
  svg: async (store: ProjectStoreAPI, expanded) => (await load()).diagramSVGBlob(store.project, store.viewMode, expanded),
  pdf: async (store: ProjectStoreAPI, expanded) => (await load()).diagramPDF(store.project, store.viewMode, 2, expanded),
};
