import * as T from "three";

export const replayStart = 0.95;
export const contact = replayStart + 2.45;
export const replayEnd = contact + 1.46;

// Time relative to the last hit. Ease into quarter speed for contact,
// then gradually release the hold as the opponent falls.
export function replayTime(clock: number) {
  const t = clock - contact;
  if (t < -0.85) return -0.2125 + (t + 0.85) * 1.05;
  if (t < 0.55) return t * 0.25;
  return 0.1375 + (t - 0.55) * 0.85;
}

// Poses are recorded in arena space, independent of the selected gameplay view.
export function frameReplay(
  cam: T.PerspectiveCamera,
  arena: T.Group,
  stage: number,
  clock: number,
  dynamic: boolean,
) {
  const time = replayTime(clock);
  const travel = T.MathUtils.smootherstep(clock, replayStart, replayEnd);
  const close = dynamic ? Math.exp(-time * time * 3) : 0;
  const angle = dynamic ? -0.5 + 0.87 * travel : 0;
  const radius = 3.52 - 0.6 * close;
  arena.rotation.set(0, Math.PI / 2, 0);
  cam.position.set(
    Math.min(2.96, Math.cos(angle) * radius),
    1.12 + 0.32 * travel,
    stage + Math.sin(angle) * radius,
  );
  cam.lookAt(0, 1.04 + 0.16 * close, stage - 0.16 * close);
}

// Only skeletal transforms are recorded. Never store camera pixels, phone
// packets, or Duel instances, and never run combat a second time.
export class Replay {
  private joints: T.Object3D[] = [];
  private effects: T.Object3D[] = [];
  private frames: Float32Array[];
  private cursor = 0;
  private count = 0;
  private times = new Float64Array(200);
  private position = new T.Vector3();
  private rotation = new T.Quaternion();
  private hidden: boolean[] = [];
  constructor(...roots: T.Group[]) {
    for (const root of roots)
      root.traverse((o) => {
        if (o instanceof T.Group) this.joints.push(o);
        if (
          o instanceof T.Mesh &&
          (o.geometry instanceof T.ConeGeometry ||
            (o.geometry instanceof T.TorusGeometry && o.material.transparent))
        )
          this.effects.push(o);
      });
    this.frames = Array.from(
      this.times,
      () => new Float32Array(this.joints.length * 7),
    );
  }
  reset() {
    this.count = this.cursor = 0;
    this.restore();
  }
  restore() {
    if (this.hidden.length) {
      this.effects.forEach((o, i) => (o.visible = this.hidden[i]));
      this.hidden.length = 0;
    }
  }
  record(time: number) {
    const last = (this.cursor + this.times.length - 1) % this.times.length;
    if (this.count && time <= this.times[last]) return;
    this.times[this.cursor] = time;
    const buf = this.frames[this.cursor];
    this.joints.forEach((o, i) => {
      o.position.toArray(buf, i * 7);
      o.quaternion.toArray(buf, i * 7 + 3);
    });
    this.cursor = (this.cursor + 1) % this.times.length;
    this.count = Math.min(this.count + 1, this.times.length);
  }
  show(time: number) {
    if (!this.count) return;
    let b = (this.cursor + this.times.length - 1) % this.times.length,
      a = b;
    for (let i = 1; i < this.count && this.times[b] > time; i++) {
      a = (b + this.times.length - 1) % this.times.length;
      if (this.times[a] <= time) break;
      b = a;
    }
    const f =
      a === b
        ? 0
        : T.MathUtils.clamp(
            (time - this.times[a]) / (this.times[b] - this.times[a]),
            0,
            1,
          );
    const from = this.frames[a],
      to = this.frames[b];
    this.joints.forEach((o, i) => {
      o.position
        .fromArray(from, i * 7)
        .lerp(this.position.fromArray(to, i * 7), f);
      o.quaternion
        .fromArray(from, i * 7 + 3)
        .slerp(this.rotation.fromArray(to, i * 7 + 3), f);
    });
    for (const o of this.effects) {
      this.hidden.push(o.visible);
      o.visible = false;
    }
  }
}
