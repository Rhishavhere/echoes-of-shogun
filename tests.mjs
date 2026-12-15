import test from "node:test";
import assert from "node:assert/strict";
import { Duel, STRIKE_BUFFER_SECONDS } from "./src/gameplay/duel.ts";
import {
  commitBattleToMemory,
  createEmptyMemory,
  decayForNewBattle,
  loadMemory,
  MEMORY_STORAGE_KEY,
  memoryStorageAvailable,
  nextAttackInterval,
  predictNextStrike,
  saveMemory,
  selectAttackSide,
} from "./src/gameplay/ai-memory.ts";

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
  d.enemy = 0;
  d.tick(1 / 60, false);
  assert.equal(d.enemy, 0);
  assert.equal(d.phase, "end");
  d.start();
  assert.equal(d.hits, 0);
  assert.equal(d.enemy, 100);
});
test("strike buffer executes on the first recovery tick and expires when early", () => {
  const readySoon = new Duel();
  readySoon.phase = "fight";
  readySoon.attack = 0.05;
  readySoon.strike(-1);
  assert.equal(readySoon.left, 0);
  advance(readySoon, 3);
  assert.equal(readySoon.left, 1);
  assert.ok(readySoon.attack > 0.5);

  const tooEarly = new Duel();
  tooEarly.phase = "fight";
  tooEarly.attack = 0.3;
  tooEarly.strike(1);
  advance(tooEarly, Math.ceil(STRIKE_BUFFER_SECONDS * 60) + 1);
  advance(tooEarly, 30);
  assert.equal(tooEarly.right, 0);
});

test("memory storage failures safely fall back to session-only learning", () => {
  const unavailable = {
    getItem() {
      throw new Error("storage blocked");
    },
    setItem() {
      throw new Error("storage blocked");
    },
  };
  assert.equal(memoryStorageAvailable(null), false);
  assert.equal(memoryStorageAvailable(unavailable), false);
  assert.equal(
    saveMemory(createEmptyMemory(), MEMORY_STORAGE_KEY, null),
    false,
  );
  assert.equal(
    saveMemory(createEmptyMemory(), MEMORY_STORAGE_KEY, unavailable),
    false,
  );
  assert.deepEqual(
    loadMemory(MEMORY_STORAGE_KEY, unavailable),
    createEmptyMemory(),
  );

  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new Error("restricted storage getter");
    },
  });
  try {
    assert.deepEqual(loadMemory(), createEmptyMemory());
    assert.equal(saveMemory(createEmptyMemory()), false);
    assert.equal(memoryStorageAvailable(), false);
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  }
});

test("battle memory persists actions and outcomes, then decays without erasing history", () => {
  const values = new Map();
  const storage = {
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
  const memory = createEmptyMemory();
  commitBattleToMemory(memory, {
    left: 3,
    right: 1,
    transitions: {
      "L→G→E": { left: 0, right: 2, guard: 0, evade: 0 },
    },
    actions: { left: 3, right: 1, guard: 2, evade: 1 },
    outcomes: {
      hit: 2,
      guarded: 2,
      deflected: 1,
      countered: 1,
      evaded: 1,
      taken: 0,
    },
    guards: 2,
    dodgeLeft: 1,
    dodgeRight: 0,
    dodgeCenter: 0,
    counters: 1,
    attacksFaced: 3,
    readCorrect: 2,
    readAttempts: 3,
    playerWon: false,
  });
  assert.equal(saveMemory(memory, MEMORY_STORAGE_KEY, storage), true);

  const loaded = loadMemory(MEMORY_STORAGE_KEY, storage);
  assert.equal(loaded.battles, 1);
  assert.equal(loaded.wins, 1);
  assert.equal(loaded.actions.guard, 2);
  assert.equal(loaded.outcomes.deflected, 1);
  assert.equal(loaded.transitions["L→G→E"].right, 2);

  decayForNewBattle(loaded);
  assert.equal(loaded.battles, 1);
  assert.equal(loaded.leftCount, 3 * 0.78);
  assert.equal(loaded.outcomes.guarded, 2 * 0.78);
  assert.ok(loaded.transitions["L→G→E"].right > 0);
  assert.equal(saveMemory(loaded, MEMORY_STORAGE_KEY, storage), true);
  assert.equal(loadMemory(MEMORY_STORAGE_KEY, storage).battles, 1);
});

test("n-gram predictions use live G/E context and read outcome feedback", () => {
  const memory = createEmptyMemory();
  const transitions = {
    "L→G→E": { left: 0, right: 5, guard: 0, evade: 0 },
  };
  const trusted = predictNextStrike(["L", "G", "E"], 0, 0, transitions, memory);
  const cautiousMemory = {
    ...memory,
    readCorrect: 0,
    readAttempts: 20,
  };
  const cautious = predictNextStrike(
    ["L", "G", "E"],
    0,
    0,
    transitions,
    cautiousMemory,
  );
  assert.equal(trusted.side, 1);
  assert.equal(trusted.reason, "combo");
  assert.ok(cautious.confidence < trusted.confidence);
});

test("guard and evade habits adjust guardian tempo and attack flank", () => {
  const memory = createEmptyMemory();
  const baseline = nextAttackInterval(4, memory, 0, 0, 0, 0);
  memory.totalAttacksFaced = 10;
  memory.guardCount = 8;
  const againstGuard = nextAttackInterval(4, memory, 0, 0, 0, 0);
  assert.ok(againstGuard < baseline);

  memory.dodgeLeftCount = 8;
  memory.dodgeRightCount = 1;
  const read = selectAttackSide(4, memory, 0, 0);
  assert.equal(read.side, 1);
  assert.match(read.reason, /left-step habit/);

  const evasive = nextAttackInterval(4, memory, 0, 0, 4, 4);
  assert.notEqual(evasive, againstGuard);
});
import { Zones, difference } from "./src/motion/zones.ts";
test("zone differences normalize room brightness and exposure changes", () => {
  const flat = new Uint8ClampedArray(96 * 60 * 4);
  for (let p = 0; p < flat.length; p += 4)
    flat[p] = flat[p + 1] = flat[p + 2] = 90;
  const brightened = flat.slice();
  for (let p = 0; p < brightened.length; p += 4)
    brightened[p] = brightened[p + 1] = brightened[p + 2] = 140;
  assert.deepEqual(difference(brightened, flat), [0, 0]);

  const neutral = new Uint8ClampedArray(96 * 60 * 4);
  for (let y = 0; y < 60; y++)
    for (let x = 0; x < 96; x++) {
      const p = 4 * (y * 96 + x),
        value = 35 + ((x * 3 + y * 5) % 170);
      neutral[p] = neutral[p + 1] = neutral[p + 2] = value;
      neutral[p + 3] = 255;
    }
  const shifted = neutral.slice();
  for (let p = 0; p < shifted.length; p += 4) {
    const value = Math.round(shifted[p] * 1.1 + 10);
    shifted[p] = shifted[p + 1] = shifted[p + 2] = value;
  }
  assert.deepEqual(difference(shifted, neutral), [0, 0]);
});
test("zone debounce, release, strikes and two-zone guard", () => {
  const pixels = new Uint8ClampedArray(96 * 60 * 4),
    base = pixels.slice();
  for (let y = 12; y < 42; y++) pixels.fill(255, y * 384, (y * 96 + 28) * 4);
  assert.deepEqual(difference(pixels, base), [1, 0]);
  const z = new Zones();
  for (let i = 0; i < 3; i++) z.read(0, 0);
  assert.deepEqual(
    Array.from({ length: 5 }, () => z.read(0.2, 0)),
    ["wait", "wait", "wait", "left", "wait"],
  );
  for (let i = 0; i < 3; i++) z.read(0, 0);
  assert.equal(z.read(0.2, 0.2), "wait");
  assert.equal(z.read(0.2, 0.2), "guard");
});

import * as THREE from "three";
import { fighter } from "./src/rendering/fighter.ts";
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

import { CameraMotion, PatchTracker } from "./src/motion/tracking.ts";
import { solveArm } from "./src/rendering/hands.ts";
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
  function frame(x = 0, y = 0, zones = 0, brightness = 0) {
    const pixels = new Uint8ClampedArray(96 * 60 * 4);
    for (let p = 0; p < pixels.length; p += 4) {
      pixels[p] = pixels[p + 1] = pixels[p + 2] = 48 + brightness;
      pixels[p + 3] = 255;
    }
    for (let j = 10; j < 24; j++)
      for (let i = 42; i < 54; i++) {
        const p = 4 * ((j + y) * 96 + i + x),
          value = 30 + ((j * 127 + i * 37) % 210) + brightness;
        pixels[p] = pixels[p + 1] = pixels[p + 2] = value;
      }
    if (zones & 1)
      for (let j = 14; j < 26; j++)
        for (let i = 3; i < 13; i++) {
          const p = 4 * (j * 96 + i);
          pixels[p] = pixels[p + 1] = pixels[p + 2] = 240 + brightness;
        }
    if (zones & 2)
      for (let j = 14; j < 26; j++)
        for (let i = 83; i < 93; i++) {
          const p = 4 * (j * 96 + i);
          pixels[p] = pixels[p + 1] = pixels[p + 2] = 240 + brightness;
        }
    return pixels;
  }
  const neutral = frame(0, 0);
  const detector = new CameraMotion(neutral);
  const exposed = detector.read(frame(0, 0, 0, 25));
  assert.equal(exposed.status, "ok");
  assert.deepEqual(exposed.offset, { x: 0, y: 0 });

  for (let i = 0; i < 3; i++) detector.read(neutral);
  const upwardWithHandMotion = frame(0, -7, 3);
  assert.equal(detector.read(upwardWithHandMotion).action, "wait");
  const upward = detector.read(upwardWithHandMotion);
  assert.equal(upward.action, "wait");
  assert.equal(upward.reason, "body-motion-suppresses-zones");

  for (let i = 0; i < 3; i++) detector.read(neutral);
  const downwardWithHandMotion = frame(0, 7, 1);
  assert.equal(detector.read(downwardWithHandMotion).action, "wait");
  assert.equal(detector.read(downwardWithHandMotion).action, "duck");

  for (const [x, y, move] of [
    [9, 1, "lean right"],
    [-9, 1, "lean left"],
    [0, 7, "duck"],
  ]) {
    detector.recalibrate(neutral);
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
  detector.recalibrate(frame(4, 0));
  const recalibrated = detector.read(frame(4, 0));
  assert.equal(recalibrated.status, "ok");
  assert.deepEqual(recalibrated.offset, { x: 0, y: 0 });
});

import { HandControls, SensorArm } from "./src/motion/controls.ts";
import { validSample } from "./src/motion/packet.mjs";
import { advancePractice, motion, practice } from "./src/motion/practice.ts";
const sample = (
  ms,
  beta = 80,
  z = 0,
  epoch = 1,
  x = 0,
  y = 0,
  alpha = 0,
  gamma = 0,
) => [epoch, ms, alpha, beta, gamma, x, y, z, 0, 0, 0];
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
    if (i === 120) assert.ok(Math.abs(v.hand.z - 0.38) < 0.02);
  }
  assert.equal(strikes, 2);
});
test("short palm jabs tolerate an angled arc, rearm quickly and ignore sway", () => {
  const arm = new SensorArm();
  const strikeTimes = [];
  const feed = (v) => {
    const pose = arm.sample(v);
    if (pose?.strike) strikeTimes.push(v[1]);
    return pose;
  };
  feed(sample(0));
  for (let t = 20; t <= 100; t += 20) feed(sample(t));

  for (let t = 120; t <= 180; t += 20)
    feed(sample(t, 80, -12, 1, -6, 0, 10, 12));
  for (let t = 200; t <= 420; t += 20) feed(sample(t));
  for (let t = 440; t <= 500; t += 20)
    feed(sample(t, 80, -12, 1, 6, 0, -10, -12));

  assert.equal(strikeTimes.length, 2);
  assert.ok(strikeTimes[1] - strikeTimes[0] <= 400);
  for (let t = 520; t <= 1000; t += 20) {
    const sway = t % 40 === 0 ? 1.1 : -1.1;
    feed(sample(t, 80, sway));
  }
  for (let t = 1020; t <= 1180; t += 20)
    feed(sample(t, 80, 0, 2, 0, 0, (t % 60) - 30, (t % 40) - 20));
  assert.equal(strikeTimes.length, 2);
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

test("guardian learns repeated combos in-battle and deflects", () => {
  const d = new Duel();
  d.phase = "fight";
  d.next = 30;
  for (const s of [-1, 1, 1, -1, 1, 1, -1, 1, 1, -1, 1, 1]) {
    d.strike(s);
    advance(d, 36);
  }
  assert.equal(d.prediction.side, -1);
  assert.ok(d.deflections >= 1);
  assert.ok(d.favoriteMove.includes("L→R→R"));
});
test("guardian remembers favorite moves across battles and adapts mid-battle", () => {
  const d = new Duel();
  d.phase = "fight";
  d.next = 30;
  for (let i = 0; i < 6; i++) {
    d.strike(1);
    advance(d, 36);
  }
  d.enemy = 0;
  d.tick(1 / 60, false);
  assert.equal(d.phase, "end");
  assert.equal(d.battlesFought, 1);
  assert.ok(d.favoriteMove.includes("Right hand"));

  d.start();
  d.phase = "fight";
  d.next = 30;
  d.strike(1);
  advance(d, 36);
  assert.equal(d.prediction.side, 1);
  assert.equal(d.prediction.reason, "prior");

  for (let i = 0; i < 6; i++) {
    d.strike(-1);
    advance(d, 36);
  }
  assert.equal(d.bias, -1);
  assert.equal(d.anticipatedSide, -1);
});

test("duel captures player actions and combat outcomes into battle memory", () => {
  const d = new Duel();
  d.memory = createEmptyMemory();
  d.phase = "fight";
  d.next = 0.001;
  advance(d, 1, true);
  assert.deepEqual(d.actionHistory, ["G"]);
  assert.equal(d.outcomes.guarded, 1);

  d.strike(-1);
  advance(d, 16, false);
  assert.deepEqual(d.actionHistory, ["G", "L"]);
  assert.equal(d.outcomes.countered, 1);

  d.attack = 0.34;
  d.cover = -1;
  advance(d, 1, false);
  assert.equal(d.outcomes.deflected, 1);

  d.enemy = 0;
  advance(d, 1, false);
  assert.equal(d.memory.actions.guard, 1);
  assert.equal(d.memory.actions.left, 1);
  assert.equal(d.memory.transitions.G.left, 1);
  assert.equal(d.memory.outcomes.guarded, 1);
  assert.equal(d.memory.outcomes.countered, 1);
  assert.equal(d.memory.outcomes.deflected, 1);

  const evader = new Duel();
  evader.memory = createEmptyMemory();
  evader.phase = "fight";
  evader.next = 0.001;
  evader.dodge(1);
  advance(evader, 1, false);
  assert.deepEqual(evader.actionHistory, ["E"]);
  assert.equal(evader.outcomes.evaded, 1);
  evader.enemy = 0;
  advance(evader, 1, false);
  assert.equal(evader.memory.actions.evade, 1);
  assert.equal(evader.memory.outcomes.evaded, 1);
});

import { createRelayCoalescer } from "./src/motion/relay-coalescer.mjs";
test("palm guard enter, hold hysteresis, false-jab suppression, and punch-out", () => {
  const arm = new SensorArm();
  arm.sample(sample(0, 80));
  // Settle to arm neutral stance
  for (let i = 1; i <= 6; i++) arm.sample(sample(i * 20, 80));

  // Raise palm into guard (beta = 96 gives aim.y ~ 0.275, hand.y ~ 0.09)
  // Include a slight forward/upward motion during raise to verify no false strike
  let falseStrikes = 0;
  for (let i = 7; i <= 11; i++) {
    const res = arm.sample(sample(i * 20, 96, i === 8 ? -2 : 0, 1, 0, 4));
    if (res.strike) falseStrikes++;
  }
  assert.equal(falseStrikes, 0);
  assert.equal(arm.guarding, true);

  // Dip slightly into hold hysteresis zone (beta = 90 gives aim.y ~ 0.174 >= 0.12)
  for (let i = 12; i <= 15; i++) {
    arm.sample(sample(i * 20, 90));
    assert.equal(arm.guarding, true);
  }

  // Punch straight out of guard
  let punchedOut = false;
  for (let i = 16; i <= 23; i++) {
    const res = arm.sample(sample(i * 20, 90, -12));
    if (res.strike) punchedOut = true;
  }
  assert.equal(punchedOut, true);
  assert.equal(arm.guarding, false);

  // Re-enter guard after punch settles, then drop hands below exit threshold to release
  for (let i = 24; i <= 34; i++) arm.sample(sample(i * 20, 96));
  assert.equal(arm.guarding, true);
  for (let i = 35; i <= 46; i++) arm.sample(sample(i * 20, 80));
  assert.equal(arm.guarding, false);
});
test("relay coalescer preserves the latest monotonic sample during bursts", async () => {
  const forwarded = [];
  let coalesced = 0;
  let clock = 1000;
  const coalescer = createRelayCoalescer({
    minIntervalMs: 10,
    now: () => clock,
    onCoalesce: () => coalesced++,
    onForward: (values) => forwarded.push(values),
  });

  // First sample forwards immediately
  assert.equal(coalescer.push([1, 100]), "forwarded");
  // Burst within 10ms window: 116 and 132 arrive, 132 must win
  clock = 1003;
  assert.equal(coalescer.push([1, 116]), "coalesced");
  clock = 1005;
  assert.equal(coalescer.push([1, 132]), "coalesced");
  // Out-of-order sample in burst is rejected as stale
  assert.equal(coalescer.push([1, 120]), "stale");
  assert.equal(coalesced, 2);

  clock = 1015;
  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(forwarded, [
    [1, 100],
    [1, 132],
  ]);
  coalescer.clear();
});

test("directional evade clips when dodging into enemySide and buffers dodge", () => {
  const d = new Duel();
  d.phase = "fight";
  d.enemySide = -1;
  d.next = 0.001;
  d.dodge(-1);
  advance(d, 1, false);
  assert.equal(d.hp, 90);
  assert.equal(d.dodges, 0);
  assert.equal(d.outcomes.taken, 1);
  assert.equal(d.notice, "Clipped");

  d.hurt = 0;
  d.enemySide = -1;
  d.next = 0.001;
  d.dodge(1);
  advance(d, 1, false);
  assert.equal(d.hp, 90);
  assert.equal(d.dodges, 1);
  assert.equal(d.outcomes.evaded, 1);

  d.attack = 0.05;
  d.evade = 0;
  d.dodge(0);
  assert.equal(d.evade, 0);
  advance(d, 3, false);
  assert.ok(d.evade > 0.5);
  assert.equal(d.direction, 0);
});

test("practice mode processes buffered strikes and sound queues without ending round", () => {
  practice.start();
  practice.phase = "fight";
  practice.practiceMode = true;
  practice.strike(-1);
  practice.attack = 0.05;
  practice.strike(1);
  for (let i = 0; i < 4; i++) advancePractice(1 / 60, false);
  assert.equal(practice.right, 1);
  assert.equal(practice.enemy, 100);
  assert.equal(practice.phase, "fight");
  assert.ok(practice.consumeSounds().includes("swing"));

  const multi = new Duel();
  multi.phase = "fight";
  multi.event("Hit", true);
  multi.strike(-1);
  assert.deepEqual(multi.consumeSounds(), ["hit", "swing"]);
  assert.deepEqual(multi.consumeSounds(), []);
});

test("critically damped SensorArm settles without rebound and solveArm avoids singularities", () => {
  const arm = new SensorArm();
  arm.sample(sample(0));
  for (let i = 1; i <= 8; i++) arm.sample(sample(i * 20, 80, -12));
  let minZ = Infinity;
  for (let i = 9; i <= 100; i++) {
    const pose = arm.sample(sample(i * 20, 80, 0));
    if (pose && pose.hand.z < minZ) minZ = pose.hand.z;
  }
  assert.ok(minZ >= 0.375, `expected minimal rebound below 0.38, got ${minZ}`);

  for (const target of [
    { x: 0, y: 1, z: 0, roll: 0.2 },
    { x: 0.68, y: -1, z: -0.32, roll: -0.4 },
  ]) {
    const { upper, lower } = solveArm(target, 1);
    for (const q of [upper, lower]) {
      assert.ok(
        [q.x, q.y, q.z, q.w].every(Number.isFinite),
        "IK quaternion must remain finite",
      );
    }
  }
});

test("luma-cached PatchTracker locates shifted textured patches accurately", () => {
  function makeFrame(dx, dy) {
    const pixels = new Uint8ClampedArray(96 * 60 * 4);
    for (let p = 0; p < pixels.length; p += 4) {
      pixels[p] = pixels[p + 1] = pixels[p + 2] = 40;
      pixels[p + 3] = 255;
    }
    for (let y = 10; y < 24; y++)
      for (let x = 42; x < 54; x++) {
        const idx = ((y + dy) * 96 + (x + dx)) * 4;
        const val = 35 + ((y * 97 + x * 41) % 200);
        pixels[idx] = pixels[idx + 1] = pixels[idx + 2] = val;
      }
    return pixels;
  }
  const tracker = new PatchTracker(makeFrame(0, 0));
  assert.equal(tracker.textured, true);
  const shifted = tracker.locate(makeFrame(-6, 4));
  assert.equal(shifted.status, "ok");
  assert.deepEqual(shifted.offset, { x: -6, y: 4 });
});

import {
  calibrationHint,
  OpenVinoClient,
  OpenVinoPoseMapper,
} from "./src/motion/openvino-client.ts";
test("OpenVinoPoseMapper calibrates neutral pose, triggers strikes, guard, lean/duck and lost", () => {
  function pose(overrides = {}) {
    return {
      nose: { x: 0.5, y: 0.34, score: 0.9, ...overrides.nose },
      leftShoulder: { x: 0.4, y: 0.52, score: 0.9, ...overrides.leftShoulder },
      rightShoulder: {
        x: 0.6,
        y: 0.52,
        score: 0.9,
        ...overrides.rightShoulder,
      },
      leftWrist: { x: 0.39, y: 0.72, score: 0.9, ...overrides.leftWrist },
      rightWrist: { x: 0.61, y: 0.72, score: 0.9, ...overrides.rightWrist },
    };
  }

  const mapper = new OpenVinoPoseMapper(true);
  assert.equal(mapper.read(pose(), 0.9).status, "uncalibrated");
  assert.equal(mapper.calibrate(pose({ nose: { score: 0.1 } })), false);
  assert.equal(mapper.calibrate(pose()), true);

  for (let i = 0; i < 3; i++) mapper.read(pose(), 0.9);
  assert.equal(mapper.read(pose(), 0.9).action, "ready");

  const leftPunch = pose({ leftWrist: { x: 0.25, y: 0.54, score: 0.9 } });
  assert.equal(mapper.read(leftPunch, 0.9).action, "wait");
  assert.equal(mapper.read(leftPunch, 0.9).action, "left");
  assert.equal(mapper.read(leftPunch, 0.9).action, "wait");

  for (let i = 0; i < 2; i++) mapper.read(pose(), 0.9);
  const rightPunch = pose({ rightWrist: { x: 0.75, y: 0.54, score: 0.9 } });
  assert.equal(mapper.read(rightPunch, 0.9).action, "wait");
  assert.equal(mapper.read(rightPunch, 0.9).action, "right");

  for (let i = 0; i < 2; i++) mapper.read(pose(), 0.9);
  const guardPose = pose({
    leftWrist: { x: 0.41, y: 0.49, score: 0.9 },
    rightWrist: { x: 0.59, y: 0.49, score: 0.9 },
  });
  assert.equal(mapper.read(guardPose, 0.9).action, "wait");
  assert.equal(mapper.read(guardPose, 0.9).action, "guard");
  const holdDip = pose({
    leftWrist: { x: 0.41, y: 0.555, score: 0.9 },
    rightWrist: { x: 0.59, y: 0.555, score: 0.9 },
  });
  assert.equal(mapper.read(holdDip, 0.9).action, "guard");

  for (let i = 0; i < 3; i++) mapper.read(pose(), 0.9);
  for (const [override, expected] of [
    [{ nose: { x: 0.4, y: 0.34, score: 0.9 } }, "lean left"],
    [{ nose: { x: 0.6, y: 0.34, score: 0.9 } }, "lean right"],
    [{ nose: { x: 0.5, y: 0.43, score: 0.9 } }, "duck"],
  ]) {
    for (let i = 0; i < 3; i++) mapper.read(pose(), 0.9);
    const moved = pose(override);
    assert.equal(mapper.read(moved, 0.9).action, "wait");
    assert.equal(mapper.read(moved, 0.9).action, expected);
  }

  assert.equal(mapper.read(pose(), 0.1).status, "degraded");
  assert.equal(mapper.read(pose(), 0.1).status, "lost");
});

test("OpenVinoClient notifies unavailable fallback when worker is offline", () => {
  const prevWs = globalThis.WebSocket;
  let closedReason = "";
  class MockWebSocket {
    static OPEN = 1;
    static CONNECTING = 0;
    readyState = 0;
    onopen = null;
    onmessage = null;
    onerror = null;
    onclose = null;
    constructor() {
      queueMicrotask(() => this.onclose?.());
    }
    send() {}
    close() {}
  }
  globalThis.WebSocket = MockWebSocket;
  try {
    const client = new OpenVinoClient(
      "ws://127.0.0.1:4194",
      "INTEL_GPU",
      {
        onUnavailable(reason) {
          closedReason = reason;
        },
      },
      200,
    );
    return new Promise((resolve) => {
      setTimeout(() => {
        assert.equal(closedReason, "OpenVINO worker offline");
        client.close();
        resolve();
      }, 20);
    });
  } finally {
    globalThis.WebSocket = prevWs;
  }
});

test("guard works during strike recovery without erasing a confirmed hit", () => {
  const d = new Duel();
  d.phase = "fight";
  d.strike(1);
  advance(d, 22, false);
  assert.equal(d.hits, 1);
  d.next = 0.001;
  advance(d, 1, true);
  assert.equal(d.guards, 1);
  assert.equal(d.hp, 100);
});
test("chapter one has a gentler first exchange than the marshal", () => {
  const hp = [0, 1, 2].map((chapter) => {
    const d = new Duel();
    d.chapter = chapter;
    d.phase = "fight";
    d.strike(1);
    advance(d, 25, false);
    d.next = 0.001;
    advance(d, 1, false);
    return [d.hp, d.enemy];
  });
  assert.deepEqual(hp, [
    [89, 82],
    [85, 85],
    [80, 88],
  ]);
});

test("OpenVINO setup explains incomplete poses and allows evasion with phones raised", () => {
  const joint = (x, y, score = 0.97) => ({ x, y, score });
  const pose = {
    nose: joint(0.5, 0.34),
    leftShoulder: joint(0.4, 0.52),
    rightShoulder: joint(0.6, 0.52),
    leftWrist: joint(0.38, 0.38),
    rightWrist: joint(0.62, 0.38),
  };
  const mapper = new OpenVinoPoseMapper(true, true);
  for (const [invalid, reason] of [
    [{ ...pose, nose: joint(0.5, 0.34, 0.1) }, /face/i],
    [{ ...pose, leftShoulder: joint(0.4, 0.52, 0.1) }, /both shoulders/i],
    [{ ...pose, rightShoulder: joint(0.42, 0.52) }, /closer/i],
  ]) {
    assert.match(calibrationHint(invalid), reason);
    assert.equal(mapper.calibrate(invalid), false);
  }
  assert.equal(mapper.calibrate(pose), true);
  for (const [nose, action] of [
    [joint(0.4, 0.34), "lean left"],
    [joint(0.5, 0.44), "duck"],
  ]) {
    mapper.read(pose);
    assert.equal(mapper.read(pose).action, "ready");
    const moved = { ...pose, nose };
    mapper.read(moved);
    assert.equal(mapper.read(moved).action, action);
  }
});

test("timing and combo metrics count real exchanges and reset on restart", () => {
  const d = new Duel();
  d.phase = "fight";
  d.next = 0.68;
  advance(d, 34, false);
  advance(d, 7, true);
  assert.equal(d.perfectGuards, 1);
  assert.ok(d.reactionMs > 530 && d.reactionMs < 620);
  d.next = 6;
  d.strike(1);
  advance(d, 36, false);
  d.strike(-1);
  advance(d, 36, false);
  assert.equal(d.bestChain, 2);
  assert.equal(d.accuracy, 100);
  d.start();
  assert.equal(d.bestChain, 0);
  assert.equal(d.reactionMs, null);
});
test("holding guard before a warning does not earn a perfect or reaction sample", () => {
  const d = new Duel();
  d.phase = "fight";
  advance(d, 123);
  assert.equal(d.guards, 1);
  assert.equal(d.perfectGuards, 0);
  assert.equal(d.reactionMs, null);
});
test("Marshal enters his second phase once at half health in story mode", () => {
  const d = new Duel();
  d.phase = "fight";
  d.story = true;
  d.enemy = 55;
  d.next = 2;
  d.strike(1);
  advance(d, 18, false);
  assert.ok(d.secondWind && d.phaseCue > 0);
  assert.equal(d.consumeSounds().filter((s) => s === "phase").length, 1);
});

test("perfect guard extends the counter opportunity for a delayed response", () => {
  for (const perfect of [false, true]) {
    const d = new Duel();
    d.phase = "fight";
    d.next = 0.68;
    advance(d, 34, !perfect);
    advance(d, 7, true);
    d.next = 5;
    advance(d, 35, false);
    d.strike(-1);
    advance(d, 17, false);
    assert.equal(d.counters, Number(perfect));
  }
});
test("live forecasts do not train the guardian or inflate correct reads", () => {
  const d = new Duel();
  d.phase = "fight";
  d.practiceMode = true;
  for (let i = 0; i < 6; i++) {
    d.strike(1);
    advance(d, 36, false);
  }
  const before = d.readScore;
  const history = [...d.actionHistory];
  for (let sample = 0; sample < 100; sample++) assert.equal(d.forecast.side, 1);
  assert.deepEqual(d.readScore, before);
  assert.deepEqual(d.actionHistory, history);
  d.strike(-1);
  assert.deepEqual(d.readScore, [before[0], before[1] + 1]);
});

import { Replay, replayTime, contact } from "./src/rendering/replay.ts";
test("replay interpolates retained joint poses and clears on restart", () => {
  const root = new THREE.Group();
  const clip = new Replay(root);
  for (let i = 0; i < 250; i++) {
    root.position.x = i;
    clip.record(i);
  }
  clip.show(0);
  assert.equal(root.position.x, 50);
  clip.show(238.5);
  assert.equal(root.position.x, 238.5);
  clip.reset();
  clip.show(100);
  assert.equal(root.position.x, 238.5);
  assert.equal(replayTime(contact), 0);
  assert.ok(replayTime(contact + 0.4) < 0.11);
});

test("rival responds to the observed hand without repeating or talking in practice", () => {
  const d = new Duel();
  d.phase = "fight";
  d.next = 20;
  for (let i = 0; i < 3; i++) {
    assert.equal(d.rival.getLine(d.time), "");
    d.strike(-1);
    advance(d, 36, false);
  }
  assert.match(d.rival.getLine(d.time), /left/);
  advance(d, 300, false);
  d.strike(1);
  assert.match(d.rival.getLine(d.time), /change/i);
  d.start();
  assert.equal(d.rival.getLine(0), "");
  d.practiceMode = true;
  d.phase = "fight";
  for (let i = 0; i < 4; i++) {
    d.strike(1);
    advance(d, 36, false);
  }
  assert.equal(d.rival.getLine(d.time), "");
});

import { frameReplay, replayStart, replayEnd } from "./src/rendering/replay.ts";
test("cinematic framing is independent of the last camera and includes both fighters", () => {
  const cam = new THREE.PerspectiveCamera(46, 16 / 9, 0.05, 80);
  const arena = new THREE.Group();
  for (const stage of [42, 21, 0]) {
    arena.position.z = stage;
    for (let t = replayStart; t < replayEnd; t += 0.04) {
      for (const yaw of [0, Math.PI / 2]) {
        arena.rotation.y = yaw;
        frameReplay(cam, arena, stage, t, true);
        cam.updateMatrixWorld();
        for (const x of [-0.82, 1.1]) {
          const face = arena
            .localToWorld(new THREE.Vector3(x, 1.62, 0))
            .project(cam);
          assert.ok(
            Math.abs(face.x) < 0.92 && Math.abs(face.y) < 0.84 && face.z < 1,
          );
        }
      }
    }
  }
});
test("invalid tracking data cannot poison the following frames", () => {
  const f = fighter(new THREE.Scene(), false);
  const d = new Duel();
  f.animate(1, d, 1, {
    lean: NaN,
    drop: Infinity,
    free: true,
    hands: [null, null],
  });
  f.animate(2, d, 1);
  assert.ok(
    f.head
      .getWorldPosition(new THREE.Vector3())
      .toArray()
      .every(Number.isFinite),
  );
});

test("view selection blocks combat after the entrance and does not consume the first warning", () => {
  const d = new Duel();
  d.start();
  d.story = true;
  d.askView = true;
  advance(d, 160, false);
  assert.equal(d.phase, "intro");
  advance(d, 12, false);
  assert.equal(d.phase, "view");
  const next = d.next;
  d.strike(-1);
  d.dodge(1);
  advance(d, 500, true);
  assert.equal(d.next, next);
  assert.equal(d.time, 0);
  assert.equal(d.left, 0);
  d.phase = "fight";
  advance(d, 5, false);
  assert.ok(d.next < next);
  d.start();
  d.story = true;
  advance(d, 170, false);
  assert.equal(d.phase, "fight");
});

test("story stages require more landed hits, with no consecutive deflections for a single-hand player", () => {
  const run = (chapter, retries = 0) => {
    const d = new Duel();
    d.phase = "fight";
    d.story = true;
    d.chapter = chapter;
    d.retries = retries;
    d.next = 100;
    let blocked = false;
    for (let n = 0; n < 35 && d.enemy; n++) {
      const before = d.deflections;
      d.strike(-1);
      advance(d, 36, false);
      const deflected = d.deflections !== before;
      assert.ok(!(deflected && blocked));
      blocked = deflected;
    }
    assert.equal(d.enemy, 0);
    return d.hits;
  };
  assert.deepEqual(
    [0, 1, 2].map((i) => run(i)),
    [8, 10, 13],
  );
  assert.equal(run(2, 1), 13);
  assert.equal(run(2, 2), 10);
});
test("counterattacks still reward timing and repeated losses soften later rounds", () => {
  for (const chapter of [0, 1, 2]) {
    const d = new Duel();
    d.story = true;
    d.chapter = chapter;
    d.phase = "fight";
    d.next = 0.01;
    advance(d, 1, true);
    d.strike(1);
    advance(d, 18, false);
    assert.equal(100 - d.enemy, [20, 16, 14][chapter]);
    d.retries = 2;
    d.next = 0.01;
    advance(d, 1, false);
    assert.equal(100 - d.hp, [8, 10, 13][chapter]);
    d.start();
    assert.equal(d.retries, 0);
  }
});

import { Mind, Challenge, Simulation } from "./src/lab/lab-model.ts";
test("lab inputs teach the live predictor without modifying saved memory", () => {
  const m = new Mind();
  const copy = JSON.stringify(m.memory);
  for (let n = 0; n < 8; n++) m.add("L");
  assert.equal(m.forecast.side, -1);
  assert.equal(m.transitions.L.left, 7);
  m.add("R");
  assert.equal(m.lastCorrect, false);
  assert.equal(JSON.stringify(m.memory), copy);
});
test("challenge locks the guess before input, filters repeats and ends at 20 seconds", () => {
  const c = new Challenge();
  c.start(150);
  const hand = c.locked === 1 ? "R" : "L";
  assert.equal(c.hit(hand, 151), true);
  assert.equal(c.mind.correct, 1);
  assert.equal(c.hit(hand, 200), false);
  assert.equal(c.hit(hand, 20150), false);
  assert.equal(c.state, "done");
});
test("adaptive simulation learns, blocks and restarts without a battle save", () => {
  const sim = new Simulation();
  for (let t = 0; t < 60000; t += 50) sim.step(t);
  assert.ok(sim.done);
  assert.ok(sim.minds[1].correct > 0);
  sim.reset();
  assert.deepEqual(sim.hp, [100, 100]);
  assert.equal(sim.turn, 0);
});

test("phone feedback follows accepted swings, contact and blocks across a restart", () => {
  const d = new Duel(),
    seen = [];
  d.onFeedback = (cue, side) => seen.push([cue, side]);
  d.start();
  d.strike(-1);
  assert.deepEqual(seen, []);
  advance(d, 91, false);
  d.next = 2;
  d.strike(1);
  advance(d, 18, false);
  assert.deepEqual(seen, [
    ["Swing", 1],
    ["Strike", 1],
  ]);
  advance(d, 24, false);
  d.next = 0.09;
  advance(d, 9, true);
  d.strike(-1);
  advance(d, 17, false);
  assert.deepEqual(
    seen.slice(2).map(([cue]) => cue),
    ["Raise", "Perfect guard", "Swing", "Counter"],
  );
  assert.equal(seen.at(-1)[1], -1);
});
test("haptics select the striking or guarding phone, and both hands on damage", () => {
  const controls = new HandControls(),
    sent = [];
  const { command, guard, selection } = motion;
  try {
    motion.command = (cue) => sent.push(cue);
    motion.selection = 2;
    controls.feedback("Swing", -1);
    controls.feedback("Counter", 1);
    motion.guard = true;
    controls.arms[0].guarding = true;
    controls.feedback("Perfect guard", 1);
    controls.feedback("Hit", 1);
    motion.selection = 1;
    controls.feedback("Evaded", -1);
    assert.deepEqual(sent, [
      "Swing0",
      "Counter1",
      "Perfect guard0",
      "Hit0",
      "Hit1",
      "Evaded1",
    ]);
  } finally {
    Object.assign(motion, { command, guard, selection });
  }
});
test("a held guard gives a single raise pulse and feedback distinguishes a deflection", () => {
  const d = new Duel(),
    seen = [];
  d.phase = "fight";
  d.next = 0.45;
  d.onFeedback = (cue) => seen.push(cue);
  advance(d, 32, true);
  d.strike(1);
  d.cover = 1;
  advance(d, 18, false);
  assert.deepEqual(seen, ["Raise", "Guarded", "Swing", "Deflected"]);
});

import {
  opening,
  balance,
  nextRound,
  result,
  tiers,
} from "./src/gameplay/gauntlet.ts";
test("Quick Duel stays live past a minute and ends only on health depletion", () => {
  const d = new Duel();
  d.start(opening("Easy"));
  advance(d, 90 * 60);
  assert.equal(d.phase, "fight");
  assert.equal(d.hp, 100);
  assert.equal(d.enemy, 100);
  advance(d, 60 * 60, false);
  assert.equal(d.phase, "end");
  assert.equal(d.hp, 0);
  assert.equal(result(d).earned, 0);
});
test("Quick Duel carries learning and awards each victory once, then resets", () => {
  const d = new Duel();
  d.start(opening("Medium"));
  advance(d, 100);
  d.strike(-1);
  advance(d, 50);
  d.enemy = 0;
  advance(d, 2);
  assert.equal(d.won, true);
  const run = nextRound(d);
  assert.equal(run.wins, 1);
  assert.ok(run.score > 0);
  assert.deepEqual(nextRound(d), run);
  d.start(run, true);
  assert.equal(d.memory.battles, 1);
  assert.equal(d.hp, 100);
  assert.equal(d.enemy, 100);
  advance(d, 60 * 60, false);
  assert.equal(d.hp, 0);
  assert.deepEqual(nextRound(d), run);
  d.start(nextRound(d), true);
  assert.equal(d.memory.battles, 2);
  d.start(opening("Hard"));
  assert.equal(d.memory.battles, 0);
  assert.equal(d.run.wins, 0);
  assert.equal(d.run.score, 0);
  d.leaveRun();
  assert.equal(d.run, null);
  assert.equal(d.rules, null);
});
test("Difficulty ramps without a final level or unavoidable damage", () => {
  for (const tier of tiers) {
    let before = balance(opening(tier));
    for (const wins of [1, 5, 10, 30, 1000]) {
      const after = balance({ tier, wins, score: 0 });
      assert.ok(
        after.tempo < before.tempo &&
          after.damage <= before.damage &&
          after.damage > 0 &&
          after.readRate > before.readRate,
      );
      before = after;
    }
  }
  const hard = balance({ tier: "Hard", wins: 1, score: 0 });
  assert.ok(hard.taken > balance({ tier: "Medium", wins: 5, score: 0 }).taken);
  const d = new Duel();
  d.start({ tier: "Hard", score: 0, wins: 1000 });
  d.phase = "fight";
  for (let i = 0; i < 1800; i++) d.tick(1 / 60, d.next < 0.1);
  assert.ok(d.perfectGuards > 10);
  assert.equal(d.hp, 100);
});
