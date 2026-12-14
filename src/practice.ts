import { Duel } from "./duel.ts";
import type { Hand, Pair } from "./hands.ts";
export const motion = {
  guard: false,
  lean: 0,
  drop: 0,
  free: false,
  selection: 2,
  hands: [null, null] as Pair<Hand | null>,
  practice: false,
};
export function clearMotion() {
  motion.guard = false;
  motion.lean = 0;
  motion.drop = 0;
  motion.hands = [null, null];
}
export const practice = new Duel();
practice.phase = "fight";
export function advancePractice(dt: number, guard: boolean) {
  practice.attack -= dt;
  practice.evade -= dt;
  practice.guard = guard && practice.attack <= 0 && practice.evade <= 0;
}
