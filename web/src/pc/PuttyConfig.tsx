// The "PuTTY Configuration" window. The panels that mean something here work; in the others the controls
// are grey, so nobody believes a setting that does nothing.

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { FlowControl, Parity } from "./backend";
import type { LabPC } from "./lab-pc-screen";
import { colourNames, defaultPorts, defaultSessionName, sanitize, type PuttyProtocol, type PuttySettings } from "./putty-settings";
import { treeRows, treeStep } from "./putty-tree";

interface PanelProps {
  settings: PuttySettings;
  set: (part: Partial<PuttySettings>) => void;
  pc: LabPC;
  windowID: number;
}

const others: [PuttyProtocol, string][] = [["telnet", "Telnet"], ["rlogin", "Rlogin"], ["raw", "Raw"], ["supdup", "SUPDUP"]];

export function PuttyConfig({
  pc,
  windowID,
  initial,
  running = false,
  onDone,
}: {
  pc: LabPC;
  windowID: number;
  initial: PuttySettings;
  /** "Change Settings..." of an open session: without the connection itself. */
  running?: boolean;
  onDone: (settings: PuttySettings) => void;
}) {
  // The draft lives with the window, so it is still there when the player sits down again.
  const draft = draftOf(pc, windowID, initial, running);
  const [, redraw] = useState(0);
  const set = (part: Partial<PuttySettings>) => {
    Object.assign(draft.settings, part);
    redraw((n) => n + 1);
  };
  const show = (category: string) => {
    draft.category = category;
    redraw((n) => n + 1);
  };
  const toggle = (name: string) => {
    if (!draft.closed.delete(name)) draft.closed.add(name);
    redraw((n) => n + 1);
  };
  const hostRef = useRef<HTMLInputElement>(null);

  const { settings, category, closed } = draft;
  const isHidden = (name: string) => running && ["Serial", "SSH", "Telnet", "Rlogin", "SUPDUP", "Proxy", "Data"].includes(name);
  const rows = treeRows(closed).filter((row) => !isHidden(row.name) && !(row.parent && isHidden(row.parent)) && !(running && row.name === "Connection"));

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!running && !(settings.protocol === "serial" ? settings.serialLine : settings.host).trim()) {
      show("Session");
      requestAnimationFrame(() => hostRef.current?.focus());
      return;
    }
    onDone(sanitize(settings));
  };

  const props: PanelProps = { settings, set, pc, windowID };
  return (
    <form
      className="w32 putty"
      onSubmit={submit}
      onKeyDown={(event) => {
        // Enter anywhere means the default button, as in the real dialog (text fields do it themselves).
        const target = event.target as HTMLElement;
        if (event.key === "Enter" && (target.tagName === "LI" || (target instanceof HTMLInputElement && /^(radio|checkbox)$/.test(target.type)))) {
          event.preventDefault();
          event.currentTarget.requestSubmit();
        }
      }}
    >
      <div className="putty-main">
        <div className="putty-categories">
          <span id={`putty-tree-${windowID}`}>Category:</span>
          <ul
            className="putty-tree"
            role="tree"
            aria-labelledby={`putty-tree-${windowID}`}
            onKeyDown={(event) => {
              const step = treeStep(rows, category, event.key);
              if (!step) return;
              event.preventDefault();
              if (step.toggle) toggle(step.toggle);
              if (!step.select) return;
              show(step.select);
              event.currentTarget.querySelector<HTMLElement>(`[data-name="${step.select}"]`)?.focus();
            }}
          >
            {rows.map((row) => (
              <li
                key={row.name}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-selected={row.name === category}
                aria-expanded={row.hasChildren ? row.open : undefined}
                data-name={row.name}
                tabIndex={row.name === category ? 0 : -1}

                onClick={() => show(row.name)}
                onDoubleClick={() => row.hasChildren && toggle(row.name)}
              >
                {row.guides.map((line, k) => (
                  <span key={k} className={line ? "putty-guide line" : "putty-guide"} aria-hidden="true" />
                ))}
                <span className={row.last ? "putty-elbow last" : "putty-elbow"} aria-hidden="true" />
                <span
                  className={row.hasChildren ? "putty-twig box" : "putty-twig"}
                  aria-hidden="true"
                  onClick={(event) => {
                    if (!row.hasChildren) return;
                    event.stopPropagation();
                    toggle(row.name);
                  }}
                >
                  {row.hasChildren ? (row.open ? "−" : "+") : ""}
                </span>
                <span className="putty-name">{row.name}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="putty-panel" key={category}>
          {category === "Session" ? <SessionPanel {...props} hostRef={hostRef} running={running} onOpen={submit} onLoad={set} /> : panel(category, props)}
        </div>
      </div>
      <div className="putty-buttons">
        {!running && (
          <>
            <button type="button" className="w32-button" onClick={() => pc.openAbout(windowID)}>
              About
            </button>
            <button type="button" className="w32-button" onClick={() => pc.openPuttyHelp()}>
              Help
            </button>
          </>
        )}
        <span className="spacer" />
        <button type="submit" className="w32-button default">
          {running ? "Apply" : "Open"}
        </button>
        <button type="button" className="w32-button" onClick={() => pc.desktop.requestClose(windowID)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

interface Draft {
  settings: PuttySettings;
  category: string;
  closed: Set<string>;
  sessionName: string;
  picked: string;
}
const drafts = new WeakMap<LabPC, Map<number, Draft>>();

export function draftOf(pc: LabPC, windowID: number, initial: PuttySettings, running: boolean): Draft {
  let map = drafts.get(pc);
  if (!map) drafts.set(pc, (map = new Map()));
  let draft = map.get(windowID);
  if (!draft) {
    draft = { settings: { ...initial }, category: running ? "Appearance" : "Session", closed: new Set(["SSH"]), sessionName: "", picked: defaultSessionName };
    map.set(windowID, draft);
  }
  return draft;
}

// MARK: Parts of the panels

function Group({ title, children, off }: { title?: string; children: ReactNode; off?: boolean }) {
  return (
    <fieldset className="w32-group" disabled={off}>
      {title && <legend>{title}</legend>}
      {children}
    </fieldset>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange?: (value: boolean) => void }) {
  return (
    <label className="w32-check">
      <input type="checkbox" checked={checked} disabled={!onChange} onChange={(event) => onChange?.(event.target.checked)} />
      {label}
    </label>
  );
}

/** A row or a column of radio buttons; an option with `null` as its value is not available. */
function Radios<T extends string>({ label, value, options, onChange, column }: { label: string; value: T; options: [T | null, string][]; onChange?: (value: T) => void; column?: boolean }) {
  const name = useId();
  return (
    <div className="w32-radios" role="radiogroup" aria-label={label}>
      <span>{label}</span>
      <div className={column ? "column" : undefined}>
        {options.map(([option, text]) => (
          <label key={text}>
            <input type="radio" name={name} checked={option === value} disabled={!onChange || option === null} onChange={() => option !== null && onChange?.(option)} />
            {text}
          </label>
        ))}
      </div>
    </div>
  );
}

function NumberBox({ label, value, onChange, width = 64 }: { label: string; value: number; onChange: (value: number) => void; width?: number }) {
  const [text, setText] = useState(String(value));
  const number = (input: string) => Math.abs(Number.parseInt(input, 10)) || 0;
  return (
    <label className="w32-field">
      <span>{label}</span>
      <input
        type="text"
        inputMode="numeric"
        style={{ width }}
        value={number(text) === value ? text : String(value)}
        onChange={(event) => {
          setText(event.target.value);
          onChange(number(event.target.value));
        }}
      />
    </label>
  );
}

const Panel = ({ title, children }: { title: string; children: ReactNode }) => (
  <>
    <h3 className="putty-title">{title}</h3>
    {children}
  </>
);

// MARK: Session

function SessionPanel({ settings, set, pc, windowID, hostRef, running, onOpen, onLoad }: PanelProps & {
  hostRef: React.RefObject<HTMLInputElement>;
  running: boolean;
  onOpen: () => void;
  onLoad: (settings: PuttySettings) => void;
}) {
  const draft = drafts.get(pc)!.get(windowID)!;
  const [, redraw] = useState(0);
  const pick = (part: Partial<Draft>) => {
    Object.assign(draft, part);
    redraw((n) => n + 1);
  };
  const { sessions } = pc;
  const isSerial = settings.protocol === "serial";
  const isOther = !isSerial && settings.protocol !== "ssh";
  const name = useId();

  const choose = (protocol: PuttyProtocol) =>
    set({ protocol, port: protocol !== "serial" && (settings.port === 0 || Object.values(defaultPorts).includes(settings.port)) ? defaultPorts[protocol] : settings.port });
  const load = (session: string): boolean => {
    const stored = sessions.load(session);
    if (!stored) return false;
    onLoad({ ...stored });
    pick({ picked: session, sessionName: session === defaultSessionName ? "" : session });
    return true;
  };

  return (
    <Panel title="Basic options for your PuTTY session">
      <Group title="Specify the destination you want to connect to" off={running}>
        <div className="putty-target">
          <label className="w32-stack">
            {isSerial ? "Serial line" : "Host Name (or IP address)"}
            <input
              ref={hostRef}
              type="text"
              data-autofocus
              value={isSerial ? settings.serialLine : settings.host}
              onChange={(event) => set(isSerial ? { serialLine: event.target.value } : { host: event.target.value })}
            />
          </label>
          <div className="w32-stack narrow">
            <label htmlFor={`${name}-port`}>{isSerial ? "Speed" : "Port"}</label>
            <input
              id={`${name}-port`}
              type="text"
              inputMode="numeric"
              value={(isSerial ? settings.speed : settings.port) || ""}
              onChange={(event) => {
                const number = Number(event.target.value.replace(/\D/g, "").slice(0, 7));
                set(isSerial ? { speed: number } : { port: number });
              }}
            />
          </div>
        </div>
        <div className="putty-types" role="radiogroup" aria-label="Connection type">
          <span>Connection type:</span>
          <div>
            <label>
              <input type="radio" name={name} checked={settings.protocol === "ssh"} onChange={() => choose("ssh")} />
              SSH
            </label>
            <label>
              <input type="radio" name={name} checked={isSerial} onChange={() => choose("serial")} />
              Serial
            </label>
            <label>
              <input type="radio" name={name} checked={isOther} onChange={() => choose("telnet")} />
              Other:
            </label>
            <select aria-label="Other connection type" value={isOther ? settings.protocol : "telnet"} onChange={(event) => choose(event.target.value as PuttyProtocol)}>
              {others.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Group>

      <Group title="Load, save or delete a stored session">
        <label className="w32-stack">
          Saved Sessions
          <input
            type="text"
            value={draft.sessionName}
            onChange={(event) => pick({ sessionName: event.target.value })}
            onKeyDown={(event) => {
              // Enter on the name of a stored session opens it, as in the real dialog.
              if (event.key === "Enter" && !running && sessions.names.includes(draft.sessionName)) load(draft.sessionName);
            }}
          />
        </label>
        <div className="putty-sessions">
          <select
            size={6}
            aria-label="Stored sessions"
            value={draft.picked}
            onChange={(event) => pick({ picked: event.target.value })}
            onDoubleClick={() => {
              // "Default Settings" only loads: it has no target to connect to.
              if (!running && load(draft.picked) && draft.picked !== defaultSessionName) onOpen();
            }}
          >
            {sessions.names.map((session) => (
              <option key={session}>{session}</option>
            ))}
          </select>
          <div className="putty-session-buttons">
            <button type="button" className="w32-button" disabled={running} onClick={() => load(draft.picked)}>
              Load
            </button>
            <button
              type="button"
              className="w32-button"
              onClick={() => {
                const target = draft.sessionName.trim() || draft.picked;
                sessions.save(target, settings);
                pick({ picked: target });
              }}
            >
              Save
            </button>
            <button type="button" className="w32-button" disabled={draft.picked === defaultSessionName} onClick={() => sessions.delete(draft.picked) && pick({ picked: defaultSessionName })}>
              Delete
            </button>
          </div>
        </div>
      </Group>

      <Radios
        label="Close window on exit:"
        value={settings.closeOnExit}
        options={[["always", "Always"], ["never", "Never"], ["clean", "Only on clean exit"]]}
        onChange={(closeOnExit) => set({ closeOnExit })}
      />
    </Panel>
  );
}

// MARK: The other panels

const parities: Parity[] = ["None", "Odd", "Even", "Mark", "Space"];
const flows: FlowControl[] = ["None", "XON/XOFF", "RTS/CTS", "DSR/DTR"];

function panel(category: string, { settings, set, pc, windowID }: PanelProps): ReactNode {
  switch (category) {
    case "Terminal":
      return (
        <Panel title="Options controlling the terminal emulation">
          <Group title="Set various terminal options">
            <Check label="Auto wrap mode initially on" checked={settings.autowrap} onChange={(autowrap) => set({ autowrap })} />
            <Check label="DEC Origin Mode initially on" checked={false} />
            <Check label="Implicit CR in every LF" checked={settings.crInLf} onChange={(crInLf) => set({ crInLf })} />
            <Check label="Implicit LF in every CR" checked={settings.lfInCr} onChange={(lfInCr) => set({ lfInCr })} />
            <Check label="Use background colour to erase screen" checked={false} />
            <Check label="Enable blinking text" checked={false} />
          </Group>
          <Group title="Line discipline options">
            <Radios label="Local echo:" value={settings.localEcho} options={[["auto", "Auto"], ["on", "Force on"], ["off", "Force off"]]} onChange={(localEcho) => set({ localEcho })} />
            <Radios label="Local line editing:" value="auto" options={[["auto", "Auto"], ["on", "Force on"], ["off", "Force off"]]} />
          </Group>
          <GreyNote />
        </Panel>
      );
    case "Keyboard":
      return (
        <Panel title="Options controlling the effects of keys">
          <Group title="Change the sequences sent by:">
            <Radios label="The Backspace key" value={settings.backspace} options={[["bs", "Control-H"], ["del", "Control-? (127)"]]} onChange={(backspace) => set({ backspace })} />
            <Radios label="The Home and End keys" value={settings.homeEnd} options={[["standard", "Standard"], ["rxvt", "rxvt"]]} onChange={(homeEnd) => set({ homeEnd })} />
            <Radios label="The Function keys and keypad" value="esc" options={[["esc", "ESC[n~"], ["linux", "Linux"], ["xterm", "Xterm R6"], ["vt400", "VT400"]]} />
          </Group>
          <Group title="Application keypad settings:">
            <Radios label="Initial state of cursor keys:" value="normal" options={[["normal", "Normal"], ["app", "Application"]]} />
            <Radios label="Initial state of numeric keypad:" value="normal" options={[["normal", "Normal"], ["app", "Application"], ["nh", "NetHack"]]} />
          </Group>
          <GreyNote />
        </Panel>
      );
    case "Bell":
      return (
        <Panel title="Options controlling the terminal bell">
          <Group title="Set the style of bell">
            <Radios
              label="Action to happen when a bell occurs:"
              column
              value={settings.bell}
              options={[["none", "None (bell disabled)"], [null, "Make default system alert sound"], ["visual", "Visual bell (flash window)"], [null, "Beep using the PC speaker"], [null, "Play a custom sound file"]]}
              onChange={(bell) => set({ bell })}
            />
          </Group>
          <GreyNote />
        </Panel>
      );
    case "Features":
      return grey("Enabling and disabling advanced terminal features", [
        ["", ["Disable application cursor keys mode", "Disable application keypad mode", "Disable xterm-style mouse reporting", "Disable remote-controlled terminal resizing", "Disable switching to alternate terminal screen", "Disable remote-controlled window title changing", "Disable destructive backspace on server sending ^?", "Disable remote-controlled character set configuration"]],
      ]);
    case "Logging":
      return (
        <Panel title="Options controlling session logging">
          <Group>
            <Radios label="Session logging:" column value="none" options={[["none", "None"], ["print", "Printable output"], ["all", "All session output"]]} />
          </Group>
          <Group title="Log file name:" off>
            <input type="text" className="w32-wide" aria-label="Log file name" defaultValue="putty.log" />
          </Group>
          <GreyNote extra="Výpis zkopírujete přes nabídku okna terminálu, Copy All to Clipboard." />
        </Panel>
      );
    case "Window":
      return (
        <Panel title="Options controlling PuTTY's window">
          <Group title="Set the size of the window">
            <div className="w32-row">
              <NumberBox label="Columns" value={settings.cols} onChange={(cols) => set({ cols })} />
              <NumberBox label="Rows" value={settings.rows} onChange={(rows) => set({ rows })} />
            </div>
          </Group>
          <Group title="Control the scrollback in the window">
            <NumberBox label="Lines of scrollback" value={settings.scrollback} onChange={(scrollback) => set({ scrollback })} width={80} />
            <Check label="Display scrollbar" checked={settings.scrollbar} onChange={(scrollbar) => set({ scrollbar })} />
            <Check label="Reset scrollback on keypress" checked={settings.scrollOnKey} onChange={(scrollOnKey) => set({ scrollOnKey })} />
            <Check label="Reset scrollback on display activity" checked={settings.scrollOnOutput} onChange={(scrollOnOutput) => set({ scrollOnOutput })} />
            <Check label="Push erased text into scrollback" checked />
          </Group>
          <GreyNote />
        </Panel>
      );
    case "Appearance":
      return (
        <Panel title="Configure the appearance of PuTTY's window">
          <Group title="Adjust the use of the cursor">
            <Radios
              label="Cursor appearance:"
              value={settings.cursor}
              options={[["block", "Block"], ["underline", "Underline"], ["vertical", "Vertical line"]]}
              onChange={(cursor) => set({ cursor })}
            />
            <Check label="Cursor blinks" checked={settings.cursorBlinks} onChange={(cursorBlinks) => set({ cursorBlinks })} />
          </Group>
          <Group title="Font settings">
            <div className="w32-row between">
              <span>
                Font used in the terminal window
                <br />
                <b>
                  Font: {settings.font}, {settings.fontSize}-point
                </b>
              </span>
              <button type="button" className="w32-button" onClick={() => pc.openFont(windowID, settings, (font, fontSize) => set({ font, fontSize }))}>
                Change...
              </button>
            </div>
          </Group>
          <Group title="Adjust the window border">
            <NumberBox label="Gap between text and window edge:" value={settings.gap} onChange={(gap) => set({ gap })} width={48} />
          </Group>
        </Panel>
      );
    case "Behaviour":
      return (
        <Panel title="Configure the behaviour of PuTTY's window">
          <Group title="Adjust the behaviour of the window title">
            <label className="w32-stack">
              Window title:
              <input type="text" value={settings.windowTitle} onChange={(event) => set({ windowTitle: event.target.value })} />
            </label>
          </Group>
          <Group>
            <Check label="Warn before closing window" checked={settings.warnOnClose} onChange={(warnOnClose) => set({ warnOnClose })} />
            <Check label="Window closes on ALT-F4" checked />
            <Check label="System menu appears on ALT-Space" checked />
            <Check label="System menu appears on ALT alone" checked={false} />
            <Check label="Ensure window is always on top" checked={false} />
            <Check label="Full screen on Alt-Enter" checked={false} />
          </Group>
          <GreyNote />
        </Panel>
      );
    case "Translation":
      return (
        <Panel title="Options controlling character set translation">
          <Group title="Character set translation" off>
            <label className="w32-stack">
              Remote character set:
              <select defaultValue="UTF-8">
                <option>UTF-8</option>
              </select>
            </label>
          </Group>
          <GreyNote />
        </Panel>
      );
    case "Selection":
      return (
        <Panel title="Options controlling copy and paste">
          <Group title="Control use of mouse">
            <Radios
              label="Action of mouse buttons:"
              column
              value={settings.mouse}
              options={[["windows", "Windows (Right brings up menu)"], ["compromise", "Compromise (Right pastes)"], [null, "xterm (Right extends, Middle pastes)"]]}
              onChange={(mouse) => set({ mouse })}
            />
          </Group>
          <Group title="Assign copy/paste actions to clipboards">
            <Check label="Auto-copy selected text to system clipboard" checked />
          </Group>
          <GreyNote />
        </Panel>
      );
    case "Colours":
      return <ColoursPanel settings={settings} set={set} />;
    case "Connection":
      return grey("Options controlling the connection", [
        ["Sending of null packets to keep session active", ["Seconds between keepalives (0 to turn off): 0"]],
        ["Low-level TCP connection options", ["Disable Nagle's algorithm (TCP_NODELAY option)", "Enable TCP keepalives (SO_KEEPALIVE option)"]],
      ]);
    case "Data":
      return (
        <Panel title="Data to send to the server">
          <Group title="Login details">
            <label className="w32-stack">
              Auto-login username
              <input type="text" value={settings.user} onChange={(event) => set({ user: event.target.value })} />
            </label>
          </Group>
          <Group title="Terminal details" off>
            <label className="w32-stack">
              Terminal-type string
              <input type="text" defaultValue="xterm" />
            </label>
          </Group>
          <GreyNote />
        </Panel>
      );
    case "Serial":
      return (
        <Panel title="Options controlling local serial lines">
          <Group title="Select a serial line">
            <label className="w32-field">
              <span>Serial line to connect to</span>
              <input type="text" style={{ width: 90 }} value={settings.serialLine} onChange={(event) => set({ serialLine: event.target.value })} />
            </label>
          </Group>
          <Group title="Configure the serial line">
            <NumberBox label="Speed (baud)" value={settings.speed} onChange={(speed) => set({ speed })} width={90} />
            <NumberBox label="Data bits" value={settings.dataBits} onChange={(dataBits) => set({ dataBits })} width={90} />
            <NumberBox label="Stop bits" value={settings.stopBits} onChange={(stopBits) => set({ stopBits })} width={90} />
            <label className="w32-field">
              <span>Parity</span>
              <select style={{ width: 90 }} value={settings.parity} onChange={(event) => set({ parity: event.target.value as Parity })}>
                {parities.map((parity) => (
                  <option key={parity}>{parity}</option>
                ))}
              </select>
            </label>
            <label className="w32-field">
              <span>Flow control</span>
              <select style={{ width: 90 }} value={settings.flow} onChange={(event) => set({ flow: event.target.value as FlowControl })}>
                {flows.map((flow) => (
                  <option key={flow}>{flow}</option>
                ))}
              </select>
            </label>
          </Group>
        </Panel>
      );
    case "Proxy":
      return (
        <Panel title="Options controlling proxy usage">
          <Group>
            <Radios label="Proxy type:" value="none" options={[["none", "None"], ["s4", "SOCKS 4"], ["s5", "SOCKS 5"], ["http", "HTTP"], ["telnet", "Telnet"]]} />
          </Group>
          <GreyNote />
        </Panel>
      );
    case "SSH":
      return grey("Options controlling SSH connections", [
        ["Protocol options", ["Don't start a shell or command at all", "Enable compression"]],
        ["Sharing an SSH connection between PuTTY tools", ["Share SSH connections if possible"]],
      ]);
    case "Kex":
      return grey("Options controlling SSH key exchange", [["Key re-exchange options", ["Attempt GSSAPI key exchange"]]]);
    case "Host keys":
      return grey("Options controlling SSH host keys", [["Host key algorithm preference", ["Prefer algorithms for which a host key is known"]]]);
    case "Cipher":
      return grey("Options controlling SSH encryption", [["Encryption options", ["Enable legacy use of single-DES in SSH-2"]]]);
    case "Auth":
      return grey("Options controlling SSH authentication", [["Authentication options", ["Display pre-authentication banner (SSH-2 only)", "Bypass authentication entirely (SSH-2 only)", "Attempt authentication using Pageant"]]]);
    case "TTY":
      return grey("Remote terminal settings", [["", ["Don't allocate a pseudo-terminal"]]]);
    case "X11":
      return grey("Options controlling SSH X11 forwarding", [["X11 forwarding", ["Enable X11 forwarding"]]]);
    case "Tunnels":
      return grey("Options controlling SSH port forwarding", [["Port forwarding", ["Local ports accept connections from other hosts", "Remote ports do the same (SSH-2 only)"]]]);
    case "Bugs":
      return grey("Workarounds for SSH server bugs", [["Detection of known bugs in SSH servers", ["Chokes on SSH-2 ignore messages", "Handles SSH-2 key re-exchange badly"]]]);
    case "Telnet":
      return grey("Options controlling Telnet connections", [["Telnet protocol adjustments", ["Keyboard sends Telnet special commands", "Return key sends Telnet New Line instead of ^M"]]]);
    case "Rlogin":
      return grey("Options controlling Rlogin connections", [["Data to send to the server", ["Terminal speeds: 38400,38400"]]]);
    case "SUPDUP":
      return grey("Options controlling SUPDUP connections", [["SUPDUP protocol adjustments", ["**MORE** processing", "Terminal scrolling"]]]);
  }
  return null;
}

/** A panel without function: the controls of the real one, all grey. */
function grey(title: string, groups: [string, string[]][]): ReactNode {
  return (
    <Panel title={title}>
      {groups.map(([name, checks]) => (
        <Group key={name} title={name || undefined}>
          {checks.map((label) => (/\d$/.test(label) ? <span key={label} className="w32-off">{label}</span> : <Check key={label} label={label} checked={false} />))}
        </Group>
      ))}
      <GreyNote />
    </Panel>
  );
}

const GreyNote = ({ extra }: { extra?: string }) => (
  <p className="putty-note">Zašedlé volby skutečný PuTTY má, v NetSketchi nic nedělají.{extra ? ` ${extra}` : ""}</p>
);

function ColoursPanel({ settings, set }: Pick<PanelProps, "settings" | "set">) {
  const [index, setIndex] = useState(0);
  const { colours } = settings;
  const colour = colours[index];
  const change = (value: string) => set({ colours: colours.map((item, i) => (i === index ? value : item)) });
  const channel = (at: number) => Number.parseInt(colour.slice(at, at + 2), 16);
  return (
    <Panel title="Options controlling use of colours">
      <Group title="General options for colour usage">
        <Check label="Allow terminal to specify ANSI colours" checked={settings.ansiColours} onChange={(ansiColours) => set({ ansiColours })} />
        <Check label="Allow terminal to use xterm 256-colour mode" checked={false} />
        <Check label="Allow terminal to use 24-bit colours" checked={false} />
      </Group>
      <Group title="Adjust the precise colours PuTTY displays">
        <div className="putty-colours">
          <label className="w32-stack">
            Select a colour to adjust:
            <select size={8} value={index} onChange={(event) => setIndex(Number(event.target.value))}>
              {colourNames.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <div>
            <span>RGB value:</span>
            {(["Red", "Green", "Blue"] as const).map((label, i) => (
              <NumberBox
                key={label + index}
                label={label}
                width={44}
                value={channel(1 + i * 2)}
                onChange={(value) => {
                  const hex = Math.min(255, value).toString(16).padStart(2, "0");
                  change(colour.slice(0, 1 + i * 2) + hex + colour.slice(3 + i * 2));
                }}
              />
            ))}
            <label className="w32-button putty-modify">
              Modify...
              <input type="color" value={colour} onChange={(event) => change(event.target.value)} />
            </label>
            <span className="putty-swatch" style={{ background: colour }} aria-hidden="true" />
          </div>
        </div>
      </Group>
      <GreyNote />
    </Panel>
  );
}
