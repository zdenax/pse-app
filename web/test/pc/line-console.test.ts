import { describe, expect, test } from "vitest";
import { CLISession } from "../../src/cli";
import { LineConsole } from "../../src/pc/line-console";
import { makeStore } from "../core/support";

function line() {
  const store = makeStore();
  const sw = store.addDevice("cisco-catalyst-2960-24", { x: 0, y: 0 }, "SW1");
  return new LineConsole(() => new CLISession(store, sw.id), () => "SW1");
}

describe("LineConsole", () => {
  test("asleep until RETURN, then echoes and answers", () => {
    const console = line();
    expect(console.write("x")).toBe("");
    expect(console.write("\r")).toBe("\r\nSW1>");
    expect(console.write("en")).toBe("en");
    expect(console.write("able\r")).toBe("able\r\nSW1#");
  });

  test("Ctrl+C drops the line, Ctrl+Z leaves config mode, arrows bring back history", () => {
    const console = line();
    console.write("\renable\rconfigure terminal\r");
    expect(console.write("hostn\x03")).toBe("hostn^C\r\nSW1(config)#");
    expect(console.write("\x1a")).toContain("SW1#");
    expect(console.write("\x1b[A")).toBe("configure terminal");
  });

  test("exit frees the line until the next RETURN, as on a real console", () => {
    const console = line();
    console.write("\r");
    expect(console.write("exit\r")).toContain("Press RETURN to get started.");
    expect(console.isAwake).toBe(false);
    expect(console.write("\r")).toContain("SW1>");
  });

  test("Ctrl+S holds the output until Ctrl+Q (XON/XOFF)", () => {
    const console = line();
    console.write("\r");
    expect(console.write("\x13show\r")).toBe("");
    expect(console.write("\x11")).toContain("show");
  });
});
