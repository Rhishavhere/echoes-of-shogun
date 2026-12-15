import { balance, type Run } from "./gauntlet.ts";
import { Rival } from "./rival.ts";
import {
  commitBattleToMemory,
  createEmptyMemory,
  decayForNewBattle,
  describeFavoriteMoves,
  LEARNING_TUNING,
  loadMemory,
  memoryStorageAvailable,
  nextAttackInterval,
  predictNextStrike,
  recordActionTransition,
  saveMemory,
  selectAttackSide,
  type ActionCounts,
  type CombatOutcome,
  type GuardianMemory,
  type OutcomeCounts,
  type PlayerAction,
  type StrikePrediction,
  type TransitionCounts,
} from "./ai-memory.ts";
import { motionDebug, motionDebugEnabled } from "../motion/motion-debug.ts";

export type Side = -1 | 1;
export type CombatResult =
  | "Strike"
  | "Counter"
  | "Deflected"
  | "Guarded"
  | "Perfect guard"
  | "Evaded"
  | "Clipped"
  | "Hit";
export type Feedback = CombatResult | "Swing" | "Raise" | "Dodge";
export type Phase =
  "travel" | "menu" | "intro" | "view" | "fight" | "paused" | "end";
export const STRIKE_BUFFER_SECONDS = 0.12;

const emptyActions = (): ActionCounts => ({
  left: 0,
  right: 0,
  guard: 0,
  evade: 0,
});
const emptyOutcomes = (): OutcomeCounts => ({
  hit: 0,
  guarded: 0,
  deflected: 0,
  countered: 0,
  evaded: 0,
  taken: 0,
});
export class Duel {
  phase: Phase = "menu";
  hp = 100;
  enemy = 100;
  time = 0;
  left = 0;
  right = 0;
  hits = 0;
  guards = 0;
  perfectGuards = 0;
  chain = 0;
  bestChain = 0;
  lastHit = -10;
  lastHand: Side | 0 = 0;
  guardAt = -10;
  dodgeAt = -10;
  reactions: number[] = [];
  impactPower = 0;
  story = false;
  run: Run | null = null;
  rules: ReturnType<typeof balance> | null = null;
  get won() {
    return this.hp > 0 && this.enemy === 0;
  }
  private readCredit = 0;
  leaveRun() {
    if (this.run)
      Object.assign(this, new Duel(), { onFeedback: this.onFeedback });
  }
  retries = 0;
  private lastDeflected = false;
  get assisted() {
    return this.story && this.retries >= 2;
  }
  private damage(counter: boolean) {
    if (this.rules)
      return (
        this.rules.damage + (counter ? 5 : 0) + Math.min(2, this.chain - 1)
      );
    if (!this.story) return (counter ? 21 : 12) + (2 - this.chapter) * 3;
    const base = [14, 10, 8][this.chapter];
    return (
      base +
      (counter ? 6 : 0) +
      Math.min(2, this.chain - 1) +
      (this.assisted ? 2 : 0)
    );
  }
  askView = false;
  secondWind = false;
  phaseCue = 0;
  readonly rival = new Rival();
  get accuracy() {
    return this.left + this.right
      ? Math.round((this.hits * 100) / (this.left + this.right))
      : 0;
  }
  get reactionMs() {
    return this.reactions.length
      ? Math.round(
          (this.reactions.reduce((a, b) => a + b, 0) * 1000) /
            this.reactions.length,
        )
      : null;
  }
  private response(at: number) {
    const delay = 0.67 - (this.time - at);
    if (delay >= 0 && delay <= 0.67) this.reactions.push(delay);
  }
  get rank() {
    const defense = (this.guards + this.dodges) / Math.max(this.beat, 1);
    const score = this.accuracy * 0.45 + defense * 35 + this.hp * 0.2;
    return !this.hp
      ? "D"
      : score >= 90
        ? "S"
        : score >= 75
          ? "A"
          : score >= 55
            ? "B"
            : "C";
  }
  get readScore() {
    return [this.roundReadCorrect, this.roundReadAttempts];
  }
  get forecast() {
    return predictNextStrike(
      this.actionHistory,
      this.left,
      this.right,
      this.roundTransitions,
      this.memory,
      this.roundReadCorrect,
      this.roundReadAttempts,
    );
  }
  dodges = 0;
  counters = 0;
  deflections = 0;
  pattern: Side[] = [];
  side: Side = 1;
  attack = 0;
  hurt = 0;
  recoil = 0;
  guard = false;
  evade = 0;
  direction = 1;
  next = 2;
  chapter = 2;
  swing = 0;
  swingSide: Side = -1;
  beat = 0;
  enemySide: Side = -1;
  enemyReadReason = "alternating";
  enemyReadConfidence = 0;
  defended = -1;
  private counterWindow = 0.72;
  learned = 0;
  cover = 0;
  notice = "";
  fade = 0;
  impact = 0;
  practiceMode = false;
  onFeedback?: (action: Feedback, side: Side) => void;
  sound = "";
  private soundQueue: string[] = [];
  memory: GuardianMemory = loadMemory();
  memoryPersistent = memoryStorageAvailable();
  actionHistory: PlayerAction[] = [];
  actions: ActionCounts = emptyActions();
  outcomes: OutcomeCounts = emptyOutcomes();
  prediction: StrikePrediction = {
    side: 0,
    confidence: 0,
    reason: "none",
    patternLabel: "",
  };
  private roundTransitions: Record<string, TransitionCounts> = {};
  private roundReadCorrect = 0;
  private roundReadAttempts = 0;
  private dodgeLeft = 0;
  private dodgeRight = 0;
  private dodgeCenter = 0;
  private battleRecorded = false;
  private pendingAction:
    | { kind: "strike"; side: Side; requestedAt: number; expiresAt: number }
    | { kind: "dodge"; side: Side | 0; requestedAt: number; expiresAt: number }
    | null = null;
  get bias(): Side | 0 {
    const sum = this.pattern.reduce<number>((a, b) => a + b, 0);
    if (Math.abs(sum) < 3) return 0;
    return sum > 0 ? 1 : -1;
  }
  get anticipatedSide(): Side | 0 {
    return (
      this.bias ||
      (this.prediction.confidence >= LEARNING_TUNING.predictionConfidence
        ? this.prediction.side
        : 0)
    );
  }
  get readReason(): string {
    if (
      this.prediction.confidence >= LEARNING_TUNING.predictionConfidence &&
      this.prediction.patternLabel
    ) {
      return `${this.prediction.reason} · ${this.prediction.patternLabel} · ${Math.round(
        this.prediction.confidence * 100,
      )}%`;
    }
    if (this.bias !== 0) {
      const favored = this.pattern.filter((side) => side === this.bias).length;
      return `hand habit · ${Math.round(
        (favored / Math.max(1, this.pattern.length)) * 100,
      )}%`;
    }
    return "";
  }
  get favoriteMove(): string {
    return describeFavoriteMoves(
      this.memory,
      this.left,
      this.right,
      this.roundTransitions,
    );
  }
  get battlesFought(): number {
    return this.memory.battles;
  }
  resetMemory() {
    this.memory = createEmptyMemory();
    this.memoryPersistent = saveMemory(this.memory);
  }
  start(run: Run | null = null, carry = false) {
    if (run) {
      const memory =
        carry && this.run
          ? decayForNewBattle(this.memory)
          : createEmptyMemory();
      const rules = balance(run);
      Object.assign(this, new Duel(), {
        onFeedback: this.onFeedback,
        run,
        rules,
        memory,
        memoryPersistent: false,
        next: rules.opening,
        phase: "intro",
      });
      this.updateAttackPlan(0);
      return;
    }
    this.leaveRun();
    const hadActivity = this.left + this.right + this.beat > 0;
    if (hadActivity && !this.battleRecorded) {
      this.recordBattle(undefined);
    }
    const shouldDecay = this.battleRecorded || hadActivity;
    const retainedMemory = shouldDecay
      ? decayForNewBattle(this.memory)
      : this.memory;
    const persistenceAvailable = shouldDecay
      ? saveMemory(retainedMemory)
      : this.memoryPersistent;
    const keepPractice = this.practiceMode;
    const onFeedback = this.onFeedback;
    Object.assign(this, new Duel(), {
      memory: retainedMemory,
      memoryPersistent: persistenceAvailable,
      practiceMode: keepPractice,
      onFeedback,
    });
    this.phase = "intro";
    this.updateAttackPlan(0);
  }
  consumeSounds(): string[] {
    if (!this.soundQueue.length && !this.sound) return [];
    const list = this.soundQueue.length
      ? this.soundQueue.splice(0)
      : [this.sound];
    this.sound = "";
    return list;
  }
  private pushSound(name: string) {
    this.sound = name;
    this.soundQueue.push(name);
  }
  private recordBattle(playerWon: boolean | undefined) {
    if (this.battleRecorded) return;
    this.battleRecorded = true;
    commitBattleToMemory(this.memory, {
      left: this.left,
      right: this.right,
      transitions: this.roundTransitions,
      actions: this.actions,
      outcomes: this.outcomes,
      guards: this.guards,
      dodgeLeft: this.dodgeLeft,
      dodgeRight: this.dodgeRight,
      dodgeCenter: this.dodgeCenter,
      counters: this.counters,
      attacksFaced: this.beat,
      readCorrect: this.roundReadCorrect,
      readAttempts: this.roundReadAttempts,
      playerWon,
    });
    if (!this.run) this.memoryPersistent = saveMemory(this.memory);
  }

  private recordAction(action: PlayerAction) {
    recordActionTransition(this.actionHistory, action, this.roundTransitions);
    this.actionHistory.push(action);
    if (this.actionHistory.length > 32) this.actionHistory.shift();
    const key =
      action === "L"
        ? "left"
        : action === "R"
          ? "right"
          : action === "G"
            ? "guard"
            : "evade";
    this.actions[key]++;
    if (!this.practiceMode)
      this.rival.observe(
        action,
        this.chapter,
        this.time,
        this.prediction.confidence >= LEARNING_TUNING.predictionConfidence &&
          this.prediction.side === (action === "L" ? -1 : 1),
      );
  }

  private recordOutcome(outcome: CombatOutcome) {
    this.outcomes[outcome]++;
  }

  private updateAttackPlan(beatIndex: number) {
    const read = selectAttackSide(
      beatIndex,
      this.memory,
      this.dodgeLeft,
      this.dodgeRight,
    );
    this.enemySide = read.side;
    this.enemyReadConfidence = read.confidence;
    this.enemyReadReason =
      read.reason === "alternating"
        ? read.reason
        : `${read.reason} · ${Math.round(read.confidence * 100)}%`;
  }
  strike(side: Side) {
    if (this.phase !== "fight") return;
    if (this.canAct()) {
      this.pendingAction = null;
      this.beginStrike(side);
      return;
    }
    this.pendingAction = {
      kind: "strike",
      side,
      requestedAt: this.time,
      expiresAt: this.time + STRIKE_BUFFER_SECONDS,
    };
    if (motionDebugEnabled)
      motionDebug("buffer", {
        action: "queued",
        kind: "strike",
        side: side === -1 ? "left" : "right",
        remainingMs: Math.round(STRIKE_BUFFER_SECONDS * 1000),
      });
  }
  private canAct() {
    return this.attack <= 1e-6 && this.evade <= 1e-6 && this.hurt <= 1e-6;
  }
  private beginStrike(side: Side) {
    this.guard = false;
    this.side = side;
    this.attack = 0.58;
    const pred = this.forecast;
    this.prediction = pred;
    if (
      pred.side !== 0 &&
      pred.confidence >= LEARNING_TUNING.predictionConfidence
    ) {
      this.roundReadAttempts++;
      if (pred.side === side) this.roundReadCorrect++;
    }
    if (side === 1) this.right++;
    else this.left++;
    const anticipated =
      this.bias ||
      (pred.confidence >= LEARNING_TUNING.predictionConfidence ? pred.side : 0);
    if (this.rules && anticipated === side)
      this.readCredit = Math.min(1.99, this.readCredit + this.rules.readRate);
    const canCover = this.rules
      ? this.readCredit >= 1
      : (!this.story || !this.lastDeflected) &&
        (this.chapter === 2 ||
          (this.left + this.right) % (4 - this.chapter) === 0) &&
        (this.left + this.right) % 4 !== 1;
    this.cover =
      this.time - this.defended > 0.32 &&
      anticipated === side &&
      canCover &&
      this.next > 0.25 &&
      this.recoil <= 0
        ? side
        : 0;
    if (this.rules && this.cover) this.readCredit--;
    this.recordAction(side === -1 ? "L" : "R");
    this.pattern.push(side);
    if (this.pattern.length > 5) this.pattern.shift();
    if (this.bias) this.learned = this.bias;
    else if (
      pred.confidence >= LEARNING_TUNING.predictionConfidence &&
      pred.side !== 0
    ) {
      this.learned = pred.side;
    }
    this.pushSound("swing");
    this.onFeedback?.("Swing", side);
  }
  dodge(side: Side | 0) {
    if (this.phase !== "fight") return;
    if (this.canAct()) {
      this.pendingAction = null;
      this.beginDodge(side);
      return;
    }
    this.pendingAction = {
      kind: "dodge",
      side,
      requestedAt: this.time,
      expiresAt: this.time + STRIKE_BUFFER_SECONDS,
    };
    if (motionDebugEnabled)
      motionDebug("buffer", {
        action: "queued",
        kind: "dodge",
        side: side === -1 ? "left" : side === 1 ? "right" : "center",
        remainingMs: Math.round(STRIKE_BUFFER_SECONDS * 1000),
      });
  }
  private beginDodge(side: Side | 0) {
    this.guard = false;
    this.dodgeAt = this.time;
    this.direction = side;
    this.evade = 0.68;
    if (this.practiceMode) this.onFeedback?.("Dodge", this.side);
    this.pushSound("swing");
  }
  event(label: CombatResult, hit: boolean) {
    this.onFeedback?.(label, this.side);
    this.notice = label;
    this.fade = 0.63;
    this.impactPower =
      label === "Counter"
        ? 1.5
        : label === "Perfect guard"
          ? 1.2
          : label === "Strike"
            ? 1
            : hit
              ? 0.78
              : 0.4;
    this.impact = hit ? 0.16 : 0.06;
    this.pushSound(hit ? "hit" : "block");
  }
  tick(dt: number, blocking: boolean) {
    if (this.phase === "intro") {
      this.time += dt;
      if (this.time >= (this.story ? 2.8 : 1.5)) {
        this.phase = this.askView ? "view" : "fight";
        this.askView = false;
        this.time = 0;
      }
      return;
    }
    if (this.phase !== "fight") return;
    this.phaseCue = Math.max(0, this.phaseCue - dt);
    this.time += dt;
    this.swing = Math.max(0, this.swing - dt);
    this.fade = Math.max(0, this.fade - dt);
    this.impact = Math.max(0, this.impact - dt);
    this.hurt = Math.max(0, this.hurt - dt);
    this.recoil = Math.max(0, this.recoil - dt);
    this.evade = Math.max(0, this.evade - dt);
    if (
      this.pendingAction?.kind === "dodge" &&
      this.attack <= 0.24 &&
      this.next < 0.52 &&
      this.time <= this.pendingAction.expiresAt
    )
      this.attack = 0;
    const wasGuarding = this.guard;
    this.guard =
      blocking && this.attack <= 0.24 && this.evade <= 0 && this.hurt <= 0;
    if (this.guard && !wasGuarding) {
      this.guardAt = this.time;
      this.onFeedback?.("Raise", this.side);
    }
    const old = this.attack;
    this.attack = Math.max(0, this.attack - dt);
    if (!this.practiceMode && old > 0.33 && this.attack <= 0.33) {
      this.lastDeflected = !!this.cover;
      if (this.cover) {
        this.chain = 0;
        this.deflections++;
        this.recordOutcome("deflected");
        this.event("Deflected", false);
      } else {
        const counter =
          this.beat > 0 && this.time - this.defended < this.counterWindow;
        if (counter) {
          this.counters++;
          this.rival.counter(this.chapter, this.time);
        }
        this.chain =
          this.time - this.lastHit < 1.45 && this.lastHand !== this.side
            ? this.chain + 1
            : 1;
        this.lastHit = this.time;
        this.lastHand = this.side;
        this.bestChain = Math.max(this.bestChain, this.chain);
        this.recordOutcome(counter ? "countered" : "hit");
        this.enemy = Math.max(0, this.enemy - this.damage(counter));
        if (
          this.story &&
          this.chapter === 2 &&
          this.enemy > 0 &&
          this.enemy <= 50 &&
          !this.secondWind
        ) {
          this.secondWind = true;
          this.phaseCue = 1.8;
          this.next = Math.max(1.35, this.next);
          this.pushSound("phase");
        }
        this.recoil = counter ? 0.4 : 0.29;
        this.hits++;
        this.event(counter ? "Counter" : "Strike", true);
      }
    }
    if (this.attack <= 0) this.cover = 0;
    if (this.pendingAction) {
      if (this.time > this.pendingAction.expiresAt) {
        if (motionDebugEnabled)
          motionDebug("buffer", {
            action: "expired",
            kind: this.pendingAction.kind,
            side:
              this.pendingAction.side === -1
                ? "left"
                : this.pendingAction.side === 1
                  ? "right"
                  : "center",
            waitMs: Math.round(
              (this.time - this.pendingAction.requestedAt) * 1000,
            ),
          });
        this.pendingAction = null;
      } else if (this.canAct()) {
        const pending = this.pendingAction;
        this.pendingAction = null;
        if (pending.kind === "strike") this.beginStrike(pending.side);
        else this.beginDodge(pending.side);
        if (motionDebugEnabled)
          motionDebug("buffer", {
            action: "executed",
            kind: pending.kind,
            side:
              pending.side === -1
                ? "left"
                : pending.side === 1
                  ? "right"
                  : "center",
            waitMs: Math.round((this.time - pending.requestedAt) * 1000),
          });
      }
    }
    if (this.practiceMode) return;
    this.next -= dt;
    if (this.next <= 0 && this.enemy) {
      const cleanEvade =
        this.evade > 0.17 &&
        (this.direction === 0 || this.direction !== this.enemySide);
      const clippedEvade =
        this.evade > 0.17 && this.direction === this.enemySide;
      if (cleanEvade) {
        this.defended = this.time;
        this.counterWindow = 0.72;
        this.response(this.dodgeAt);
        this.dodges++;
        this.recordAction("E");
        this.recordOutcome("evaded");
        if (this.direction === -1) this.dodgeLeft++;
        else if (this.direction === 1) this.dodgeRight++;
        else this.dodgeCenter++;
        this.event("Evaded", false);
      } else if (clippedEvade) {
        this.chain = 0;
        this.hp = Math.max(
          0,
          this.hp - (this.rules ? Math.ceil(this.rules.taken * 0.7) : 10),
        );
        this.recordOutcome("taken");
        this.hurt = 0.24;
        this.evade = 0;
        this.event("Clipped", true);
      } else if (this.guard) {
        this.defended = this.time;
        this.counterWindow = 0.72;
        this.guards++;
        this.recordAction("G");
        this.recordOutcome("guarded");
        this.response(this.guardAt);
        const perfect = this.time - this.guardAt <= 0.16;
        if (!perfect && this.rules)
          this.hp = Math.max(0, this.hp - this.rules.chip);
        if (perfect) {
          this.perfectGuards++;
          this.counterWindow = 1.05;
          this.recoil = 0.25;
        }
        this.event(perfect ? "Perfect guard" : "Guarded", false);
      } else {
        this.chain = 0;
        const damage = this.rules
          ? this.rules.taken
          : this.story
            ? [11, 13, 16][this.chapter]
            : [11, 15, 20][this.chapter];
        this.hp = Math.max(0, this.hp - damage + (this.assisted ? 3 : 0));
        this.recordOutcome("taken");
        this.hurt = 0.34;
        this.attack = 0;
        this.cover = 0;
        this.event("Hit", true);
      }
      this.swing = 0.22;
      this.swingSide = this.enemySide;
      const attackIndex = this.beat++;
      this.next =
        (2 - this.chapter) * 0.23 +
        nextAttackInterval(
          attackIndex,
          this.memory,
          this.guards,
          this.counters,
          this.dodges,
          this.beat,
        );
      if (this.story) {
        if (this.chapter === 0) this.next += 0.3;
        if (this.chapter === 1 && this.beat % 3 === 1) this.next = 1.05;
        if (this.secondWind) this.next = Math.max(1.02, this.next * 0.7);
        if (this.assisted) this.next += 0.24;
        if (this.notice === "Perfect guard") this.next += 0.45;
      }
      if (this.rules) {
        this.next = Math.max(0.94, this.next * this.rules.tempo);
        if (this.notice === "Perfect guard") this.next += 0.32;
      }
      this.updateAttackPlan(this.beat);
    }
    if (!this.hp || !this.enemy) {
      this.phase = "end";
      this.recordBattle(this.won);
    }
  }
  get advice() {
    if (this.prediction.reason === "combo" && this.prediction.patternLabel) {
      return (
        "Break your " +
        this.prediction.patternLabel +
        " rhythm. The guardian started reading that combo."
      );
    }
    if (this.learned && this.anticipatedSide)
      return (
        "Alternate hands. The guardian learned to watch your " +
        (this.anticipatedSide === 1 ? "right" : "left") +
        " side."
      );
    if (!this.hits)
      return "Wait for the warning, guard, then strike as the guardian pulls back.";
    if (this.beat > this.guards + this.dodges)
      return "Return to guard sooner. Leave room for recovery between strikes.";
    return "Keep that timing. Try slipping the next blow and answering with the opposite hand.";
  }
}
