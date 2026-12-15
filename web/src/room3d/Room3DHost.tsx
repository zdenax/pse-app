// React shell of the 3D room: owns the WebGL renderer, camera, walking (pointer lock) and the orbit
// camera, forwards pointer events to the pure scene (scene.ts) and frees everything on unmount. Loaded
// lazily from App.tsx, so three.js stays out of the main bundle. Walking = the default; it renders in
// a loop only while the mouse is locked or a key moves the player, otherwise only on change.
// What the hands can do is in interaction.ts; here it only meets the mouse, the keys and the meshes.

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ACESFilmicToneMapping, PerspectiveCamera, Raycaster, SRGBColorSpace, Vector2, Vector3, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { deskPanelPorts, panelLabels } from "../core/desk-panel";
import type { PortRef, Project } from "../core/model";
import { linkAt, linksOfDevice } from "../core/project";
import type { ProjectStoreAPI } from "../core/store-api";
import { browserSettings } from "../ui/app-model";
import { useApp } from "../ui/store-context";
import { rackAim, type Vec } from "./cable-path";
import { CablesLayer } from "./cables-mesh";
import { fixtures, fixtureText, onFixture, tvFixture, type Fixture } from "./fixtures";
import { HeldLayer } from "./held-mesh";
import { MonitorLayer, type PcScreens } from "./monitors";
import { backStep, hintsFor, Interaction, isBackKey, listedPorts, placeOf, type ActionID, type Outcome, type Target } from "./interaction";
import { cameraFov, clampOrbit, classroom, eyeHeight, rackPlacements, startPose, wallBoxes, walkObstacles, type Aabb } from "./layout";
import { deskName, deskPortLines, portLines, portName } from "./port-info";
import { deskPanelFace, faceOf, portAtUV } from "./port-pick";
import type { DeviceMeshInfo } from "./rack-mesh";
import { ledStepMs } from "./led";
import { RoomHud, type HudState } from "./RoomHud";
import { RoomScene } from "./scene";
import { RoomSound, soundOfChange, soundOfFixture } from "./sound";
import { PortPicker, Storage, type PortListing, type StoragePick } from "./Storage";
import { anyWalkKey, blocked, noKeys, walkKeyOf, walkStep, zoomFov, type WalkKeys } from "./walk";

/** How far the aim (crosshair or pointer) reaches in walk mode, in metres. */
const reach = 4;
const lookSpeed = 0.0022;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const actionKeys: Record<string, ActionID> = {
  KeyF: "grab", KeyX: "unplug", KeyC: "console", KeyI: "storage", Tab: "storage",
};
const isEditable = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export interface Room3DHostProps {
  store: ProjectStoreAPI;
  /** Cabled ports with a running link, keys "deviceID|portID" (the lights on the devices). */
  livePorts?: (project: Project) => ReadonlySet<string>;
  /** Spanning-tree states of the ports, as for the 2D canvas. */
  portStates?: (project: Project) => ReadonlyMap<string, string>;
}

type Overlay = { kind: "storage" } | { kind: "ports"; listing: PortListing } | { kind: "pc"; deviceID: string };

/** Sitting at a lab PC: its own screen instead of the console window (src/pc, own chunk). */
const loadPcScreens = () => import("../pc/PcScreen").then((chunk) => (pcScreens = chunk));
const PcScreen = lazy(loadPcScreens);
/** The chunk with the screens of the PCs; null until somebody sits down at one or turns the TV on (then no monitor is on either). */
let pcScreens: PcScreens | null = null;
/** How often a monitor may change, in milliseconds. */
const monitorStepMs = 250;
/** Key of the "Zvuky" button in the settings. */
const soundKey = "netsketch.room3d.sound";
const isLabPC = (device: { templateID: string }) => device.templateID === "hyperv-host" || device.templateID === "lab-pc";

/** What the React part calls in the running 3D view. */
interface Controls3D {
  toggleMode(): void;
  toggleSound(): void;
  action(id: ActionID): void;
  pickPort(ref: PortRef): void;
  unplug(ref: PortRef): void;
  pickDevice(pick: StoragePick): void;
  closeOverlay(): void;
}

const noPorts: ReadonlySet<string> = new Set();
const noStates: ReadonlyMap<string, string> = new Map();

export function Room3DHost({ store, livePorts, portStates }: Room3DHostProps) {
  const app = useApp();
  const containerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<Controls3D | null>(null);
  const [hud, setHud] = useState<HudState>({ walking: true, locked: false, sound: true, hands: "", hints: [], toast: null });
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const liveRef = useRef(noPorts);

  useEffect(() => {
    const container = containerRef.current!;
    const tooltip = tooltipRef.current!;
    const renderer = new WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.3;
    container.appendChild(renderer.domElement);
    const el = renderer.domElement;
    el.style.display = "block";
    el.setAttribute("aria-label", "Učebny 7.09 a 7.07 ve 3D");

    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const room = new RoomScene(anisotropy);
    const cables = new CablesLayer(room);
    const heldLayer = new HeldLayer(anisotropy);
    room.scene.add(heldLayer.ghost);
    const monitors = new MonitorLayer(room, store, anisotropy);
    const sound = new RoomSound({ on: browserSettings.get(soundKey) !== "off" });
    const hands = new Interaction(store);
    const camera = new PerspectiveCamera(cameraFov, 1, 0.05, 30);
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
    let target: Target | null = null;
    /** Where the free end of a started cable hangs. */
    const hand = new Vector3();
    let dialogOpen = false;
    /** The lock was on when a dialog opened: closing it goes back to walking. */
    let relock = false;
    /** We let the mouse go ourselves (a dialog, the console); otherwise it was Esc. */
    let releasing = false;
    let toast: HudState["toast"] = null;
    let toastTimer = 0;

    const forward = new Vector3();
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
      sound.moveTo(camera.position.x, camera.position.z);
      const ref = target?.kind === "port" || target?.kind === "deskPort" ? target.ref : null;
      cables.showStarted(store.project, store.activeCableType, hands.pending, ref, hand.toArray() as Vec);
      cables.setDark(1 - room.lamps.lampsOf("7.09"));
      renderer.render(room.scene, camera);
      heldLayer.render(renderer, camera.aspect, 0.15 + 0.85 * room.lamps.lampsOf(camera.position.z < classroom.minZ ? "7.09" : "7.07"));
    };
    const requestRender = () => {
      if (!frame) frame = requestAnimationFrame(() => ((frame = 0), draw()));
    };
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const blinkTimer = window.setInterval(() => {
      if (document.hidden || dialogOpen || still.matches) return;
      if (cables.blink(performance.now() / 1000, camera)) requestRender();
    }, ledStepMs);
    const refreshMonitors = (force = false) => {
      if (pcScreens && monitors.refresh(pcScreens, fixtures.isOn(tvFixture), force)) requestRender();
    };
    const monitorTimer = window.setInterval(() => {
      if (!document.hidden && !dialogOpen) refreshMonitors();
    }, monitorStepMs);
    const active = () => room.fixtures.moving || (mode === "walk" && (locked() || anyWalkKey(keys)));
    const tick = (now: number) => {
      loop = 0;
      const seconds = (now - last) / 1000;
      if (room.fixtures.moving) {
        room.fixtures.step(still.matches ? Infinity : seconds);
        updateObstacles();
        if (!room.fixtures.moving) refreshAim(); // the leaf or the sash is elsewhere now
      }
      const p = walkStep(pose, keys, pose.yaw, seconds, obstacles);
      sound.walk(Math.hypot(p.x - pose.x, p.z - pose.z), seconds);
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

    // MARK: Text over the picture
    let hudKey = "";
    const hasConsole = (id: string) => {
      const device = store.project.devices.find((item) => item.id === id);
      return !!device && app.consoleUnavailableReason(device) === null;
    };
    /** What the actions apply to: the aim; with a free mouse outside the picture the selected device. */
    const actionTarget = (): Target | null => {
      const id = selectedDevice();
      if (target || locked() || mode === "walk" || !id || !room.mesh(id) || hands.held) return target;
      return { kind: placeOf(store.project.room!, id) === "desk" ? "pc" : "device", deviceID: id };
    };
    const updateHud = () => {
      const { project } = store;
      const held = hands.held;
      const next: HudState = {
        walking: mode === "walk",
        locked: locked(),
        sound: sound.on,
        hands: held ? `V ruce: ${held.hostname}` : hands.pending ? `Kabel z: ${portName(project, hands.pending)}` : "",
        hints: [
          ...(project.room ? hintsFor(project, hands, actionTarget(), hasConsole) : []),
          ...(locked() && !hands.pending ? [{ key: "Z", label: "pustit myš" }] : []),
        ],
        toast,
      };
      const key = JSON.stringify(next);
      if (key === hudKey) return;
      hudKey = key;
      setHud(next);
    };
    const say = ({ ok, message }: Outcome) => {
      window.clearTimeout(toastTimer);
      toast = message ? { text: message, bad: !ok } : null;
      if (toast) {
        toastTimer = window.setTimeout(() => {
          toast = null;
          updateHud();
        }, 6000);
      }
      updateHud();
    };

    // MARK: Aiming
    const raycaster = new Raycaster();
    const ndc = new Vector2();
    const readTarget = (): Target | null => {
      const { project } = store;
      const lab = project.room;
      if (!lab) return null;
      const { origin, direction } = raycaster.ray;
      raycaster.ray.at(0.8, hand);
      hand.y -= 0.1;
      const fixtureAt = (data: object): Target | null => {
        const { fixture } = data as { fixture?: Fixture };
        return fixture ? { kind: "fixture", fixture, on: fixtures.isOn(fixture) } : null;
      };
      if (hands.held) {
        const hit = rackAim(origin.toArray() as Vec, direction.toArray() as Vec, rackPlacements(lab), raycaster.far);
        if (!hit || hit.distance > room.blockedAt(raycaster)) return fixtureAt(room.pick(raycaster, room.fixtures.hits)?.object.userData ?? {});
        return hit.at < 0 ? { kind: "top", rackID: hit.rackID } : hands.slotFor(hit.rackID, hit.at);
      }
      const hit = room.pick(raycaster);
      if (!hit) return null;
      if (hit.distance < 1.2) hand.copy(hit.point).addScaledVector(direction, -0.05);
      const fixture = fixtureAt(hit.object.userData);
      if (fixture) return fixture;
      const { panelOf, panelBoxOf } = hit.object.userData as { panelOf?: string; panelBoxOf?: string };
      if (panelOf || panelBoxOf) {
        const deskID = (panelOf ?? panelBoxOf)!;
        const number = panelOf && hit.uv && hit.face && hit.face.normal.z > 0.5 ? portAtUV(deskPanelFace, hit.uv.x, hit.uv.y)?.id : undefined;
        if (number === undefined) return { kind: "deskPanel", deskID };
        const port = deskPanelPorts(project, deskID)[Number(number) - 1];
        return { kind: "deskPort", deskID, port: port.port, ref: port.target ?? null };
      }
      const { deviceID } = hit.object.userData as DeviceMeshInfo;
      if (placeOf(lab, deviceID) === "desk") return { kind: "pc", deviceID };
      const device = project.devices.find((item) => item.id === deviceID);
      const port = device && hit.uv && hit.face && hit.face.normal.z > 0.5 ? portAtUV(faceOf(device), hit.uv.x, hit.uv.y) : null;
      const blank = port?.number && panelLabels(project, device!)[Number(port.number) - 1] === null;
      return port && !blank ? { kind: "port", ref: { deviceID, portID: port.id } } : { kind: "device", deviceID };
    };
    const tooltipLines = (t: Target | null): string[] => {
      const { project } = store;
      switch (t?.kind) {
        case "port":
          return portLines(project, t.ref, liveRef.current);
        case "deskPort":
          return deskPortLines(project, t.deskID, deskPanelPorts(project, t.deskID)[t.port - 1]);
        case "deskPanel": {
          const used = deskPanelPorts(project, t.deskID).filter((port) => port.target && linkAt(project, port.target)).length;
          return [`Patch panel, ${deskName(project, t.deskID)}`, `zapojených portů: ${used}`];
        }
        case "device":
        case "pc": {
          const info = room.info(t.deviceID);
          return info ? [info.hostname, info.model, info.location, `zapojených kabelů: ${linksOfDevice(project, t.deviceID).length}`] : [];
        }
        case "slot":
          return [`${t.rackID} · U${t.u}${t.sizeU > 1 ? `–U${t.u + t.sizeU - 1}` : ""}`, t.ok ? "volné" : "obsazené"];
        case "top":
          return [`${t.rackID} · vrch skříně`];
        case "fixture":
          return [fixtureText(t.fixture, t.on).name];
        default:
          return [];
      }
    };
    const deviceOf = (t: Target | null): string | null =>
      t?.kind === "port" ? t.ref.deviceID : t?.kind === "device" || t?.kind === "pc" ? t.deviceID : null;
    const setTarget = (next: Target | null) => {
      target = next;
      hands.aimChanged(deviceOf(next));
      room.setHover(deviceOf(next));
      cables.mark(store.project, next?.kind === "port" || next?.kind === "deskPort" ? next.ref : null, hands.pending);
      heldLayer.setTarget(next, store.project);
    };
    let aimKey = "";
    const show = (next: Target | null, x: number, y: number) => {
      const key = JSON.stringify(next);
      if (key !== aimKey || hands.pending) requestRender();
      if (key !== aimKey) {
        aimKey = key;
        setTarget(next);
        tooltip.textContent = tooltipLines(next).join("\n");
        updateHud();
      }
      // Zoomed in on a lit monitor the player reads it: the label would cover the text.
      const reading = next?.kind === "pc" && camera.fov < cameraFov / 2 && monitors.isLit(next.deviceID);
      tooltip.style.display = tooltip.textContent && next && !reading ? "block" : "none";
      // Keep the tooltip inside the picture.
      const left = Math.min(x, container.clientWidth - tooltip.offsetWidth - 8);
      tooltip.style.transform = `translate(${left}px, ${y}px)`;
    };
    const aim = (x: number, y: number) => {
      raycaster.far = mode === "walk" ? reach : Infinity;
      ndc.set(x, y);
      raycaster.setFromCamera(ndc, camera);
      return readTarget();
    };
    /** Crosshair aim while the mouse is locked. */
    const hoverCenter = () => show(aim(0, 0), container.clientWidth / 2 + 16, container.clientHeight / 2 + 16);
    const aimPointer = (event: MouseEvent) => {
      const rect = el.getBoundingClientRect();
      const next = aim(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      show(next, event.clientX - rect.left + 14, event.clientY - rect.top + 14);
    };
    /** The aimed thing changed under the same aim (a cable was plugged in, a device put away). */
    const refreshAim = () => {
      aimKey = "?";
      if (locked()) hoverCenter();
      else if (pending) aimPointer(pending);
      else show(null, 0, 0);
    };

    // MARK: Dialogs and the console
    const releaseMouse = () => {
      relock = locked();
      releasing = relock;
      releaseKeys();
      if (relock) document.exitPointerLock();
    };
    const openDialog = (next: Overlay) => {
      releaseMouse();
      dialogOpen = true;
      sound.setSeated(next.kind === "pc");
      setOverlay(next);
    };
    const closeDialog = () => {
      dialogOpen = false;
      sound.setSeated(false);
      setOverlay(null);
      refreshMonitors(true); // also what changed inside the windows, like a draft in a dialog
      container.focus({ preventScroll: true });
      refreshAim();
      if (relock) lock();
    };
    const openConsole = (deviceID: string) => {
      const device = store.project.devices.find((item) => item.id === deviceID);
      if (device && isLabPC(device)) return openDialog({ kind: "pc", deviceID });
      const reason = device && app.consoleUnavailableReason(device);
      if (reason) return say({ ok: false, message: reason });
      releaseMouse();
      app.openConsole(deviceID);
    };

    /** Z or Esc: one press, one step. */
    const stepBack = () => {
      switch (backStep({ dialog: dialogOpen, cable: !!hands.pending, locked: locked() })) {
        case "dialog":
          return closeDialog();
        case "cable":
          return act("cancel");
        case "mouse":
          releaseMouse();
      }
    };

    // MARK: Actions
    const act = (id: ActionID) => {
      const t = actionTarget();
      const { project } = store;
      switch (id) {
        case "primary":
          if (t?.kind === "fixture") {
            // The room is no part of the project: a started cable or a device in the hands stays as it is.
            say(fixtures.use(t.fixture, mode === "walk" ? pose : null));
            updateObstacles();
            refreshAim();
            return kick();
          }
          if (hands.held) return act("grab");
          if (t?.kind === "port" || (t?.kind === "deskPort" && t.ref)) {
            say(hands.clickPort(t.ref!));
            break;
          }
          if (t?.kind === "deskPort") return say({ ok: false, message: `${tooltipLines(t).join(": ")}.` });
          if (t?.kind === "deskPanel") {
            return openDialog({ kind: "ports", listing: { title: `Patch panel, ${deskName(project, t.deskID)}`, panelOf: t.deskID } });
          }
          if (t) store.select({ kind: "device", id: t.kind === "pc" || t.kind === "device" ? t.deviceID : "" });
          else if (!hands.pending) store.clearSelection();
          if (t?.kind === "pc") {
            openDialog({ kind: "ports", listing: { title: `Porty: ${room.info(t.deviceID)?.hostname}`, ports: listedPorts(project, t.deviceID) } });
          }
          return;
        case "grab": {
          if (hands.held) say(hands.place(t));
          else {
            const deviceID = deviceOf(t);
            if (!deviceID) return;
            say(hands.take(deviceID));
          }
          break;
        }
        case "unplug":
          if (t?.kind !== "port" && t?.kind !== "deskPort") return;
          if (t.ref) say(hands.unplug(t.ref));
          break;
        case "cancel":
          say(hands.cancel());
          break;
        case "console": {
          const deviceID = deviceOf(t);
          if (deviceID) openConsole(deviceID);
          return;
        }
        case "storage":
          openDialog({ kind: "storage" });
          return;
      }
      sync();
    };

    let pending: PointerEvent | null = null;
    let hoverFrame = 0;
    const hoverPointer = () => {
      hoverFrame = 0;
      if (pending && !locked() && !dialogOpen) aimPointer(pending);
    };
    const onMove = (event: PointerEvent) => {
      if (locked()) return;
      pending = event;
      if (!hoverFrame) hoverFrame = requestAnimationFrame(hoverPointer);
    };
    const onLeave = () => {
      pending = null;
      if (!locked()) show(null, 0, 0);
    };
    let down: { x: number; y: number } | null = null;
    const onDown = (event: PointerEvent) => {
      down = { x: event.clientX, y: event.clientY };
      container.focus({ preventScroll: true });
    };
    /** The browser gave us the mouse at least once; until then a click works at the cursor. */
    let lockWorks = false;
    let lockFailed: (() => void) | null = null;
    let lockTimer = 0;
    const onLockError = () => {
      const failed = lockFailed;
      lockFailed = null;
      failed?.();
    };
    /** Browsers may refuse the mouse for about a second after it was let go: then one more try. */
    const lockLater = () => {
      window.clearTimeout(lockTimer);
      lockTimer = window.setTimeout(() => {
        if (mode === "walk" && !locked() && !dialogOpen && document.activeElement === container) lock(() => {});
      }, 1300);
    };
    const lock = (failed: () => void = lockLater) => {
      lockFailed = failed;
      try {
        // A refusal comes as a "pointerlockerror" event; older Safari returns no promise.
        void Promise.resolve(el.requestPointerLock()).catch(() => {});
      } catch {
        onLockError();
      }
    };
    const onUp = (event: PointerEvent) => {
      if (!down) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      if (moved > 4 && !locked()) return; // it was an orbit drag
      if (event.button === 2) return act("cancel");
      if (event.button !== 0) return;
      const atCursor = () => {
        aimPointer(event);
        act("primary");
      };
      if (locked()) {
        hoverCenter();
        act("primary");
      } else if (mode === "orbit") atCursor();
      else lock(lockWorks ? undefined : atCursor);
    };
    const onMenu = (event: Event) => event.preventDefault();
    const onLook = (event: MouseEvent) => {
      if (!locked() || mode !== "walk") return;
      const speed = lookSpeed * (camera.fov / cameraFov); // zoomed in, the same move turns less
      pose.yaw -= event.movementX * speed;
      pose.pitch = clamp(pose.pitch - event.movementY * speed, -1.45, 1.45);
    };
    const setFov = (fov: number) => {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    };
    /** Zoom of the walk (the orbit view has its own): towards the crosshair, with a free mouse towards the cursor. */
    const onWheel = (event: WheelEvent) => {
      if (mode !== "walk") return;
      event.preventDefault(); // no zoom of the whole page by a pinch
      const fov = zoomFov(camera.fov, cameraFov, event);
      if (fov === camera.fov) return;
      if (locked()) setFov(fov);
      else {
        // Turn the head so that the spot under the cursor stays there.
        const rect = el.getBoundingClientRect();
        const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const y = 1 - ((event.clientY - rect.top) / rect.height) * 2;
        const angles = () => {
          applyPose();
          camera.updateMatrixWorld();
          const d = forward.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
          return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(d.y) };
        };
        const before = angles();
        setFov(fov);
        const after = angles();
        pose.yaw += before.yaw - after.yaw;
        pose.pitch = clamp(pose.pitch + before.pitch - after.pitch, -1.45, 1.45);
      }
      applyPose();
      camera.updateMatrixWorld();
      if (locked()) hoverCenter();
      else aimPointer(event);
      requestRender();
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("contextmenu", onMenu);
    el.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("mousemove", onLook);

    // MARK: Keys and lock
    const hasFocus = () => locked() || container.contains(document.activeElement) || document.activeElement === document.body;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isBackKey(event) && !isEditable(event.target) && !app.isModalOpen && hasFocus()) {
        if (!event.repeat) stepBack();
        return;
      }
      if (dialogOpen || app.isModalOpen || isEditable(event.target) || event.metaKey || event.ctrlKey || event.altKey || !hasFocus()) return;
      const onScene = locked() || document.activeElement === container;
      const action = actionKeys[event.code];
      if (event.code === "KeyE" && target?.kind === "fixture") {
        if (!event.repeat) act("primary");
        return;
      }
      if (event.code === "KeyO") {
        if (!event.repeat) setMode(mode === "walk" ? "orbit" : "walk");
        return;
      }
      if (event.code === "KeyM") {
        if (!event.repeat) toggleSound();
        return;
      }
      // Tab belongs to the page until the player is in the scene.
      if (action && (event.code !== "Tab" || onScene)) {
        event.preventDefault();
        if (event.repeat) return;
        if (event.code === "KeyX" && hands.held) act("cancel");
        else act(action);
        return;
      }
      if (mode !== "walk") return;
      if (event.code === "KeyE") {
        const deviceID = deviceOf(target);
        if (deviceID) store.select({ kind: "device", id: deviceID });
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
      if (locked()) {
        lockWorks = true;
        window.clearTimeout(lockTimer);
      } else {
        releaseKeys();
        // Esc never reaches the page while the mouse is locked; it also drops a started cable.
        if (!releasing && hands.pending && document.hasFocus()) say(hands.cancel());
        releasing = false;
        show(null, 0, 0);
      }
      updateHud();
      kick();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseKeys);
    document.addEventListener("pointerlockchange", onLockChange);
    document.addEventListener("pointerlockerror", onLockError);

    // MARK: Sound (the browser allows it only after a gesture)
    const toggleSound = () => {
      sound.setOn(!sound.on);
      browserSettings.set(soundKey, sound.on ? "on" : "off");
      updateHud();
    };
    // The door may have been left closed on the last visit.
    sound.setMuffled(!fixtures.isOn({ kind: "door", id: "7.07-7.09" }));
    // The TV stays on over a trip to 2D; the timer of the monitors shows its picture once the chunk is here.
    const wakeTV = () => {
      if (fixtures.isOn(tvFixture)) loadPcScreens().catch(() => say({ ok: false, message: "Obraz televize se nepodařilo načíst." }));
      refreshMonitors();
    };
    wakeTV();
    const stopFixtureSounds = onFixture((kind, _id, on) => {
      if (kind === "tv") wakeTV();
      if (kind === "door") sound.setMuffled(!on);
      sound.play(soundOfFixture(kind, on));
    });
    const wakeSound = () => sound.wake();
    const onVisibility = () => sound.setHidden(document.hidden);
    document.addEventListener("pointerdown", wakeSound, true);
    document.addEventListener("keydown", wakeSound, true);
    document.addEventListener("visibilitychange", onVisibility);

    // MARK: Mode: walk (default) / orbit
    function setMode(next: "walk" | "orbit") {
      if (next === mode) return;
      releasing = locked();
      if (releasing) document.exitPointerLock();
      releaseKeys();
      setFov(cameraFov);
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
      show(null, 0, 0);
      updateHud();
      requestRender();
    }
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
    const updateObstacles = () => {
      const lab = store.project.room;
      obstacles = lab ? walkObstacles(lab, room.fixtures.doorState) : wallBoxes;
    };
    let drawn: Project | null = null;
    const sync = () => {
      const { project } = store;
      if (room.sync(project)) {
        updateObstacles();
        const { room: lab } = project;
        sound.setRacks(lab ? rackPlacements({ ...lab, racks: lab.racks.filter((rack) => rack.slots.length) }).map((p) => ({ x: p.centerX, z: p.frontZ })) : []);
        refreshMonitors();
      }
      if (project !== drawn) {
        const heard = drawn && soundOfChange(drawn, project);
        if (heard) sound.play(heard);
        drawn = project;
        liveRef.current = livePorts?.(project) ?? noPorts;
        cables.sync(project, liveRef.current, portStates?.(project) ?? noStates);
      }
      heldLayer.setDevice(hands.held, project);
      room.setSelected(selectedDevice());
      refreshAim();
      updateHud();
      requestRender();
    };
    controlsRef.current = {
      toggleMode: () => setMode(mode === "walk" ? "orbit" : "walk"),
      toggleSound,
      action: act,
      pickPort(ref) {
        say(hands.clickPort(ref));
        closeDialog();
      },
      unplug: (ref) => say(hands.unplug(ref)),
      pickDevice(pick) {
        say(pick.kind === "device" ? hands.hold(pick.device.id) : hands.create(pick.template));
        sync();
        closeDialog();
      },
      closeOverlay: closeDialog,
    };
    sync();
    const unsubscribe = store.subscribe(sync);

    resize();
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(loop);
      cancelAnimationFrame(hoverFrame);
      window.clearInterval(blinkTimer);
      window.clearInterval(monitorTimer);
      window.clearTimeout(toastTimer);
      controlsRef.current = null;
      if (document.pointerLockElement === el) document.exitPointerLock();
      unsubscribe();
      observer.disconnect();
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("contextmenu", onMenu);
      el.removeEventListener("wheel", onWheel);
      document.removeEventListener("mousemove", onLook);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseKeys);
      document.removeEventListener("pointerlockchange", onLockChange);
      document.removeEventListener("pointerlockerror", onLockError);
      document.removeEventListener("pointerdown", wakeSound, true);
      document.removeEventListener("keydown", wakeSound, true);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearTimeout(lockTimer);
      controls.dispose();
      cables.dispose();
      heldLayer.dispose();
      monitors.dispose();
      stopFixtureSounds();
      sound.dispose();
      room.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
    };
  }, [store, app, livePorts, portStates]);

  // The keys work right after switching to 3D, without a click into the picture first.
  useEffect(() => containerRef.current!.focus({ preventScroll: true }), []);

  const controls = () => controlsRef.current!;
  return (
    <div ref={containerRef} className="room3d-host" tabIndex={-1}>
      <div ref={tooltipRef} className="room3d-tooltip" role="tooltip" style={{ display: "none" }} />
      <RoomHud state={hud} onAction={(id) => controls().action(id)} onMode={() => controls().toggleMode()} onSound={() => controls().toggleSound()} />
      {/* Z closes a dialog like Esc, except while typing; the dialog keeps its keys from the page. */}
      <div
        onKeyDownCapture={(event) => {
          if (event.key === "Escape" || !isBackKey(event) || isEditable(event.target)) return;
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) controls().closeOverlay();
        }}
      >
        {overlay?.kind === "storage" && (
          <Storage
            project={store.project}
            templates={store.catalog.templates}
            onPick={(pick) => controls().pickDevice(pick)}
            onClose={() => controls().closeOverlay()}
          />
        )}
        {overlay?.kind === "pc" && (
          <Suspense fallback={null}>
            <PcScreen store={store} deviceID={overlay.deviceID} onLeave={() => controls().closeOverlay()} />
          </Suspense>
        )}
        {overlay?.kind === "ports" && (
          <PortPicker
            project={store.project}
            live={liveRef.current}
            listing={overlay.listing}
            onPick={(ref) => controls().pickPort(ref)}
            onUnplug={(ref) => controls().unplug(ref)}
            onClose={() => controls().closeOverlay()}
          />
        )}
      </div>
    </div>
  );
}

export default Room3DHost;
