// epoch, sample time in ms, orientation Z/X/Y, linear acceleration X/Y/Z,
// angular speed X/Y/Z. An empty array is a non-tracking heartbeat.
export function validSample(v) {
  return (
    Array.isArray(v) &&
    v.length === 11 &&
    v.every(Number.isFinite) &&
    Number.isSafeInteger(v[0]) &&
    v[0] > 0 &&
    v[1] >= 0 &&
    v[1] < 1e12 &&
    v.slice(2, 5).every((n) => Math.abs(n) <= 360) &&
    v.slice(5, 8).every((n) => Math.abs(n) <= 200) &&
    v.slice(8).every((n) => Math.abs(n) <= 5000)
  );
}
