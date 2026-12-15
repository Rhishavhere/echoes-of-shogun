import type { PlayerAction } from "./ai-memory.ts";

// Columns follow the chapter order: Gatekeeper, Ferryman, Marshal.
const lines = {
  left: [
    "That left hand again.",
    "Always the left. Like clockwork.",
    "I know your left hand.",
  ],
  right: [
    "That right hand again.",
    "Always the right. Like clockwork.",
    "I know your right hand.",
  ],
  rhythm: [
    "One hand follows the other.",
    "Left, right. I can row to that beat.",
    "You alternate. How orderly.",
  ],
  repeat: [
    "The same pair, three times.",
    "Three turns of the same current.",
    "Three times. I know what comes next.",
  ],
  guard: [
    "How long can you hold that guard?",
    "You hide behind those hands.",
    "Your guard is becoming a habit.",
  ],
  evade: [
    "Twice you slipped past me.",
    "Slippery as a river eel.",
    "You keep slipping away.",
  ],
  change: [
    "You broke your rhythm.",
    "Ah. The current turns.",
    "A change of hand. Clever.",
  ],
  read: [
    "I saw that hand coming.",
    "I can read the current now.",
    "Two correct reads. You are predictable.",
  ],
  counter: [
    "Another counter. You waited for me.",
    "You let me lead, then strike.",
    "You have turned my timing against me.",
  ],
};
type Habit = keyof typeof lines;
export class Rival {
  text = "";
  private until = 0;
  private last = -10;
  private said = new Set<Habit>();
  private defense = "";
  private reads = 0;
  private previous = "";
  private ripostes = 0;

  getLine(time: number) {
    return time < this.until ? this.text : "";
  }
  private speak(key: Habit, chapter: number, time: number) {
    if (time - this.last < 4.6 || this.said.has(key)) return;
    this.said.add(key);
    this.last = time;
    this.until = time + 2.35;
    this.text = lines[key][chapter];
  }
  observe(
    action: PlayerAction,
    chapter: number,
    time: number,
    correct: boolean,
  ) {
    if (action === "G" || action === "E") {
      if (action === this.defense)
        this.speak(action === "G" ? "guard" : "evade", chapter, time);
      this.defense = action;
      return;
    }
    this.reads = correct ? this.reads + 1 : 0;
    const before = this.previous;
    const s = (this.previous = (before + action).slice(-6));
    if (
      (before.endsWith("RRR") && action === "L") ||
      (before.endsWith("LLL") && action === "R")
    )
      this.speak("change", chapter, time);
    else if (s.endsWith("LLL") || s.endsWith("RRR"))
      this.speak(action === "L" ? "left" : "right", chapter, time);
    else if (s === "LRLRLR" || s === "RLRLRL")
      this.speak("repeat", chapter, time);
    else if (s.endsWith("LRLR") || s.endsWith("RLRL"))
      this.speak("rhythm", chapter, time);
    else if (this.reads >= 2) this.speak("read", chapter, time);
  }
  counter(chapter: number, time: number) {
    if (++this.ripostes >= 2) this.speak("counter", chapter, time);
  }
}
