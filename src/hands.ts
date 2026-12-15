import * as T from "three";
export type Hand = { x: number; y: number; z: number; roll: number };
export type Pair<T> = [T, T];
export const ARM_SMOOTHING_RATE = 30;
// Analytic two-link IK in shoulder-local space. The elbow pole points down and out.
export function solveArm(target: Hand, side: number) {
  const a = 0.337,
    b = 0.348;
  const axis = new T.Vector3(target.x, target.y, target.z);
  const length = T.MathUtils.clamp(axis.length(), 0.12, a + b - 0.003);
  axis.normalize();
  const pole = new T.Vector3(side * 0.68, -1, -0.32);
  pole.addScaledVector(axis, -pole.dot(axis));
  if (pole.lengthSq() < 1e-6) pole.set(side, -1, 0);
  pole.normalize();
  const along = (length * length + a * a - b * b) / (2 * length);
  const elbow = axis
    .clone()
    .multiplyScalar(along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
  const wrist = axis.multiplyScalar(length);
  const down = new T.Vector3(0, -1, 0);
  const upper = new T.Quaternion().setFromUnitVectors(
    down,
    elbow.clone().normalize(),
  );
  const lower = new T.Quaternion().setFromUnitVectors(
    down,
    wrist.clone().sub(elbow).normalize(),
  );
  lower.multiply(new T.Quaternion().setFromAxisAngle(down, target.roll));
  lower.premultiply(upper.clone().invert());
  return { upper, lower };
}
