// The programs of one lab PC and their windows. One object per PC, kept as long as the project is open,
// so sessions go on while the player walks around.

import type { ProjectStoreAPI } from "../core/store-api";
import type { PcBackend, VmInfo } from "./backend";
import { copyText } from "./clipboard";
import { Desktop, type WindowSpec } from "./desktop";
import { VmDialog, HyperVManager, NewVmWizard } from "./HyperV";
import type { PcIconName } from "./icons";
import { createNetsketchBackend } from "./netsketch-backend";
import { AboutPutty, EventLog, FontDialog, MessageBox, PuttyHelp, type MessageButton } from "./PuttyDialogs";
import { PuttyConfig } from "./PuttyConfig";
import { defaultSettings, SavedSessions, targetName, type PuttySettings } from "./putty-settings";
import { TerminalModel, type Opener, type TerminalHooks } from "./terminal-model";
import { TerminalView, terminalSize } from "./TerminalView";

const titlebar = 31;
const border = 2;

const cmdSettings: PuttySettings = {
  ...defaultSettings,
  cols: 100,
  rows: 26,
  font: "Cascadia Mono",
  cursor: "vertical",
  cursorBlinks: true,
  gap: 8,
  bell: "none",
  colours: defaultSettings.colours.map((colour, i) => ["#cccccc", "#ffffff", "#0c0c0c", "#555555", "#0c0c0c", "#ffffff"][i] ?? colour),
};

export class LabPC {
  readonly desktop = new Desktop();
  readonly sessions = new SavedSessions();

  constructor(readonly backend: PcBackend) {}

  // MARK: Messages

  /** A message box over a window; `answer` gets the pressed button. */
  message(owner: number | undefined, title: string, text: string, kind: "error" | "question" | "info", answer?: (button: MessageButton) => void, buttons: MessageButton[] = ["OK"]): void {
    let pressed: MessageButton | null = null;
    const id = this.desktop.open({
      title,
      icon: "none",
      owner,
      fixed: true,
      width: 400,
      height: 150 + Math.max(0, Math.ceil(text.length / 46) + text.split("\n").length - 2) * 17,
      content: () => (
        <MessageBox
          text={text}
          kind={kind}
          buttons={buttons}
          onPress={(button) => {
            pressed = button;
            this.desktop.close(id);
          }}
        />
      ),
      onClosed: () => answer?.(pressed ?? buttons[buttons.length - 1]),
    });
  }

  /** Runs a request and shows why it was refused. */
  async attempt(owner: number | undefined, title: string, request: () => Promise<void>): Promise<boolean> {
    try {
      await request();
      return true;
    } catch (error) {
      this.message(owner, title, error instanceof Error ? error.message : String(error), "error");
      return false;
    }
  }

  private single(title: string, spec: Omit<WindowSpec, "title">): void {
    const open = this.desktop.windows.find((item) => item.title === title && item.owner === spec.owner);
    if (open) this.desktop.focus(open.id);
    else this.desktop.open({ title, ...spec });
  }

  // MARK: PuTTY

  openPutty = (): void => {
    this.desktop.open({
      title: "PuTTY Configuration",
      icon: "putty",
      fixed: true,
      width: 480,
      height: 486,
      content: (id) => (
        <PuttyConfig
          pc={this}
          windowID={id}
          initial={this.sessions.load("Default Settings")!}
          onDone={(settings) => {
            this.desktop.close(id);
            this.openPuttyTerminal(settings);
          }}
        />
      ),
    });
  };

  openPuttyTerminal(settings: PuttySettings): void {
    const opener: Opener = (events) =>
      model.settings.protocol === "serial"
        ? this.backend.openSerial(model.settings.serialLine, model.settings, events)
        : this.backend.openNetwork({ protocol: model.settings.protocol, host: model.settings.host, port: model.settings.port, user: model.settings.user }, events);
    const model: TerminalModel = this.terminal(settings, opener, {
      failed: (id, message, fatal) => {
        const { protocol, closeOnExit } = model.settings;
        const isSerial = protocol === "serial";
        // A port that does not open ends the program; a lost connection leaves the window to be read.
        if (!fatal && isSerial) {
          this.message(id, "PuTTY Error", `Unable to open connection to\n${targetName(model.settings)}\n${message}`, "error", () => this.desktop.close(id));
        } else this.message(id, "PuTTY Fatal Error", message, "error", () => closeOnExit === "always" && this.desktop.close(id));
      },
      ended: (id) => model.settings.closeOnExit !== "never" && this.desktop.close(id),
      close: (id) => {
        if (model.state === "inactive" || !model.settings.warnOnClose) return true;
        this.message(id, "PuTTY Exit Confirmation", "Are you sure you want to close this session?", "question", (button) => button === "OK" && this.desktop.close(id), ["OK", "Cancel"]);
        return false;
      },
      menu: (id) => [
        ...(model.state === "inactive" ? [{ label: "Restart Session", run: () => void model.connect() }] : []),
        { label: "Event Log", run: () => this.desktop.open({ title: "PuTTY Event Log", icon: "none", owner: id, fixed: true, width: 460, height: 300, content: (log) => <EventLog lines={model.log} onClose={() => this.desktop.close(log)} /> }) },
        { label: "" },
        { label: "New Session...", run: this.openPutty },
        { label: "Duplicate Session", run: () => this.openPuttyTerminal(model.settings) },
        { label: "Change Settings...", run: () => this.changeSettings(id, model) },
        { label: "" },
        { label: "Copy All to Clipboard", run: () => copyText(model.term.allText()) },
        {
          label: "Clear Scrollback",
          run: () => {
            model.term.clearScrollback();
            model.changed();
          },
        },
        {
          label: "Reset Terminal",
          run: () => {
            model.term.reset();
            model.changed();
          },
        },
        { label: "" },
        { label: "Help", run: () => this.openPuttyHelp() },
        { label: "About PuTTY", run: () => this.openAbout(id) },
      ],
    });
    void model.connect();
  }

  private changeSettings(owner: number, model: TerminalModel): void {
    this.single("PuTTY Reconfiguration", {
      icon: "putty",
      owner,
      fixed: true,
      width: 480,
      height: 486,
      content: (id) => (
        <PuttyConfig
          pc={this}
          windowID={id}
          initial={model.settings}
          running
          onDone={(settings) => {
            const { cols, rows } = model.settings;
            model.apply(settings);
            const item = this.desktop.get(owner);
            if (item && (settings.cols !== cols || settings.rows !== rows)) {
              const size = terminalSize(settings);
              this.desktop.setFrame(owner, { x: item.x, y: item.y, width: size.width + border, height: size.height + titlebar + border });
            }
            this.desktop.close(id);
          }}
        />
      ),
    });
  }

  openFont(owner: number, settings: PuttySettings, onPick: (font: string, size: number) => void): void {
    const id = this.desktop.open({
      title: "Font",
      icon: "none",
      owner,
      fixed: true,
      width: 380,
      height: 330,
      content: () => (
        <FontDialog
          font={settings.font}
          size={settings.fontSize}
          onCancel={() => this.desktop.close(id)}
          onPick={(font, size) => {
            onPick(font, size);
            this.desktop.close(id);
          }}
        />
      ),
    });
  }

  openAbout(owner?: number): void {
    this.single("About PuTTY", { icon: "none", owner, fixed: true, width: 350, height: 230, content: (id) => <AboutPutty onClose={() => this.desktop.close(id)} /> });
  }

  openPuttyHelp(): void {
    this.single("PuTTY: nápověda", { icon: "putty", width: 520, height: 420, minWidth: 320, content: () => <PuttyHelp /> });
  }

  // MARK: Command prompt

  openCmd = (): void => {
    const model = this.terminal(
      cmdSettings,
      (events) => this.backend.openCommandPrompt(events),
      {
        failed: (id, message) => this.message(id, "Příkazový řádek", message, "error"),
        ended: (id) => this.desktop.close(id),
      },
      { title: "Příkazový řádek", icon: "cmd", look: "dark" },
    );
    void model.connect();
  };

  // MARK: Hyper-V

  openHyperV = (): void => {
    this.single("Správce technologie Hyper-V", {
      icon: "hyperv",
      width: 900,
      height: 500,
      minWidth: 560,
      minHeight: 320,
      content: (id) => <HyperVManager pc={this} windowID={id} />,
    });
  };

  openNewVm(owner: number): void {
    this.single("Průvodce vytvořením nového virtuálního počítače", {
      icon: "hyperv",
      owner,
      fixed: true,
      width: 620,
      height: 400,
      content: (id) => <NewVmWizard pc={this} windowID={id} />,
    });
  }

  openVmSettings(owner: number, vm: VmInfo): void {
    this.desktop.open({ title: `Nastavení: ${vm.name}`, icon: "hyperv", owner, fixed: true, width: 480, height: 300, content: (id) => <VmDialog pc={this} windowID={id} vm={vm} /> });
  }

  openVmConsole(vm: VmInfo): void {
    const name = `${vm.name} na ${this.backend.hostname}`;
    const model = this.terminal(
      { ...cmdSettings, cols: 90, rows: 24 },
      (events) => this.backend.vms.openConsole(vm.id, events),
      {
        failed: (id, message) => this.message(id, "Připojení k virtuálnímu počítači", message, "error", () => this.desktop.close(id)),
        ended: (id) => this.desktop.close(id),
      },
      { title: `${name} – Připojení k virtuálnímu počítači`, icon: "vm" },
    );
    void model.connect();
  }

  // MARK: Terminal windows

  private terminal(
    settings: PuttySettings,
    opener: Opener,
    on: {
      failed(id: number, message: string, fatal: boolean): void;
      ended(id: number): void;
      close?(id: number): boolean;
      menu?(id: number): ReturnType<NonNullable<WindowSpec["menu"]>>;
    },
    look?: { title: string } & Pick<WindowSpec, "icon" | "look">,
  ): TerminalModel {
    let id = -1;
    const hooks: TerminalHooks = {
      changed: (model) => this.desktop.setTitle(id, model.title),
      failed: (_, message, fatal) => on.failed(id, message, fatal),
      ended: () => on.ended(id),
    };
    const model = new TerminalModel(settings, opener, hooks, look?.title);
    const size = terminalSize(settings);
    id = this.desktop.open({
      title: model.title,
      icon: look?.icon ?? "putty",
      look: look?.look,
      width: size.width + border,
      height: size.height + titlebar + border,
      minWidth: 260,
      minHeight: 140,
      content: () => <TerminalView model={model} active={this.desktop.active?.id === id} onMenu={(x, y) => this.desktop.openMenu(id, x, y)} />,
      menu: on.menu && (() => on.menu!(id)),
      onClose: () => on.close?.(id) ?? true,
      onClosed: () => model.dispose(),
    });
    return model;
  }
}

/** The programs on the desktop and in the taskbar. */
export const apps: { name: string; icon: PcIconName; open: (pc: LabPC) => void }[] = [
  { name: "PuTTY", icon: "putty", open: (pc) => pc.openPutty() },
  { name: "Správce technologie Hyper-V", icon: "hyperv", open: (pc) => pc.openHyperV() },
  { name: "Příkazový řádek", icon: "cmd", open: (pc) => pc.openCmd() },
];

// MARK: One PC per device

const screens = new WeakMap<ProjectStoreAPI, Map<string, LabPC>>();

/** The screen of a PC as the player left it. `make` builds the backend the first time (another one can be given, see backend.ts). */
export function labPCScreen(store: ProjectStoreAPI, deviceID: string, make: (store: ProjectStoreAPI, deviceID: string) => PcBackend = createNetsketchBackend): LabPC {
  let pcs = screens.get(store);
  if (!pcs) screens.set(store, (pcs = new Map()));
  // PCs of a closed project or deleted ones are gone with their sessions.
  for (const id of [...pcs.keys()]) if (!store.project.devices.some((device) => device.id === id)) pcs.delete(id);
  let pc = pcs.get(deviceID);
  if (!pc) {
    pc = new LabPC(make(store, deviceID));
    pcs.set(deviceID, pc);
  }
  return pc;
}

/** The PCs of the project somebody has sat at, by device id: these have a running screen. */
export function usedPCs(store: ProjectStoreAPI): Map<string, LabPC> {
  const present = new Set(store.project.devices.map((device) => device.id));
  return new Map([...(screens.get(store) ?? [])].filter(([id]) => present.has(id)));
}
