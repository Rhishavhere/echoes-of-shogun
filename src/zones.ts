export const width = 96,
  height = 60;
export function difference(
  frame: Uint8ClampedArray,
  neutral: Uint8ClampedArray,
) {
  const counts = [0, 0];
  for (let y = 12; y < 42; y++)
    for (let x = 0; x < width; x++) {
      if (x >= 28 && x < 68) continue;
      const i = 4 * (y * width + x);
      const delta =
        Math.abs(frame[i] - neutral[i]) +
        Math.abs(frame[i + 1] - neutral[i + 1]) +
        Math.abs(frame[i + 2] - neutral[i + 2]);
      if (delta > 138) counts[x < 28 ? 0 : 1]++;
    }
  return counts.map((n) => n / 840);
}
export class Zones {
  armed = false;
  still = 0;
  frames = 0;
  intent = "";
  read(left: number, right: number) {
    if (left < 0.045 && right < 0.045) {
      this.intent = "";
      this.frames = 0;
      if (++this.still >= 3) this.armed = true;
      return "ready";
    }
    this.still = 0;
    const intent =
      left > 0.09 && right > 0.09
        ? "guard"
        : left > 0.09
          ? "left"
          : right > 0.09
            ? "right"
            : "";
    if (this.intent !== intent) {
      this.frames = 0;
      this.intent = intent;
    }
    this.frames++;
    if (intent === "guard" && this.frames >= 2) {
      this.armed = false;
      return "guard";
    }
    if (this.armed && intent && this.frames >= 4) {
      this.armed = false;
      return intent;
    }
    return "wait";
  }
}
