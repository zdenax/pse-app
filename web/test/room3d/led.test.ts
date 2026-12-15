import { expect, test } from "vitest";
import { ledOn, ledStepMs } from "../../src/room3d/led";

test("a port light blinks irregularly, is lit most of the time and every cable has its own rhythm", () => {
  const run = (seed: number) => Array.from({ length: 1500 }, (_, i) => ledOn(seed, (i * ledStepMs) / 1000 + 0.001));
  const a = run(12345);
  const lit = a.filter(Boolean).length / a.length;
  expect(lit).toBeGreaterThan(0.6);
  expect(lit).toBeLessThan(0.9);
  expect(a.some((on, i) => i > 8 && a.slice(i - 8, i + 1).every(Boolean))).toBe(true); // quiet moments
  expect(run(12345)).toEqual(a);
  expect(run(12346)).not.toEqual(a);
});
