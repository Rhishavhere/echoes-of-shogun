import { Quaternion, Vector3, Euler, MathUtils } from "three";
import { validSample } from "./packet.mjs";
import type { Hand } from "./hands";
import type { Duel } from "./duel";
import { motion } from "./practice.ts";
const rad = Math.PI / 180;
export class SensorArm {
  private neutral = new Quaternion();
  private epoch = 0;
  private time = -1;
  private displacement = new Vector3();
  private velocity = new Vector3();
  private armed = false;
  private raised = 0;
  private rest = 0;
  guarding = false;
  reset() {
    this.velocity.setScalar(0);
    this.displacement.setScalar(0);
    this.raised = this.rest = 0;
    this.guarding = this.armed = false;
  }
  sample(v: number[]) {
    if (!validSample(v) || v[1] <= this.time) return null;
    const [epoch, t, a, b, g, ax, ay, az, rx, ry, rz] = v;
    const q = new Quaternion().setFromEuler(
      new Euler(b * rad, g * rad, a * rad, "ZXY"),
    );
    const dt = Math.min(0.05, (t - this.time) / 1000);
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
    const accel = new Vector3(ax, ay, az).applyQuaternion(q).clampLength(0, 22);
    if (accel.length() < 0.34) accel.setScalar(0);
    if (!gap) {
      this.velocity
        .addScaledVector(accel, dt * 2.1)
        .addScaledVector(this.displacement, -20 * dt);
      this.velocity.multiplyScalar(Math.exp(-5.8 * dt)).clampLength(0, 3.6);
      this.displacement.addScaledVector(this.velocity, dt).clampLength(0, 0.5);
    }
    // Short angular prediction to compensate a fraction of the sampling latency.
    const omega = new Vector3(rx, ry, rz).multiplyScalar(rad).clampLength(0, 9);
    const speed = omega.length();
    if (speed)
      q.multiply(
        new Quaternion().setFromAxisAngle(omega.normalize(), speed * 0.015),
      );
    const aim = new Vector3(0, 0, -1).applyQuaternion(q);
    const up = new Vector3(0, 1, 0).applyQuaternion(q);
    const roll = Math.atan2(-up.x, up.y);
    const p = this.displacement;
    const hand: Hand = {
      x: MathUtils.clamp(-aim.x * 0.57 + up.x * -0.18 - p.x, -0.67, 0.67),
      y: MathUtils.clamp(-0.09 + aim.y * 0.66 + p.y, -0.65, 0.63),
      z: MathUtils.clamp(-aim.z * 0.38 - p.z, 0.11, 0.73),
      roll: MathUtils.clamp(roll, -1.45, 1.45),
    };
    this.raised = hand.y > 0.15 ? this.raised + dt : 0;
    this.guarding = this.raised > 0.115;
    this.rest =
      hand.z < 0.45 && accel.length() < 2 && speed < 2 ? this.rest + dt : 0;
    if (this.rest > 0.14) this.armed = true;
    const strike =
      this.armed && !this.guarding && hand.z > 0.53 && this.velocity.z < -0.55;
    if (strike) this.armed = false;
    return { hand, strike };
  }
}
export class HandControls {
  arms = [new SensorArm(), new SensorArm()];
  update(i: 0 | 1, values: number[] | null, actor: Duel) {
    const arm = this.arms[i];
    if (!values) {
      this.arms[i] = new SensorArm();
      motion.hands[i] = null;
    } else {
      const pose = arm.sample(values);
      if (!pose) return;
      motion.hands[i] = pose.hand;
      if (pose.strike) actor.strike(i === 0 ? -1 : 1);
    }
    motion.free = motion.hands.some(Boolean);
    motion.guard = this.arms.some((arm) => arm.guarding);
  }
}
