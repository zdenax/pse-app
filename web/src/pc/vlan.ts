// VLAN numbers in the Hyper-V windows, with a hint where the tag comes out in the cabinet.

import { lab707VMSwitchPort } from "../core/lab-707";

/** 1 to 4094, or null when the text is not a VLAN number. */
export function parseVlan(text: string): number | null {
  const value = /^\d{1,4}$/.test(text.trim()) ? Number(text) : 0;
  return value >= 1 && value <= 4094 ? value : null;
}

export function vlanHint(vlan: number | null): string {
  if (vlan === null) return "Zadejte číslo od 1 do 4094.";
  const at = lab707VMSwitchPort(vlan);
  return at
    ? `Ve skříni ${at.rack} vychází na portu ${at.port} switche pro VM.`
    : "Nemá na switchi pro VM vlastní port, projde jen porty 21 až 26 (All).";
}
