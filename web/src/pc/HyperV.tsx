// "Správce technologie Hyper-V": the machines of this PC, the wizard for a new one and its settings.
// Only what the backend really knows is shown; there are no made-up columns for memory or CPU.

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Extra } from "../ui/Extra";
import type { VmInfo, VmNetworkName, VmTemplate } from "./backend";
import { PcIcon } from "./icons";
import type { LabPC } from "./lab-pc-screen";
import { parseVlan, vlanHint } from "./vlan";

export const stateNames: Record<VmInfo["state"], string> = { off: "Vypnuto", starting: "Spouštění", running: "Spuštěno" };
const networkNames: Record<VmNetworkName, string> = { internet: "Internet", rack: "Rack" };
export const networkOf = (vm: VmInfo) => (vm.network ? networkNames[vm.network] : "Nepřipojeno");

/** The list of the backend, read again after every change it reports. */
function useVms(pc: LabPC): { vms: VmInfo[]; error: string | null } {
  const backend = pc.backend.vms;
  const [state, setState] = useState<{ vms: VmInfo[]; error: string | null }>({ vms: [], error: null });
  useEffect(() => {
    let alive = true;
    const read = () =>
      backend.list().then(
        (vms) => alive && setState({ vms, error: null }),
        (error: unknown) => alive && setState({ vms: [], error: error instanceof Error ? error.message : String(error) }),
      );
    void read();
    const unsubscribe = backend.subscribe(() => void read());
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [backend]);
  return state;
}

export function HyperVManager({ pc, windowID }: { pc: LabPC; windowID: number }) {
  const { vms, error } = useVms(pc);
  const [selectedID, select] = useState<string | null>(null);
  const selected = vms.find((vm) => vm.id === selectedID) ?? null;
  // A machine that appears (made by the wizard) is selected, as in the real console.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const fresh = seen.current && vms.find((vm) => !seen.current!.has(vm.id));
    if (fresh) select(fresh.id);
    seen.current = new Set(vms.map((vm) => vm.id));
  }, [vms]);
  const host = pc.backend.hostname;
  const { unavailable } = pc.backend.vms;
  const run = (title: string, request: () => Promise<void>) => void pc.attempt(windowID, title, request);

  const actions = selected && {
    connect: () => pc.openVmConsole(selected),
    start: () => run("Spustit", () => pc.backend.vms.start(selected.id)),
    stop: () => run("Vypnout", () => pc.backend.vms.stop(selected.id)),
    remove: () =>
      pc.message(windowID, "Odstranit virtuální počítač", `Opravdu chcete odstranit virtuální počítač ${selected.name}?`, "question", (button) => {
        if (button === "Ano") run("Odstranit", () => pc.backend.vms.remove(selected.id));
      }, ["Ano", "Ne"]),
    settings: () => pc.openVmSettings(windowID, selected),
  };

  const onTableKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = vms.findIndex((vm) => vm.id === selectedID);
    const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (move && vms.length) {
      event.preventDefault();
      select(vms[Math.max(0, Math.min(vms.length - 1, index < 0 ? 0 : index + move))].id);
    } else if (event.key === "Enter" && actions) {
      event.preventDefault();
      actions.connect();
    } else if (event.key === "Delete" && actions) {
      event.preventDefault();
      actions.remove();
    }
  };

  return (
    <div className="w32 hv">
      <nav className="hv-tree" aria-label="Strom konzoly">
        <div className="hv-node">
          <PcIcon name="hyperv" /> <span>Správce technologie Hyper-V</span>
        </div>
        <div className="hv-node child selected" aria-current="true">
          <PcIcon name="host" /> <span>{host}</span>
        </div>
      </nav>

      <section className="hv-center" aria-label={`Virtuální počítače na ${host}`}>
        <h3 className="hv-pane-title">
          Virtuální počítače <Extra />
        </h3>
        <div className="hv-table" role="grid" tabIndex={0} aria-label="Virtuální počítače" aria-activedescendant={selected ? `vm-${windowID}-${selected.id}` : undefined} onKeyDown={onTableKey}>
          <div className="hv-row head" role="row">
            <span role="columnheader">Název</span>
            <span role="columnheader">Stav</span>
            <span role="columnheader">Šablona</span>
            <span role="columnheader">Síť</span>
            <span role="columnheader">VLAN</span>
          </div>
          {vms.map((vm) => (
            <div
              key={vm.id}
              id={`vm-${windowID}-${vm.id}`}
              role="row"
              aria-selected={vm.id === selectedID}
              className={vm.id === selectedID ? "hv-row selected" : "hv-row"}
              onClick={() => select(vm.id)}
              onDoubleClick={() => pc.openVmConsole(vm)}
            >
              <span role="gridcell">
                <PcIcon name="vm" /> {vm.name}
              </span>
              <span role="gridcell">{stateNames[vm.state]}</span>
              <span role="gridcell">{vm.template}</span>
              <span role="gridcell">{networkOf(vm)}</span>
              <span role="gridcell">{vm.vlan ?? "–"}</span>
            </div>
          ))}
          {vms.length === 0 && <p className="hv-empty">{error ?? unavailable ?? "Na tomto počítači nejsou žádné virtuální počítače. Nový vytvoříte v panelu Akce."}</p>}
        </div>
        <div className="hv-details" aria-live="polite">
          {selected ? (
            <>
              <h4>{selected.name}</h4>
              <dl>
                <dt>Stav:</dt>
                <dd>{stateNames[selected.state]}</dd>
                <dt>Šablona:</dt>
                <dd>{selected.template}</dd>
                <dt>Síťový adaptér:</dt>
                <dd>
                  {networkOf(selected)}
                  {selected.vlan !== null && `, VLAN ${selected.vlan}`}
                </dd>
                {selected.network === "rack" && selected.vlan !== null && (
                  <>
                    <dt>Ve skříni:</dt>
                    <dd>{vlanHint(selected.vlan)}</dd>
                  </>
                )}
              </dl>
            </>
          ) : (
            <p className="hv-muted">Vyberte virtuální počítač.</p>
          )}
        </div>
      </section>

      <aside className="hv-actions" aria-label="Akce">
        <h3 className="hv-pane-title">Akce</h3>
        <h4>{host}</h4>
        <ActionButton label="Nový virtuální počítač..." onClick={() => pc.openNewVm(windowID)} disabled={unavailable !== null} />
        {selected && actions && (
          <>
            <h4>{selected.name}</h4>
            <ActionButton label="Připojit..." onClick={actions.connect} />
            <ActionButton label="Spustit" onClick={actions.start} disabled={selected.state !== "off"} />
            <ActionButton label="Vypnout..." onClick={actions.stop} disabled={selected.state === "off"} />
            <ActionButton label="Nastavení..." onClick={actions.settings} />
            <ActionButton label="Odstranit..." onClick={actions.remove} />
          </>
        )}
      </aside>
    </div>
  );
}

const ActionButton = ({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" className="hv-action" onClick={onClick} disabled={disabled}>
    {label}
  </button>
);

// MARK: Network card

interface NetworkDraft {
  network: VmNetworkName;
  tagged: boolean;
  vlanText: string;
}

const networkDraft = (vm?: VmInfo): NetworkDraft => ({ network: vm?.network ?? "rack", tagged: vm?.vlan != null, vlanText: vm?.vlan != null ? String(vm.vlan) : "" });

/** null = the VLAN is switched on but not a number from 1 to 4094. */
const vlanOf = ({ tagged, vlanText }: NetworkDraft): number | null | undefined => (tagged ? (parseVlan(vlanText) ?? undefined) : null);

function NetworkFields({ draft, set }: { draft: NetworkDraft; set: (draft: NetworkDraft) => void }) {
  const vlan = vlanOf(draft);
  return (
    <>
      <label className="w32-stack">
        Připojení:
        <select value={draft.network} data-autofocus onChange={(event) => set({ ...draft, network: event.target.value as VmNetworkName })}>
          <option value="rack">Rack (síťová karta do skříně)</option>
          <option value="internet">Internet (školní síť)</option>
        </select>
      </label>
      <label className="w32-check">
        <input type="checkbox" checked={draft.tagged} onChange={(event) => set({ ...draft, tagged: event.target.checked })} />
        Povolit identifikaci virtuální sítě LAN
      </label>
      <label className="w32-field indent">
        <span>ID sítě VLAN:</span>
        <input
          type="text"
          inputMode="numeric"
          style={{ width: 80 }}
          disabled={!draft.tagged}
          value={draft.vlanText}
          aria-invalid={draft.tagged && vlan === undefined}
          onChange={(event) => set({ ...draft, vlanText: event.target.value.replace(/\D/g, "").slice(0, 4) })}
        />
      </label>
      {draft.tagged && <p className={vlan === undefined ? "hv-hint bad" : "hv-hint"}>{draft.network === "rack" ? vlanHint(vlan ?? null) : vlan === undefined ? vlanHint(null) : "Značka platí v síti Internet; porty switche pro VM se týkají jen sítě Rack."}</p>}
    </>
  );
}

// MARK: New machine

const steps = ["Než začnete", "Zadat název", "Vybrat šablonu", "Konfigurovat síť", "Souhrn"];

export function NewVmWizard({ pc, windowID }: { pc: LabPC; windowID: number }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("Nový virtuální počítač");
  const [templates, setTemplates] = useState<VmTemplate[]>([]);
  const [template, setTemplate] = useState("");
  const [net, setNet] = useState(networkDraft());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void pc.backend.vms.templates().then((list) => {
      setTemplates(list);
      setTemplate((current) => current || list[0]?.id || "");
    });
  }, [pc]);

  // Each step starts on its first field, or on Next when it has none.
  const stepRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const form = stepRef.current?.closest("form");
    (stepRef.current?.querySelector<HTMLElement>("[data-autofocus]") ?? form?.querySelector<HTMLElement>(".w32-button.default:not(:disabled)"))?.focus();
  }, [step]);

  const vlan = vlanOf(net);
  const blocker = [null, name.trim() ? null : "Zadejte název.", template ? null : "Vyberte šablonu.", vlan === undefined ? "Zadejte ID VLAN od 1 do 4094." : null, null][step];
  const isLast = step === steps.length - 1;
  const canFinish = !!name.trim() && !!template && vlan !== undefined;
  const close = () => pc.desktop.requestClose(windowID);
  const finish = async () => {
    if (!canFinish || vlan === undefined || busy) return;
    setBusy(true);
    const ok = await pc.attempt(windowID, "Nový virtuální počítač", () => pc.backend.vms.create({ name: name.trim(), template, network: net.network, vlan }));
    setBusy(false);
    if (ok) pc.desktop.close(windowID);
  };
  const templateName = templates.find((item) => item.id === template)?.name ?? template;

  return (
    <form
      className="w32 hv-wizard"
      onSubmit={(event) => {
        event.preventDefault();
        if (blocker) return;
        if (step < steps.length - 1) setStep(step + 1);
        else void finish();
      }}
    >
      <div className="hv-wizard-head">
        <PcIcon name="vm" size={32} />
        <h3>{steps[step]}</h3>
      </div>
      <div className="hv-wizard-main">
        <ol className="hv-steps">
          {steps.map((title, i) => (
            <li key={title} className={i === step ? "current" : undefined} aria-current={i === step ? "step" : undefined}>
              {title}
            </li>
          ))}
        </ol>
        <div ref={stepRef} className="hv-step" key={step}>
          {step === 0 && (
            <>
              <p>Tento průvodce vytvoří virtuální počítač na počítači {pc.backend.hostname}. Zvolíte název, šablonu a virtuální přepínač, do kterého se zapojí jeho síťová karta.</p>
              <p>Síť Rack vede z počítače do skříně na switch pro VM. Značka VLAN určuje, na kterém portu toho switche počítač vyjde.</p>
              <p className="hv-muted">Pokračujte tlačítkem Další.</p>
            </>
          )}
          {step === 1 && (
            <label className="w32-stack">
              Název:
              <input type="text" value={name} maxLength={60} data-autofocus onChange={(event) => setName(event.target.value)} />
            </label>
          )}
          {step === 2 && (
            <label className="w32-stack">
              Šablona virtuálního počítače:
              <select size={Math.max(3, templates.length)} value={template} data-autofocus onChange={(event) => setTemplate(event.target.value)}>
                {templates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {step === 3 && (
            <>
              <p>Síťová karta se připojí k virtuálnímu přepínači počítače.</p>
              <NetworkFields draft={net} set={setNet} />
            </>
          )}
          {step === 4 && (
            <>
              <p>Vytvoří se virtuální počítač:</p>
              <dl className="hv-summary">
                <dt>Název:</dt>
                <dd>{name.trim()}</dd>
                <dt>Šablona:</dt>
                <dd>{templateName}</dd>
                <dt>Síť:</dt>
                <dd>{networkNames[net.network]}</dd>
                <dt>VLAN:</dt>
                <dd>{vlan ?? "bez značky"}</dd>
              </dl>
              {net.network === "rack" && vlan != null && <p className="hv-hint">{vlanHint(vlan)}</p>}
            </>
          )}
          {blocker && <p className="hv-hint bad">{blocker}</p>}
        </div>
      </div>
      <div className="w32-actions">
        <button type="button" className="w32-button" disabled={step === 0} onClick={() => setStep(step - 1)}>
          &lt; Předchozí
        </button>
        <button type="submit" className={isLast ? "w32-button" : "w32-button default"} disabled={!!blocker || isLast}>
          Další &gt;
        </button>
        {/* As in the real wizard, the defaults are enough to finish early. */}
        <button type="button" className={isLast ? "w32-button default" : "w32-button"} disabled={busy || step === 0 || !canFinish} onClick={() => void finish()}>
          Dokončit
        </button>
        <button type="button" className="w32-button" onClick={close}>
          Storno
        </button>
      </div>
    </form>
  );
}

// MARK: Settings

export function VmDialog({ pc, windowID, vm }: { pc: LabPC; windowID: number; vm: VmInfo }) {
  const [net, setNet] = useState(networkDraft(vm));
  const vlan = vlanOf(net);
  const apply = async () => {
    if (vlan === undefined) return;
    if (await pc.attempt(windowID, `Nastavení: ${vm.name}`, () => pc.backend.vms.setNetwork(vm.id, { network: net.network, vlan }))) pc.desktop.close(windowID);
  };
  return (
    <form
      className="w32 hv-settings"
      onSubmit={(event) => {
        event.preventDefault();
        void apply();
      }}
    >
      <fieldset className="w32-group">
        <legend>Síťový adaptér</legend>
        <NetworkFields draft={net} set={setNet} />
      </fieldset>
      <div className="w32-actions">
        <button type="submit" className="w32-button default" disabled={vlan === undefined}>
          OK
        </button>
        <button type="button" className="w32-button" onClick={() => pc.desktop.requestClose(windowID)}>
          Storno
        </button>
      </div>
    </form>
  );
}
