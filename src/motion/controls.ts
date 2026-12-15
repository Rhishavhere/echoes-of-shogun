import { settings } from "../settings.ts";
import { Quaternion, Vector3, Euler, MathUtils } from "three";
import { validSample } from "./packet.mjs";
import type { Hand } from "../rendering/hands";
import type { Duel, Feedback, Side } from "../gameplay/duel";
import { motion } from "./practice.ts";
import { motionDebug, motionDebugEnabled } from "./motion-debug.ts";
const rad = Math.PI / 180;
export const SENSOR_TUNING = {
  accelerationDeadzone: 0.34,
  accelerationLimit: 22,
  accelerationGain: 2.6,
  spring: 14,
  velocityDamping: 7.8,
  velocityLimit: 4.2,
  displacementLimit: 0.5,
  punchWindowMs: 180,
  punchMinForwardSpeed: 0.62,
  punchMinForwardTravel: 0.035,
  punchConeDegrees: 50,
  punchLateralAllowance: 0.18,
  rearmHoldSeconds: 0.08,
  rearmMaxAcceleration: 2.8,
  rearmMaxRotation: 3.2,
  rearmMaxForwardSpeed: 0.4,
  rearmMaxZ: 0.65,
  guardHeight: 0.06,
  guardExitHeight: 0.01,
  guardEnterPitchY: 0.24,
  guardExitPitchY: 0.12,
  guardRaiseSeconds: 0.06,
  guardReleaseSeconds: 0.09,
  guardUpwardSuppressSpeed: 0.35,
  guardPunchExitSpeed: 0.52,
} as const;

type PunchPoint = {
  time: number;
  speed: number;
  travel: number;
  lateral: number;
};

export class SensorArm {
  private neutral = new Quaternion();
  private epoch = 0;
  private time = -1;
  private displacement = new Vector3();
  private velocity = new Vector3();
  private armed = false;
  private raised = 0;
  private lowered = 0;
  private rest = 0;
  private punchWindow: PunchPoint[] = [];
  private qTmp = new Quaternion();
  private eulerTmp = new Euler(0, 0, 0, "ZXY");
  private accelTmp = new Vector3();
  private omegaTmp = new Vector3();
  private aimTmp = new Vector3();
  private upTmp = new Vector3();
  private axisQuat = new Quaternion();
  guarding = false;
  reset() {
    this.velocity.setScalar(0);
    this.displacement.setScalar(0);
    this.raised = this.lowered = this.rest = 0;
    this.guarding = this.armed = false;
    this.punchWindow = [];
  }
  sample(v: number[]) {
    if (!validSample(v)) return null;
    const [epoch, t, a, b, g, ax, ay, az, rx, ry, rz] = v;
    if (epoch < this.epoch || (epoch === this.epoch && t <= this.time))
      return null;
    this.eulerTmp.set(b * rad, g * rad, a * rad, "ZXY");
    const q = this.qTmp.setFromEuler(this.eulerTmp);
    const dt = this.time < 0 ? 0 : Math.min(0.05, (t - this.time) / 1000);
    if (epoch !== this.epoch) {
      this.neutral.copy(q).invert();
      this.epoch = epoch;
      this.reset();
    }
    const gap = this.time < 0 || t - this.time > 250;
    if (gap) this.reset();
    this.time = t;
    q.premultiply(this.neutral);
    // Rotate phone acceleration into the calibrated frame, then limit drift
    // with a damped spring instead of unbounded double integration.
    const accel = this.accelTmp
      .set(ax, ay, az)
      .applyQuaternion(q)
      .clampLength(0, SENSOR_TUNING.accelerationLimit);
    if (accel.length() < SENSOR_TUNING.accelerationDeadzone) accel.setScalar(0);
    if (!gap) {
      this.velocity
        .addScaledVector(
          accel,
          dt * SENSOR_TUNING.accelerationGain * settings.sensitivity,
        )
        .addScaledVector(this.displacement, -SENSOR_TUNING.spring * dt);
      this.velocity
        .multiplyScalar(Math.exp(-SENSOR_TUNING.velocityDamping * dt))
        .clampLength(0, SENSOR_TUNING.velocityLimit);
      this.displacement
        .addScaledVector(this.velocity, dt)
        .clampLength(0, SENSOR_TUNING.displacementLimit);
    }
    // Short angular prediction to compensate a fraction of the sampling latency.
    const omega = this.omegaTmp
      .set(rx, ry, rz)
      .multiplyScalar(rad)
      .clampLength(0, 9);
    const speed = omega.length();
    if (speed) {
      this.axisQuat.setFromAxisAngle(omega.normalize(), speed * 0.015);
      q.multiply(this.axisQuat);
    }
    const aim = this.aimTmp.set(0, 0, -1).applyQuaternion(q);
    const up = this.upTmp.set(0, 1, 0).applyQuaternion(q);
    const roll = Math.atan2(-up.x, up.y);
    const p = this.displacement;
    const hand: Hand = {
      x: MathUtils.clamp(-aim.x * 0.57 + up.x * -0.18 - p.x, -0.67, 0.67),
      y: MathUtils.clamp(-0.09 + aim.y * 0.66 + p.y, -0.65, 0.63),
      z: MathUtils.clamp(-aim.z * 0.38 - p.z, 0.11, 0.73),
      roll: MathUtils.clamp(roll, -1.45, 1.45),
    };
    const wasGuarding = this.guarding;
    const forwardSpeed = -this.velocity.z;
    const forwardTravel = -this.displacement.z;
    const lateralSpeed = Math.hypot(this.velocity.x, this.velocity.y);
    const coneSlope = Math.tan(
      (SENSOR_TUNING.punchConeDegrees * Math.PI) / 180,
    );
    const withinPunchCone =
      forwardSpeed > 0 &&
      lateralSpeed <=
        forwardSpeed * coneSlope + SENSOR_TUNING.punchLateralAllowance;
    const punchingOutOfGuard =
      this.armed &&
      withinPunchCone &&
      forwardSpeed >= SENSOR_TUNING.guardPunchExitSpeed &&
      this.velocity.y <= forwardSpeed * 0.85;

    const inEnterGuardPose =
      hand.y >= SENSOR_TUNING.guardHeight ||
      aim.y >= SENSOR_TUNING.guardEnterPitchY;
    const activelyLowering =
      aim.y < SENSOR_TUNING.guardExitPitchY && this.velocity.y <= -0.15;
    const inHoldGuardPose =
      !activelyLowering &&
      (hand.y >= SENSOR_TUNING.guardExitHeight ||
        aim.y >= SENSOR_TUNING.guardExitPitchY);

    const punchingForward =
      punchingOutOfGuard ||
      (!this.armed &&
        forwardSpeed >= SENSOR_TUNING.guardPunchExitSpeed &&
        -accel.z > 1.0);

    let guardExitReason = "";
    if (punchingOutOfGuard && this.guarding) {
      this.guarding = false;
      this.raised = 0;
      this.lowered = 0;
      guardExitReason = "punch-exit";
    } else if (!this.guarding) {
      this.lowered = 0;
      this.raised =
        inEnterGuardPose && !punchingForward
          ? this.raised + dt
          : Math.max(0, this.raised - dt * 2);
      if (this.raised >= SENSOR_TUNING.guardRaiseSeconds) {
        this.guarding = true;
      }
    } else {
      if (inHoldGuardPose) {
        this.lowered = 0;
      } else {
        this.lowered += dt;
        if (this.lowered >= SENSOR_TUNING.guardReleaseSeconds) {
          this.guarding = false;
          this.raised = 0;
          this.lowered = 0;
          guardExitReason = "hands-lowered";
        }
      }
    }

    const resting =
      hand.z < SENSOR_TUNING.rearmMaxZ &&
      accel.length() < SENSOR_TUNING.rearmMaxAcceleration &&
      speed < SENSOR_TUNING.rearmMaxRotation &&
      Math.abs(forwardSpeed) < SENSOR_TUNING.rearmMaxForwardSpeed;
    this.rest = resting ? this.rest + dt : 0;
    let rearmed = false;
    if (!this.armed && this.rest >= SENSOR_TUNING.rearmHoldSeconds) {
      this.armed = true;
      rearmed = true;
    }
    const raisingIntoGuard =
      !this.guarding &&
      !punchingOutOfGuard &&
      this.velocity.y >= SENSOR_TUNING.guardUpwardSuppressSpeed &&
      this.velocity.y > forwardSpeed * 0.6 &&
      inEnterGuardPose;
    if (!this.armed || this.guarding || raisingIntoGuard) {
      if (!punchingOutOfGuard) this.punchWindow = [];
    }
    if (this.armed && !this.guarding && !raisingIntoGuard) {
      this.punchWindow.push({
        time: t,
        speed: withinPunchCone ? forwardSpeed : 0,
        travel: forwardTravel,
        lateral: lateralSpeed,
      });
      while (
        this.punchWindow.length &&
        t - this.punchWindow[0].time > SENSOR_TUNING.punchWindowMs
      )
        this.punchWindow.shift();
    }

    let peak: PunchPoint | undefined;
    for (const point of this.punchWindow)
      if (point.speed > (peak?.speed ?? 0)) peak = point;
    const travelConfirmed =
      !!peak &&
      this.punchWindow.some(
        (point) =>
          point.time >= peak!.time &&
          point.travel >= SENSOR_TUNING.punchMinForwardTravel,
      );

    const strike =
      this.armed &&
      !this.guarding &&
      !!peak &&
      peak.speed >= SENSOR_TUNING.punchMinForwardSpeed &&
      travelConfirmed;
    if (strike) {
      this.armed = false;
      this.punchWindow = [];
    }
    if (motionDebugEnabled && rearmed)
      motionDebug("rearm", {
        time: t,
        reason: "neutral-hold",
        holdMs: Math.round(this.rest * 1000),
        acceleration: Number(accel.length().toFixed(2)),
        rotation: Number(speed.toFixed(2)),
      });
    if (motionDebugEnabled && this.guarding && !wasGuarding)
      motionDebug("guard", {
        time: t,
        state: "enter",
        reason:
          hand.y >= SENSOR_TUNING.guardHeight
            ? "raised-palm-height"
            : "defensive-palm-pitch",
        holdMs: Math.round(this.raised * 1000),
        height: Number(hand.y.toFixed(3)),
        aimY: Number(aim.y.toFixed(3)),
      });
    if (motionDebugEnabled && !this.guarding && wasGuarding)
      motionDebug("guard", {
        time: t,
        state: "exit",
        reason: guardExitReason || "released",
        height: Number(hand.y.toFixed(3)),
        aimY: Number(aim.y.toFixed(3)),
        forwardSpeed: Number(forwardSpeed.toFixed(2)),
      });
    if (motionDebugEnabled && strike)
      motionDebug("punch", {
        time: t,
        reason: "forward-impulse-and-travel",
        peakForwardSpeed: Number(peak!.speed.toFixed(2)),
        forwardTravel: Number(forwardTravel.toFixed(3)),
        lateralSpeed: Number(peak!.lateral.toFixed(2)),
        windowMs: SENSOR_TUNING.punchWindowMs,
      });
    return { hand, strike };
  }
}
export class HandControls {
  arms = [new SensorArm(), new SensorArm()];
  feedback(action: Feedback, side: Side) {
    const punch =
      action === "Swing" ||
      action === "Strike" ||
      action === "Counter" ||
      action === "Deflected";
    const guard =
      action === "Raise" || action === "Guarded" || action === "Perfect guard";
    for (const i of [0, 1] as const) {
      if (motion.selection !== 2 && motion.selection !== i) continue;
      if (punch && (side === 1 ? 1 : 0) !== i) continue;
      if (guard && motion.guard && !this.arms[i].guarding) continue;
      motion.command?.(`${action}${i}`);
    }
  }
  update(i: 0 | 1, values: number[] | null, actor: Duel) {
    const arm = this.arms[i];
    if (!values) {
      this.arms[i] = new SensorArm();
      motion.hands[i] = null;
    } else {
      const pose = arm.sample(values);
      if (!pose) return;
      motion.hands[i] = pose.hand;
      if (pose.strike) {
        if (motionDebugEnabled)
          motionDebug("combat-input", {
            hand: i === 0 ? "left" : "right",
            time: values[1],
            action: "strike",
          });
        actor.strike(i === 0 ? -1 : 1);
      }
    }
    motion.free = motion.hands.some(Boolean);
    motion.guard = this.arms.some((arm) => arm.guarding);
  }
}
