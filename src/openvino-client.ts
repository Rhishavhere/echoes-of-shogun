import type { CameraReading, Movement, TrackingStatus } from "./tracking.ts";

export const OPENVINO_WS_URL = "ws://127.0.0.1:4194";

export type OpenVinoDeviceMode = "INTEL_GPU" | "INTEL_CPU" | "AUTO";
export type VisionBackend = "openvino-gpu" | "openvino-cpu" | "classic";

export interface PoseLandmark {
  x: number;
  y: number;
  score: number;
}

export interface PoseLandmarks {
  nose: PoseLandmark;
  leftShoulder: PoseLandmark;
  rightShoulder: PoseLandmark;
  leftElbow?: PoseLandmark;
  rightElbow?: PoseLandmark;
  leftWrist: PoseLandmark;
  rightWrist: PoseLandmark;
}

export interface OpenVinoTelemetry {
  requestedMode: OpenVinoDeviceMode;
  activeDevice: string;
  fullDeviceName: string;
  inferenceMs: number;
  meanInferenceMs: number;
  p95InferenceMs: number;
  captureFps: number;
  precision: string;
  openvinoVersion: string;
  availableIntelDevices?: string[];
}

export interface OpenVinoPosePacket {
  type: "pose";
  timestamp: number;
  landmarks: PoseLandmarks;
  confidence: number;
  telemetry: OpenVinoTelemetry;
}

export type OpenVinoServerMessage =
  | {
      type: "ready";
      input?: "rgba-192x120" | "camera";
      requestedMode: OpenVinoDeviceMode;
      activeDevice: string;
      fullDeviceName: string;
      availableIntelDevices: string[];
      openvinoVersion: string;
    }
  | {
      type: "device_changed";
      requestedMode: OpenVinoDeviceMode;
      activeDevice: string;
      fullDeviceName: string;
    }
  | OpenVinoPosePacket
  | { type: "error"; message: string }
  | { type: "pong" };

const MIN_CORE_SCORE = 0.3;
const MIN_CALIBRATION_SCORE = 0.35;
const MIN_WRIST_SCORE = 0.25;
const MIN_OVERALL_CONFIDENCE = 0.25;
const MIN_SHOULDER_SPAN = 0.08;

export function calibrationHint({
  nose,
  leftShoulder,
  rightShoulder,
}: PoseLandmarks) {
  if (nose.score < MIN_CALIBRATION_SCORE)
    return "Face the camera and bring your face into the light";
  if (
    leftShoulder.score < MIN_CALIBRATION_SCORE ||
    rightShoulder.score < MIN_CALIBRATION_SCORE
  )
    return "Step back until both shoulders are in view";
  if (
    Math.hypot(
      rightShoulder.x - leftShoulder.x,
      rightShoulder.y - leftShoulder.y,
    ) < MIN_SHOULDER_SPAN
  )
    return "Move closer and face forward";
  return "";
}

const BODY_DEADZONE = 0.22;
const BODY_LEAN_THRESHOLD = 0.36;
const BODY_DUCK_THRESHOLD = 0.3;
const BODY_ACTION_FRAMES = 2;
const BODY_CENTER_FRAMES = 2;

const READY_MAX_ACTIVITY = 0.22;
const READY_FRAMES = 2;
const GUARD_ENTER_ACTIVITY = 0.42;
const GUARD_EXIT_ACTIVITY = 0.22;
const GUARD_TRIGGER_FRAMES = 2;
const STRIKE_ENTER_ACTIVITY = 0.45;
const STRIKE_TRIGGER_FRAMES = 2;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export class OpenVinoPoseMapper {
  private body: boolean;
  private readonly evasionOnly: boolean;
  private calibrated = false;
  private neutralNoseX = 0.5;
  private neutralNoseY = 0.35;
  private shoulderSpan = 0.2;

  private armed = false;
  private guarding = false;
  private readyFrames = 0;
  private centerFrames = 0;
  private bodyFrames = 0;
  private bodyCandidate: Movement = "wait";
  private guardFrames = 0;
  private strikeFrames = 0;
  private strikeCandidate: "left" | "right" | "" = "";
  private lostFrames = 0;

  constructor(body = true, evasionOnly = false) {
    this.evasionOnly = evasionOnly;
    this.body = body;
  }

  isCalibrated(): boolean {
    return this.calibrated;
  }

  setBodyTracking(body: boolean) {
    this.body = body;
    this.resetMotionState();
  }

  reset() {
    this.calibrated = false;
    this.resetMotionState();
  }

  private resetMotionState() {
    this.armed = false;
    this.guarding = false;
    this.readyFrames = 0;
    this.centerFrames = 0;
    this.bodyFrames = 0;
    this.bodyCandidate = "wait";
    this.guardFrames = 0;
    this.strikeFrames = 0;
    this.strikeCandidate = "";
    this.lostFrames = 0;
  }

  calibrate(landmarks: PoseLandmarks): boolean {
    if (calibrationHint(landmarks)) return false;
    const { nose, leftShoulder, rightShoulder } = landmarks;
    const span = Math.hypot(
      rightShoulder.x - leftShoulder.x,
      rightShoulder.y - leftShoulder.y,
    );

    this.neutralNoseX = nose.x;
    this.neutralNoseY = nose.y;
    this.shoulderSpan = span;
    this.calibrated = true;
    this.resetMotionState();
    return true;
  }

  read(landmarks: PoseLandmarks, confidence = 1): CameraReading {
    if (!this.calibrated) {
      return {
        action: "wait",
        offset: { x: 0, y: 0 },
        status: "uncalibrated",
        confidence: 0,
        zones: [0, 0],
        reason: "openvino-uncalibrated",
      };
    }

    const { nose, leftShoulder, rightShoulder, leftWrist, rightWrist } =
      landmarks;
    const coreVisible =
      nose.score >= MIN_CORE_SCORE &&
      leftShoulder.score >= MIN_CORE_SCORE &&
      rightShoulder.score >= MIN_CORE_SCORE &&
      confidence >= MIN_OVERALL_CONFIDENCE;

    if (!coreVisible) {
      this.lostFrames++;
      this.guarding = false;
      this.guardFrames = 0;
      this.strikeFrames = 0;
      this.strikeCandidate = "";
      this.readyFrames = 0;
      if (this.lostFrames >= 2) {
        this.armed = false;
        return {
          action: "lost",
          offset: { x: 0, y: 0 },
          status: "lost",
          confidence,
          zones: [0, 0],
          reason: "pose-low-confidence",
        };
      }
      return {
        action: "wait",
        offset: { x: 0, y: 0 },
        status: "degraded",
        confidence,
        zones: [0, 0],
        reason: "pose-glitched",
      };
    }
    this.lostFrames = 0;

    const span = this.shoulderSpan;
    const normX = (nose.x - this.neutralNoseX) / span;
    const normY = (nose.y - this.neutralNoseY) / span;
    const offset = {
      x: clamp(normX * 14, -16, 16),
      y: clamp(normY * 14, -16, 16),
    };

    const shoulderY = (leftShoulder.y + rightShoulder.y) * 0.5;
    const leftRaised =
      leftWrist.score >= MIN_WRIST_SCORE
        ? clamp((shoulderY + 0.28 * span - leftWrist.y) / (0.35 * span), 0, 1)
        : 0;
    const rightRaised =
      rightWrist.score >= MIN_WRIST_SCORE
        ? clamp((shoulderY + 0.28 * span - rightWrist.y) / (0.35 * span), 0, 1)
        : 0;
    const leftOutward =
      leftWrist.score >= MIN_WRIST_SCORE
        ? clamp(
            (leftShoulder.x - leftWrist.x - 0.12 * span) / (0.45 * span),
            0,
            1,
          )
        : 0;
    const rightOutward =
      rightWrist.score >= MIN_WRIST_SCORE
        ? clamp(
            (rightWrist.x - rightShoulder.x - 0.12 * span) / (0.45 * span),
            0,
            1,
          )
        : 0;

    const leftActivity = Math.max(leftRaised, leftOutward);
    const rightActivity = Math.max(rightRaised, rightOutward);
    const zones: [number, number] = [leftActivity, rightActivity];

    if (
      this.body &&
      (Math.abs(normX) > BODY_DEADZONE || Math.abs(normY) > BODY_DEADZONE)
    ) {
      this.centerFrames = 0;
      this.guarding = false;
      this.guardFrames = 0;
      this.strikeFrames = 0;
      this.strikeCandidate = "";
      const candidate: Movement =
        normY >= BODY_DUCK_THRESHOLD
          ? "duck"
          : normX <= -BODY_LEAN_THRESHOLD
            ? "lean left"
            : normX >= BODY_LEAN_THRESHOLD
              ? "lean right"
              : "wait";
      if (candidate !== this.bodyCandidate) {
        this.bodyFrames = 0;
        this.bodyCandidate = candidate;
      }
      this.bodyFrames++;
      if (
        candidate !== "wait" &&
        this.armed &&
        this.bodyFrames >= BODY_ACTION_FRAMES
      ) {
        this.armed = false;
        return {
          action: candidate,
          offset,
          status: "ok",
          confidence,
          zones,
          reason:
            candidate === "duck"
              ? "openvino-duck"
              : candidate === "lean left"
                ? "openvino-lean-left"
                : "openvino-lean-right",
        };
      }
      return {
        action: "wait",
        offset,
        status: "ok",
        confidence,
        zones,
        reason: "body-motion-suppresses-zones",
      };
    }

    this.bodyFrames = 0;
    this.bodyCandidate = "wait";
    if (this.body) {
      this.centerFrames = Math.min(BODY_CENTER_FRAMES, this.centerFrames + 1);
    }
    const centerReady = !this.body || this.centerFrames >= BODY_CENTER_FRAMES;
    // Phone guards leave the wrists raised. Only the head must recenter.
    if (this.evasionOnly) {
      this.armed = centerReady;
      return {
        action: centerReady ? "ready" : "wait",
        offset,
        status: "ok",
        confidence,
        zones,
        reason: centerReady ? "openvino-neutral-ready" : "recenter-stabilizing",
      };
    }

    // Two-hand guard with hold hysteresis.
    const guardThreshold = this.guarding
      ? GUARD_EXIT_ACTIVITY
      : GUARD_ENTER_ACTIVITY;
    const bothRaised =
      leftActivity >= guardThreshold && rightActivity >= guardThreshold;
    if (bothRaised && centerReady) {
      this.readyFrames = 0;
      this.strikeFrames = 0;
      this.strikeCandidate = "";
      if (this.guarding) {
        return {
          action: "guard",
          offset,
          status: "ok",
          confidence,
          zones,
          reason: "openvino-guard-hold",
        };
      }
      this.guardFrames++;
      if (this.guardFrames >= GUARD_TRIGGER_FRAMES) {
        this.guarding = true;
        this.armed = false;
        return {
          action: "guard",
          offset,
          status: "ok",
          confidence,
          zones,
          reason: "openvino-two-hand-guard",
        };
      }
      return {
        action: "wait",
        offset,
        status: "ok",
        confidence,
        zones,
        reason: "openvino-guard-debouncing",
      };
    }
    this.guarding = false;
    this.guardFrames = 0;

    if (
      leftActivity < READY_MAX_ACTIVITY &&
      rightActivity < READY_MAX_ACTIVITY
    ) {
      this.strikeFrames = 0;
      this.strikeCandidate = "";
      this.readyFrames++;
      if (this.readyFrames >= READY_FRAMES && centerReady) {
        this.armed = true;
      }
      return {
        action: this.armed ? "ready" : "wait",
        offset,
        status: "ok" as TrackingStatus,
        confidence,
        zones,
        reason: this.armed ? "openvino-neutral-ready" : "recenter-stabilizing",
      };
    }
    this.readyFrames = 0;

    if (!centerReady) {
      return {
        action: "wait",
        offset,
        status: "ok",
        confidence,
        zones,
        reason: "recenter-stabilizing",
      };
    }

    const leftIntent =
      leftActivity >= STRIKE_ENTER_ACTIVITY &&
      rightActivity < GUARD_ENTER_ACTIVITY;
    const rightIntent =
      rightActivity >= STRIKE_ENTER_ACTIVITY &&
      leftActivity < GUARD_ENTER_ACTIVITY;
    const sideIntent: "left" | "right" | "" = leftIntent
      ? "left"
      : rightIntent
        ? "right"
        : "";
    if (sideIntent !== this.strikeCandidate) {
      this.strikeFrames = 0;
      this.strikeCandidate = sideIntent;
    }
    if (sideIntent) {
      this.strikeFrames++;
      if (this.armed && this.strikeFrames >= STRIKE_TRIGGER_FRAMES) {
        this.armed = false;
        this.strikeFrames = 0;
        return {
          action: sideIntent,
          offset,
          status: "ok",
          confidence,
          zones,
          reason:
            sideIntent === "left"
              ? "openvino-left-strike"
              : "openvino-right-strike",
        };
      }
    } else {
      this.strikeFrames = 0;
    }

    return {
      action: "wait",
      offset,
      status: "ok",
      confidence,
      zones,
      reason: "openvino-below-threshold",
    };
  }
}

export interface OpenVinoClientCallbacks {
  onReady?: (msg: Extract<OpenVinoServerMessage, { type: "ready" }>) => void;
  onPose?: (packet: OpenVinoPosePacket) => void;
  onDeviceChanged?: (
    msg: Extract<OpenVinoServerMessage, { type: "device_changed" }>,
  ) => void;
  onUnavailable?: (reason: string) => void;
  onError?: (message: string) => void;
}

export class OpenVinoClient {
  private acceptsFrames = false;
  private pendingFrame = false;
  private url: string;
  private initialDevice: OpenVinoDeviceMode;
  private callbacks: OpenVinoClientCallbacks;
  private connectTimeoutMs: number;
  private ws: WebSocket | null = null;
  private closed = false;
  private connected = false;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    url: string,
    initialDevice: OpenVinoDeviceMode,
    callbacks: OpenVinoClientCallbacks,
    connectTimeoutMs = 2000,
  ) {
    this.url = url;
    this.initialDevice = initialDevice;
    this.callbacks = callbacks;
    this.connectTimeoutMs = connectTimeoutMs;
    this.open();
  }

  private clearTimer() {
    if (this.connectTimer !== null) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private open() {
    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      this.connectTimer = setTimeout(() => {
        if (!this.connected && !this.closed) {
          this.close();
          this.callbacks.onUnavailable?.(
            "OpenVINO worker connection timed out",
          );
        }
      }, this.connectTimeoutMs);

      ws.onopen = () => {
        if (this.closed) {
          ws.close();
          return;
        }
        this.connected = true;
        this.clearTimer();
        this.setDevice(this.initialDevice);
      };

      ws.onmessage = (event) => {
        if (this.closed) return;
        let msg: OpenVinoServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as OpenVinoServerMessage;
        } catch {
          return;
        }
        if (msg.type === "ready") {
          this.acceptsFrames = msg.input === "rgba-192x120";
          this.callbacks.onReady?.(msg);
        } else if (msg.type === "pose") {
          this.pendingFrame = false;
          this.callbacks.onPose?.(msg);
        } else if (msg.type === "device_changed")
          this.callbacks.onDeviceChanged?.(msg);
        else if (msg.type === "error") this.callbacks.onError?.(msg.message);
      };

      ws.onerror = () => {
        // Closed handler handles fallback cleanly.
      };

      ws.onclose = () => {
        this.clearTimer();
        if (this.closed) return;
        const wasConnected = this.connected;
        this.connected = false;
        this.callbacks.onUnavailable?.(
          wasConnected
            ? "OpenVINO worker disconnected"
            : "OpenVINO worker offline",
        );
      };
    } catch {
      this.clearTimer();
      this.callbacks.onUnavailable?.(
        "WebSocket unavailable for OpenVINO worker",
      );
    }
  }

  // Skip camera frames while inference is busy, so the game never queues old poses.
  canSendFrame() {
    return (
      this.acceptsFrames &&
      !this.pendingFrame &&
      this.ws?.readyState === WebSocket.OPEN
    );
  }

  sendFrame(frame: ImageData) {
    if (!this.canSendFrame() || frame.width !== 192 || frame.height !== 120)
      return;
    this.ws!.send(frame.data);
    this.pendingFrame = true;
  }

  setDevice(device: OpenVinoDeviceMode) {
    this.initialDevice = device;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "set_device", device }));
    }
  }

  close() {
    this.closed = true;
    this.clearTimer();
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      if (
        this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING
      ) {
        this.ws.close();
      }
      this.ws = null;
    }
  }
}

export function frameEndpoint() {
  const tag = document.querySelector<HTMLMetaElement>(
    'meta[name="pose-worker"]',
  );
  return (
    (tag
      ? "ws://127.0.0.1:" + (Number(tag.content) || 4284)
      : OPENVINO_WS_URL) + "/frames"
  );
}
