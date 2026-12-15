export const width = 96,
  height = 60;

const PIXEL_LUMA_THRESHOLD = 26;
const ZONE_READY_THRESHOLD = 0.045;
const ZONE_ACTION_THRESHOLD = 0.09;
const MIN_EXPOSURE_VARIANCE = 64;
const ZONE_READY_FRAMES = 3;
const GUARD_TRIGGER_FRAMES = 2;
const STRIKE_TRIGGER_FRAMES = 4;

function luminance(frame: Uint8ClampedArray, index: number) {
  return (
    (54 * frame[index] + 183 * frame[index + 1] + 19 * frame[index + 2]) / 256
  );
}

export function difference(
  frame: Uint8ClampedArray,
  neutral: Uint8ClampedArray,
) {
  let frameMean = 0,
    neutralMean = 0,
    frameSquared = 0,
    neutralSquared = 0;
  const luminanceDeltaHistogram = new Uint16Array(511);
  const pixels = width * height;
  for (let i = 0; i < pixels * 4; i += 4) {
    const current = luminance(frame, i),
      reference = luminance(neutral, i);
    frameMean += current;
    neutralMean += reference;
    frameSquared += current * current;
    neutralSquared += reference * reference;
    luminanceDeltaHistogram[
      Math.max(-255, Math.min(255, Math.round(current - reference))) + 255
    ]++;
  }
  frameMean /= pixels;
  neutralMean /= pixels;
  const frameVariance = Math.max(0, frameSquared / pixels - frameMean ** 2),
    neutralVariance = Math.max(0, neutralSquared / pixels - neutralMean ** 2);
  const affineNormalization =
    frameVariance >= MIN_EXPOSURE_VARIANCE &&
    neutralVariance >= MIN_EXPOSURE_VARIANCE;
  let medianCount = 0,
    exposureOffset = 0;
  for (let i = 0; i < luminanceDeltaHistogram.length; i++) {
    medianCount += luminanceDeltaHistogram[i];
    if (medianCount >= pixels / 2) {
      exposureOffset = i - 255;
      break;
    }
  }
  const exposureScale = affineNormalization
    ? Math.max(0.65, Math.min(1.55, Math.sqrt(neutralVariance / frameVariance)))
    : 1;
  const counts = [0, 0];
  for (let y = 12; y < 42; y++)
    for (let x = 0; x < width; x++) {
      if (x >= 28 && x < 68) continue;
      const i = 4 * (y * width + x);
      const current = affineNormalization
          ? (luminance(frame, i) - frameMean) * exposureScale + neutralMean
          : luminance(frame, i) - exposureOffset,
        delta = Math.abs(current - luminance(neutral, i));
      if (delta > PIXEL_LUMA_THRESHOLD) counts[x < 28 ? 0 : 1]++;
    }
  return counts.map((n) => n / 840);
}

export class Zones {
  armed = false;
  still = 0;
  frames = 0;
  intent = "";
  read(left: number, right: number) {
    if (left < ZONE_READY_THRESHOLD && right < ZONE_READY_THRESHOLD) {
      this.intent = "";
      this.frames = 0;
      if (++this.still >= ZONE_READY_FRAMES) this.armed = true;
      return "ready";
    }
    this.still = 0;
    const intent =
      left > ZONE_ACTION_THRESHOLD && right > ZONE_ACTION_THRESHOLD
        ? "guard"
        : left > ZONE_ACTION_THRESHOLD
          ? "left"
          : right > ZONE_ACTION_THRESHOLD
            ? "right"
            : "";
    if (this.intent !== intent) {
      this.frames = 0;
      this.intent = intent;
    }
    this.frames++;
    if (intent === "guard" && this.frames >= GUARD_TRIGGER_FRAMES) {
      this.armed = false;
      return "guard";
    }
    if (this.armed && intent && this.frames >= STRIKE_TRIGGER_FRAMES) {
      this.armed = false;
      return intent;
    }
    return "wait";
  }
}
