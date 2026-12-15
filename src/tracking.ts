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
export type TrackingStatus = "ok" | "degraded" | "lost" | "uncalibrated";
export type Offset = { x: number; y: number };
export interface CameraReading {
  action: Movement;
  offset: Offset;
  status: TrackingStatus;
  confidence: number;
  zones: [number, number];
  reason: string;
}

const PATCH_X = 42,
  PATCH_Y = 10,
  PATCH_WIDTH = 12,
  PATCH_HEIGHT = 14,
  SEARCH_X = 16,
  SEARCH_Y = 10,
  PATCH_MIN_VARIANCE = 18,
  PATCH_MIN_CORRELATION = 0.2,
  PATCH_CONFIDENCE_RANGE = 0.55,
  PATCH_UNIQUENESS_RANGE = 0.18,
  PATCH_OK_CONFIDENCE = 0.5,
  PATCH_OK_UNIQUENESS = 0.15,
  BODY_MOTION_DEADZONE = 3,
  BODY_LEAN_THRESHOLD = 7,
  BODY_DUCK_THRESHOLD = 6,
  BODY_ACTION_FRAMES = 2,
  BODY_CENTER_FRAMES = 3;

function luminance(frame: Uint8ClampedArray, index: number) {
  return (
    (54 * frame[index] + 183 * frame[index + 1] + 19 * frame[index + 2]) / 256
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

interface PatchMatch {
  offset: Offset | null;
  status: TrackingStatus;
  confidence: number;
  reason: string;
}

export class PatchTracker {
  private sample = new Float32Array(PATCH_WIDTH * PATCH_HEIGHT);
  private scores = new Float32Array((SEARCH_X * 2 + 1) * (SEARCH_Y * 2 + 1));
  private sampleEnergy = 0;
  readonly textured: boolean;

  constructor(frame: Uint8ClampedArray) {
    let mean = 0,
      index = 0;
    for (let y = PATCH_Y; y < PATCH_Y + PATCH_HEIGHT; y++)
      for (let x = PATCH_X; x < PATCH_X + PATCH_WIDTH; x++)
        mean += luminance(frame, (y * width + x) * 4);
    mean /= this.sample.length;

    let variance = 0;
    for (let y = PATCH_Y; y < PATCH_Y + PATCH_HEIGHT; y++)
      for (let x = PATCH_X; x < PATCH_X + PATCH_WIDTH; x++) {
        const value = luminance(frame, (y * width + x) * 4) - mean;
        this.sample[index++] = value;
        variance += value * value;
      }
    this.sampleEnergy = variance;
    this.textured = variance / this.sample.length >= PATCH_MIN_VARIANCE;
  }

  locate(frame: Uint8ClampedArray): PatchMatch {
    if (!this.textured)
      return {
        offset: null,
        status: "lost",
        confidence: 0,
        reason: "patch-low-texture",
      };

    let best = -1,
      bx = 0,
      by = 0,
      index = 0;
    for (let y = -SEARCH_Y; y <= SEARCH_Y; y++)
      for (let x = -SEARCH_X; x <= SEARCH_X; x++) {
        let sum = 0,
          squared = 0,
          cross = 0,
          sampleIndex = 0;
        for (let row = PATCH_Y; row < PATCH_Y + PATCH_HEIGHT; row++) {
          let pixel = ((row + y) * width + PATCH_X + x) * 4;
          for (let col = 0; col < PATCH_WIDTH; col++, pixel += 4) {
            const value = luminance(frame, pixel);
            sum += value;
            squared += value * value;
            cross += value * this.sample[sampleIndex++];
          }
        }
        const count = this.sample.length,
          energy = Math.max(0, squared - (sum * sum) / count),
          correlation =
            energy > 0 ? cross / Math.sqrt(this.sampleEnergy * energy) : -1;
        this.scores[index++] = correlation;
        if (correlation > best) {
          best = correlation;
          bx = x;
          by = y;
        }
      }

    let distant = -1;
    index = 0;
    for (let y = -SEARCH_Y; y <= SEARCH_Y; y++)
      for (let x = -SEARCH_X; x <= SEARCH_X; x++) {
        const score = this.scores[index++];
        if (Math.abs(x - bx) > 4 || Math.abs(y - by) > 4)
          distant = Math.max(distant, score);
      }

    if (best < PATCH_MIN_CORRELATION)
      return {
        offset: null,
        status: "lost",
        confidence: 0,
        reason: "patch-no-match",
      };

    const uniqueness = clamp((best - distant) / PATCH_UNIQUENESS_RANGE, 0, 1),
      confidence =
        clamp((best - PATCH_MIN_CORRELATION) / PATCH_CONFIDENCE_RANGE, 0, 1) *
        (0.55 + 0.45 * uniqueness),
      status =
        confidence >= PATCH_OK_CONFIDENCE && uniqueness >= PATCH_OK_UNIQUENESS
          ? "ok"
          : "degraded";
    return {
      offset: { x: bx, y: by },
      status,
      confidence,
      reason: status === "ok" ? "patch-match" : "patch-ambiguous",
    };
  }
}

export class CameraMotion {
  private zones = new Zones();
  private patch: PatchTracker;
  private neutral: Uint8ClampedArray;
  private body: boolean;
  private armed = false;
  private center = 0;
  private candidate: Movement = "wait";
  private frames = 0;

  constructor(neutral: Uint8ClampedArray, body = true) {
    this.neutral = new Uint8ClampedArray(neutral);
    this.patch = new PatchTracker(this.neutral);
    this.body = body;
  }

  reset() {
    this.zones = new Zones();
    this.armed = false;
    this.center = 0;
    this.frames = 0;
    this.candidate = "wait";
  }

  recalibrate(frame: Uint8ClampedArray, body = this.body) {
    this.neutral = new Uint8ClampedArray(frame);
    this.patch = new PatchTracker(this.neutral);
    this.body = body;
    this.reset();
  }

  read(frame: Uint8ClampedArray): CameraReading {
    const match = this.body
        ? this.patch.locate(frame)
        : {
            offset: { x: 0, y: 0 },
            status: "ok" as const,
            confidence: 1,
            reason: "head-tracking-disabled",
          },
      offset = match.offset ?? { x: 0, y: 0 },
      [left, right] = difference(frame, this.neutral);
    if (!match.offset) {
      this.reset();
      return {
        action: "lost",
        offset,
        status: "lost",
        confidence: match.confidence,
        zones: [left, right],
        reason: match.reason,
      };
    }
    if (match.status === "degraded") {
      this.reset();
      return {
        action: "wait",
        offset,
        status: "degraded",
        confidence: match.confidence,
        zones: [left, right],
        reason: match.reason,
      };
    }

    const { x, y } = offset;
    if (
      this.body &&
      (Math.abs(x) > BODY_MOTION_DEADZONE || Math.abs(y) > BODY_MOTION_DEADZONE)
    ) {
      this.center = 0;
      this.zones = new Zones();
      const candidate =
        y >= BODY_DUCK_THRESHOLD
          ? "duck"
          : x <= -BODY_LEAN_THRESHOLD
            ? "lean left"
            : x >= BODY_LEAN_THRESHOLD
              ? "lean right"
              : "wait";
      if (candidate !== this.candidate) {
        this.frames = 0;
        this.candidate = candidate;
      }
      this.frames++;
      if (
        candidate !== "wait" &&
        this.armed &&
        this.frames >= BODY_ACTION_FRAMES
      ) {
        this.armed = false;
        return {
          action: candidate,
          offset,
          status: "ok",
          confidence: match.confidence,
          zones: [left, right],
          reason:
            candidate === "duck"
              ? "downward-movement"
              : candidate === "lean left"
                ? "leftward-movement"
                : "rightward-movement",
        };
      }
      return {
        action: "wait",
        offset,
        status: "ok",
        confidence: match.confidence,
        zones: [left, right],
        reason: "body-motion-suppresses-zones",
      };
    }

    this.frames = 0;
    this.candidate = "wait";
    if (this.body) this.center = Math.min(BODY_CENTER_FRAMES, this.center + 1);
    const action = this.zones.read(left, right);
    if (this.body && action === "ready" && this.center >= BODY_CENTER_FRAMES)
      this.armed = true;
    if (
      action === "guard" &&
      (!this.body || this.center >= BODY_CENTER_FRAMES)
    ) {
      if (this.body) this.armed = false;
      return {
        action,
        offset,
        status: "ok",
        confidence: match.confidence,
        zones: [left, right],
        reason: "both-zones-guard",
      };
    }
    if (this.body && this.center < BODY_CENTER_FRAMES)
      return {
        action: "wait",
        offset,
        status: "ok",
        confidence: match.confidence,
        zones: [left, right],
        reason: "recenter-stabilizing",
      };
    if (action === "left" || action === "right") {
      this.armed = false;
      return {
        action,
        offset,
        status: "ok",
        confidence: match.confidence,
        zones: [left, right],
        reason: action === "left" ? "left-zone-strike" : "right-zone-strike",
      };
    }
    return {
      action,
      offset,
      status: match.status,
      confidence: match.confidence,
      zones: [left, right],
      reason: action === "ready" ? "neutral-ready" : "zones-below-threshold",
    };
  }
}
