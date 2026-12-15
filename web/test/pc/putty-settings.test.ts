import { describe, expect, test } from "vitest";
import { defaultSessionName, defaultSettings, sanitize, SavedSessions } from "../../src/pc/putty-settings";
import { lab707VMSwitchPort } from "../../src/core/lab-707";
import { vlanHint, parseVlan } from "../../src/pc/vlan";
import { garble } from "../../src/pc/line-console";

function memory() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), items };
}

describe("PuTTY settings", () => {
  test("anything stored is brought to settings that work", () => {
    const settings = sanitize({ speed: 115200, parity: "Weird", cols: 9999, colours: ["#fff"], unknown: 1, protocol: "serial" });
    expect(settings.speed).toBe(115200);
    expect(settings.parity).toBe("None");
    expect(settings.cols).toBe(250);
    expect(settings.colours).toEqual(defaultSettings.colours);
    expect(settings.protocol).toBe("serial");
    expect(sanitize("garbage")).toEqual(defaultSettings);
  });

  test("the serial line defaults of the lab: 9600 8N1, XON/XOFF", () => {
    expect(defaultSettings).toMatchObject({ serialLine: "COM1", speed: 9600, dataBits: 8, stopBits: 1, parity: "None", flow: "XON/XOFF" });
  });
});

describe("saved sessions", () => {
  test("save, load again from storage, delete; Default Settings stays", () => {
    const storage = memory();
    const sessions = new SavedSessions(storage);
    sessions.save("switch", { ...defaultSettings, protocol: "serial", speed: 19200 });
    const again = new SavedSessions(storage);
    expect(again.names).toEqual([defaultSessionName, "switch"]);
    expect(again.load("switch")).toMatchObject({ protocol: "serial", speed: 19200 });
    expect(again.delete(defaultSessionName)).toBe(false);
    expect(again.delete("switch")).toBe(true);
    expect(new SavedSessions(storage).names).toEqual([defaultSessionName]);
  });

  test("a saved Default Settings replaces the built-in defaults", () => {
    const sessions = new SavedSessions(memory());
    sessions.save(defaultSessionName, { ...defaultSettings, protocol: "serial" });
    expect(sessions.load(defaultSessionName)?.protocol).toBe("serial");
  });

  test("broken or blocked storage does not break the dialog", () => {
    expect(new SavedSessions({ getItem: () => "{not json", setItem: () => {} }).names).toEqual([defaultSessionName]);
    const throwing = new SavedSessions({
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    });
    throwing.save("a", defaultSettings);
    expect(throwing.load("a")).not.toBeNull();
    expect(new SavedSessions(null).names).toEqual([defaultSessionName]);
  });
});

describe("VLAN hint", () => {
  test("ports of the VM switch from the paper on the cabinet", () => {
    // 70.1: base 2010
    expect(lab707VMSwitchPort(2011)).toEqual({ rack: "70.1", port: 1 });
    expect(lab707VMSwitchPort(2019)).toEqual({ rack: "70.1", port: 9 });
    expect(lab707VMSwitchPort(2010)).toEqual({ rack: "70.1", port: 10 });
    expect(lab707VMSwitchPort(2021)).toEqual({ rack: "70.1", port: 11 });
    expect(lab707VMSwitchPort(2029)).toEqual({ rack: "70.1", port: 19 });
    expect(lab707VMSwitchPort(2020)).toEqual({ rack: "70.1", port: 20 });
    // 70.3: base 2050; 70.6: base 2110
    expect(lab707VMSwitchPort(2050)).toEqual({ rack: "70.3", port: 10 });
    expect(lab707VMSwitchPort(2129)).toEqual({ rack: "70.6", port: 19 });
    expect(lab707VMSwitchPort(2130)).toBeNull();
    expect(lab707VMSwitchPort(2009)).toBeNull();
  });

  test("text of the hint and the parsing of the field", () => {
    expect(vlanHint(2047)).toBe("Ve skříni 70.2 vychází na portu 17 switche pro VM.");
    expect(vlanHint(10)).toContain("21 až 26");
    expect(vlanHint(null)).toContain("1 do 4094");
    expect([parseVlan("1"), parseVlan("4094"), parseVlan("0"), parseVlan("4095"), parseVlan("12a"), parseVlan(" 20 ")]).toEqual([1, 4094, null, null, null, 20]);
  });
});

describe("garbled line", () => {
  test("the same input at the same wrong speed always looks the same", () => {
    expect(garble("Switch>", 115200)).toBe(garble("Switch>", 115200));
    expect(garble("Switch>", 115200)).not.toBe(garble("Switch>", 19200));
    expect(garble("ab", 9600)).toHaveLength(2);
    expect(garble("ab", 38400)).toHaveLength(6);
  });
});
