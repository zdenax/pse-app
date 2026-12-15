// What the screen of a lab PC needs from the world: serial lines, network sessions and virtual
// machines, all simulated by whoever implements it. The screen knows nothing else and holds no device
// logic, so it can sit on NetSketch (netsketch-backend.ts), on a simulation core running in the browser
// (WASM), or on a server API. The contract is transport-neutral: calls return promises, output and state
// changes arrive as events. Over HTTP that is one POST per call and a server-sent event stream per open
// session (data / close / error) plus one for VM changes; in the browser they are plain function calls.
// A rejected promise carries an Error whose message is shown to the user as it is.

/** One open terminal line. Text in both directions is what travels on the wire, control codes included. */
export interface TerminalSession {
  /** Keys typed or text pasted by the user ("\r" = Enter). Fire and forget: a failure arrives as `error`. */
  write(data: string): void;
  /** The terminal window has a new size. Serial lines ignore it. */
  resize?(cols: number, rows: number): void;
  /** The user closed the window. No event follows. */
  close(): void;
}

/**
 * Handed over when a session opens, so nothing the far end says first can get lost.
 * After `close` or `error` the session is over.
 */
export interface SessionEvents {
  /** Text for the screen, already decoded; may carry ANSI sequences. */
  data(text: string): void;
  /** The far end ended the session in order (`exit`). */
  close(): void;
  /** The line broke; PuTTY shows `message` as a fatal error. */
  error(message: string): void;
}

export type Parity = "None" | "Odd" | "Even" | "Mark" | "Space";
export type FlowControl = "None" | "XON/XOFF" | "RTS/CTS" | "DSR/DTR";

export interface SerialSettings {
  speed: number;
  dataBits: number;
  stopBits: number;
  parity: Parity;
  flow: FlowControl;
}

export interface SerialPortInfo {
  /** "COM1" */
  name: string;
  /** Where the cable leads, as a Czech sentence. Shown in the taskbar, never in PuTTY. */
  note: string;
}

export interface NetworkTarget {
  protocol: "ssh" | "telnet" | "rlogin" | "raw" | "supdup";
  host: string;
  port: number;
  /** Auto-login username from PuTTY (Connection > Data); "" = ask. */
  user: string;
}

export type VmState = "off" | "starting" | "running";
/** The virtual switch of the host: "internet" = the school network, "rack" = the cabinet. */
export type VmNetworkName = "internet" | "rack";

export interface VmNetwork {
  network: VmNetworkName;
  /** 802.1q tag 1 to 4094; null = untagged. */
  vlan: number | null;
}

export interface VmInfo {
  id: string;
  name: string;
  state: VmState;
  /** Name of the template, for reading. */
  template: string;
  /** null = the card is not connected. */
  network: VmNetworkName | null;
  vlan: number | null;
}

export interface VmTemplate {
  id: string;
  name: string;
}

export interface VmSpec extends VmNetwork {
  template: string;
  name: string;
}

export interface VmBackend {
  /** Why there are no virtual machines here, as a Czech sentence; null when there are. */
  readonly unavailable: string | null;
  templates(): Promise<VmTemplate[]>;
  list(): Promise<VmInfo[]>;
  /** Calls the listener after any change (also one made elsewhere); returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  create(spec: VmSpec): Promise<void>;
  setNetwork(id: string, network: VmNetwork): Promise<void>;
  start(id: string): Promise<void>;
  stop(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  /** Text console of the machine. */
  openConsole(id: string, events: SessionEvents): Promise<TerminalSession>;
}

export interface PcBackend {
  /** Name of the computer; may change while the screen is open. */
  readonly hostname: string;
  serialPorts(): Promise<SerialPortInfo[]>;
  /** Rejects when the port does not exist or is in use. An unplugged port opens and stays silent. */
  openSerial(port: string, settings: SerialSettings, events: SessionEvents): Promise<TerminalSession>;
  openNetwork(target: NetworkTarget, events: SessionEvents): Promise<TerminalSession>;
  /** The Windows command line of this PC. */
  openCommandPrompt(events: SessionEvents): Promise<TerminalSession>;
  readonly vms: VmBackend;
}
