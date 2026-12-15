/// <reference types="vite/client" />
// React shell of the 3D room: owns the WebGL renderer, camera, walking (pointer lock) and the orbit
// camera, forwards pointer events to the pure scene (scene.ts) and frees everything on unmount. Loaded
// lazily from App.tsx, so three.js stays out of the main bundle. Walking = the default; it renders in
// a loop only while the mouse is locked or a key moves the player, otherwise only on change.

import { useEffect, useRef } from "react";
import { PerspectiveCamera, Raycaster, SRGBColorSpace, Vector2, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { ProjectStoreAPI } from "../core/store-api";
import { clampOrbit, eyeHeight, startPose, wallBoxes, walkObstacles, type Aabb } from "./layout";
import { RoomScene } from "./scene";
import { anyWalkKey, blocked, noKeys, walkKeyOf, walkStep, type WalkKeys } from "./walk";

const helpWalk = "Klik = chodit · WASD · Shift = rychleji · Esc = pustit myš · E / klik = vybrat · O = rozhled";
const helpOrbit = "Rozhled: myš otáčí, kolečko přibližuje, pravé tlačítko posouvá · klik vybere · O = chůze";
/** How far the aim (crosshair or pointer) reaches in walk mode, in metres. */
const reach = 4;
const lookSpeed = 0.0022;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isEditable = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function Room3DHost({ store }: { store: ProjectStoreAPI }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const crosshairRef = useRef<HTMLDivElement>(null);
  const helpRef = useRef<HTMLDivElement>(null);
  const modeButtonRef = useRef<HTMLButtonElement>(null);
  const toggleRef = useRef<() => void>(() => {});

  useEffect(() => {
    const container = containerRef.current!;
    const tooltip = tooltipRef.current!;
    const crosshair = crosshairRef.current!;
    const help = helpRef.current!;
    const modeButton = modeButtonRef.current!;
    const renderer = new WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = SRGBColorSpace;
    container.appendChild(renderer.domElement);
    const el = renderer.domElement;
    el.style.display = "block";
    el.setAttribute("aria-label", "Učebny 7.09 a 7.07 ve 3D");

    const room = new RoomScene(Math.min(4, renderer.capabilities.getMaxAnisotropy()));
    const camera = new PerspectiveCamera(70, 1, 0.05, 30);
    camera.rotation.order = "YXZ";
    const controls = new OrbitControls(camera, el);
    controls.minDistance = 0.3;
    controls.maxDistance = 6;
    controls.minPolarAngle = Math.PI * 0.2;
    controls.maxPolarAngle = Math.PI * 0.8;
    controls.screenSpacePanning = true;
    controls.zoomToCursor = true;

    // MARK: State
    let mode: "walk" | "orbit" = "walk";
    const pose = { ...startPose };
    let obstacles: Aabb[] = wallBoxes;
    const keys: WalkKeys = { ...noKeys };
    const locked = () => document.pointerLockElement === el;

    const applyPose = () => {
      camera.position.set(pose.x, eyeHeight, pose.z);
      camera.rotation.set(pose.pitch, pose.yaw, 0);
    };

    // MARK: Rendering (on change, plus a loop while walking)
    let frame = 0;
    let loop = 0;
    let last = 0;
    const draw = () => {
      if (mode === "walk") applyPose();
      renderer.render(room.scene, camera);
    };
    const requestRender = () => {
      if (!frame) frame = requestAnimationFrame(() => ((frame = 0), draw()));
    };
    const active = () => mode === "walk" && (locked() || anyWalkKey(keys));
    const tick = (now: number) => {
      loop = 0;
      const p = walkStep(pose, keys, pose.yaw, (now - last) / 1000, obstacles);
      pose.x = p.x;
      pose.z = p.z;
      last = now;
      draw();
      if (locked()) hoverCenter();
      if (active()) loop = requestAnimationFrame(tick);
    };
    const kick = () => {
      if (!loop && active()) {
        last = performance.now();
        loop = requestAnimationFrame(tick);
      } else if (!loop) requestRender();
    };

    // MARK: Aiming (hover and select)
    const raycaster = new Raycaster();
    const ndc = new Vector2();
    const rayAt = (x: number, y: number) => {
      raycaster.far = mode === "walk" ? reach : Infinity;
      ndc.set(x, y);
      raycaster.setFromCamera(ndc, camera);
      return room.pick(raycaster);
    };
    const showHover = (id: string | null, x: number, y: number) => {
      const info = id ? room.info(id) : null;
      if (room.setHover(id)) requestRender();
      tooltip.style.display = info ? "block" : "none";
      if (info) {
        tooltip.textContent = `${info.hostname}\n${info.model}\n${info.location}`;
        tooltip.style.transform = `translate(${x}px, ${y}px)`;
      }
    };
    /** Crosshair aim while the mouse is locked. */
    const hoverCenter = () => {
      showHover(rayAt(0, 0), container.clientWidth / 2 + 16, container.clientHeight / 2 + 16);
    };
    const selectCenter = (clearOnMiss: boolean) => {
      const id = rayAt(0, 0);
      if (id) store.select({ kind: "device", id });
      else if (clearOnMiss) store.clearSelection();
    };

    let pending: PointerEvent | null = null;
    let hoverFrame = 0;
    const hoverPointer = () => {
      hoverFrame = 0;
      const event = pending;
      if (!event || locked()) return;
      const rect = el.getBoundingClientRect();
      const id = rayAt(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      showHover(id, event.clientX - rect.left + 14, event.clientY - rect.top + 14);
    };
    const onMove = (event: PointerEvent) => {
      if (locked()) return;
      pending = event;
      if (!hoverFrame) hoverFrame = requestAnimationFrame(hoverPointer);
    };
    const onLeave = () => {
      pending = null;
      if (locked()) return;
      tooltip.style.display = "none";
      if (room.setHover(null)) requestRender();
    };
    let down: { x: number; y: number } | null = null;
    const onDown = (event: PointerEvent) => {
      down = { x: event.clientX, y: event.clientY };
      container.focus({ preventScroll: true });
    };
    const lock = () => {
      try {
        void Promise.resolve(el.requestPointerLock()).catch(() => {});
      } catch {
        /* unsupported: the keys still work with the focus on the scene */
      }
    };
    const onUp = (event: PointerEvent) => {
      if (!down || event.button !== 0) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      if (mode === "walk") {
        if (locked()) selectCenter(true);
        else lock();
        return;
      }
      if (moved > 4) return; // it was an orbit drag
      const rect = el.getBoundingClientRect();
      const id = rayAt(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      if (id) store.select({ kind: "device", id });
      else store.clearSelection();
    };
    const onLook = (event: MouseEvent) => {
      if (!locked() || mode !== "walk") return;
      pose.yaw -= event.movementX * lookSpeed;
      pose.pitch = clamp(pose.pitch - event.movementY * lookSpeed, -1.45, 1.45);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    document.addEventListener("mousemove", onLook);

    // MARK: Keys and lock
    const hasFocus = () => locked() || container.contains(document.activeElement) || document.activeElement === document.body;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditable(event.target) || event.metaKey || event.ctrlKey || event.altKey || !hasFocus()) return;
      if (event.code === "KeyO") {
        if (!event.repeat) setMode(mode === "walk" ? "orbit" : "walk");
        return;
      }
      if (mode !== "walk") return;
      if (event.code === "KeyE") {
        if (!event.repeat) selectCenter(false);
        return;
      }
      const k = walkKeyOf(event.code);
      if (!k) return;
      keys[k] = true;
      event.preventDefault();
      kick();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const k = walkKeyOf(event.code);
      if (k) keys[k] = false;
    };
    const releaseKeys = () => Object.assign(keys, noKeys);
    const onLockChange = () => {
      crosshair.style.display = locked() ? "block" : "none";
      if (!locked()) {
        releaseKeys();
        showHover(null, 0, 0);
      }
      kick();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseKeys);
    document.addEventListener("pointerlockchange", onLockChange);

    // MARK: Mode: walk (default) / orbit
    const forward = new Vector3();
    function setMode(next: "walk" | "orbit") {
      if (next === mode) return;
      if (document.pointerLockElement) document.exitPointerLock();
      releaseKeys();
      if (next === "orbit") {
        mode = "orbit";
        camera.getWorldDirection(forward);
        controls.target.copy(camera.position).addScaledVector(forward, 2.5);
        controls.enabled = true;
        controls.update();
      } else {
        mode = "walk";
        controls.enabled = false;
        camera.getWorldDirection(forward);
        pose.yaw = Math.atan2(-forward.x, -forward.z);
        pose.pitch = Math.asin(clamp(forward.y, -1, 1));
        pose.x = camera.position.x;
        pose.z = camera.position.z;
        if (blocked(pose, obstacles)) Object.assign(pose, startPose);
      }
      modeButton.textContent = mode === "walk" ? "Chůze" : "Rozhled";
      modeButton.setAttribute("aria-pressed", String(mode === "orbit"));
      help.textContent = mode === "walk" ? helpWalk : helpOrbit;
      showHover(null, 0, 0);
      requestRender();
    }
    toggleRef.current = () => setMode(mode === "walk" ? "orbit" : "walk");
    controls.enabled = false;
    controls.addEventListener("change", () => {
      if (mode !== "orbit") return;
      for (const v of [camera.position, controls.target]) {
        const [x, y, z] = clampOrbit(v.x, v.y, v.z);
        v.set(x, y, z);
      }
      requestRender();
    });

    // MARK: Size and project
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
      const changed = room.sync(store.project);
      if (changed) obstacles = store.project.room ? walkObstacles(store.project.room) : wallBoxes;
      room.setSelected(selectedDevice());
      requestRender();
    };
    sync();
    const unsubscribe = store.subscribe(sync);

    // Development only (removed from the production build): lets scripts place the camera, since
    // headless browsers have no pointer lock.
    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__room3d = {
        setPose(x: number, z: number, yaw: number, pitch = 0) {
          Object.assign(pose, { x, z, yaw, pitch });
          showHover(null, 0, 0);
          requestRender();
        },
        setMode,
        hoverCenter() {
          draw();
          hoverCenter();
          draw();
        },
        walk(code: string, ms: number) {
          const k = walkKeyOf(code);
          if (k) keys[k] = true;
          kick();
          setTimeout(() => k && (keys[k] = false), ms);
        },
        orbitTo(x: number, y: number, z: number, tx: number, ty: number, tz: number) {
          setMode("orbit");
          camera.position.set(x, y, z);
          controls.target.set(tx, ty, tz);
          controls.update();
        },
        pose: () => ({ ...pose }),
      };
    }

    resize();
    return () => {
      if (import.meta.env.DEV) delete (window as unknown as Record<string, unknown>).__room3d;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(loop);
      cancelAnimationFrame(hoverFrame);
      if (document.pointerLockElement === el) document.exitPointerLock();
      unsubscribe();
      observer.disconnect();
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      document.removeEventListener("mousemove", onLook);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseKeys);
      document.removeEventListener("pointerlockchange", onLockChange);
      controls.dispose();
      room.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
    };
  }, [store]);

  return (
    <div ref={containerRef} className="room3d-host" tabIndex={-1}>
      <div ref={tooltipRef} className="room3d-tooltip" role="tooltip" style={{ display: "none" }} />
      <div ref={crosshairRef} className="room3d-crosshair" aria-hidden="true" style={{ display: "none" }} />
      <button ref={modeButtonRef} type="button" className="room3d-mode" aria-pressed="false" title="Přepne chůzi a rozhled (O)" onClick={() => toggleRef.current()}>
        Chůze
      </button>
      <div ref={helpRef} className="room3d-help">{helpWalk}</div>
    </div>
  );
}

export default Room3DHost;
