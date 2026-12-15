// The two dialogs of the 3D room: the storage (loose devices and the rack part of the catalog) and the
// list of ports for things without visible ports (a desk PC, a floor box). Both work with keys only.

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { outletTarget } from "../core/desk-panel";
import type { Device, DeviceTemplate, PortRef, Project } from "../core/model";
import { linkAt, resolveRef } from "../core/project";
import { unitHeight } from "../core/rack";
import { Modal } from "../ui/components";
import { categoryName, containsText } from "../ui/czech";
import { DeviceIcon } from "../ui/DeviceIcon";
import { looseDevices, rackTemplates } from "./interaction";
import { outletLines, portLines } from "./port-info";

export type StoragePick = { kind: "device"; device: Device } | { kind: "template"; template: DeviceTemplate };

export function Storage({
  project,
  templates,
  onPick,
  onClose,
}: {
  project: Project;
  templates: DeviceTemplate[];
  onPick: (pick: StoragePick) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listID = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const loose = looseDevices(project)
    .filter((device) => containsText(`${device.hostname} ${device.vendor} ${device.model}`, query))
    .map((device) => ({
      pick: { kind: "device", device } as StoragePick,
      id: device.id,
      category: device.category,
      title: device.hostname,
      detail: `${device.vendor} ${device.model}`.trim(),
      units: unitHeight(device),
    }));
  const catalog = rackTemplates(templates)
    .filter((t) => containsText(`${t.vendor} ${t.model} ${categoryName(t.category)}`, query))
    .map((template) => ({
      pick: { kind: "template", template } as StoragePick,
      id: template.id,
      category: template.category,
      title: `${template.vendor} ${template.model}`.trim(),
      detail: categoryName(template.category),
      units: unitHeight({ templateID: template.id, category: template.category }),
    }));
  const items = [...loose, ...catalog];
  const current = Math.min(active, items.length - 1);

  const move = (to: number) => {
    const next = Math.min(items.length - 1, Math.max(0, to));
    setActive(next);
    document.getElementById(`${listID}-${next}`)?.scrollIntoView({ block: "nearest" });
  };
  /** The same keys in the list and in the search field. */
  const onKeys = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown") move(current + 1);
    else if (event.key === "ArrowUp") move(current - 1);
    else if (event.key === "Enter" && items[current]) onPick(items[current].pick);
    else return;
    event.preventDefault();
  };
  const activeOption = items.length > 0 ? `${listID}-${current}` : undefined;
  const option = (item: (typeof items)[number], index: number) => (
    <li
      key={item.id}
      id={`${listID}-${index}`}
      role="option"
      aria-selected={index === current}
      onPointerMove={() => setActive(index)}
      onClick={() => onPick(item.pick)}
    >
      <DeviceIcon category={item.category} size={22} />
      <span className="room3d-item-title">{item.title}</span>
      <span className="muted">{item.detail}</span>
      <span className="room3d-item-units">{item.units} U</span>
    </li>
  );

  return (
    <Modal
      title="Sklad"
      className="wide room3d-dialog"
      onClose={onClose}
      actions={
        <>
          <span className="muted room3d-dialog-help">↑ ↓ výběr, Enter vzít do ruky, H hledat, Z zavřít</span>
          <button type="button" className="push-button" onClick={onClose}>
            Zavřít
          </button>
        </>
      }
    >
      <div className="search-field">
        <input
          type="search"
          ref={searchRef}
          role="combobox"
          aria-expanded="true"
          aria-controls={listID}
          aria-activedescendant={activeOption}
          aria-label="Hledat ve skladu"
          placeholder="Hledat zařízení"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeys}
        />
      </div>
      {/* The list has the focus first, so Z closes the storage; letters belong to the search only after H or a click. */}
      <div
        className="room3d-list"
        id={listID}
        role="listbox"
        aria-label="Zařízení"
        aria-activedescendant={activeOption}
        tabIndex={0}
        data-autofocus
        onKeyDown={(event) => {
          if (event.key.toLowerCase() === "h" && !event.metaKey && !event.ctrlKey && !event.altKey) {
            event.preventDefault();
            searchRef.current?.focus();
          } else onKeys(event);
        }}
      >
        <ul role="group" aria-label="Volná zařízení v učebně">
          <li role="presentation" className="room3d-list-head">
            Volná v učebně
          </li>
          {loose.map((item, i) => option(item, i))}
          {loose.length === 0 && (
            <li role="presentation" className="room3d-list-empty">
              {query ? "Nic neodpovídá hledání." : "Žádné. Co vyndáte ze skříně a odložíte, najdete tady."}
            </li>
          )}
        </ul>
        <ul role="group" aria-label="Katalog">
          <li role="presentation" className="room3d-list-head">
            Nové z katalogu
          </li>
          {catalog.map((item, i) => option(item, loose.length + i))}
          {catalog.length === 0 && (
            <li role="presentation" className="room3d-list-empty">
              Nic neodpovídá hledání.
            </li>
          )}
        </ul>
      </div>
    </Modal>
  );
}

export interface PortListing {
  title: string;
  /** Ports of a device, or outlets of a floor box. */
  ports?: PortRef[];
  outlets?: string[];
}

export function PortPicker({
  project,
  live,
  listing,
  onPick,
  onUnplug,
  onClose,
}: {
  project: Project;
  live: ReadonlySet<string>;
  listing: PortListing;
  onPick: (ref: PortRef) => void;
  onUnplug: (ref: PortRef) => void;
  onClose: () => void;
}) {
  const rows = [
    ...(listing.ports ?? []).map((ref) => ({
      key: ref.portID,
      ref: ref as PortRef | null,
      title: resolveRef(project, ref)?.port.name ?? "?",
      detail: portLines(project, ref, live).slice(1).join(" · "),
    })),
    ...(listing.outlets ?? []).map((outlet) => {
      const [title, detail] = outletLines(project, outlet);
      return { key: outlet, ref: outletTarget(project, outlet)?.ref ?? null, title, detail };
    }),
  ];
  const firstFree = rows.find((row) => row.ref && !linkAt(project, row.ref))?.key;
  return (
    <Modal
      title={listing.title}
      className="wide room3d-dialog"
      onClose={onClose}
      actions={
        <button type="button" className="push-button" data-autofocus={firstFree === undefined || undefined} onClick={onClose}>
          Zavřít
        </button>
      }
    >
      <ul className={rows.length > 8 ? "room3d-ports two" : "room3d-ports"}>
        {rows.map(({ key, ref, title, detail }) => {
          const used = !!ref && !!linkAt(project, ref);
          return (
            <li key={key}>
              <span className="room3d-port-title">{title}</span>
              <span className="muted">{detail}</span>
              {ref && (
                <button
                  type="button"
                  className="push-button small"
                  data-autofocus={key === firstFree || undefined}
                  aria-label={`${used ? "Odpojit" : "Zapojit"} ${title}`}
                  onClick={() => (used ? onUnplug(ref) : onPick(ref))}
                >
                  {used ? "Odpojit" : "Zapojit"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
