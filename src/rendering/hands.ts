import * as T from "three";
export type Hand = { x: number; y: number; z: number; roll: number };
export type Pair<T> = [T, T];
export const ARM_SMOOTHING_RATE = 30;
const _axis = new T.Vector3();
const _pole = new T.Vector3();
const _elbow = new T.Vector3();
const _wrist = new T.Vector3();
const _down = new T.Vector3(0, -1, 0);
const _elbowDir = new T.Vector3();
const _foreDir = new T.Vector3();
const _fallback = new T.Vector3();
const _invUpper = new T.Quaternion();
const _rollQuat = new T.Quaternion();

function setUnitVectorsSafe(from: T.Vector3, to: T.Vector3, out: T.Quaternion) {
  const dot = from.dot(to);
  if (dot <= -0.999999) {
    _fallback.set(1, 0, 0);
    if (Math.abs(from.x) > 0.9) _fallback.set(0, 0, 1);
    _fallback.cross(from).normalize();
    return out.setFromAxisAngle(_fallback, Math.PI);
  }
  return out.setFromUnitVectors(from, to);
}

// Analytic two-link IK in shoulder-local space. The elbow pole points down and out.
export function solveArm(target: Hand, side: number) {
  const a = 0.337,
    b = 0.348;
  _axis.set(target.x, target.y, target.z);
  const length = T.MathUtils.clamp(_axis.length(), 0.12, a + b - 0.003);
  _axis.normalize();
  _pole.set(side * 0.68, -1, -0.32);
  _pole.addScaledVector(_axis, -_pole.dot(_axis));
  if (_pole.lengthSq() < 1e-6) {
    _fallback.set(
      Math.abs(_axis.x) < 0.9 ? 1 : 0,
      0,
      Math.abs(_axis.x) < 0.9 ? 0 : 1,
    );
    _pole.crossVectors(_fallback, _axis);
  }
  _pole.normalize();
  const along = (length * length + a * a - b * b) / (2 * length);
  _elbow
    .copy(_axis)
    .multiplyScalar(along)
    .addScaledVector(_pole, Math.sqrt(Math.max(0, a * a - along * along)));
  _wrist.copy(_axis).multiplyScalar(length);
  _elbowDir.copy(_elbow).normalize();
  _foreDir.copy(_wrist).sub(_elbow).normalize();
  const upper = setUnitVectorsSafe(_down, _elbowDir, new T.Quaternion());
  const lower = setUnitVectorsSafe(_down, _foreDir, new T.Quaternion());
  _rollQuat.setFromAxisAngle(_down, target.roll);
  lower.multiply(_rollQuat);
  _invUpper.copy(upper).invert();
  lower.premultiply(_invUpper);
  return { upper, lower };
}
