import { loadLab707 } from "../../src/core/lab-707";
import { placeOnTop } from "../../src/core/rack";
import { Interaction } from "../../src/room3d/interaction";
import { rackPlacements } from "../../src/room3d/layout";
import { humAt, RoomSound, soundOfChange, type SoundName, soundOfFixture } from "../../src/room3d/sound";
import { makeStore, ref } from "../core/support";

/** As much of Web Audio as the room uses; every parameter just takes its target. */
class FakeContext {
  static made: FakeContext[] = [];
  state = "suspended";
  currentTime = 0;
  sampleRate = 100;
  destination = {};
  gains: { gain: { value: number } }[] = [];
  /** Sources that end: one for each piece of an effect. */
  grains = 0;
  constructor() {
    FakeContext.made.push(this);
  }
  private param(value = 0) {
    const set = (next: number) => void (param.value = next);
    const param = { value, setTargetAtTime: set, setValueAtTime: set, linearRampToValueAtTime: set, exponentialRampToValueAtTime: set };
    return param;
  }
  private node(extra: object) {
    const node = { connect: (to: unknown) => to, start: () => {}, stop: () => void this.grains++, ...extra };
    return node;
  }
  createGain() {
    const node = this.node({ gain: this.param(1) }) as unknown as { gain: { value: number } };
    this.gains.push(node);
    return node;
  }
  createBiquadFilter = () => this.node({ frequency: this.param(), Q: this.param() });
  createOscillator = () => this.node({ frequency: this.param() });
  createBufferSource = () => this.node({});
  createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  resume = async () => void (this.state = "running");
  suspend = async () => void (this.state = "suspended");
  close = async () => void (this.state = "closed");
  get master() {
    return this.gains[0].gain.value;
  }
  get hum() {
    return this.gains[2].gain.value;
  }
}

function setup(on = true) {
  FakeContext.made = [];
  const sound = new RoomSound({ on, create: () => new FakeContext() as unknown as AudioContext });
  return { sound, made: FakeContext.made };
}
function lab() {
  const store = makeStore();
  const room = loadLab707(store);
  const racks = rackPlacements(room).map((p) => ({ x: p.centerX, z: p.frontZ }));
  const id = (hostname: string) => store.project.devices.find((d) => d.hostname === hostname)!.id;
  return { store, racks, id };
}

describe("hum of the racks", () => {
  const { racks } = lab();

  test("is loudest at the racks and fades into the classroom without a jump in the door", () => {
    const at = (x: number, z: number) => humAt(x, z, racks).level;
    expect(at(0.8, 1.2)).toBeGreaterThan(at(6.6, 1.3));
    expect(at(6.6, 1.3)).toBeGreaterThan(at(6.5, 3.8));
    expect(at(6.5, 3.8)).toBeGreaterThan(at(5.8, 7.5));
    expect(at(5.8, 7.5)).toBeGreaterThan(0);
    expect(Math.abs(at(6.6, 2.69) - at(6.6, 2.71))).toBeLessThan(0.02);
    expect(humAt(6.6, 2.71, racks).cutoff).toBeCloseTo(humAt(6.6, 2.69, racks).cutoff, -2);
  });

  test("a closed door muffles it only from the classroom", () => {
    expect(humAt(6.5, 3.8, racks, true).level).toBeLessThan(humAt(6.5, 3.8, racks).level / 2);
    expect(humAt(6.5, 3.8, racks, true).cutoff).toBeLessThan(300);
    expect(humAt(3, 1.3, racks, true)).toEqual(humAt(3, 1.3, racks));
  });

  test("no racks, no hum", () => expect(humAt(3, 1.3, []).level).toBe(0));
});

describe("room sound", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  test("nothing exists before a gesture, or while it is off", () => {
    const { sound, made } = setup();
    sound.setRacks([{ x: 1, z: 1 }]);
    sound.moveTo(1, 1);
    sound.play("plug");
    sound.setHidden(false);
    expect(made).toHaveLength(0);
    sound.wake();
    sound.wake();
    expect(made).toHaveLength(1);
    expect(made[0].state).toBe("running");
    expect(made[0].hum).toBeGreaterThan(0);

    const silent = setup(false);
    silent.sound.wake();
    expect(silent.made).toHaveLength(0);
    silent.sound.setOn(true); // the button is a gesture too
    expect(silent.made).toHaveLength(1);
  });

  test("mute fades out and suspends; on again it plays", () => {
    const { sound, made } = setup();
    sound.wake();
    const [ctx] = made;
    expect(ctx.master).toBeGreaterThan(0);
    sound.setOn(false);
    expect(ctx.master).toBe(0);
    sound.play("plug");
    expect(ctx.grains).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(ctx.state).toBe("suspended");
    sound.setOn(true);
    expect(ctx.state).toBe("running");
    sound.play("plug");
    expect(ctx.grains).toBeGreaterThan(0);
  });

  test("a hidden tab is silent, dispose closes the context for good", () => {
    const { sound, made } = setup();
    sound.wake();
    sound.setHidden(true);
    vi.advanceTimersByTime(1000);
    expect(made[0].state).toBe("suspended");
    sound.wake();
    expect(made[0].state).toBe("suspended");
    sound.setHidden(false);
    expect(made[0].state).toBe("running");
    sound.setHidden(true);
    sound.dispose();
    expect(made[0].state).toBe("closed");
    vi.advanceTimersByTime(1000);
    expect(made[0].state).toBe("closed");
    sound.wake();
    expect(made).toHaveLength(1);
  });

  test("at a PC only a lower hum stays", () => {
    const { sound, made } = setup();
    sound.setRacks([{ x: 1, z: 1 }]);
    sound.moveTo(1, 1);
    sound.wake();
    const before = made[0].hum;
    sound.setSeated(true);
    sound.play("plug");
    expect(made[0].grains).toBe(0);
    expect(made[0].hum).toBeGreaterThan(0);
    expect(made[0].hum).toBeLessThan(before);
    sound.setSeated(false);
    expect(made[0].hum).toBe(before);
  });

  test("footsteps: none when standing, more often when running", () => {
    const steps = (speed: number) => {
      const { sound } = setup();
      const play = vi.spyOn(sound, "play");
      sound.walk(0, 1 / 60);
      for (let i = 0; i < 600; i++) sound.walk(speed / 60, 1 / 60);
      return play.mock.calls.length;
    };
    expect(steps(0)).toBe(0);
    expect(steps(1.6)).toBeGreaterThan(15); // 10 seconds
    expect(steps(1.6)).toBeLessThan(26);
    expect(steps(3.2)).toBeGreaterThan(steps(1.6));
  });
});

test("which edits make which sound", () => {
  const { store, id } = lab();
  const hands = new Interaction(store);
  const heard = (edit: () => void): SoundName | null => {
    const before = store.project;
    edit();
    return soundOfChange(before, store.project);
  };
  const [a, b] = [ref(store, "IDF70.1-SW1", "Fa0/1"), ref(store, "IDF70.1-SW2", "Fa0/1")];
  expect(heard(() => hands.clickPort(a))).toBeNull(); // the cable is only in the hand
  expect(heard(() => hands.clickPort(b))).toBe("plug");
  expect(heard(() => hands.unplug(a))).toBe("unplug");
  expect(heard(() => hands.take(id("IDF70.1-R1")))).toBe("slide-out");
  expect(heard(() => hands.place({ kind: "slot", rackID: "IDF70.2", u: 15, sizeU: 1, ok: true }))).toBe("slide-in");
  // A switch takes its fixed console cable along: still one sound.
  expect(heard(() => hands.take(id("IDF70.1-SW1")))).toBe("slide-out");
  expect(heard(() => store.setRoom(placeOnTop(store.project.room!, "IDF70.1", id("IDF70.1-SW1"))))).toBe("slide-in");
  expect(heard(() => store.renameDevice(id("PC01"), "X"))).toBeNull();
  expect(heard(() => loadLab707(store))).toBeNull();
});

test("switches, doors and windows have their sounds", () => {
  expect([soundOfFixture("light", false), soundOfFixture("door", true), soundOfFixture("door", false), soundOfFixture("window", true), soundOfFixture("locked", false)]).toEqual([
    "switch",
    "door-open",
    "door-close",
    "window",
    "locked",
  ]);
});
