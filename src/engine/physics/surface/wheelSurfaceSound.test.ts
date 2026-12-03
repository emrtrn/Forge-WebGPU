import assert from "node:assert/strict";
import { test } from "vitest";
import { WheelSoundMixer, type WheelSoundSample } from "./wheelSurfaceSound.ts";

const mud: WheelSoundSample = { sound: "mud", volume: 1, pitch: 1 };
const snow: WheelSoundSample = { sound: "snow", volume: 1, pitch: 1.5 };
const silentMud: WheelSoundSample = { sound: "mud", volume: 0, pitch: 0 };
const airborne: WheelSoundSample = { sound: null, volume: 0, pitch: 0 };

function assertClose(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} differs from ${expected}`);
}

test("wheel surface sound: two mud wheels start one voice with their weighted pitch", () => {
  const mixer = new WheelSoundMixer();
  const wheels = [mud, { ...mud, volume: 0.5, pitch: 2 }, silentMud, airborne];
  const first = mixer.step(0.12, wheels);
  assert.deepEqual(first.start.map((voice) => voice.sound), ["mud"]);
  assert.deepEqual(first.update, []);
  assert.deepEqual(first.stop, []);
  assertClose(first.start[0]!.volume, 0.8 * (1 - Math.exp(-1)));
  assertClose(first.start[0]!.pitch, 4 / 3);
  assert.deepEqual(mixer.voices(), first.start);

  const next = mixer.step(0.12, wheels);
  assert.deepEqual(next.start, []);
  assert.deepEqual(next.update.map((voice) => voice.sound), ["mud"]);
  assert.ok(next.update[0]!.volume > first.start[0]!.volume);
  assert.deepEqual(mixer.voices(), next.update);
});

test("wheel surface sound: a surface switch fades the old voice and starts the new one", () => {
  const mixer = new WheelSoundMixer();
  const initial = mixer.step(0.2, [mud]).start[0]!;
  const switched = mixer.step(0.1, [snow]);
  assert.deepEqual(switched.start.map((voice) => voice.sound), ["snow"]);
  assert.deepEqual(switched.update.map((voice) => voice.sound), ["mud"]);
  assert.deepEqual(switched.stop, []);
  assert.ok(switched.update[0]!.volume < initial.volume);
  assert.deepEqual(mixer.voices(), [...switched.update, ...switched.start]);
});

test("wheel surface sound: release is slower than attack", () => {
  const mixer = new WheelSoundMixer();
  const rising = mixer.step(0.12, [mud]).start[0]!.volume;
  const lowered = mixer.step(0.12, [{ ...mud, volume: 0.2 }]).update[0]!.volume;
  assertClose(rising, 1 - Math.exp(-1));
  assertClose(lowered, 0.2 + (rising - 0.2) * Math.exp(-0.12 / 0.35));
  assert.ok((lowered - 0.2) / (rising - 0.2) > 1 - rising);
});

test("wheel surface sound: silent wheels stop a voice once it falls below the floor", () => {
  const mixer = new WheelSoundMixer({ release: 0.2, floor: 0.1 });
  mixer.step(1, [mud]);
  const fading = mixer.step(0.4, [silentMud]);
  assert.ok(fading.update[0]!.volume >= 0.1);
  assert.deepEqual(fading.stop, []);
  assert.deepEqual(mixer.step(0.1, [silentMud]), { start: [], update: [], stop: ["mud"] });
  assert.deepEqual(mixer.voices(), []);
  assert.deepEqual(mixer.step(1, [silentMud]), { start: [], update: [], stop: [] });
});

test("wheel surface sound: pitch is held while fading out", () => {
  const mixer = new WheelSoundMixer();
  const initial = mixer.step(0.12, [mud, { ...mud, volume: 0.5, pitch: 2 }]).start[0]!;
  assertClose(initial.pitch, 4 / 3);
  assert.equal(mixer.step(0.12, [silentMud]).update[0]!.pitch, initial.pitch);
  assert.equal(mixer.step(0.12, []).update[0]!.pitch, initial.pitch);
});

test("wheel surface sound: volume smoothing is independent of frame size", () => {
  const single = new WheelSoundMixer();
  const divided = new WheelSoundMixer();
  const quietMud = [{ ...mud, volume: 0.05 }];
  const whole = single.step(0.2, quietMud).start[0]!;
  assert.deepEqual(divided.step(0.02, quietMud).start, []);
  for (let i = 1; i < 10; i += 1) divided.step(0.02, quietMud);
  assertClose(divided.voices()[0]!.volume, whole.volume);

  const wholeFade = single.step(0.2, []).update[0]!;
  for (let i = 0; i < 10; i += 1) divided.step(0.02, []);
  assertClose(divided.voices()[0]!.volume, wholeFade.volume);
});

test("wheel surface sound: clear returns active sounds and resets the mixer", () => {
  const mixer = new WheelSoundMixer();
  mixer.step(0.2, [mud, snow, { ...mud, sound: "quiet", volume: 0.001 }]);
  assert.deepEqual(mixer.clear(), ["mud", "snow"]);
  assert.deepEqual(mixer.voices(), []);
  assert.deepEqual(mixer.clear(), []);
  assert.deepEqual(mixer.step(0.2, [mud]).start.map((voice) => voice.sound), ["mud"]);
});

test("wheel surface sound: invalid time and non-finite sample levels count as zero", () => {
  const mixer = new WheelSoundMixer();
  for (const dt of [-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0]) {
    assert.deepEqual(mixer.step(dt, [mud]), { start: [], update: [], stop: [] });
  }
  const invalidWheels = [
    { ...mud, volume: Number.NaN },
    { ...snow, volume: Number.POSITIVE_INFINITY },
    { ...mud, volume: Number.NEGATIVE_INFINITY },
  ];
  assert.deepEqual(mixer.step(1, invalidWheels), { start: [], update: [], stop: [] });
  const changes = mixer.step(0.12, [
    mud,
    { ...mud, pitch: Number.NaN },
    { ...mud, pitch: Number.POSITIVE_INFINITY },
    ...invalidWheels,
  ]);
  assert.deepEqual(changes.start.map((voice) => voice.sound), ["mud"]);
  assertClose(changes.start[0]!.volume, 0.8 * (1 - Math.exp(-1)));
  assertClose(changes.start[0]!.pitch, 1 / 3);
  assert.deepEqual(mixer.step(Number.NaN, []).update, changes.start);
});
