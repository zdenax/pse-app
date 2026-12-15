// Icons of the desktop, drawn for NetSketch (no artwork of Microsoft or PuTTY).

import type { WindowSpec } from "./desktop";

export type PcIconName = WindowSpec["icon"] | "start" | "serial" | "host" | "leave";

export function PcIcon({ name, size = 16 }: { name: PcIconName; size?: number }) {
  if (name === "none") return null;
  return (
    <svg className="pc-icon" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      {drawings[name]}
    </svg>
  );
}

const drawings: Record<Exclude<PcIconName, "none">, JSX.Element> = {
  // A terminal with a serial plug under it
  putty: (
    <>
      <rect x="3" y="3" width="26" height="18" rx="2.5" fill="#d9dde3" stroke="#59636f" strokeWidth="1.4" />
      <rect x="6" y="6" width="20" height="12" rx="1" fill="#10151b" />
      <path d="M8.5 9.2l3 2.6-3 2.6" fill="none" stroke="#5fe07a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="13.5" y="13.4" width="5" height="1.9" fill="#5fe07a" />
      <path d="M16 21v3" stroke="#59636f" strokeWidth="2.4" />
      <path d="M7 24h18l-2.2 5.4H9.2z" fill="#7fb6e6" stroke="#2f5f8c" strokeWidth="1.3" strokeLinejoin="round" />
      <g fill="#173754">
        <circle cx="11.5" cy="26.6" r=".95" />
        <circle cx="14.5" cy="26.6" r=".95" />
        <circle cx="17.5" cy="26.6" r=".95" />
        <circle cx="20.5" cy="26.6" r=".95" />
      </g>
    </>
  ),
  // One computer holding two others
  hyperv: (
    <>
      <rect x="2.5" y="5" width="27" height="19" rx="2.5" fill="#1d6fb8" stroke="#124a7d" strokeWidth="1.4" />
      <rect x="6" y="8.5" width="11" height="8" rx="1" fill="#eaf4fc" />
      <rect x="15" y="12.5" width="11" height="8" rx="1" fill="#a9d3f3" stroke="#1d6fb8" strokeWidth="1.2" />
      <path d="M12 28.5h8M16 24v4" stroke="#124a7d" strokeWidth="2.2" strokeLinecap="round" />
    </>
  ),
  cmd: (
    <>
      <rect x="2.5" y="4.5" width="27" height="23" rx="3" fill="#15181d" stroke="#6c7682" strokeWidth="1.4" />
      <path d="M3 9.5h26" stroke="#6c7682" strokeWidth="1.2" />
      <path d="M7.5 14.5l4 3.5-4 3.5" fill="none" stroke="#f2f4f6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14.5 22h8" stroke="#f2f4f6" strokeWidth="2.2" strokeLinecap="round" />
    </>
  ),
  // Four nodes on one cable: the start menu
  start: (
    <>
      <path d="M8 8h16v16H8z" fill="none" stroke="currentColor" strokeWidth="2" opacity=".75" />
      <g fill="currentColor">
        <circle cx="8" cy="8" r="4.2" />
        <circle cx="24" cy="8" r="4.2" />
        <circle cx="8" cy="24" r="4.2" />
        <circle cx="24" cy="24" r="4.2" />
      </g>
    </>
  ),
  serial: (
    <>
      <path d="M4 9h24l-3.4 14H7.4z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      <g fill="currentColor">
        <circle cx="10" cy="13.5" r="1.5" />
        <circle cx="14" cy="13.5" r="1.5" />
        <circle cx="18" cy="13.5" r="1.5" />
        <circle cx="22" cy="13.5" r="1.5" />
        <circle cx="12" cy="18.5" r="1.5" />
        <circle cx="16" cy="18.5" r="1.5" />
        <circle cx="20" cy="18.5" r="1.5" />
      </g>
    </>
  ),
  host: (
    <>
      <rect x="8" y="3" width="16" height="26" rx="2" fill="#dfe4ea" stroke="#59636f" strokeWidth="1.5" />
      <path d="M11 8h10M11 12h10" stroke="#59636f" strokeWidth="1.6" />
      <circle cx="16" cy="23" r="2" fill="#2b88d8" />
    </>
  ),
  vm: (
    <>
      <rect x="3" y="5" width="26" height="17" rx="2" fill="#eaf4fc" stroke="#1d6fb8" strokeWidth="1.8" />
      <path d="M11 27h10M16 22v5" stroke="#1d6fb8" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  leave: (
    <path d="M13 5H7a2 2 0 0 0-2 2v18a2 2 0 0 0 2 2h6M20 10l6 6-6 6M26 16H12" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  ),
};
