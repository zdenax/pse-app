// Quiet sounds of the room, made with Web Audio (no files): the fans of the racks and short effects.
// Nothing exists before the first gesture of the user (`wake`), as browsers want it.

import type { FixtureKind } from "./fixtures";
import type { Project } from "../core/model";
import { doorBetween, roomSize, wallThickness } from "./layout";

export type SoundName = "plug" | "unplug" | "slide-in" | "slide-out" | "step" | "switch" | "door-open" | "door-close" | "locked" | "window" | "camera";

/** Loudness of everything; made for a classroom, so it is low. */
const volume = 0.5;
/** Time constant of every change of loudness, in seconds. */
const glide = 0.12;

// MARK: Effects

/** One piece of a sound: filtered noise (`noise` = the filter) or a sine tone, fading out. Times in seconds. */
interface Grain {
  at?: number;
  for: number;
  gain: number;
  noise?: BiquadFilterType;
  freq: number;
  /** The frequency glides here. */
  to?: number;
  q?: number;
  /** How long it takes to rise. */
  attack?: number;
}

const effects: Record<SoundName, Grain[]> = {
  // The plug slides in, then the latch snaps.
  plug: [
    { for: 0.05, gain: 0.075, noise: "bandpass", freq: 1400, q: 0.8, attack: 0.02 },
    { at: 0.05, for: 0.022, gain: 0.45, noise: "bandpass", freq: 3400, q: 1.6 },
    { at: 0.052, for: 0.035, gain: 0.11, freq: 2100, to: 1500 },
    { at: 0.075, for: 0.03, gain: 0.18, noise: "bandpass", freq: 1900, q: 1.2 },
  ],
  unplug: [
    { for: 0.02, gain: 0.2, noise: "bandpass", freq: 2300, q: 1.4 },
    { at: 0.02, for: 0.07, gain: 0.12, noise: "bandpass", freq: 1500, to: 900, q: 0.8, attack: 0.015 },
  ],
  // Metal on the rails; at the end it meets the rack.
  "slide-in": [
    { for: 0.5, gain: 0.17, noise: "bandpass", freq: 900, to: 1700, q: 1.1, attack: 0.16 },
    { for: 0.5, gain: 0.048, noise: "bandpass", freq: 4200, to: 5200, q: 3, attack: 0.2 },
    { at: 0.44, for: 0.12, gain: 0.45, noise: "lowpass", freq: 420 },
    { at: 0.44, for: 0.16, gain: 0.084, freq: 520, to: 480 },
    { at: 0.442, for: 0.1, gain: 0.048, freq: 1370 },
  ],
  "slide-out": [
    { for: 0.06, gain: 0.34, noise: "lowpass", freq: 500 },
    { at: 0.03, for: 0.5, gain: 0.2, noise: "bandpass", freq: 1700, to: 800, q: 1.1, attack: 0.1 },
    { at: 0.03, for: 0.45, gain: 0.05, noise: "bandpass", freq: 5000, to: 4000, q: 3, attack: 0.1 },
  ],
  step: [
    { for: 0.09, gain: 0.26, noise: "lowpass", freq: 210, attack: 0.008 },
    { at: 0.012, for: 0.05, gain: 0.028, noise: "bandpass", freq: 1500, q: 0.7, attack: 0.01 },
  ],
  switch: [
    { for: 0.014, gain: 0.33, noise: "bandpass", freq: 2700, q: 1.2 },
    { at: 0.002, for: 0.04, gain: 0.12, freq: 620, to: 380 },
  ],
  "door-open": [
    { for: 0.03, gain: 0.42, noise: "bandpass", freq: 1500, q: 1.2 },
    { at: 0.07, for: 0.05, gain: 0.26, noise: "bandpass", freq: 900, q: 1 },
    { at: 0.1, for: 0.5, gain: 0.13, noise: "lowpass", freq: 500, to: 260, attack: 0.15 },
  ],
  "door-close": [
    { for: 0.35, gain: 0.044, noise: "lowpass", freq: 260, to: 480, attack: 0.25 },
    { at: 0.33, for: 0.18, gain: 0.55, noise: "lowpass", freq: 190 },
    { at: 0.33, for: 0.16, gain: 0.13, freq: 92, to: 62 },
    { at: 0.36, for: 0.025, gain: 0.15, noise: "bandpass", freq: 1900, q: 1.3 },
  ],
  // The handle goes down twice and nothing happens.
  locked: [0, 0.17].flatMap((at): Grain[] => [
    { at, for: 0.03, gain: 0.24, noise: "bandpass", freq: 1300, q: 1.4 },
    { at: at + 0.005, for: 0.06, gain: 0.11, freq: 240, to: 190 },
  ]),
  window: [
    { for: 0.03, gain: 0.31, noise: "bandpass", freq: 1200, q: 1.1 },
    { at: 0.06, for: 0.35, gain: 0.1, noise: "bandpass", freq: 600, to: 1100, q: 0.6, attack: 0.12 },
    { at: 0.36, for: 0.09, gain: 0.52, noise: "lowpass", freq: 320 },
  ],
  // A small motor.
  camera: [
    { for: 0.85, gain: 0.035, freq: 310, to: 350, attack: 0.1 },
    { for: 0.85, gain: 0.05, noise: "bandpass", freq: 1250, to: 1400, q: 3, attack: 0.1 },
  ],
};

// MARK: Hum of the racks

/** A rack with running devices: the middle of its front. */
export interface HumSource {
  x: number;
  z: number;
}

const wallZ = roomSize.width + wallThickness / 2;

/**
 * Loudness (0 to 1) of the fans at a place and the highest frequency that gets there. Into the classroom the
 * sound comes only through the door, so it counts as a source there; behind a closed door it is dull.
 */
export function humAt(x: number, z: number, racks: readonly HumSource[], closed = false): { level: number; cutoff: number } {
  const near = (px: number, pz: number) => Math.min(1, racks.reduce((sum, rack) => sum + 1 / (1 + (Math.hypot(px - rack.x, pz - rack.z) / 0.9) ** 2), 0) / 2);
  if (z <= wallZ) return { level: near(x, z), cutoff: 3200 };
  const behind = Math.hypot(x - doorBetween.centerX, z - wallZ);
  return { level: (near(doorBetween.centerX, wallZ) / (1 + behind / 3)) * (closed ? 0.3 : 1), cutoff: closed ? 260 : 3200 / (1 + behind * 1.4) };
}

// MARK: What changed in the project

/** The sound of a switch, a door, a window, the TV or the camera; `on` as in `FixtureListener`. */
export function soundOfFixture(kind: FixtureKind, on: boolean): SoundName {
  return kind === "light" || kind === "tv" ? "switch" : kind === "door" ? (on ? "door-open" : "door-close") : kind;
}

/** The sound of an edit made in the room: one device into or out of a rack, one cable more or less. Bigger changes (another file) are silent. */
export function soundOfChange(before: Project, after: Project): SoundName | null {
  const racked = (project: Project) => new Set(project.room?.racks.flatMap((rack) => [...rack.slots.map((slot) => slot.deviceID), ...rack.top]));
  const [old, now] = [racked(before), racked(after)];
  const into = [...now].filter((id) => !old.has(id)).length;
  const out = [...old].filter((id) => !now.has(id)).length;
  if (into + out === 1) return into ? "slide-in" : "slide-out";
  if (into + out > 1) return null;
  const links = after.links.length - before.links.length;
  return links === 1 ? "plug" : links === -1 ? "unplug" : null;
}

// MARK: Player

export interface RoomSoundOptions {
  on: boolean;
  /** Other than the browser's one only in tests. */
  create?: () => AudioContext;
}

export class RoomSound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private effectBus!: GainNode;
  private humGain!: GainNode;
  private humFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private _on: boolean;
  private hidden = false;
  private seated = false;
  private muffled = false;
  private racks: readonly HumSource[] = [];
  private at: { x: number; z: number } | null = null;
  /** Metres since the last footstep. */
  private walked = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: RoomSoundOptions) {
    this._on = options.on;
  }

  get on(): boolean {
    return this._on;
  }

  /** Call it from a handler of a key or a click: only then may a page make sounds. */
  wake(): void {
    if (!this._on || this.hidden) return;
    if (this.ctx) {
      if (this.ctx.state !== "running") this.run();
      return;
    }
    const ctx = (this.ctx = this.options.create?.() ?? new AudioContext());
    const gain = (value: number, to: AudioNode) => {
      const node = ctx.createGain();
      node.gain.value = value;
      node.connect(to);
      return node;
    };
    this.master = gain(0, ctx.destination);
    this.effectBus = gain(1, this.master);
    this.humGain = gain(0, this.master);
    this.humFilter = ctx.createBiquadFilter();
    this.humFilter.type = "lowpass";
    this.humFilter.frequency.value = 400;
    this.humFilter.connect(this.humGain);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.startHum(ctx, gain);
    this.run();
  }

  /** Air through the racks (two bands of noise; white noise has no seam when it loops) and the tones of the fans, slightly out of tune so they float. */
  private startHum(ctx: AudioContext, gain: (value: number, to: AudioNode) => GainNode): void {
    for (const [type, freq, q, level] of [["lowpass", 260, 0.5, 0.2], ["bandpass", 900, 0.6, 0.05]] as const) {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      source.connect(filter).connect(gain(level, this.humFilter));
      source.start(0, type === "lowpass" ? 0 : 1.7);
    }
    for (const [freq, level] of [[100, 0.016], [146.3, 0.011], [147.1, 0.011], [293.4, 0.006], [441, 0.003]]) {
      const tone = ctx.createOscillator();
      tone.frequency.value = freq;
      tone.connect(gain(level, this.humFilter));
      tone.start();
    }
  }

  /** Never at once: a jump would click. */
  private set(param: AudioParam, value: number): void {
    param.setTargetAtTime(value, this.ctx!.currentTime, glide);
  }

  /** Brings the loudness and the context to the current state. */
  private run(): void {
    const { ctx } = this;
    if (!ctx) return;
    const sounds = this._on && !this.hidden;
    this.set(this.master.gain, sounds ? volume : 0);
    this.set(this.effectBus.gain, this.seated ? 0 : 1);
    this.tuneHum();
    clearTimeout(this.timer);
    if (sounds) {
      if (ctx.state !== "running") void ctx.resume().catch(() => {});
    } else this.timer = setTimeout(() => void ctx.suspend().catch(() => {}), glide * 5000); // after the fade
  }

  private tuneHum(): void {
    if (!this.ctx) return;
    const hum = this.at ? humAt(this.at.x, this.at.z, this.racks, this.muffled) : { level: 0, cutoff: 260 };
    this.set(this.humGain.gain, hum.level * (this.seated ? 0.6 : 1));
    this.set(this.humFilter.frequency, hum.cutoff);
  }

  play(name: SoundName): void {
    const { ctx } = this;
    if (!ctx || !this._on || this.hidden || this.seated) return;
    // No two footsteps (or clicks) are quite the same.
    const vary = 0.85 + Math.random() * 0.3;
    for (const grain of effects[name]) {
      const start = ctx.currentTime + 0.005 + (grain.at ?? 0);
      const end = start + grain.for;
      const envelope = ctx.createGain();
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(grain.gain * vary, start + (grain.attack ?? 0.002));
      envelope.gain.exponentialRampToValueAtTime(0.0001, end);
      envelope.connect(this.effectBus);
      const glideTo = (param: AudioParam) => {
        param.setValueAtTime(grain.freq * vary, start);
        if (grain.to) param.exponentialRampToValueAtTime(grain.to * vary, end);
      };
      if (grain.noise) {
        const source = ctx.createBufferSource();
        source.buffer = this.noise;
        const filter = ctx.createBiquadFilter();
        filter.type = grain.noise;
        filter.Q.value = grain.q ?? 0.7;
        glideTo(filter.frequency);
        source.connect(filter).connect(envelope);
        source.start(start, Math.random() * 3);
        source.stop(end);
      } else {
        const tone = ctx.createOscillator();
        glideTo(tone.frequency);
        tone.connect(envelope);
        tone.start(start);
        tone.stop(end);
      }
    }
  }

  // MARK: State of the room

  setOn(on: boolean): void {
    if (on === this._on) return;
    this._on = on;
    this.run();
    if (on) this.wake();
  }

  /** The racks that hum. */
  setRacks(racks: readonly HumSource[]): void {
    this.racks = racks;
    this.tuneHum();
  }

  /** Where the player (or the camera) is. */
  moveTo(x: number, z: number): void {
    if (this.at?.x === x && this.at.z === z) return;
    this.at = { x, z };
    this.tuneHum();
  }

  /** The player walked this far (0 = stands): a footstep every now and then, faster but with longer strides when running. */
  walk(metres: number, seconds: number): void {
    if (metres === 0) {
      this.walked = 0.4; // the first step comes soon after setting off
      return;
    }
    this.walked += metres;
    if (this.walked < 0.4 + 0.2 * (metres / seconds)) return;
    this.walked = 0;
    this.play("step");
  }

  /** The door between the rooms is closed. */
  setMuffled(closed: boolean): void {
    this.muffled = closed;
    this.tuneHum();
  }

  /** At the screen of a PC only the hum stays, lower. */
  setSeated(seated: boolean): void {
    this.seated = seated;
    this.run();
  }

  /** The tab is in the background. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.run();
  }

  dispose(): void {
    clearTimeout(this.timer);
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this._on = false;
  }
}
