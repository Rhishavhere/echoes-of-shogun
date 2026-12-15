import {
  createEmptyMemory,
  loadMemory,
  predictNextStrike,
  recordActionTransition,
  type PlayerAction,
  type TransitionCounts,
} from "./ai-memory.ts";
import type { Side } from "./duel.ts";

export const actions = ["L", "R", "G", "E"] as const;
export const names = { L: "Left", R: "Right", G: "Guard", E: "Evade" };
export const styles = [
  "Aggressive",
  "Defensive",
  "Unpredictable",
  "Adaptive",
] as const;
export type Style = (typeof styles)[number];
export const tourLength = 40;
export const labels = [
  "Pattern engine",
  "Human vs AI",
  "Ghost duel",
  "Pose mirror",
  "Intel benchmark",
  "Guided demo",
];
export const tour = [
  [
    "An opening appears",
    "Watch the guardian learn a repeated left, right, right sequence.",
  ],
  [
    "Break the rhythm",
    "The guardian commits to a prediction before each strike. A change of hand can fool it.",
  ],
  [
    "Two minds, one arena",
    "The Marshal studies the Wanderer’s attacks and covers the hand he expects next.",
  ],
  [
    "From motion to pose",
    "In live mode, MoveNet finds the shoulders and wrists. The rig follows their movement.",
  ],
  [
    "From pixels to decisions",
    "Intel OpenVINO runs MoveNet locally. Run the benchmark for measured inference times on this PC.",
  ],
];
export class Mind {
  readonly memory;
  history: PlayerAction[] = [];
  transitions: Record<string, TransitionCounts> = {};
  totals = { L: 0, R: 0, G: 0, E: 0 };
  trace: number[] = [];
  correct = 0;
  attempts = 0;
  feedback = "";
  lastCorrect: boolean | null = null;
  lastGuess: Side | 0 = 0;
  constructor(useHistory = false) {
    this.memory = useHistory ? loadMemory() : createEmptyMemory();
  }
  get forecast() {
    return predictNextStrike(
      this.history,
      this.totals.L,
      this.totals.R,
      this.transitions,
      this.memory,
      this.correct,
      this.attempts,
    );
  }
  get accuracy() {
    return this.attempts ? Math.round((100 * this.correct) / this.attempts) : 0;
  }
  get pattern() {
    const sequences = new Map<string, number>();
    for (let i = 2; i < this.history.length; i++) {
      const k = this.history.slice(i - 2, i + 1).join(" → ");
      sequences.set(k, (sequences.get(k) ?? 0) + 1);
    }
    const best = [...sequences].sort((a, b) => b[1] - a[1])[0];
    return best && best[1] > 1 ? best[0] + " ×" + best[1] : "No repeating trio";
  }
  add(action: PlayerAction, locked: Side | 0 = this.forecast.side) {
    const hand = action === "L" ? -1 : action === "R" ? 1 : 0;
    this.lastGuess = locked;
    this.lastCorrect = null;
    if (hand && locked) {
      this.attempts++;
      this.lastCorrect = hand === locked;
      if (this.lastCorrect) this.correct++;
      this.feedback =
        (locked === 1 ? "Right" : "Left") +
        " predicted · " +
        (this.lastCorrect ? "read" : "fooled");
    } else this.feedback = names[action] + " observed";
    recordActionTransition(this.history, action, this.transitions);
    this.history.push(action);
    if (this.history.length > 160) this.history.shift();
    this.totals[action]++;
    this.trace.push(this.forecast.confidence);
    if (this.trace.length > 40) this.trace.shift();
  }
}
export class Challenge {
  mind = new Mind();
  state: "ready" | "live" | "done" = "ready";
  end = 0;
  last = -Infinity;
  locked: Side = 1;
  guesses = 0;
  start(now: number) {
    this.mind = new Mind();
    this.state = "live";
    this.end = now + 20000;
    this.last = -Infinity;
    this.guesses = 0;
    this.lock();
  }
  private lock() {
    const m = this.mind;
    this.locked =
      m.forecast.side ||
      (m.totals.L === m.totals.R
        ? Math.random() < 0.5
          ? -1
          : 1
        : m.totals.L > m.totals.R
          ? -1
          : 1);
  }
  tick(now: number) {
    if (this.state === "live" && now >= this.end) this.state = "done";
  }
  hit(action: "L" | "R", now: number) {
    this.tick(now);
    if (this.state !== "live" || now - this.last < 230) return false;
    this.last = now;
    if (!this.mind.forecast.side) this.guesses++;
    this.mind.add(action, this.locked);
    this.lock();
    return true;
  }
}
export class Simulation {
  players: [Style, Style] = ["Aggressive", "Adaptive"];
  minds = [new Mind(), new Mind()];
  hp = [100, 100];
  turn = 0;
  attacker = 0;
  side: Side = 1;
  blocked = false;
  private blocks = [0, 0];
  status = "Reading stances";
  paused = false;
  next = 0;
  impact = 0;
  get done() {
    return this.hp.includes(0);
  }
  reset() {
    const players = this.players;
    Object.assign(this, new Simulation());
    this.players = players;
  }
  step(now: number) {
    if (this.paused || this.done) return;
    if (this.impact) {
      if (now < this.impact) return;
      this.impact = 0;
      const defender = 1 - this.attacker;
      if (!this.blocked)
        this.hp[defender] = Math.max(0, this.hp[defender] - 12);
      this.status = this.done
        ? (this.attacker ? "Marshal" : "Wanderer") + " wins"
        : (defender ? "Marshal" : "Wanderer") +
          (this.blocked ? " blocked" : " took a hit");
      return "impact";
    }
    if (now < this.next) return;
    this.attacker = this.turn++ % 2;
    const a = this.attacker,
      b = 1 - a,
      m = this.minds[b],
      att = this.players[a],
      def = this.players[b];
    const p = m.forecast;
    const count = m.totals.L + m.totals.R;
    const side: Side =
      att === "Aggressive"
        ? count % 3 === 0
          ? -1
          : 1
        : att === "Defensive"
          ? count % 2
            ? 1
            : -1
          : att === "Adaptive" && p.side
            ? p.side === 1
              ? -1
              : 1
            : Math.random() < 0.5
              ? -1
              : 1;
    const cover =
      def === "Adaptive"
        ? p.side
        : def === "Defensive"
          ? count % 2
            ? 1
            : -1
          : def === "Aggressive"
            ? 0
            : Math.random() < 0.5
              ? -1
              : 1;
    this.side = side;
    // A guard needs a turn to recover after two successive blocks.
    const pick = this.blocks[b] >= 2 ? 0 : cover;
    this.blocked = side === pick;
    this.blocks[b] = this.blocked ? this.blocks[b] + 1 : 0;
    m.add(side === 1 ? "R" : "L", pick);
    this.status =
      (a ? "Marshal" : "Wanderer") + " · " + (side === 1 ? "right" : "left");
    this.next =
      now + (att === "Aggressive" ? 720 : att === "Defensive" ? 1100 : 890);
    this.impact = now + 245;
    return "swing";
  }
}
