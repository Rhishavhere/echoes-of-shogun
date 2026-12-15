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
import { motionDebug, motionDebugEnabled } from "./motion-debug.ts";

export type Side = -1 | 1;
export type Phase = "menu" | "intro" | "fight" | "paused" | "end";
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
  beat = 0;
  enemySide: Side = -1;
  enemyReadReason = "alternating";
  enemyReadConfidence = 0;
  defended = -1;
  learned = 0;
  cover = 0;
  notice = "";
  fade = 0;
  impact = 0;
  sound = "";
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
  private pendingStrike: {
    side: Side;
    requestedAt: number;
    expiresAt: number;
  } | null = null;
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
  start() {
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
    Object.assign(this, new Duel(), {
      memory: retainedMemory,
      memoryPersistent: persistenceAvailable,
    });
    this.phase = "intro";
    this.updateAttackPlan(0);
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
    this.memoryPersistent = saveMemory(this.memory);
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
    if (this.canStrike()) {
      this.pendingStrike = null;
      this.beginStrike(side);
      return;
    }
    this.pendingStrike = {
      side,
      requestedAt: this.time,
      expiresAt: this.time + STRIKE_BUFFER_SECONDS,
    };
    if (motionDebugEnabled)
      motionDebug("buffer", {
        action: "queued",
        side: side === -1 ? "left" : "right",
        remainingMs: Math.round(STRIKE_BUFFER_SECONDS * 1000),
      });
  }
  private canStrike() {
    return this.attack <= 1e-6 && this.evade <= 1e-6 && this.hurt <= 1e-6;
  }
  private beginStrike(side: Side) {
    this.guard = false;
    this.side = side;
    this.attack = 0.58;
    const pred = predictNextStrike(
      this.actionHistory,
      this.left,
      this.right,
      this.roundTransitions,
      this.memory,
      this.roundReadCorrect,
      this.roundReadAttempts,
    );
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
      (pred.confidence >= LEARNING_TUNING.predictionConfidence
        ? pred.side
        : 0);
    this.cover =
      anticipated === side &&
      (this.left + this.right) % 4 !== 1 &&
      this.next > 0.25 &&
      this.recoil <= 0
        ? side
        : 0;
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
    this.sound = "swing";
  }
  dodge(side: Side | 0) {
    if (
      this.phase === "fight" &&
      this.attack <= 0 &&
      this.evade <= 0 &&
      this.hurt <= 0
    ) {
      this.direction = side;
      this.evade = 0.68;
      this.sound = "swing";
    }
  }
  event(label: string, hit: boolean) {
    this.notice = label;
    this.fade = 0.63;
    this.impact = hit ? 0.16 : 0.06;
    this.sound = hit ? "hit" : "block";
  }
  tick(dt: number, blocking: boolean) {
    if (this.phase === "intro") {
      this.time += dt;
      if (this.time >= 1.5) {
        this.phase = "fight";
        this.time = 0;
      }
      return;
    }
    if (this.phase !== "fight") return;
    this.time += dt;
    this.fade -= dt;
    this.impact -= dt;
    this.hurt -= dt;
    this.recoil -= dt;
    this.evade -= dt;
    this.guard =
      blocking && this.attack <= 0 && this.evade <= 0 && this.hurt <= 0;
    const old = this.attack;
    this.attack -= dt;
    if (old > 0.33 && this.attack <= 0.33) {
      if (this.cover) {
        this.deflections++;
        this.recordOutcome("deflected");
        this.event("Deflected", false);
      } else {
        const counter = this.beat > 0 && this.time - this.defended < 0.72;
        if (counter) this.counters++;
        this.recordOutcome(counter ? "countered" : "hit");
        this.enemy = Math.max(0, this.enemy - (counter ? 21 : 12));
        this.recoil = 0.29;
        this.hits++;
        this.event(counter ? "Counter" : "Strike", true);
      }
    }
    if (this.attack <= 0) this.cover = 0;
    if (this.pendingStrike) {
      if (this.time > this.pendingStrike.expiresAt) {
        if (motionDebugEnabled)
          motionDebug("buffer", {
            action: "expired",
            side: this.pendingStrike.side === -1 ? "left" : "right",
            waitMs: Math.round(
              (this.time - this.pendingStrike.requestedAt) * 1000,
            ),
          });
        this.pendingStrike = null;
      } else if (this.canStrike()) {
        const { side, requestedAt } = this.pendingStrike;
        this.pendingStrike = null;
        this.beginStrike(side);
        if (motionDebugEnabled)
          motionDebug("buffer", {
            action: "executed",
            side: side === -1 ? "left" : "right",
            waitMs: Math.round((this.time - requestedAt) * 1000),
          });
      }
    }
    this.next -= dt;
    if (this.next <= 0 && this.enemy) {
      if (this.evade > 0.17) {
        this.defended = this.time;
        this.dodges++;
        this.recordAction("E");
        this.recordOutcome("evaded");
        if (this.direction === -1) this.dodgeLeft++;
        else if (this.direction === 1) this.dodgeRight++;
        else this.dodgeCenter++;
        this.event("Evaded", false);
      } else if (this.guard) {
        this.defended = this.time;
        this.guards++;
        this.recordAction("G");
        this.recordOutcome("guarded");
        this.event("Guarded", false);
      } else {
        this.hp = Math.max(0, this.hp - 20);
        this.recordOutcome("taken");
        this.hurt = 0.34;
        this.attack = 0;
        this.cover = 0;
        this.event("Hit", true);
      }
      const attackIndex = this.beat++;
      this.next = nextAttackInterval(
        attackIndex,
        this.memory,
        this.guards,
        this.counters,
        this.dodges,
        this.beat,
      );
      this.updateAttackPlan(this.beat);
    }
    if (!this.hp || !this.enemy) {
      this.phase = "end";
      this.recordBattle(this.hp > 0);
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
