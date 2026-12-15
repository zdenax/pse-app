// Sitting at a lab PC: the Dell monitor with a small Windows-like desktop on it. Loaded lazily from the
// 3D room. The programs and their sessions live in LabPC (lab-pc-screen.tsx), so leaving and coming back
// finds everything as it was.

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { ProjectStoreAPI } from "../core/store-api";
import { useObservable } from "../ui/store-context";
import type { PcBackend, SerialPortInfo } from "./backend";
import type { DesktopWindow, Frame, MenuItem } from "./desktop";
import { PcIcon, type PcIconName } from "./icons";
import { labPCScreen, type LabPC } from "./lab-pc-screen";
import "./pc.css";

export interface PcScreenProps {
  store: ProjectStoreAPI;
  deviceID: string;
  /** The player stands up (button, Z or Esc on the empty desktop). */
  onLeave: () => void;
  /** Builds the backend the first time this PC is used; the NetSketch one by default. */
  makeBackend?: (store: ProjectStoreAPI, deviceID: string) => PcBackend;
}

const focusable = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const isEditable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export function PcScreen({ store, deviceID, onLeave, makeBackend }: PcScreenProps) {
  const pc = labPCScreen(store, deviceID, makeBackend);
  const { desktop } = pc;
  useObservable(desktop);
  const root = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState(false);

  useEffect(() => {
    const element = area.current!;
    const fit = () => desktop.setArea(element.clientWidth, element.clientHeight);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [desktop]);

  // Sitting down: the keyboard goes to the window in front, or to the desktop.
  useEffect(() => {
    const front = desktop.active;
    if (front) desktop.focus(front.id);
    else root.current?.querySelector<HTMLElement>(".pc-desktop-icon")?.focus();
  }, [desktop]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    // In the room, Z is taken before it gets here; this is for the demo page.
    if (event.key === "Escape" || (event.key.toLowerCase() === "z" && !isEditable(event.target))) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) onLeave();
    }
  };

  // Rendered in opening order and stacked with z-index: moving a node would take its focus away.
  const windows = [...desktop.windows].sort((a, b) => a.id - b.id);
  const active = desktop.active;
  return (
    <div ref={root} className="pc-overlay" role="dialog" aria-modal="true" aria-label={`Obrazovka počítače ${pc.backend.hostname}`} onKeyDown={onKeyDown}>
      <header className="pc-seat">
        <span>
          Sedíte u počítače <b>{pc.backend.hostname}</b>
        </span>
        <span className="pc-seat-hint">Z nebo Esc na prázdné ploše: odejít</span>
        <button type="button" className="pc-leave" onClick={onLeave}>
          <PcIcon name="leave" size={16} /> Odejít od PC <kbd>Z</kbd>
        </button>
      </header>
      <div className="pc-monitor">
        <div className="pc-screen">
          <div
            ref={area}
            className="pc-desktop"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) setStart(false);
            }}
          >
            <DesktopIcons pc={pc} />
            {windows.map((item) => (
              <WindowFrame key={item.id} pc={pc} item={item} z={desktop.windows.indexOf(item) + 1} isActive={active?.id === item.id} />
            ))}
            {start && <StartMenu pc={pc} onClose={() => setStart(false)} onLeave={onLeave} />}
          </div>
          <Taskbar pc={pc} start={start} onStart={() => setStart(!start)} />
        </div>
        <div className="pc-chin" aria-hidden="true">
          <span className="pc-power" />
        </div>
      </div>
      {desktop.menu && <SystemMenu pc={pc} />}
    </div>
  );
}

export default PcScreen;

// MARK: Desktop icons

const apps: { name: string; icon: PcIconName; open: (pc: LabPC) => void }[] = [
  { name: "PuTTY", icon: "putty", open: (pc) => pc.openPutty() },
  { name: "Správce technologie Hyper-V", icon: "hyperv", open: (pc) => pc.openHyperV() },
  { name: "Příkazový řádek", icon: "cmd", open: (pc) => pc.openCmd() },
];

function DesktopIcons({ pc }: { pc: LabPC }) {
  const [selected, select] = useState<string | null>(null);
  return (
    <ul className="pc-desktop-icons" aria-label="Plocha">
      {apps.map((app, i) => (
        <li key={app.name}>
          <button
            type="button"
            className={selected === app.name ? "pc-desktop-icon selected" : "pc-desktop-icon"}
            onClick={() => select(app.name)}
            onDoubleClick={() => app.open(pc)}
            onFocus={() => select(app.name)}
            onKeyDown={(event) => {
              const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
              if (event.key === "Enter") {
                event.preventDefault();
                app.open(pc);
              } else if (move) {
                event.preventDefault();
                const list = event.currentTarget.closest("ul")!.querySelectorAll<HTMLElement>(".pc-desktop-icon");
                list[(i + move + list.length) % list.length].focus();
              }
            }}
          >
            <PcIcon name={app.icon} size={40} />
            <span>{app.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// MARK: Windows

type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const edges: Edge[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

/** Dragging the title bar (no edge) or one edge of a window. */
function dragWith(pc: LabPC, item: DesktopWindow, edge: Edge | null) {
  return (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (edge === null && (event.target as HTMLElement).closest("button"))) return;
    event.preventDefault();
    pc.desktop.focus(item.id);
    const startX = event.clientX;
    const startY = event.clientY;
    const from: Frame = item.maximized ? { ...item, x: Math.max(0, startX - item.width / 2), y: 0 } : item;
    const element = event.currentTarget;
    element.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      const dx = next.clientX - startX;
      const dy = next.clientY - startY;
      if (edge === null) return pc.desktop.setFrame(item.id, { ...from, x: from.x + dx, y: from.y + dy });
      const frame = { ...from };
      if (edge.includes("e")) frame.width = from.width + dx;
      if (edge.includes("s")) frame.height = from.height + dy;
      if (edge.includes("w")) {
        frame.width = Math.max(item.minWidth ?? 240, from.width - dx);
        frame.x = from.x + from.width - frame.width;
      }
      if (edge.includes("n")) {
        frame.height = Math.max(item.minHeight ?? 120, from.height - dy);
        frame.y = from.y + from.height - frame.height;
      }
      pc.desktop.setFrame(item.id, frame);
    };
    const up = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
  };
}

function WindowFrame({ pc, item, z, isActive }: { pc: LabPC; item: DesktopWindow; z: number; isActive: boolean }) {
  const { desktop } = pc;
  const frame = useRef<HTMLDivElement>(null);
  const iconRef = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const blocked = desktop.isBlocked(item.id);
  // A window under its dialog takes no keys or clicks (React 18 does not know the attribute).
  useEffect(() => void body.current?.toggleAttribute("inert", blocked), [blocked]);

  // Opened or brought to the front: take the keyboard unless it is already inside.
  useEffect(() => {
    const element = frame.current;
    if (!element || item.minimized || element.contains(document.activeElement)) return;
    const target = element.querySelector<HTMLElement>("[data-autofocus]:not([disabled])") ?? element.querySelector<HTMLElement>(`.pc-window-body ${focusable}`) ?? element;
    target.focus({ preventScroll: true });
  }, [item.focusToken, item.minimized]);

  const openMenu = () => {
    const box = iconRef.current!.getBoundingClientRect();
    desktop.openMenu(item.id, box.left, box.bottom + 2);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey && event.key === " ") {
      event.preventDefault();
      openMenu();
    } else if (event.altKey && event.key === "F4") {
      event.preventDefault();
      desktop.requestClose(item.id);
    } else if (event.key === "Tab" && !event.defaultPrevented) {
      // Tab goes round inside the window, as in a Windows dialog.
      const list = [...frame.current!.querySelectorAll<HTMLElement>(`.pc-window-body ${focusable}`)].filter(
        // Hidden ones out, and a radio group is one stop: its checked button (arrows move inside).
        (element) => element.offsetParent !== null && !(element instanceof HTMLInputElement && element.type === "radio" && !element.checked && frame.current!.querySelector(`input[type=radio][name="${element.name}"]:checked`)),
      );
      if (list.length === 0) return;
      const at = list.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? (at <= 0 ? list.length - 1 : at - 1) : at === list.length - 1 ? 0 : at + 1;
      event.preventDefault();
      list[next].focus();
    } else if (event.key === "Escape") {
      // Never leaves the PC from inside a window: a dialog cancels, a terminal has sent ESC already.
      event.stopPropagation();
      if (!event.defaultPrevented && item.fixed) {
        event.preventDefault();
        desktop.requestClose(item.id);
      }
    }
  };

  const style = item.maximized
    ? { zIndex: z, left: 0, top: 0, width: "100%", height: "100%" }
    : { zIndex: z, left: item.x, top: item.y, width: item.width, height: item.height };
  const className = ["pc-window", isActive ? "active" : "", item.maximized ? "maximized" : "", item.look === "dark" ? "dark" : "", item.minimized ? "minimized" : ""].filter(Boolean).join(" ");
  return (
    <div
      ref={frame}
      className={className}
      style={style}
      role={item.fixed ? "dialog" : "region"}
      aria-label={item.title}
      tabIndex={-1}
      onPointerDownCapture={() => {
        desktop.closeMenu();
        if (!isActive) desktop.focus(item.id);
      }}
      onKeyDown={onKeyDown}
    >
      <div className="pc-titlebar" onPointerDown={dragWith(pc, item, null)} onDoubleClick={() => desktop.toggleMaximize(item.id)}>
        <button ref={iconRef} type="button" tabIndex={-1} className="pc-titlebar-icon" aria-label="Nabídka okna" onClick={openMenu}>
          {item.icon === "none" ? <span className="pc-titlebar-gap" /> : <PcIcon name={item.icon} />}
        </button>
        <span className="pc-titlebar-text">{item.title}</span>
        {!item.fixed && (
          <>
            <button type="button" tabIndex={-1} className="pc-caption" aria-label="Minimalizovat" onClick={() => desktop.minimize(item.id)}>
              <svg viewBox="0 0 10 10" aria-hidden="true">
                <path d="M0 5h10" />
              </svg>
            </button>
            <button type="button" tabIndex={-1} className="pc-caption" aria-label={item.maximized ? "Obnovit" : "Maximalizovat"} onClick={() => desktop.toggleMaximize(item.id)}>
              <svg viewBox="0 0 10 10" aria-hidden="true">
                {item.maximized ? <path d="M2 .5h7.5V8M.5 2.5h7v7h-7z" /> : <path d="M.5 .5h9v9h-9z" />}
              </svg>
            </button>
          </>
        )}
        <button type="button" tabIndex={-1} className="pc-caption close" aria-label="Zavřít" onClick={() => desktop.requestClose(item.id)}>
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path d="M0 0l10 10M10 0L0 10" />
          </svg>
        </button>
      </div>
      <div ref={body} className="pc-window-body">
        {item.content(item.id)}
      </div>
      {!item.fixed && !item.maximized && edges.map((edge) => <div key={edge} className={`pc-edge ${edge}`} onPointerDown={dragWith(pc, item, edge)} />)}
    </div>
  );
}

// MARK: System menu

function SystemMenu({ pc }: { pc: LabPC }) {
  const { desktop } = pc;
  const menu = desktop.menu!;
  const item = desktop.get(menu.id);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>("button:not([disabled])")?.focus();
    const close = (event: PointerEvent) => {
      if (!list.current?.contains(event.target as Node)) desktop.closeMenu();
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [desktop, menu]);
  if (!item) return null;
  const items: MenuItem[] = [
    ...(item.menu?.() ?? []),
    ...(item.menu ? [{ label: "" }] : []),
    { label: "Minimalizovat", run: () => desktop.minimize(item.id), disabled: !!item.fixed },
    { label: item.maximized ? "Obnovit" : "Maximalizovat", run: () => desktop.toggleMaximize(item.id), disabled: !!item.fixed },
    { label: "" },
    { label: "Zavřít\tAlt+F4", run: () => desktop.requestClose(item.id) },
  ];
  const back = () => {
    desktop.closeMenu();
    desktop.focus(item.id);
  };
  return (
    <ul
      ref={list}
      className="pc-menu"
      role="menu"
      style={{ left: menu.x, top: menu.y }}
      onKeyDown={(event) => {
        event.stopPropagation();
        const buttons = [...list.current!.querySelectorAll<HTMLElement>("button:not([disabled])")];
        const at = buttons.indexOf(document.activeElement as HTMLElement);
        const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
        if (move) {
          event.preventDefault();
          buttons[(at + move + buttons.length) % buttons.length]?.focus();
        } else if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          back();
        }
      }}
    >
      {items.map((entry, i) =>
        entry.run ? (
          <li key={i} role="none">
            <button
              type="button"
              role="menuitem"
              disabled={entry.disabled}
              onClick={() => {
                back();
                entry.run!();
              }}
            >
              {entry.label.split("\t").map((part, k) => (
                <span key={k}>{part}</span>
              ))}
            </button>
          </li>
        ) : (
          <li key={i} role="separator" />
        ),
      )}
    </ul>
  );
}

// MARK: Start menu and taskbar

function StartMenu({ pc, onClose, onLeave }: { pc: LabPC; onClose: () => void; onLeave: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLElement>("button")?.focus(), []);
  return (
    <div
      ref={ref}
      className="pc-start"
      role="menu"
      aria-label="Start"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <p className="pc-start-title">Připnuté</p>
      <div className="pc-start-apps">
        {apps.map((app) => (
          <button
            key={app.name}
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              app.open(pc);
            }}
          >
            <PcIcon name={app.icon} size={32} />
            <span>{app.name}</span>
          </button>
        ))}
      </div>
      <div className="pc-start-foot">
        <span>
          <PcIcon name="host" size={20} /> {pc.backend.hostname}
        </span>
        <button type="button" role="menuitem" onClick={onLeave}>
          <PcIcon name="leave" size={16} /> Odejít od PC
        </button>
      </div>
    </div>
  );
}

function Taskbar({ pc, start, onStart }: { pc: LabPC; start: boolean; onStart: () => void }) {
  const { desktop } = pc;
  const active = desktop.active;
  const own = desktop.windows.filter((item) => item.owner === undefined).sort((a, b) => a.id - b.id);
  const front = active && topOwner(pc, active.id);
  return (
    <div className="pc-taskbar">
      <div className="pc-taskbar-apps">
        <TaskButton label="Start" pressed={start} onClick={onStart}>
          <PcIcon name="start" size={20} />
        </TaskButton>
        {apps.map((app) => (
          <TaskButton key={app.name} label={`Spustit: ${app.name}`} onClick={() => app.open(pc)}>
            <PcIcon name={app.icon} size={22} />
          </TaskButton>
        ))}
        {own.length > 0 && <span className="pc-taskbar-gap" />}
        {own.map((item) => (
          <TaskButton key={item.id} label={item.title} pressed={front === item.id && !item.minimized} running onClick={() => desktop.toggle(item.id)}>
            <PcIcon name={item.icon === "none" ? "putty" : item.icon} size={18} />
            <span className="pc-task-title">{item.title}</span>
          </TaskButton>
        ))}
      </div>
      <Tray pc={pc} />
    </div>
  );
}

/** The window a dialog belongs to, for the taskbar. */
function topOwner(pc: LabPC, id: number): number {
  const owner = pc.desktop.get(id)?.owner;
  return owner === undefined ? id : topOwner(pc, owner);
}

function TaskButton({ label, pressed, running, onClick, children }: { label: string; pressed?: boolean; running?: boolean; onClick: () => void; children: ReactNode }) {
  const className = ["pc-task", pressed ? "pressed" : "", running ? "running" : ""].filter(Boolean).join(" ");
  return (
    <button type="button" className={className} title={label} aria-label={label} aria-pressed={running ? pressed : undefined} onClick={onClick}>
      {children}
    </button>
  );
}

function Tray({ pc }: { pc: LabPC }) {
  const [now, setNow] = useState(() => new Date());
  const [ports, setPorts] = useState<SerialPortInfo[] | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const toggle = () => {
    if (ports) return setPorts(null);
    void pc.backend.serialPorts().then(setPorts, () => setPorts([]));
  };
  return (
    <div className="pc-tray">
      <button type="button" className="pc-task" aria-label="Sériové porty" aria-expanded={!!ports} title="Sériové porty" onClick={toggle}>
        <PcIcon name="serial" size={18} />
      </button>
      {ports && (
        <div className="pc-flyout" role="status">
          <strong>Sériové porty</strong>
          {ports.length === 0 && <p>Počítač nemá žádný sériový port.</p>}
          {ports.map((port) => (
            <p key={port.name}>
              <b>{port.name}</b> {port.note}
            </p>
          ))}
        </div>
      )}
      <div className="pc-clock" aria-label="Hodiny">
        <span>{now.toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" })}</span>
        <span>{`${now.getDate()}. ${now.getMonth() + 1}. ${now.getFullYear()}`}</span>
      </div>
    </div>
  );
}
