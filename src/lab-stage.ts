import * as T from "three";
import { Duel } from "./duel.ts";
import { fighter, shadowTexture } from "./fighter";
import { settings } from "./settings";
import type { PlayerAction } from "./ai-memory.ts";
import type { Hand, Pair } from "./hands.ts";
import { Mind, Challenge, Simulation, tourLength } from "./lab-model.ts";
import { motion } from "./practice";

export class LabSession {
  tab = 0;
  mode = 0;
  mind = new Mind(true);
  trial = new Challenge();
  sim = new Simulation();
  model = new Duel();
  tourMind = new Mind();
  tourSim = new Simulation();
  tourTime = 0;
  tourStep = -1;
  tourBeat = -1;
  started = 0;
  yaw = 0;
  drag = false;
  handPose = {
    lean: 0,
    drop: 0,
    free: true,
    hands: [null, null] as Pair<Hand | null>,
  };
  poseAt = -Infinity;
  phone = false;
  sound: (f: number, to: number, len: number, vol?: number) => void = () => {};
  constructor() {
    this.model.phase = "fight";
    this.model.practiceMode = true;
  }
  get page() {
    return this.tab === 5
      ? Math.min(4, Math.floor(this.tourTime / 8))
      : this.tab;
  }
  get arena() {
    return this.tab === 5 ? this.tourSim : this.sim;
  }
  get brain() {
    return this.tab === 5
      ? this.tourMind
      : this.tab === 1
        ? this.trial.mind
        : this.mind;
  }
  select(tab: number) {
    this.tab = tab;
    this.yaw = 0;
    this.mode = 0;
    this.drag = false;
    this.model.attack =
      this.model.hurt =
      this.model.swing =
      this.model.recoil =
      this.model.evade =
        0;
    this.model.next = 2;
    this.model.cover = 0;
    this.model.guard = false;
    if (tab === 5) {
      this.started = performance.now();
      this.tourTime = 0;
      this.tourBeat = -1;
      this.tourStep = -1;
      this.tourSim = new Simulation();
      this.tourMind = new Mind();
    }
    this.sound(330, 329, 0.56, 0.075);
  }
  input(action: PlayerAction) {
    if (this.tab === 0) this.mind.add(action);
    else if (this.tab === 1) {
      if (
        action === "G" ||
        action === "E" ||
        !this.trial.hit(action, performance.now())
      )
        return;
    } else return;
    this.move(action);
  }
  move(action: PlayerAction) {
    const d = this.model;
    d.guard = action === "G";
    d.evade = action === "E" ? 0.68 : 0;
    d.direction = -1;
    d.side = action === "L" ? -1 : 1;
    d.attack = d.guard || d.evade ? 0 : 0.58;
    this.sound(
      action === "L" ? 293 : action === "R" ? 440 : 196,
      95,
      0.23,
      0.095,
    );
  }
  tick(now: number, dt: number) {
    const d = this.model;
    for (const key of ["attack", "evade", "recoil", "hurt", "swing"] as const)
      d[key] = Math.max(0, d[key] - dt);
    this.trial.tick(now);
    if (this.tab === 5) {
      this.tourTime = Math.min(tourLength, (now - this.started) / 1000);
      const step = this.page;
      if (this.tourStep !== step) {
        this.tourStep = step;
        this.sound(147, 146, 2, 0.19);
        this.sound(294, 293, 2, 0.12);
        d.guard = false;
        d.attack = d.evade = 0;
      }
      const beat = Math.floor(this.tourTime / 0.64);
      if (beat !== this.tourBeat && this.tourTime < tourLength) {
        this.tourBeat = beat;
        this.sound([196, 294, 392, 330, 440, 294][beat % 6], 196, 0.68, 0.04);
        if (step < 2) {
          const a = (
            step === 0 ? ["L", "R", "R"] : ["L", "L", "R", "L", "R", "R", "L"]
          )[beat % (step === 0 ? 3 : 7)] as PlayerAction;
          this.tourMind.add(a);
          this.move(a);
        }
      }
    }
    if (this.page === 2) {
      const s = this.arena;
      const event = s.step(now);
      if (event === "swing") {
        d.cover = 0;
        d.guard = false;
        if (!s.attacker) {
          d.attack = 0.58;
          d.side = s.side;
          d.cover = s.blocked ? s.side : 0;
        } else {
          d.enemySide = s.side;
          d.next = 0.25;
          d.guard = s.blocked;
        }
        this.sound(205, 48, 0.21, 0.12);
      }
      if (s.attacker) d.next = Math.max(0, d.next - dt);
      if (event === "impact") {
        d.next = 2;
        d.swing = s.attacker ? 0.22 : 0;
        d.swingSide = s.side;
        if (!s.blocked) {
          if (s.attacker) d.hurt = 0.29;
          else d.recoil = 0.29;
        }
        this.sound(s.blocked ? 770 : 174, s.blocked ? 550 : 38, 0.32, 0.25);
      }
    }
  }
}

function skeleton(scene: T.Scene, rig: ReturnType<typeof fighter>) {
  const { body, arms } = rig.joints;
  const parts = [
    body,
    rig.head,
    ...arms.flatMap((a) => [a.arm, a.fore, a.wrist, a.leg, a.knee, a.ankle]),
  ];
  const geometry = new T.BufferGeometry();
  const points = new T.BufferAttribute(new Float32Array(parts.length * 3), 3);
  geometry.setAttribute("position", points);
  const bones = geometry.clone();
  bones.setAttribute("position", points);
  bones.setIndex([
    0, 1, 2, 8, 0, 2, 0, 8, 2, 3, 3, 4, 8, 9, 9, 10, 0, 5, 0, 11, 5, 11, 5, 6,
    6, 7, 11, 12, 12, 13,
  ]);
  const lines = new T.LineSegments(
    bones,
    new T.LineBasicMaterial({ color: 0x86fff2, depthTest: false }),
  );
  const pins = new T.Points(
    geometry,
    new T.PointsMaterial({ color: 0xffdfa8, depthTest: false, size: 0.052 }),
  );
  scene.add(lines, pins);
  lines.frustumCulled = pins.frustumCulled = false;
  lines.renderOrder = 7;
  pins.renderOrder = 8;
  const v = new T.Vector3();
  return (show: boolean) => {
    lines.visible = pins.visible = show;
    if (show) {
      parts.forEach((o, i) => {
        o.getWorldPosition(v);
        points.setXYZ(i, v.x, v.y, v.z);
      });
      points.needsUpdate = true;
    }
  };
}

export function makeStage(canvas: HTMLCanvasElement, s: LabSession) {
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
  });
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(36, 1, 0.06, 32);
  cam.layers.enable(1);
  const shadow = shadowTexture();
  const hero = fighter(scene, false, shadow),
    marshal = fighter(scene, true, shadow);
  marshal.costume(2);
  const pose = skeleton(scene, hero),
    other = skeleton(scene, marshal);
  const fabrics = new Set<T.MeshStandardMaterial>();
  scene.traverse((o) => {
    if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial)
      fabrics.add(o.material);
  });
  const amber = new T.DirectionalLight(0xffbb74, 3.5),
    blue = new T.DirectionalLight(0x7cd8ff, 3);
  amber.position.set(3, 4, 2);
  blue.position.set(-3, 2, -3);
  scene.add(amber, blue, new T.HemisphereLight(0xfff6dd, 0x637589, 1.85));
  const base = new T.Group();
  scene.add(base);
  const podium = new T.Mesh(
    new T.CylinderGeometry(1.47, 1.56, 0.09, 96),
    new T.MeshStandardMaterial({
      color: 0x14212b,
      roughness: 0.45,
      metalness: 0.6,
    }),
  );
  podium.position.y = -0.055;
  base.add(podium);
  const orbit = new T.Group();
  base.add(orbit);
  for (const [radius, w, c, f] of [
    [0.7, 0.004, 0xe8b264, 0.4],
    [1.25, 0.012, 0xff703c, 0.9],
    [1.29, 0.002, 0xffbd70, 1],
    [1.44, 0.006, 0xffcf88, 0.8],
    [1.64, 0.003, 0x85ffe9, 0.38],
    [1.88, 0.002, 0xfeb261, 0.36],
  ]) {
    const ring = new T.Mesh(
      new T.RingGeometry(radius, radius + w, 144),
      new T.MeshBasicMaterial({
        color: c,
        transparent: true,
        opacity: f,
        side: T.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.003;
    base.add(ring);
  }
  const ticks = new T.InstancedMesh(
    new T.BoxGeometry(0.009, 0.01, 0.057),
    new T.MeshBasicMaterial({ color: 0xf6ce88 }),
    120,
  );
  const tmp = new T.Object3D();
  for (let i = 0; i < 120; i++) {
    const a = (i * Math.PI) / 60;
    tmp.position.set(Math.sin(a) * 1.365, 0, Math.cos(a) * 1.365);
    tmp.rotation.y = a;
    tmp.scale.z = i % 5 ? 0.55 : 1.65;
    tmp.updateMatrix();
    ticks.setMatrixAt(i, tmp.matrix);
  }
  orbit.add(ticks);
  const dust = new T.BufferGeometry();
  const pts = new Float32Array(750);
  for (let i = 0; i < pts.length; i += 3) {
    pts[i] = Math.sin(i * 3.19) * 2.8;
    pts[i + 1] = ((i * 0.53) % 3.7) - 0.6;
    pts[i + 2] = Math.cos(i * 5.7301) * 2.7;
  }
  dust.setAttribute("position", new T.BufferAttribute(pts, 3));
  const embers = new T.Points(
    dust,
    new T.PointsMaterial({
      color: 0xffbc75,
      size: 0.011,
      transparent: true,
      opacity: 0.75,
    }),
  );
  scene.add(embers);
  const resize = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (w && h) {
      renderer.setPixelRatio(
        Math.min(
          settings.quality === "Performance" ? 1 : 1.5,
          devicePixelRatio,
        ),
      );
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    }
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  let last = performance.now(),
    mode = -1,
    prior = -1;
  const synthetic = {
    lean: 0,
    drop: 0,
    free: true,
    hands: [
      { x: 0, y: 0, z: 0.4, roll: 0 },
      { x: 0, y: 0, z: 0.4, roll: 0 },
    ] as Pair<Hand>,
  };
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)),
      t = now * 0.001;
    last = now;
    const sim = s.page === 2;
    if (!(sim && s.arena.paused)) s.tick(now, dt);
    if (prior !== s.page) {
      hero.reset();
      marshal.reset();
      prior = s.page;
    }
    const duo = s.page === 2;
    const tour = s.tab === 5;
    const style = tour ? (s.page === 3 ? 2 : s.page === 4 ? 1 : 0) : s.mode;
    if (mode !== style) {
      mode = style;
      for (const mat of fabrics) {
        mat.wireframe = mode === 1;
        mat.transparent = mode === 2;
        mat.opacity = mode === 2 ? 0.28 : 1;
        mat.needsUpdate = true;
      }
    }
    const state = s.model;
    const x = Math.sin(t * 2);
    synthetic.lean = x * 0.62;
    synthetic.drop = Math.max(0, -Math.cos(t * 2)) * 0.62;
    synthetic.hands.forEach((h, i) => {
      h.x = (i ? -1 : 1) * 0.21;
      h.y = Math.sin(t * 2 + i * 3) * 0.43;
      h.z = 0.28 + 0.19 * Math.cos(t * 2 + i * 3);
    });
    const control =
      s.page === 3
        ? tour
          ? synthetic
          : now - s.poseAt < 500
            ? s.handPose
            : undefined
        : s.tab === 1 && s.phone && motion.free
          ? motion
          : undefined;
    hero.animate(t, state, 1, control, dt);
    marshal.root.visible = duo;
    if (duo) marshal.animate(t, state, 1);
    else {
      hero.root.position.set(0, 0, 0);
      hero.root.rotation.y =
        s.yaw + (s.page === 3 ? 0 : -0.38 + 0.22 * Math.sin(0.64 * t));
    }
    pose(style === 2);
    other(style === 2 && duo);
    orbit.rotation.y = t * 0.12;
    embers.rotation.y = t * 0.085;
    const a = duo ? s.yaw * 0.45 + 0.19 * Math.sin(t * 0.85) : 0;
    const dist =
      (duo ? 4.6 : 4.08) * Math.max(1, (duo ? 1.02 : 0.67) / cam.aspect);
    const ease = tour ? 1 + 0.18 * Math.exp(-(s.tourTime % 8) * 1.5) : 1;
    cam.position.set(
      Math.sin(a) * dist,
      1.65 + 0.08 * Math.sin(t * 0.6),
      Math.cos(a) * dist * ease,
    );
    cam.lookAt(0, 0.97, 0);
    renderer.render(scene, cam);
  });
  return () => {
    renderer.setAnimationLoop(null);
    observer.disconnect();
    scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Line) {
        o.geometry.dispose();
        o.material.dispose();
        if (o instanceof T.InstancedMesh) o.dispose();
      }
    });
    shadow.dispose();
    renderer.dispose();
  };
}
