// Blinking of the port lights: it only looks like traffic (the simulation has no continuous one).

/** Length of one step of the blinking, in milliseconds. */
export const ledStepMs = 80;

const noise = (a: number, b: number): number => {
  let h = Math.imul(a ^ Math.imul(b, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
};

/** Whether the light of a running link is lit: steady, with bursts of short irregular blinks. The same for the same arguments. */
export function ledOn(seed: number, seconds: number): boolean {
  const step = Math.floor((seconds * 1000) / ledStepMs);
  const busy = noise(seed, Math.floor(step / 14)) < 0.6; // about a second of traffic, or of quiet
  return !busy || noise(seed + 1, step) > 0.45;
}
