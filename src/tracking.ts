import { difference, width, Zones } from "./zones.ts";

export type Movement =
  | "ready"
  | "wait"
  | "guard"
  | "left"
  | "right"
  | "lean left"
  | "lean right"
  | "duck"
  | "lost";
export type Offset = { x: number; y: number };
export interface MotionProvider {
  read(frame: Uint8ClampedArray): { action: Movement; offset: Offset };
  reset(): void;
}

// Match a small patch under the guide against a bounded search window.
// This estimates image displacement only. No face recognition or depth.
export class PatchTracker {
  private sample = new Uint8Array(12 * 14 * 3);
  private errors = new Float32Array(33 * 18);
  readonly textured: boolean;
  constructor(frame: Uint8ClampedArray) {
    let sum = 0,
      squared = 0,
      k = 0;
    for (let y = 10; y < 24; y++)
      for (let x = 42; x < 54; x++) {
        const i = (y * width + x) * 4;
        const value = (frame[i] + 2 * frame[i + 1] + frame[i + 2]) / 4;
        sum += value;
        squared += value * value;
        for (let c = 0; c < 3; c++) this.sample[k++] = frame[i + c];
      }
    this.textured = squared / 168 - (sum / 168) ** 2 > 100;
  }
  locate(frame: Uint8ClampedArray): Offset | null {
    if (!this.textured) return null;
    let best = Infinity,
      bx = 0,
      by = 0,
      k = 0;
    for (let y = -6; y <= 11; y++)
      for (let x = -16; x <= 16; x++) {
        let err = 0,
          j = 0;
        for (let row = 10; row < 24; row++) {
          let i = ((row + y) * width + 42 + x) * 4;
          for (let col = 0; col < 12; col++, i += 4) {
            for (let c = 0; c < 3; c++)
              err += Math.abs(frame[i + c] - this.sample[j++]);
          }
        }
        const score = err / this.sample.length;
        this.errors[k++] = score;
        if (score < best) {
          best = score;
          bx = x;
          by = y;
        }
      }
    if (best > 36) return null;
    k = 0;
    for (let y = -6; y <= 11; y++)
      for (let x = -16; x <= 16; x++) {
        if (
          this.errors[k++] < best + 2.5 &&
          (Math.abs(x - bx) > 4 || Math.abs(y - by) > 4)
        )
          return null;
      }
    return { x: bx, y: by };
  }
}

export class CameraMotion implements MotionProvider {
  private zones = new Zones();
  private patch: PatchTracker;
  private neutral: Uint8ClampedArray;
  private body: boolean;
  private armed = false;
  private center = 0;
  private candidate: Movement = "wait";
  private frames = 0;
  constructor(neutral: Uint8ClampedArray, body = true) {
    this.neutral = neutral;
    this.patch = new PatchTracker(neutral);
    this.body = body;
  }
  reset() {
    this.zones = new Zones();
    this.armed = false;
    this.center = 0;
    this.frames = 0;
    this.candidate = "wait";
  }
  read(frame: Uint8ClampedArray): { action: Movement; offset: Offset } {
    const offset = this.body ? this.patch.locate(frame) : { x: 0, y: 0 };
    if (!offset) {
      this.reset();
      return { action: "lost", offset: { x: 0, y: 0 } };
    }
    const { x, y } = offset;
    const [l, r] = difference(frame, this.neutral);
    // Exclude hand triggers during body shifts and while returning to center.
    if (Math.abs(x) > 3 || y > 3) {
      this.center = 0;
      this.zones = new Zones();
      const candidate =
        y >= 6
          ? "duck"
          : x <= -7
            ? "lean left"
            : x >= 7
              ? "lean right"
              : "wait";
      if (candidate !== this.candidate) {
        this.frames = 0;
        this.candidate = candidate;
      }
      this.frames++;
      if (candidate !== "wait" && this.armed && this.frames >= 2) {
        this.armed = false;
        return { action: candidate, offset };
      }
      return { action: "wait", offset };
    }
    this.frames = 0;
    const action = this.zones.read(l, r);
    this.center = action === "ready" ? this.center + 1 : 0;
    if (this.center >= 3) this.armed = true;
    if (action === "guard" || action === "left" || action === "right")
      this.armed = false;
    return { action, offset };
  }
}
