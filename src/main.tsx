import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import * as T from "three";

import { opening, nextRound, type Run } from "./gameplay/gauntlet.ts";
import { road } from "./gameplay/road";
import { Duel } from "./gameplay/duel.ts";

import { sanctuary } from "./rendering/sanctuary";
import {
  Replay,
  frameReplay,
  replayStart,
  replayEnd,
  replayTime,
  contact,
} from "./rendering/replay.ts";
import { world } from "./rendering/world";
import { fighter, shadowTexture } from "./rendering/fighter";

import { Character } from "./motion/character";
import { Camera } from "./motion/camera";
import {
  advancePractice,
  practice,
  motion,
  clearMotion,
} from "./motion/practice";
import { motionDebug, motionDebugEnabled } from "./motion/motion-debug";

import { Lab, LabBoundary } from "./lab/lab";

import { DifficultyCards, QuickReport } from "./ui/quick";
import { captureViews, ViewChoice } from "./ui/view-choice";
import { Title } from "./ui/title";
import { Options, Lesson } from "./ui/panels";
import { Echo, Review } from "./ui/echo";
import { ControlChoice } from "./ui/control-choice";

import { score } from "./score";
import { save, settings } from "./settings";
import "./style.css";

let inLab = false;
let music: ReturnType<typeof score> | undefined;
const d = new Duel();
const view = { side: false, inset: true, angle: 0 };
let audio: AudioContext | undefined,
  muted = false,
  blocking = false,
  fps = 0,
  debugOverlay = false,
  endTimer: ReturnType<typeof setTimeout> | undefined,
  resetFighters: (() => void) | undefined;
const renderStats = { calls: 0, triangles: 0 };
function tone(f: number, to: number, length: number, vol = 0.16) {
  if (!audio || muted) return;
  music?.tone(f, to, length, vol);
}
function enable() {
  audio ??= new AudioContext();
  music ??= score(audio);
  void audio.resume();
}
function cancelEndSound() {
  if (endTimer !== undefined) {
    clearTimeout(endTimer);
    endTimer = undefined;
  }
}
function finishLength() {
  return d.hp ? replayEnd : 1.6;
}
function chooseView(side: boolean) {
  view.side = side;
  if (
    road.active &&
    (settings.storySide !== null || d.phase === "view" || road.index > 0)
  )
    save({ storySide: side });
  if (d.phase === "view") {
    blocking = false;
    d.phase = "fight";
    enable();
    tone(294, 293, 1, 0.14);
  }
}
function start(run: Run | null = null, carry = false) {
  road.fall = 0;
  enable();
  cancelEndSound();
  (document.activeElement as HTMLElement | null)?.blur?.();
  road.reset();
  resetFighters?.();
  d.start(run, carry);
  d.story = road.active;
  d.askView = road.active && road.index === 0 && settings.storySide === null;
  d.chapter = road.active ? road.index : 2;
  blocking = false;
  tone(142, 44, 1.5, 0.5);
  tone(472, 470, 2);
}
let traveling = false;
function journey(index = 0) {
  start();
  road.begin(index);
  if (index === 0) save({ storySide: null });
  view.side = settings.storySide ?? false;
  save({ checkpoint: index });
  d.phase = "travel";
  tone(220, 219, 4, 0.21);
}
function proceed() {
  road.reset();
  if (d.run) return start(nextRound(d), true);
  if (!road.active) return start();
  if (!d.hp) {
    const attempts = d.retries + 1;
    start();
    d.retries = attempts;
  } else if (road.index < 2) journey(road.index + 1);
  else {
    road.active = false;
    d.phase = "menu";
    clearMotion();
  }
}
function pause() {
  road.reset();
  if (d.phase === "travel" || d.phase === "fight")
    traveling = d.phase === "travel";

  if (d.phase === "fight" || d.phase === "travel") d.phase = "paused";
  else if (d.phase === "paused") d.phase = traveling ? "travel" : "fight";
  blocking = false;
}
function renderScene(canvas: HTMLCanvasElement, update: () => void) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(46, 1, 0.05, 80);
  const arena = new T.Group();
  scene.add(arena);
  cam.layers.enable(1);
  const eyes = new T.PerspectiveCamera(69, 16 / 9, 0.045, 80);
  const focus = new T.Vector3(),
    eyePos = new T.Vector3();
  const inset = document.getElementById("pov")!;
  let rect = inset.getBoundingClientRect();
  const sparks = new T.InstancedMesh(
    new T.OctahedronGeometry(),
    new T.MeshBasicMaterial({ color: 0xffde78 }),
    22,
  );
  arena.add(sparks);
  const particle = new T.Object3D(),
    ink = new T.Color(0x18121d),
    light = new T.Color(0xffffff);
  const drift = world(scene),
    shadow = shadowTexture(),
    player = fighter(arena, false, shadow),
    guardian = fighter(arena, true, shadow);
  let shrine: ReturnType<typeof sanctuary> | undefined;
  const titlePose = new Duel();
  const replay = new Replay(player.root, guardian.root);
  function resize() {
    renderer.shadowMap.enabled = settings.quality === "High";
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.setPixelRatio(
      settings.quality === "Performance"
        ? Math.min(1, 1100 / innerWidth)
        : Math.min(devicePixelRatio, settings.quality === "High" ? 2 : 1.35),
    );
    renderer.setSize(innerWidth, innerHeight);
    rect = inset.getBoundingClientRect();
    cam.aspect = innerWidth / innerHeight;
    cam.fov = Math.max(46, (2 * Math.atan(0.58 / cam.aspect) * 180) / Math.PI);
    cam.updateProjectionMatrix();
  }
  resize();
  window.addEventListener("resize", resize);
  const pointer = new T.Vector2(),
    sway = new T.Vector2();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  function moveTitle(e: PointerEvent) {
    pointer.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5);
  }
  window.addEventListener("pointermove", moveTitle);
  let hold = 0,
    last = performance.now(),
    elapsed = 0,
    acc = 0,
    frames = 0,
    rectFrame = 0,
    sample = last,
    lastUI = "",
    angle = 0.34,
    bell = false,
    prevPhase = d.phase;
  resetFighters = () => {
    replay.reset();
    player.reset();
    guardian.reset();
  };
  const timing = motionDebugEnabled
    ? {
        started: performance.now(),
        frames: 0,
        ticks: 0,
        maxFrameMs: 0,
        totalFrameMs: 0,
        maxTickWorkMs: 0,
        totalTickWorkMs: 0,
        cappedFrameMs: 0,
      }
    : null;
  renderer.setAnimationLoop((now) => {
    if (inLab) {
      last = now;
      return;
    }
    const rawDt = (now - last) / 1000;
    const dt = Math.max(0, Math.min(0.1, rawDt));
    last = now;
    if (timing) {
      const frameMs = rawDt * 1000;
      timing.frames++;
      timing.totalFrameMs += frameMs;
      timing.maxFrameMs = Math.max(timing.maxFrameMs, frameMs);
      timing.cappedFrameMs += Math.max(0, rawDt - dt) * 1000;
    }
    music?.update(
      elapsed,
      road.active ? road.index : d.run ? 2 : -1,
      d.phase === "fight",
      d.phase === "fight" ||
        d.phase === "travel" ||
        d.phase === "intro" ||
        d.phase === "view",
      muted,
      d.secondWind,
      d.phase === "end" && d.hp > 0 && road.fall < replayEnd ? road.fall : null,
    );
    acc += Math.max(0, dt - hold);
    hold = Math.max(0, hold - dt);
    if (d.phase !== "paused") elapsed += dt;
    const preview = motion.practice && d.phase === "menu";
    const tickStarted = timing ? performance.now() : 0;
    let ticks = 0;
    while (acc >= 1 / 60) {
      if (preview) advancePractice(1 / 60, blocking || motion.guard);
      if (d.phase === "travel") {
        const step = road.cycle;
        if (road.tick(1 / 60)) {
          start();
        }
        if (Math.floor(step / Math.PI) !== Math.floor(road.cycle / Math.PI)) {
          tone(94, 36, 0.1, 0.14);
          music?.air(road.index === 1 ? 960 : 465, 0.18, 0.15);
        }
      }
      if (d.phase === "end") {
        if (d.hp && road.fall < contact && road.fall + 1 / 60 >= contact) {
          tone(164, 32, 0.53, 0.62);
          music?.air(375, 0.24, 0.52);
        }
        road.fall += 1 / 60;
        const slow = road.fall < 0.42 ? 0.26 : 1;
        d.impact = Math.max(0, d.impact - slow / 60);
        d.attack = Math.max(0, d.attack - slow / 60);
        d.recoil = Math.max(0, d.recoil - slow / 60);
        d.hurt = Math.max(0, d.hurt - slow / 60);
      }
      d.tick(1 / 60, blocking || motion.guard);
      acc -= 1 / 60;
      ticks++;
    }
    if (timing) {
      const tickWorkMs = performance.now() - tickStarted;
      timing.ticks += ticks;
      timing.totalTickWorkMs += tickWorkMs;
      timing.maxTickWorkMs = Math.max(timing.maxTickWorkMs, tickWorkMs);
    }
    const activeDuel = preview ? practice : d;
    for (const snd of activeDuel.consumeSounds()) {
      if (snd === "phase") {
        tone(320, 55, 0.9, 0.28);
        music?.air(260, 0.93, 0.29);
      }
      if (snd === "hit") {
        music?.air(485, 0.17, 0.65);
        if (!preview && settings.shake) hold = 0.045 * activeDuel.impactPower;
        tone(192, 39, 0.34, 0.57);
        tone(650, 65, 0.12);
      } else if (snd === "swing") {
        tone(240, 46, 0.2);
        music?.air(1100, 0.23, 0.12, 0.055);
      } else if (snd === "block") {
        tone(765, 460, 0.28);
        if (activeDuel.notice === "Perfect guard") tone(1420, 1430, 0.7, 0.12);
      }
    }
    if (prevPhase !== "end" && d.phase === "end") {
      if (road.active && d.hp) save({ checkpoint: (road.index + 1) % 3 });
      if (road.active && road.index === 2 && d.hp) {
        tone(147, 146, 6, 0.36);
        tone(293, 294, 5, 0.22);
        tone(732, 727, 3, 0.12);
      }
      cancelEndSound();
      endTimer = setTimeout(() => {
        endTimer = undefined;
        tone(d.hp ? 638 : 120, d.hp ? 636 : 47, 2);
      }, 180);
    }
    prevPhase = d.phase;
    if (d.phase === "fight" && d.next < 0.67 && !bell) {
      tone(335, 300, 0.54);
      bell = true;
    }
    if (d.next > 0.7) bell = false;
    const mix =
      d.phase === "menu"
        ? 0
        : d.phase === "intro"
          ? T.MathUtils.smootherstep(d.time, 0, d.story ? 2.8 : 1.5)
          : 1;
    const walking = d.phase === "travel" || (d.phase === "paused" && traveling);
    const stage = road.active ? road.chapter.z : 0;
    arena.position.z = walking ? road.z : stage;
    const title = d.phase === "menu" && !preview;
    if (d.run)
      shrine ??= sanctuary(renderer.extensions.has("EXT_color_buffer_float"));
    const environment = d.run && shrine ? shrine.scene : scene;
    if (arena.parent !== environment) environment.add(arena);
    if (d.run) shrine!.animate(elapsed);
    else
      drift(
        elapsed,
        arena.position.z,
        walking && !road.cinematic ? stage : undefined,
        road.active ? road.index : -1,
        road.active && road.index === 1 && settings.shake
          ? Math.max(0, 1 - 4 * Math.abs((elapsed % 9) - 1.3))
          : 0,
        title,
      );
    replay.restore();
    player.root.visible = true;
    player.animate(
      elapsed,
      preview ? practice : title ? titlePose : d,
      preview ? 1 : mix,
      preview || d.phase === "fight" || d.phase === "paused"
        ? motion
        : undefined,
      d.phase === "paused" ? 0 : dt,
    );
    if (preview) {
      angle = T.MathUtils.damp(
        angle,
        [0.34, Math.PI / 2, Math.PI][view.angle],
        10,
        dt,
      );
      const dx = player.root.position.x + 0.82;
      const dz = player.root.position.z;
      player.root.rotation.y = angle;
      player.root.position.set(
        -0.69 + dx * Math.sin(angle) + dz * Math.cos(angle),
        0,
        0.32 + dx * Math.cos(angle) - dz * Math.sin(angle),
      );
    }
    guardian.root.visible = !preview;
    guardian.costume(road.active ? road.index : 2);
    guardian.animate(elapsed, d, mix);
    arena.rotation.y = view.side ? 0 : (mix * Math.PI) / 2;
    const follow = view.side ? 0 : mix;
    const slide = player.root.position.z * mix * mix;
    const push = player.root.position.x + 0.82;
    const shake =
      settings.shake && d.phase === "fight"
        ? Math.max(d.impact, 0) * 0.24 * d.impactPower
        : 0;
    cam.position.set(
      (-1.89 + 0.045 * Math.sin(elapsed * 0.47)) * (1 - mix) +
        shake * Math.sin(now) +
        follow * (2.06 + slide * 1.12),
      1.28 +
        mix * 0.17 +
        shake * Math.cos(now) +
        follow * (0.5 + Math.sin(elapsed * 2) * 0.009),
      4.06 +
        0.08 * Math.sin(elapsed * 0.36) +
        mix * 0.24 -
        follow * (1.64 + push * 0.24),
    );
    cam.rotation.set(
      0.093 - mix * 0.189 - follow * 0.157,
      follow * (0.645 + slide * 0.152),
      0,
      "YXZ",
    );
    if (d.run && !view.side) {
      cam.position.y -= 0.23 * follow;
      cam.rotation.x += 0.075 * follow;
    }
    if (preview) {
      cam.position.set(
        -0.69 - 1.48 * cam.aspect * Math.tan((cam.fov * Math.PI) / 360),
        1.16,
        3.47,
      );
      cam.rotation.set(-0.071, 0, 0);
    }
    if (title) {
      guardian.root.visible = false;
      sway.lerp(pointer, 1 - Math.exp(-dt * 3));
      const x = reduce.matches
        ? 0
        : sway.x * 0.23 + Math.sin(elapsed * 0.36) * 0.045;
      const y = reduce.matches ? 0 : sway.y * 0.115;
      const distance =
        2.45 + (reduce.matches ? 0 : Math.cos(elapsed * 0.41) * 0.04);
      cam.position.set(-0.45 + x, 1.16 + y, distance + 0.47);
      cam.rotation.set(0.083 + y * 0.16, 0.057 + x * 0.12, 0, "YXZ");
      player.root.position.set(
        -0.45 +
          2.45 *
            (Math.tan((cam.fov * Math.PI) / 360) * cam.aspect * 0.55 - 0.057),
        0,
        0.47,
      );
      player.root.rotation.y = -2.24 + 0.035 * Math.sin(elapsed * 0.7);
    }
    cam.position.z += stage;
    guardian.root.rotation.set(0, guardian.root.rotation.y, 0);
    player.root.rotation.set(0, player.root.rotation.y, 0);
    if (walking) {
      guardian.root.visible = false;
      arena.rotation.y = 0;
      player.root.position.set(road.x, 0, 0);
      player.root.rotation.y = Math.PI + road.heading;
      player.walk(road.cycle, road.speed);
      const cut = 1 - T.MathUtils.smootherstep(road.clock, 0, 6);
      cam.position.set(
        road.x * 0.82 + 0.54 + cut * 3.3,
        2.04 + cut * 3.05 + 0.025 * Math.sin(road.cycle * 2) * road.speed,
        road.z + 3.5 + cut * 1.85,
      );
      cam.lookAt(road.x * 0.71, 1.03 + cut * 0.54, road.z - 1.14 - cut * 5);
    } else if (road.active && d.phase === "intro" && !view.side) {
      arena.rotation.y = Math.PI / 2;
      guardian.root.position.set(0.82 + 3.8 * (1 - mix), 0, 0);
      guardian.root.rotation.y = -Math.PI / 2;
      guardian.walk(d.time * 11, 1 - mix);
      player.root.position.set(-0.82, 0, 0);
      player.root.rotation.y = Math.PI / 2;
      cam.position.set(
        2.06 * mix + 0.53 * (1 - mix),
        1.95 - 0.94 * (1 - mix),
        stage + 2.66 + 1.6 * (1 - mix),
      );
      cam.lookAt(0, 1.13, stage - 1.6 * (1 - mix));
    } else if (d.phase === "end") {
      const lost = d.hp ? guardian : player,
        p = T.MathUtils.smootherstep(road.fall, 0, d.hp ? 0.92 : 1.25);
      lost.root.rotation.x = -1.48 * p;
      lost.root.position.y = 0.21 * p;
      cam.position.y += 0.6 * p;
      if (!view.side && settings.shake) {
        cam.position.x += 0.64 * p;
        cam.position.z -= 0.76 * p;
      }
      cam.lookAt(0, 1, stage);
    }
    const victory = d.phase === "end" && d.hp > 0;
    const playing =
      victory && road.fall >= replayStart && road.fall < replayEnd;
    if (d.phase === "fight" || (victory && road.fall < replayStart))
      replay.record(d.time + (victory ? road.fall : 0));
    let impact = d.impact;
    if (playing) {
      const time = replayTime(road.fall);
      replay.show(d.time + time);
      impact = time < 0 ? 0 : Math.max(0, 0.16 - time);
      frameReplay(
        cam,
        arena,
        stage,
        road.fall,
        settings.shake && !reduce.matches,
      );
    }
    sparks.visible =
      impact > 0 &&
      (d.phase === "fight" || d.phase === "end") &&
      d.notice !== "Evaded";
    if (sparks.visible) {
      const sparkMat = sparks.material as T.MeshBasicMaterial;
      if (d.notice === "Perfect guard") sparkMat.color.setHex(0xfff3bc);
      else if (d.notice === "Deflected") sparkMat.color.setHex(0xffa938);
      else if (d.notice === "Guarded") sparkMat.color.setHex(0x7dd3fc);
      else if (d.notice === "Counter") sparkMat.color.setHex(0xffe566);
      else sparkMat.color.setHex(0xff5a36);
      const p =
        1 -
        impact /
          (impact > 0.06 ||
          ["Hit", "Clipped", "Strike", "Counter"].includes(d.notice)
            ? 0.16
            : 0.06);
      for (let i = 0; i < 22; i++) {
        sparks.setColorAt(i, i % 4 === 0 ? ink : light);
        const a = i * 2.4,
          r = 0.08 + p * (0.26 + (i % 5) * 0.096);
        particle.position.set(
          (d.notice === "Hit" ||
          d.notice === "Clipped" ||
          d.notice === "Guarded"
            ? -0.47
            : 0.47) +
            Math.cos(a) * r,
          1.29 + Math.sin(a) * r - p * p * 0.24,
          0.38 - follow * 0.38,
        );
        particle.rotation.z = a;
        particle.scale.set(
          (0.05 + d.impactPower * 0.06) * (1 - p),
          i % 4 ? 0.012 : 0.031,
          0.012,
        );
        particle.updateMatrix();
        sparks.setMatrixAt(i, particle.matrix);
      }
      sparks.instanceMatrix.needsUpdate = true;
      if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
    }
    // A frame always begins with a full-size main pass, even after resize or
    // toggling the inset. Layer 1 contains the player torso and head.
    // Account for a lunge or sideways lean near the edge at narrow aspect ratios.
    let zoom = 1;
    if (d.phase === "fight" || playing || (d.phase === "paused" && !walking)) {
      cam.updateMatrixWorld();
      for (const rig of [player, guardian]) {
        rig.head.getWorldPosition(focus);
        focus.applyMatrix4(cam.matrixWorldInverse);
        const span = -focus.z * Math.tan((cam.fov * Math.PI) / 360);
        zoom = Math.min(
          zoom,
          (span * cam.aspect * 0.94) / (Math.abs(focus.x) + 0.29),
          (span * 0.88) / (Math.abs(focus.y) + 0.205),
        );
      }
    }
    zoom = Math.max(0.55, zoom);
    if (cam.zoom !== zoom) {
      cam.zoom = zoom;
      cam.updateProjectionMatrix();
    }
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    cam.layers.set(0);
    cam.layers.enable(1);
    if (d.phase === "view") captureViews(renderer, scene, arena, cam, stage);
    renderer.render(environment, cam);
    let totalCalls = renderer.info.render.calls;
    let totalTriangles = renderer.info.render.triangles;
    if (view.inset && d.phase === "fight") {
      if (rectFrame++ % 15 === 0) rect = inset.getBoundingClientRect();
      const left = Math.round(rect.left),
        width = Math.round(rect.width),
        height = Math.round(rect.height),
        bottom = Math.round(innerHeight - rect.bottom);
      if (width > 0 && height > 0) {
        // Follow the head position, stabilizing pitch and roll against torso motion.
        player.head.getWorldPosition(eyePos);
        guardian.head.getWorldPosition(focus);
        eyes.position.copy(eyePos);
        eyes.position.y += 0.035;
        focus.y -= 0.32;
        eyes.lookAt(focus);
        renderer.setScissor(left, bottom, width, height);
        renderer.setViewport(left, bottom, width, height);
        renderer.setScissorTest(true);
        try {
          if (shrine) shrine.mirror.visible = false;
          renderer.render(environment, eyes);
        } finally {
          renderer.setScissorTest(false);
          renderer.setViewport(0, 0, innerWidth, innerHeight);
        }
        totalCalls += renderer.info.render.calls;
        totalTriangles += renderer.info.render.triangles;
      }
    }
    frames++;
    if (now - sample >= 600) {
      fps = Math.round((frames * 1000) / (now - sample));
      renderStats.calls = totalCalls;
      renderStats.triangles = totalTriangles;
      sample = now;
      frames = 0;
    }
    const ui = [
      road.index,
      road.cinematic,
      Math.ceil(road.distance),
      road.fall >= finishLength(),
      road.fall >= replayStart,
      road.fall >= contact,
      debugOverlay ? fps : 0,
      debugOverlay ? renderStats.calls : 0,
      debugOverlay && motion.vision
        ? `${motion.vision.device}:${motion.vision.inferenceMs}:${motion.vision.fps}`
        : "",
      d.phase,
      d.hp,
      d.enemy,
      motion.free,
      d.anticipatedSide,
      d.readReason,
      d.enemyReadReason,
      d.memoryPersistent,
      d.phaseCue > 0,
      d.rival.getLine(d.time),
      d.fade > 0 ? d.notice : "",
      d.next < 0.67,
      d.guard,
    ].join();
    if (ui !== lastUI) {
      lastUI = ui;
      update();
    }
    if (timing && now - timing.started >= 1000) {
      const windowMs = now - timing.started;
      motionDebug("render", {
        windowMs: Math.round(windowMs),
        frameHz: Number(((timing.frames * 1000) / windowMs).toFixed(1)),
        averageFrameMs: Number(
          (timing.totalFrameMs / timing.frames).toFixed(2),
        ),
        maxFrameMs: Number(timing.maxFrameMs.toFixed(2)),
        drawCalls: totalCalls,
        triangles: totalTriangles,
        simulationTicks: timing.ticks,
        averageTickWorkMs: Number(
          (timing.totalTickWorkMs / Math.max(1, timing.ticks)).toFixed(3),
        ),
        maxTickWorkMs: Number(timing.maxTickWorkMs.toFixed(3)),
        cappedFrameTimeMs: Number(timing.cappedFrameMs.toFixed(1)),
      });
      timing.started = now;
      timing.frames = 0;
      timing.ticks = 0;
      timing.maxFrameMs = 0;
      timing.totalFrameMs = 0;
      timing.maxTickWorkMs = 0;
      timing.totalTickWorkMs = 0;
      timing.cappedFrameMs = 0;
    }
  });
  return () => {
    window.removeEventListener("resize", resize);
    window.removeEventListener("pointermove", moveTitle);
    renderer.setAnimationLoop(null);
    shrine?.mirror.dispose();
    renderer.dispose();
    resetFighters = undefined;
  };
}
function App() {
  const [quick, setQuick] = useState(false);
  const [camera, setCamera] = useState(false);
  const [controllers, setControllers] = useState(false);
  const [character, setCharacter] = useState(false);
  const [storySetup, setStorySetup] = useState<"choice" | "motion" | null>(
    null,
  );
  const [panel, open] = useState<"Settings" | "Lab" | null>(null);
  useEffect(() => {
    inLab = panel === "Lab";
    return () => {
      inLab = false;
    };
  }, [panel]);
  const [lesson, train] = useState(false);
  const [chapter, select] = useState(0);
  function chooseControls() {
    setStorySetup("choice");
  }
  function home() {
    const keep = (!!d.run || quick) && motion.sensors.some((s) => s.connected);
    road.active = false;
    d.leaveRun();
    d.phase = "menu";
    cancelEndSound();
    setQuick(false);
    setHelp(false);
    leave();
    if (keep) setControllers(true);
    update();
  }
  function restartRun() {
    d.leaveRun();
    cancelEndSound();
    setQuick(true);
    setCharacter(false);
    clearMotion();
    blocking = false;
    update();
  }
  function backFromSetup() {
    if (camera) {
      setCamera(false);
      return;
    }
    if (quick) {
      setCharacter(false);
      return;
    }
    leave();
    if (storySetup === "motion") chooseControls();
  }
  function beginWithMotion() {
    setStorySetup(null);
    setCharacter(false);
    setControllers(true);
    if (quick) return;
    if (chapter === 0) train(true);
    else journey(chapter);
  }
  function leave() {
    train(false);
    select(0);
    setStorySetup(null);
    setControllers(false);
    setCharacter(false);
    setCamera(false);
    blocking = false;
    clearMotion();
  }
  const [, refresh] = useState(0),
    [help, setHelp] = useState(false),
    [debug, setDebug] = useState(false),
    [error, setError] = useState(false);
  const phase = d.phase;
  useEffect(() => {
    motion.practice =
      (character || (camera && !quick) || lesson) && phase === "menu";
  }, [character, camera, phase, lesson, quick]);
  useEffect(() => {
    debugOverlay = debug;
  }, [debug]);
  function update() {
    refresh((i) => i + 1);
  }
  useEffect(() => {
    const el = document.querySelector("canvas")!;
    let disposeScene: (() => void) | undefined;
    try {
      disposeScene = renderScene(el, update);
    } catch (e) {
      console.error(e);
      setError(true);
    }
    const onLost = () => setError(true);
    const onBlur = () => {
      blocking = false;
      road.reset();
      if (d.phase === "fight" || d.phase === "travel") pause();
    };
    el.addEventListener("webglcontextlost", onLost);
    window.addEventListener("blur", onBlur);
    return () => {
      el.removeEventListener("webglcontextlost", onLost);
      window.removeEventListener("blur", onBlur);
      disposeScene?.();
    };
  }, []);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || error || d.phase === "view") return;
      if (quick && !character) {
        if (e.code === "Escape") home();
        return;
      }
      if (e.code === "KeyV" && d.phase === "fight") {
        chooseView(!view.side);
        update();
        return;
      }
      if (d.phase === "end" && road.fall < finishLength()) {
        if (["Enter", "Space", "Escape"].includes(e.code)) {
          e.preventDefault();
          road.fall = finishLength();
        }
        return;
      }
      if (panel) {
        if (e.code === "Escape") open(null);
        return;
      }
      if (lesson && e.code === "Escape") {
        leave();
        return;
      }
      if (d.phase === "travel") {
        if (e.code === "Enter" || e.code === "Space") {
          road.clock = Math.max(road.clock, 6);
          e.preventDefault();
        }
        if (
          ["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft", "ShiftRight"].includes(
            e.code,
          )
        )
          road.keys.add(e.code);
      }
      if (e.code === "KeyR" && controllers) motion.command?.("center");
      if (e.code === "F2") {
        e.preventDefault();
        save({ feed: !settings.feed });
        update();
        return;
      }
      if (e.code === "F3") {
        setDebug((v) => !v);
        return;
      }
      if (e.code === "Escape") {
        if ((character || camera || storySetup) && d.phase === "menu")
          backFromSetup();
        else if (help) setHelp(false);
        else pause();
        return;
      }
      if (
        help ||
        storySetup === "choice" ||
        (camera && !lesson && d.phase === "menu")
      )
        return;
      const actor = (character || lesson) && d.phase === "menu" ? practice : d;
      if (
        !lesson &&
        e.code === "Enter" &&
        !(e.target instanceof HTMLButtonElement)
      ) {
        if (d.phase === "end" && road.fall >= finishLength()) {
          if (road.active && d.hp && road.index === 2) leave();
          proceed();
        } else if (d.phase === "menu" && !character) {
          // The same Enter press must not activate the newly focused card.
          e.preventDefault();
          select(settings.checkpoint);
          chooseControls();
        } else if (d.phase === "paused") pause();
      }
      if (actor.phase !== "fight") return;
      if (e.code === "Space" && e.target instanceof HTMLInputElement) return;
      if (e.code === "Space") {
        e.preventDefault();
        blocking = true;
      }
      if (
        character &&
        !camera &&
        ((motion.selection === 0 && e.code === "KeyK") ||
          (motion.selection === 1 && e.code === "KeyJ"))
      )
        return;
      if (e.code === "KeyJ" || e.code === "KeyK")
        actor.strike(e.code === "KeyJ" ? -1 : 1);
      if (e.code === "KeyA" || e.code === "KeyD")
        actor.dodge(e.code === "KeyA" ? -1 : 1);
    }
    function up(e: KeyboardEvent) {
      road.keys.delete(e.code);
      if (e.code === "Space") blocking = false;
    }
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", up);
    };
  }, [
    help,
    camera,
    error,
    character,
    storySetup,
    controllers,
    panel,
    lesson,
    quick,
  ]);
  const menu = d.phase === "menu",
    end = d.phase === "end" && road.fall >= finishLength(),
    paused = d.phase === "paused";
  return (
    <>
      <canvas aria-label="Shrine duel" />
      {controllers && (
        <div hidden data-commands="">
          {paused && (
            <button
              data-remote={settings.feed ? "Hide feed" : "Show feed"}
              onClick={() => {
                save({ feed: !settings.feed });
                update();
              }}
            />
          )}
          {(phase === "fight" || phase === "travel") && (
            <button
              data-remote="Pause"
              onClick={() => {
                pause();
                update();
              }}
            />
          )}
          {phase === "fight" && (
            <button
              data-remote="Switch view"
              onClick={() => {
                chooseView(!view.side);
                update();
              }}
            />
          )}
          {phase === "travel" && road.cinematic && (
            <button
              data-remote="Skip intro"
              onClick={() => {
                road.clock = 6;
                update();
              }}
            />
          )}
        </div>
      )}
      <div
        id="pov"
        style={{
          visibility: view.inset && d.phase === "fight" ? "visible" : "hidden",
        }}
      >
        <span>First person</span>
        {settings.feed && view.inset && phase === "fight" && <Echo d={d} />}
      </div>
      <div
        className={
          menu
            ? character || camera || lesson
              ? "shade menu"
              : "shade menu title-shade"
            : "shade"
        }
        onPointerDown={(e) => {
          if (d.phase === "travel") {
            if (road.cinematic) {
              road.clock = 6;
              return;
            }
            e.currentTarget.setPointerCapture(e.pointerId);
            road.keys.add("Mouse");
            road.mouse = (e.clientX / innerWidth - 0.5) * 2;
          } else if (d.phase === "fight") d.strike(e.button === 2 ? 1 : -1);
        }}
        onPointerMove={(e) => {
          if (road.keys.has("Mouse"))
            road.mouse = (e.clientX / innerWidth - 0.5) * 2;
        }}
        onLostPointerCapture={() => {
          road.keys.delete("Mouse");
          road.mouse = 0;
        }}
        onContextMenu={(e) => e.preventDefault()}
      />
      {d.phase === "travel" &&
        (road.cinematic ? (
          <div className="film" key={road.index}>
            <small>Chapter {["I", "II", "III"][road.index]}</small>
            <h2>{road.chapter.title}</h2>
            <p>{road.chapter.line}</p>
            <small>Enter to skip</small>
          </div>
        ) : (
          <>
            <div className="objective">
              <small>
                ◆　{road.chapter.title}　·　{Math.ceil(road.distance)} m
              </small>
            </div>
            <div className="keys">
              W A S D + Shift　/　Hold mouse to steer　/　Slide either phone
              pad　 ·　Esc Pause
            </div>
          </>
        ))}

      {quick && !character && (
        <DifficultyCards
          paired={controllers}
          back={home}
          pair={() => {
            setCharacter(true);
            setControllers(true);
          }}
          choose={(tier) => {
            setQuick(false);
            view.side = false;
            road.active = false;
            start(opening(tier));
            update();
          }}
        />
      )}
      {menu && storySetup === "choice" && (
        <ControlChoice
          chapter={chapter}
          keyboard={() => {
            setStorySetup(null);
            journey(chapter);
          }}
          motion={() => {
            setStorySetup("motion");
            setCharacter(true);
          }}
          back={leave}
        />
      )}
      {character && !camera && menu && (
        <div className="angles views">
          {["Front", "Side", "Back view"].map((name, i) => (
            <button
              key={name}
              aria-pressed={view.angle === i}
              onClick={() => {
                view.angle = i;
                update();
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {((character && menu) || controllers) && (
        <Character
          game={menu && (character || lesson) ? practice : d}
          quick={quick}
          setup={menu && character && !camera && !lesson}
          story={storySetup === "motion"}
          close={backFromSetup}
          webcam={() => {
            setControllers(true);
            setCamera(true);
          }}
          begin={beginWithMotion}
        />
      )}
      {camera && (
        <div
          hidden={
            (quick && !character) ||
            paused ||
            phase === "view" ||
            phase === "end" ||
            (phase === "travel" && road.cinematic)
          }
        >
          <Camera
            quick={quick}
            game={menu ? practice : d}
            setup={menu && !lesson}
            debug={debug}
            story={storySetup === "motion"}
            begin={beginWithMotion}
            close={() => {
              setCamera(false);
              if (!menu) setCharacter(false);
            }}
          />
        </div>
      )}
      {menu &&
        !help &&
        !panel &&
        !lesson &&
        !camera &&
        !character &&
        !storySetup &&
        !quick && (
          <Title
            begin={(i) => {
              select(i);
              chooseControls();
            }}
            duel={() => {
              enable();
              setQuick(true);
            }}
            motion={() => setCharacter(true)}
            show={() => {
              enable();
              setControllers(false);
              open("Lab");
            }}
            help={() => setHelp(true)}
            options={() => open("Settings")}
          />
        )}
      {phase === "view" && (
        <ViewChoice
          choose={(side) => {
            chooseView(side);
            update();
          }}
        />
      )}
      {phase === "intro" && road.active && (
        <div className="challenge">“{road.chapter.challenge}”</div>
      )}
      {(phase === "fight" || phase === "intro") && (
        <>
          <header className={view.inset ? "compact" : ""}>
            {["Wanderer", road.active ? road.chapter.foe : "Guardian"].map(
              (name, i) => (
                <div key={name}>
                  {name}
                  <div className="bar">
                    <div style={{ width: (i ? d.enemy : d.hp) + "%" }} />
                  </div>
                </div>
              ),
            )}
          </header>
          {d.run && (
            <div className="run-hud">
              {d.run.tier}　·　Duel {d.run.wins + 1}　/　{d.run.wins}{" "}
              {d.run.wins === 1 ? "win" : "wins"}　·　
              {d.run.score.toLocaleString("en-US")} pts
            </div>
          )}
          <div className="warning">
            {d.phase === "intro"
              ? road.active
                ? road.chapter.foe
                : "Crimson Sanctuary"
              : d.next < 0.67
                ? "Incoming · " +
                  (d.enemySide === 1 ? "lean left" : "lean right")
                : d.fade > 0
                  ? d.notice === "Guarded" && d.rules?.chip
                    ? "Guarded · −" + d.rules.chip + " HP"
                    : d.notice
                  : d.guard
                    ? "Guard"
                    : ""}
            {d.next < 0.67 && d.enemyReadReason !== "alternating" && (
              <small>Reads your {d.enemyReadReason}</small>
            )}
          </div>
          {phase === "fight" && d.phaseCue <= 0 && d.rival.getLine(d.time) && (
            <div className="retort" key={d.rival.text}>
              <small>{road.active ? road.chapter.foe : "Guardian"}</small>“
              {d.rival.text}”
            </div>
          )}
          <div className="keys fight-hints">
            {motion.free ? (
              <>
                Reach to strike · Raise hand to guard · Lean or dip with
                camera　{" "}
              </>
            ) : (
              <>
                <kbd>J</kbd>
                <kbd>K</kbd> Strike　 <kbd>Space</kbd> Guard　{" "}
              </>
            )}
            <kbd>A</kbd>
            <kbd>D</kbd> Evade　 <kbd>Esc</kbd> Pause
          </div>
        </>
      )}
      {settings.feed &&
        ((phase === "fight" && !view.inset) ||
          (phase === "travel" && !road.cinematic)) && <Echo d={d} />}
      {phase === "fight" && d.phaseCue > 0 && (
        <div className="surge">Second wind　·　The Marshal accelerates</div>
      )}
      {lesson && (
        <Lesson
          camera={camera}
          begin={() => {
            train(false);
            journey(chapter);
          }}
        />
      )}
      {panel === "Lab" && (
        <LabBoundary fallback={() => open(null)}>
          <Lab sound={tone} exit={() => open(null)} />
        </LabBoundary>
      )}
      {panel === "Settings" && (
        <section>
          <article>
            <h2>{panel}</h2>
            <Options change={update} />
            <button className="brush" onClick={() => open(null)}>
              Back
            </button>
          </article>
        </section>
      )}
      {phase === "end" && !end && !!d.hp && (
        <div className="finish">
          {road.fall >= replayStart && <small>◆　Final exchange</small>}
          {road.fall >= contact && (
            <strong>
              {d.notice === "Counter" ? "Counter" : "Final strike"}　·　{d.hits}{" "}
              hits　·　{d.accuracy}% accuracy
            </strong>
          )}
          <button
            data-remote="Skip replay"
            onClick={() => {
              road.fall = replayEnd;
              update();
            }}
          >
            Skip replay　↵
          </button>
        </div>
      )}
      {end && d.run && (
        <QuickReport
          d={d}
          chime={tone}
          next={() => {
            proceed();
            update();
          }}
          restart={restartRun}
          home={home}
        />
      )}
      {(paused || (end && !d.run) || help || error) && (
        <section>
          <article>
            <small>
              {error
                ? "Renderer"
                : help
                  ? "Shrine duel"
                  : end
                    ? "Sensei review"
                    : "Shrine duel"}
            </small>
            <h2>
              {error
                ? "Scene unavailable"
                : help
                  ? "How to play"
                  : paused
                    ? "Paused"
                    : d.hp
                      ? road.active
                        ? road.index === 2
                          ? "Daybreak"
                          : road.chapter.title
                        : "Victory"
                      : "Defeat"}
            </h2>
            {paused && (
              <div className="views">
                {d.run && (
                  <small>
                    {d.run.tier} · Duel {d.run.wins + 1} ·{" "}
                    {d.rules?.chip
                      ? "Guard costs " +
                        d.rules.chip +
                        " HP. Perfect guards and evasions are safe."
                      : "Guard, then counter."}
                  </small>
                )}
                <small>Camera</small>
                <div>
                  {["Shoulder view", "Side view (2D)"].map((label, i) => (
                    <button
                      key={label}
                      data-remote={i ? "Side view" : "Shoulder view"}
                      aria-pressed={view.side === !!i}
                      onClick={() => {
                        chooseView(!!i);
                        update();
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  data-remote="Toggle inset"
                  aria-pressed={view.inset}
                  onClick={() => {
                    view.inset = !view.inset;
                    update();
                  }}
                >
                  First-person inset · {view.inset ? "On" : "Off"}
                </button>
                <Options change={update} />
              </div>
            )}
            {error ? (
              <p>Enable WebGL 2 and restart the game.</p>
            ) : help ? (
              <>
                <p>
                  Follow the diamond with WASD, hold the mouse to steer or slide
                  either phone pad. Choose Begin story, then BodyCam / Phone
                  Controllers to pair phones and add camera evasion.
                </p>
                <p>
                  <kbd>J</kbd> Left strike　　 <kbd>K</kbd> Right strike
                </p>
                <p>
                  Hold <kbd>Space</kbd> to guard when you see Incoming. Tap{" "}
                  <kbd>A</kbd> or <kbd>D</kbd> to evade. Strike just after a
                  defense for extra damage.
                </p>
                <p>
                  Vary your attacks. The guardian learns which hand you favor.
                  Press V to switch views during duels, or Esc for camera, sound
                  and sensitivity. F2 toggles the AI feed. R recenters motion.
                  Hold Shift to run. Time a guard just before impact to extend
                  the counter window.
                </p>
              </>
            ) : end ? (
              <>
                <p>
                  {road.active && !!d.hp && (
                    <span className="storyline">{road.chapter.after}</span>
                  )}
                </p>
                <Review d={d} />
                {d.battlesFought > 0 && (
                  <p>
                    Guardian memory · {d.battlesFought}{" "}
                    {d.battlesFought === 1 ? "fight" : "fights"} ·{" "}
                    {d.favoriteMove || "No repeated habit yet"}
                  </p>
                )}
                {!d.memoryPersistent && (
                  <p className="memory-warning">
                    Cross-fight learning is session-only because browser storage
                    is unavailable.
                  </p>
                )}
                <p>{d.advice}</p>
                {road.active && !d.hp && d.retries >= 1 && (
                  <small>
                    On retry, your hits land harder and your rival gives you
                    more time.
                  </small>
                )}
                {road.active && road.index === 2 && !!d.hp && (
                  <small>
                    Fin　·　Echoes of the Shogun
                    <br />
                    Built with Three.js　·　MoveNet　·　Intel® OpenVINO™
                  </small>
                )}
              </>
            ) : null}
            {!error && (
              <>
                <button
                  data-remote={
                    paused
                      ? "Resume"
                      : end && road.active && d.hp && road.index === 2
                        ? "Return home"
                        : end && !d.hp
                          ? "Retry duel"
                          : "Continue"
                  }
                  className="brush"
                  onClick={() => {
                    setHelp(false);
                    select(0);
                    if (paused) pause();
                    else if (end) {
                      if (road.active && d.hp && road.index === 2) leave();
                      proceed();
                    } else chooseControls();
                  }}
                >
                  {paused
                    ? "Resume"
                    : end
                      ? road.active
                        ? d.hp
                          ? road.index === 2
                            ? "Return home"
                            : "Continue"
                          : "Retry duel"
                        : "Rematch"
                      : "Begin story"}
                </button>
                {paused && d.run && (
                  <button data-remote="Restart run" onClick={restartRun}>
                    Restart run
                  </button>
                )}
                <button data-remote="Main menu" onClick={home}>
                  Main menu
                </button>
              </>
            )}
          </article>
        </section>
      )}
      {menu &&
        !panel &&
        !lesson &&
        !camera &&
        !character &&
        !help &&
        !storySetup &&
        !quick && (
          <footer>
            <span>◆　Shrine forest</span>
            <button
              aria-label="Toggle sound"
              onClick={() => {
                enable();
                muted = !muted;
                tone(450, 440, 0.5);
                update();
              }}
            >
              <svg viewBox="0 0 24 24">
                <path d="M3 9H7L12 5V19L7 15H3Z" />
                <path
                  d={
                    muted
                      ? "M16 9L22 15M22 9L16 15"
                      : "M16 8Q20 12 16 16 M19 5Q26 12 19 19"
                  }
                />
              </svg>
              Sound {muted ? "off" : "on"}
            </button>
          </footer>
        )}
      {debug && (
        <aside>
          {fps} FPS · {renderStats.calls} draws · {renderStats.triangles} tris ·{" "}
          {d.phase} · WebGL 2
          {motion.vision &&
            ` · OpenVINO ${motion.vision.device} (${motion.vision.inferenceMs} ms · ${motion.vision.fps} FPS · ${motion.vision.precision})`}
        </aside>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
