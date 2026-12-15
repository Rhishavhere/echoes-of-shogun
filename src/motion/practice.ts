import { Duel, type Feedback } from "../gameplay/duel.ts";
import type { Hand, Pair } from "../rendering/hands.ts";
export const motion = {
  sensors: [0, 1].map(() => ({
    connected: false,
    times: [] as number[],
    peak: 0,
  })),
  command: null as null | ((command: "center" | `${Feedback}${0 | 1}`) => void),
  poseAt: -Infinity,
  confidence: 0,
  guard: false,
  lean: 0,
  drop: 0,
  free: false,
  selection: 2,
  hands: [null, null] as Pair<Hand | null>,
  practice: false,
  vision: null as {
    backend: string;
    device: string;
    fullDeviceName: string;
    inferenceMs: number;
    fps: number;
    precision: string;
  } | null,
};
export function clearMotion() {
  motion.guard = false;
  motion.lean = 0;
  motion.drop = 0;
  motion.hands = [null, null];
}
export const practice = new Duel();
practice.phase = "fight";
practice.practiceMode = true;
export function advancePractice(dt: number, guard: boolean) {
  practice.tick(dt, guard);
}
