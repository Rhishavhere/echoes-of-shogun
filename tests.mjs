import test from "node:test";
import assert from "node:assert/strict";
import { Duel } from "./src/duel.ts";
function advance(d, n, guard = true) {
  for (let i = 0; i < n; i++) d.tick(1 / 60, guard);
}
test("intro, pause and defeat", () => {
  const d = new Duel();
  d.start();
  d.strike(1);
  assert.equal(d.right, 0);
  advance(d, 91);
  assert.equal(d.phase, "fight");
  d.phase = "paused";
  advance(d, 600);
  assert.equal(d.hp, 100);
  d.phase = "fight";
  advance(d, 900, false);
  assert.equal(d.phase, "end");
  assert.equal(d.hp, 0);
});
test("bounded preference and recovery", () => {
  const d = new Duel();
  d.phase = "fight";
  d.next = 30;
  for (let i = 0; i < 5; i++) {
    d.strike(1);
    d.strike(-1);
    advance(d, 36);
  }
  assert.equal(d.bias, 1);
  assert.equal(d.hits, 4);
  assert.equal(d.left, 0);
  d.strike(-1);
  advance(d, 36);
  d.strike(-1);
  advance(d, 36);
  assert.equal(d.bias, 0);
});
test("defense, victory and clean rematch", () => {
  const d = new Duel();
  d.phase = "fight";
  advance(d, 121);
  assert.equal(d.guards, 1);
  d.next = 0.1;
  d.dodge(-1);
  advance(d, 45);
  assert.equal(d.dodges, 1);
  for (let i = 0; i < 10; i++) {
    d.strike(i % 2 ? 1 : -1);
    advance(d, 36);
  }
  assert.equal(d.enemy, 0);
  d.start();
  assert.equal(d.hits, 0);
  assert.equal(d.enemy, 100);
});
import { Zones, difference } from "./src/zones.ts";
test("calibrated pixels, debounce, release and two-zone guard", () => {
  const pixels = new Uint8ClampedArray(96 * 60 * 4),
    base = pixels.slice();
  for (let y = 12; y < 42; y++) pixels.fill(255, y * 384, y * 384 + 112);
  assert.deepEqual(difference(pixels, base), [1, 0]);
  const z = new Zones();
  for (let i = 0; i < 3; i++) z.read(0, 0);
  assert.deepEqual(
    Array.from({ length: 5 }, () => z.read(0.2, 0)),
    ["wait", "wait", "wait", "left", "wait"],
  );
  z.read(0.2, 0.2);
  assert.equal(z.read(0.2, 0.2), "guard");
});

import * as THREE from "three";
import { fighter } from "./src/fighter.ts";
test("both eye positions stay valid during entry, the first wind-up and recovery", () => {
  const scene = new THREE.Scene();
  const player = fighter(scene, false),
    guardian = fighter(scene, true);
  const d = new Duel();
  d.start();
  for (let i = 0; i < 300; i++) {
    d.tick(1 / 60, true);
    const mix = d.phase === "intro" ? d.time / 1.5 : 1;
    scene.rotation.y = (mix * Math.PI) / 2;
    player.animate(i / 60, d, mix);
    guardian.animate(i / 60, d, mix);
    const eye = player.head.getWorldPosition(new THREE.Vector3());
    const target = guardian.head.getWorldPosition(new THREE.Vector3());
    assert.ok(eye.distanceTo(target) > 0.45);
    if (mix === 1) assert.ok(eye.z > target.z);
  }
});

import { CameraMotion } from "./src/tracking.ts";
import { solveArm } from "./src/hands.ts";
test("IK meets reachable targets and limits extension with fixed segment lengths", () => {
  for (const s of [-1, 1])
    for (const x of [-0.25, 0.08, 1.8]) {
      const hand = { x, y: 0.13, z: 0.42, roll: 0.3 };
      const { upper, lower } = solveArm(hand, s);
      const elbow = new THREE.Vector3(0, -0.337, 0).applyQuaternion(upper);
      const end = new THREE.Vector3(0, -0.348, 0)
        .applyQuaternion(lower)
        .applyQuaternion(upper)
        .add(elbow);
      const expected = new THREE.Vector3(x, 0.13, 0.42).clampLength(
        0.12,
        0.682,
      );
      assert.ok(end.distanceTo(expected) < 1e-6);
    }
});
test("lean and duck require a stable neutral patch and release before another evade", () => {
  function frame(x, y) {
    const pixels = new Uint8ClampedArray(96 * 60 * 4);
    for (let j = 10; j < 24; j++)
      for (let i = 42; i < 54; i++) {
        const p = 4 * ((j + y) * 96 + i + x);
        pixels.fill((j * 127 + i * 37) % 255, p, p + 3);
      }
    return pixels;
  }
  const neutral = frame(0, 0);
  const detector = new CameraMotion(neutral);
  for (const [x, y, move] of [
    [9, 1, "lean right"],
    [-9, 1, "lean left"],
    [0, 7, "duck"],
  ]) {
    for (let i = 0; i < 3; i++) detector.read(neutral);
    const moved = frame(x, y);
    assert.equal(detector.read(moved).action, "wait");
    assert.equal(detector.read(moved).action, move);
    assert.equal(detector.read(moved).action, "wait");
  }
  assert.equal(
    detector.read(new Uint8ClampedArray(neutral.length)).action,
    "lost",
  );
});

import { HandControls, SensorArm } from "./src/controls.ts";
import { validSample } from "./src/packet.mjs";
import { motion } from "./src/practice.ts";
const sample = (ms, beta = 80, z = 0, epoch = 1) => [
  epoch,
  ms,
  0,
  beta,
  0,
  0,
  0,
  z,
  0,
  0,
  0,
];
test("sensor packets reject malformed, stale and extreme readings", () => {
  const arm = new SensorArm();
  assert.ok(validSample(sample(1)));
  for (const v of [
    null,
    {},
    [],
    [0, 0, 0, 0],
    sample(1, NaN),
    sample(2, 0, Infinity),
    sample(3, 0, 500),
  ])
    assert.equal(validSample(v), false);
  arm.sample(sample(50));
  assert.equal(arm.sample(sample(49)), null);
});
test("calibrated angle holds a raised hand and recenter resets the pose", () => {
  const arm = new SensorArm();
  arm.sample(sample(0));
  for (let i = 1; i < 15; i++)
    assert.ok(arm.sample(sample(i * 20, 120)).hand.y > 0.25);
  assert.equal(arm.guarding, true);
  const neutral = arm.sample(sample(320, 120, 0, 2));
  assert.ok(Math.abs(neutral.hand.y + 0.09) < 1e-6);
  assert.equal(arm.guarding, false);
});
test("forward impulse produces a single reach, settles and can rearm", () => {
  const arm = new SensorArm();
  let strikes = 0;
  for (let i = 0; i < 220; i++) {
    const v = arm.sample(
      sample(
        i * 20,
        80,
        (i >= 20 && i < 28) || (i >= 125 && i < 133) ? -12 : 0,
      ),
    );
    if (v.strike) strikes++;
    if (i === 120) assert.ok(Math.abs(v.hand.z - 0.38) < 0.01);
  }
  assert.equal(strikes, 2);
});
test("independent sensor hands release on disconnect without creating a strike", () => {
  const d = new Duel();
  d.phase = "fight";
  const controls = new HandControls();
  controls.update(0, sample(1), d);
  assert.equal(motion.hands[1], null);
  controls.update(1, sample(1), d);
  controls.update(0, null, d);
  assert.equal(motion.hands[0], null);
  assert.ok(motion.hands[1]);
  controls.update(1, null, d);
  assert.equal(motion.free, false);
  assert.equal(d.left + d.right, 0);
});
