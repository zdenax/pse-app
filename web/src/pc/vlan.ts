// Which port of the VM switch an 802.1q tag comes out on. Read off the paper on the side of the
// cabinets: base = 2010 + 20 * (n - 1) for cabinet 70.n; ports 1 to 9 = base + 1 to 9, port 10 = base,
// ports 11 to 19 = base + 11 to 19, port 20 = base + 10, ports 21 to 26 carry all tags.

const racks = 6;
const portsWithTag = 20;

/** null for a tag that has no port of its own (it only leaves through the "All" ports). */
export function vmSwitchPort(vlan: number): { rack: string; port: number } | null {
  const index = vlan - 2010;
  if (!Number.isInteger(vlan) || index < 0 || index >= racks * portsWithTag) return null;
  const offset = index % portsWithTag;
  return { rack: `70.${Math.floor(index / portsWithTag) + 1}`, port: offset === 0 ? 10 : offset === 10 ? 20 : offset };
}

/** 1 to 4094, or null when the text is not a VLAN number. */
export function parseVlan(text: string): number | null {
  const value = /^\d{1,4}$/.test(text.trim()) ? Number(text) : 0;
  return value >= 1 && value <= 4094 ? value : null;
}

export function vlanHint(vlan: number | null): string {
  if (vlan === null) return "Zadejte číslo od 1 do 4094.";
  const at = vmSwitchPort(vlan);
  return at
    ? `Ve skříni ${at.rack} vychází na portu ${at.port} switche pro VM.`
    : "Nemá na switchi pro VM vlastní port, projde jen porty 21 až 26 (All).";
}
