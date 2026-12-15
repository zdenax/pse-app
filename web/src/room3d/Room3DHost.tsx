// React shell of the 3D room: owns the WebGL renderer, camera and OrbitControls, forwards pointer
// events to the pure scene (scene.ts) and frees everything on unmount. Loaded lazily from App.tsx,
// so three.js stays out of the main bundle. It renders only when something changed.

import { useEffect, useRef } from "react";
import { PerspectiveCamera, Raycaster, SRGBColorSpace, Vector2, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { ProjectStoreAPI } from "../core/store-api";
import { eyeHeight, roomSize } from "./layout";
import { RoomScene } from "./scene";

/** Where the camera and its target may be: inside the aisle (the racks and walls stay out). */
export const cameraLimits = { minX: 0.25, maxX: roomSize.length - 0.25, minZ: 0.7, maxZ: roomSize.width - 0.7, minY: 0.35, maxY: 2.8 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function Room3DHost({ store }: { store: ProjectStoreAPI }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current!;
    const tooltip = tooltipRef.current!;
    const renderer = new WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = SRGBColorSpace;
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.setAttribute("aria-label", "Učebna 7.09 ve 3D");

    const room = new RoomScene(Math.min(4, renderer.capabilities.getMaxAnisotropy()));
    const camera = new PerspectiveCamera(70, 1, 0.05, 20);
    camera.position.set(0.3, eyeHeight, roomSize.width / 2);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(3.5, 1.3, roomSize.width / 2);
    controls.minDistance = 0.3;
    controls.maxDistance = 5.5;
    controls.minPolarAngle = Math.PI * 0.2;
    controls.maxPolarAngle = Math.PI * 0.8;
    controls.screenSpacePanning = true;
    controls.zoomToCursor = true;
    controls.update();

    let frame = 0;
    const render = () => {
      frame = 0;
      renderer.render(room.scene, camera);
    };
    const requestRender = () => {
      if (!frame) frame = requestAnimationFrame(render);
    };

    const limit = cameraLimits;
    controls.addEventListener("change", () => {
      for (const v of [camera.position, controls.target]) {
        v.set(clamp(v.x, limit.minX, limit.maxX), clamp(v.y, limit.minY, limit.maxY), clamp(v.z, limit.minZ, limit.maxZ));
      }
      requestRender();
    });

    const resize = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      requestRender();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    const selectedDevice = () => store.selection.find((item) => item.kind === "device")?.id ?? null;
    const sync = () => {
      room.sync(store.project);
      room.setSelected(selectedDevice());
      requestRender();
    };
    sync();
    const unsubscribe = store.subscribe(sync);

    // Hover (raycast once per animation frame) and click.
    const raycaster = new Raycaster();
    const pointer = new Vector2();
    let pending: PointerEvent | null = null;
    let hoverFrame = 0;
    const hover = () => {
      hoverFrame = 0;
      const event = pending;
      if (!event) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const id = room.pick(raycaster);
      const info = id ? room.info(id) : null;
      if (room.setHover(id)) requestRender();
      tooltip.style.display = info ? "block" : "none";
      if (info) {
        tooltip.textContent = `${info.hostname}\n${info.model}\n${info.rackID}, pozice U${info.u}${info.sizeU > 1 ? `–U${info.u + info.sizeU - 1}` : ""}`;
        tooltip.style.transform = `translate(${event.clientX - rect.left + 14}px, ${event.clientY - rect.top + 14}px)`;
      }
    };
    const onMove = (event: PointerEvent) => {
      pending = event;
      if (!hoverFrame) hoverFrame = requestAnimationFrame(hover);
    };
    const onLeave = () => {
      pending = null;
      tooltip.style.display = "none";
      if (room.setHover(null)) requestRender();
    };
    let down: { x: number; y: number } | null = null;
    const onDown = (event: PointerEvent) => {
      down = { x: event.clientX, y: event.clientY };
    };
    const onUp = (event: PointerEvent) => {
      if (!down || event.button !== 0) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      if (moved > 4) return; // it was an orbit drag
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const id = room.pick(raycaster);
      if (id) store.select({ kind: "device", id });
      else store.clearSelection();
    };
    const el = renderer.domElement;
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);

    resize();
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(hoverFrame);
      unsubscribe();
      observer.disconnect();
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      controls.dispose();
      room.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
    };
  }, [store]);

  return (
    <div ref={containerRef} className="room3d-host">
      <div ref={tooltipRef} className="room3d-tooltip" role="tooltip" style={{ display: "none" }} />
      <div className="room3d-help">Myš: otáčení, kolečko: přiblížení, pravé tlačítko: posun. Klik na zařízení ho vybere.</div>
    </div>
  );
}

export default Room3DHost;
