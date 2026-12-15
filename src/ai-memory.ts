import type { Side } from "./duel.ts";

export type PlayerAction = "L" | "R" | "G" | "E";
export type CombatOutcome =
  "hit" | "guarded" | "deflected" | "countered" | "evaded" | "taken";

export interface ActionCounts {
  left: number;
  right: number;
  guard: number;
  evade: number;
}

export interface OutcomeCounts {
  hit: number;
  guarded: number;
  deflected: number;
  countered: number;
  evaded: number;
  taken: number;
}

export type TransitionCounts = ActionCounts;

export interface GuardianMemory {
  version: 1;
  battles: number;
  wins: number;
  losses: number;
  leftCount: number;
  rightCount: number;
  transitions: Record<string, TransitionCounts>;
  guardCount: number;
  dodgeLeftCount: number;
  dodgeRightCount: number;
  dodgeCenterCount: number;
  counterCount: number;
  totalAttacksFaced: number;
  actions: ActionCounts;
  outcomes: OutcomeCounts;
  readCorrect: number;
  readAttempts: number;
}

export type PredictionReason =
  "combo" | "sequence" | "habit" | "prior" | "none";

export interface StrikePrediction {
  side: Side | 0;
  confidence: number;
  reason: PredictionReason;
  patternLabel: string;
}

export interface MemoryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const MEMORY_STORAGE_KEY = "echoes-of-shogun:guardian-memory:v1";
export const LEARNING_TUNING = Object.freeze({
  battleDecay: 0.78,
  liveWeight: 1.6,
  priorWeightStart: 0.85,
  priorWeightFloor: 0.25,
  comboEvidence: 2.2,
  followupEvidence: 3.2,
  sideHabitEvidence: 3.5,
  predictionConfidence: 0.66,
  readFeedbackStrength: 0.5,
  evadeReadEvidence: 2.5,
  evadeReadConfidence: 0.65,
  guardTempoThreshold: 0.55,
  evadeTempoThreshold: 0.5,
  counterTempoThreshold: 0.25,
});

const ACTION_FIELDS = ["left", "right", "guard", "evade"] as const;
const OUTCOME_FIELDS = [
  "hit",
  "guarded",
  "deflected",
  "countered",
  "evaded",
  "taken",
] as const;
const TOKEN = /^(?:L|R|G|E)(?:→(?:L|R|G|E)){0,2}$/;
const BASE_BEATS = [2.2, 1.75, 2.45, 1.9];
const MAX_STORED_COUNT = 1_000_000;

export function createEmptyMemory(): GuardianMemory {
  return {
    version: 1,
    battles: 0,
    wins: 0,
    losses: 0,
    leftCount: 0,
    rightCount: 0,
    transitions: {},
    guardCount: 0,
    dodgeLeftCount: 0,
    dodgeRightCount: 0,
    dodgeCenterCount: 0,
    counterCount: 0,
    totalAttacksFaced: 0,
    actions: { left: 0, right: 0, guard: 0, evade: 0 },
    outcomes: {
      hit: 0,
      guarded: 0,
      deflected: 0,
      countered: 0,
      evaded: 0,
      taken: 0,
    },
    readCorrect: 0,
    readAttempts: 0,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonNegative(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(MAX_STORED_COUNT, Math.max(0, value))
    : 0;
}

function actionsFrom(value: unknown): ActionCounts {
  const source = isRecord(value) ? value : {};
  return {
    left: nonNegative(source.left),
    right: nonNegative(source.right),
    guard: nonNegative(source.guard),
    evade: nonNegative(source.evade),
  };
}

function outcomesFrom(value: unknown): OutcomeCounts {
  const source = isRecord(value) ? value : {};
  return {
    hit: nonNegative(source.hit),
    guarded: nonNegative(source.guarded),
    deflected: nonNegative(source.deflected),
    countered: nonNegative(source.countered),
    evaded: nonNegative(source.evaded),
    taken: nonNegative(source.taken),
  };
}

function resolveStorage(): MemoryStorage | null {
  try {
    const storage = globalThis.localStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}

export function memoryStorageAvailable(
  storage: MemoryStorage | null = resolveStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.getItem(MEMORY_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

function normalizeMemory(value: unknown): GuardianMemory {
  const empty = createEmptyMemory();
  if (!isRecord(value) || value.version !== 1) return empty;

  const transitions: Record<string, TransitionCounts> = {};
  if (isRecord(value.transitions)) {
    for (const [key, entry] of Object.entries(value.transitions)) {
      if (!TOKEN.test(key) || !isRecord(entry)) continue;
      const counts = actionsFrom(entry);
      if (ACTION_FIELDS.some((field) => counts[field] > 0))
        transitions[key] = counts;
    }
  }

  const actions = actionsFrom(value.actions);
  const outcomes = outcomesFrom(value.outcomes);
  const readAttempts = nonNegative(value.readAttempts);

  return {
    ...empty,
    battles: Math.floor(nonNegative(value.battles)),
    wins: Math.floor(nonNegative(value.wins)),
    losses: Math.floor(nonNegative(value.losses)),
    leftCount: nonNegative(value.leftCount),
    rightCount: nonNegative(value.rightCount),
    transitions,
    guardCount: nonNegative(value.guardCount),
    dodgeLeftCount: nonNegative(value.dodgeLeftCount),
    dodgeRightCount: nonNegative(value.dodgeRightCount),
    dodgeCenterCount: nonNegative(value.dodgeCenterCount),
    counterCount: nonNegative(value.counterCount),
    totalAttacksFaced: nonNegative(value.totalAttacksFaced),
    actions,
    outcomes,
    readAttempts,
    readCorrect: Math.min(readAttempts, nonNegative(value.readCorrect)),
  };
}

export function loadMemory(
  storageKey = MEMORY_STORAGE_KEY,
  storage: MemoryStorage | null = resolveStorage(),
): GuardianMemory {
  if (!storage) return createEmptyMemory();
  try {
    const raw = storage.getItem(storageKey);
    return raw ? normalizeMemory(JSON.parse(raw)) : createEmptyMemory();
  } catch {
    return createEmptyMemory();
  }
}

export function saveMemory(
  memory: GuardianMemory,
  storageKey = MEMORY_STORAGE_KEY,
  storage: MemoryStorage | null = resolveStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(storageKey, JSON.stringify(memory));
    return true;
  } catch {
    return false;
  }
}

export function decayForNewBattle(
  memory: GuardianMemory,
  factor = LEARNING_TUNING.battleDecay,
): GuardianMemory {
  const decay = Number.isFinite(factor)
    ? Math.max(0, Math.min(1, factor))
    : LEARNING_TUNING.battleDecay;
  for (const key of [
    "leftCount",
    "rightCount",
    "guardCount",
    "dodgeLeftCount",
    "dodgeRightCount",
    "dodgeCenterCount",
    "counterCount",
    "totalAttacksFaced",
    "readCorrect",
    "readAttempts",
  ] as const)
    memory[key] *= decay;
  for (const field of ACTION_FIELDS) memory.actions[field] *= decay;
  for (const field of OUTCOME_FIELDS) memory.outcomes[field] *= decay;

  for (const key of Object.keys(memory.transitions)) {
    const entry = memory.transitions[key];
    for (const field of ACTION_FIELDS) entry[field] *= decay;
    if (ACTION_FIELDS.reduce((sum, field) => sum + entry[field], 0) < 0.15)
      delete memory.transitions[key];
  }
  return memory;
}

export function sideToken(side: Side): "L" | "R" {
  return side === -1 ? "L" : "R";
}

function actionToken(action: PlayerAction | Side): PlayerAction {
  return typeof action === "number" ? sideToken(action) : action;
}

export function contextKeys(history: Array<PlayerAction | Side>): string[] {
  const tokens = history.map(actionToken);
  const keys: string[] = [];
  for (const length of [3, 2, 1]) {
    if (tokens.length >= length) keys.push(tokens.slice(-length).join("→"));
  }
  return keys;
}

export function recordActionTransition(
  history: PlayerAction[],
  nextAction: PlayerAction,
  transitions: Record<string, TransitionCounts>,
): void {
  for (const key of contextKeys(history)) {
    const counts = (transitions[key] ??= {
      left: 0,
      right: 0,
      guard: 0,
      evade: 0,
    });
    const field =
      nextAction === "L"
        ? "left"
        : nextAction === "R"
          ? "right"
          : nextAction === "G"
            ? "guard"
            : "evade";
    counts[field]++;
  }
}

export function recordStrikeTransition(
  history: Side[],
  nextSide: Side,
  transitions: Record<string, TransitionCounts>,
): void {
  recordActionTransition(
    history.map(sideToken),
    sideToken(nextSide),
    transitions,
  );
}

export function commitBattleToMemory(
  memory: GuardianMemory,
  round: {
    left: number;
    right: number;
    transitions: Record<string, TransitionCounts>;
    actions?: ActionCounts;
    outcomes?: OutcomeCounts;
    guards: number;
    dodgeLeft: number;
    dodgeRight: number;
    dodgeCenter: number;
    counters: number;
    attacksFaced: number;
    readCorrect?: number;
    readAttempts?: number;
    playerWon?: boolean;
  },
): void {
  memory.battles++;
  if (round.playerWon === true) memory.losses++;
  else if (round.playerWon === false) memory.wins++;

  memory.leftCount += round.left;
  memory.rightCount += round.right;
  memory.guardCount += round.guards;
  memory.dodgeLeftCount += round.dodgeLeft;
  memory.dodgeRightCount += round.dodgeRight;
  memory.dodgeCenterCount += round.dodgeCenter;
  memory.counterCount += round.counters;
  memory.totalAttacksFaced += round.attacksFaced;
  memory.readCorrect += round.readCorrect ?? 0;
  memory.readAttempts += round.readAttempts ?? 0;

  for (const field of ACTION_FIELDS)
    memory.actions[field] += round.actions?.[field] ?? 0;
  for (const field of OUTCOME_FIELDS)
    memory.outcomes[field] += round.outcomes?.[field] ?? 0;
  for (const [key, counts] of Object.entries(round.transitions)) {
    if (!TOKEN.test(key)) continue;
    const entry = (memory.transitions[key] ??= {
      left: 0,
      right: 0,
      guard: 0,
      evade: 0,
    });
    for (const field of ACTION_FIELDS) entry[field] += counts[field] ?? 0;
  }
}

function scoreTransition(
  roundEntry: TransitionCounts | undefined,
  longEntry: TransitionCounts | undefined,
  roundWeight: number,
  longWeight: number,
): { side: Side | 0; confidence: number; totalEvidence: number } {
  const left =
      (roundEntry?.left ?? 0) * roundWeight +
      (longEntry?.left ?? 0) * longWeight,
    right =
      (roundEntry?.right ?? 0) * roundWeight +
      (longEntry?.right ?? 0) * longWeight;
  const total = left + right;
  if (total <= 0) return { side: 0, confidence: 0, totalEvidence: 0 };
  const side: Side = right >= left ? 1 : -1;
  return {
    side,
    confidence: Math.max(left, right) / total,
    totalEvidence: total,
  };
}

function feedbackScale(
  memory: GuardianMemory,
  roundCorrect: number,
  roundAttempts: number,
  roundWeight: number,
  longWeight: number,
) {
  const attempts =
      roundAttempts * roundWeight + memory.readAttempts * longWeight,
    correct = roundCorrect * roundWeight + memory.readCorrect * longWeight,
    accuracy = (correct + 2) / (attempts + 4);
  return 1 + (accuracy - 0.5) * LEARNING_TUNING.readFeedbackStrength;
}

export function predictNextStrike(
  history: PlayerAction[],
  roundLeft: number,
  roundRight: number,
  roundTransitions: Record<string, TransitionCounts>,
  memory: GuardianMemory,
  roundReadCorrect = 0,
  roundReadAttempts = 0,
): StrikePrediction {
  const roundTotal = roundLeft + roundRight;
  const longWeight = Math.max(
    LEARNING_TUNING.priorWeightFloor,
    LEARNING_TUNING.priorWeightStart - roundTotal * 0.05,
  );
  const roundWeight = LEARNING_TUNING.liveWeight;
  const reliability = feedbackScale(
    memory,
    roundReadCorrect,
    roundReadAttempts,
    roundWeight,
    longWeight,
  );
  for (const length of [3, 2, 1] as const) {
    if (history.length < length) continue;
    const key = history.slice(-length).join("→");
    const scored = scoreTransition(
      roundTransitions[key],
      memory.transitions[key],
      roundWeight,
      longWeight,
    );
    const minimumEvidence =
      length === 1
        ? LEARNING_TUNING.followupEvidence
        : LEARNING_TUNING.comboEvidence;
    const confidence = Math.min(1, scored.confidence * reliability);
    if (
      scored.totalEvidence >= minimumEvidence &&
      confidence >= LEARNING_TUNING.predictionConfidence
    ) {
      if (scored.side === 0) continue;
      return {
        side: scored.side,
        confidence,
        reason: length === 3 ? "combo" : length === 2 ? "sequence" : "sequence",
        patternLabel: `${key}→${sideToken(scored.side)}`,
      };
    }
  }

  const liveLeft = roundLeft * roundWeight + memory.leftCount * longWeight,
    liveRight = roundRight * roundWeight + memory.rightCount * longWeight,
    total = liveLeft + liveRight;
  if (total >= LEARNING_TUNING.sideHabitEvidence) {
    const ratio = Math.max(liveLeft, liveRight) / total,
      confidence = Math.min(1, ratio * reliability);
    if (confidence >= LEARNING_TUNING.predictionConfidence) {
      const side: Side = liveRight >= liveLeft ? 1 : -1;
      return {
        side,
        confidence,
        reason: roundTotal >= 3 ? "habit" : "prior",
        patternLabel: side === 1 ? "Right-hand favorite" : "Left-hand favorite",
      };
    }
  }

  return { side: 0, confidence: 0, reason: "none", patternLabel: "" };
}

export function describeFavoriteMoves(
  memory: GuardianMemory,
  roundLeft: number,
  roundRight: number,
  roundTransitions: Record<string, TransitionCounts>,
): string {
  const totalLeft = roundLeft + memory.leftCount,
    totalRight = roundRight + memory.rightCount,
    total = totalLeft + totalRight;
  if (total < 2) return "";

  let bestCombo = "",
    bestScore = 0;
  const allKeys = new Set([
    ...Object.keys(roundTransitions),
    ...Object.keys(memory.transitions),
  ]);
  for (const key of allKeys) {
    if (!key.includes("→")) continue;
    const round = roundTransitions[key],
      prior = memory.transitions[key],
      left = (round?.left ?? 0) * 1.5 + (prior?.left ?? 0),
      right = (round?.right ?? 0) * 1.5 + (prior?.right ?? 0),
      score = Math.max(left, right);
    if (score >= 2 && score > bestScore) {
      bestScore = score;
      bestCombo = `${key}→${right >= left ? "R" : "L"}`;
    }
  }

  const parts: string[] = [];
  if (total >= 3) {
    const percentage = Math.round(
      (Math.max(totalLeft, totalRight) / total) * 100,
    );
    if (percentage >= 60)
      parts.push(
        `${totalRight >= totalLeft ? "Right" : "Left"} hand (${percentage}%)`,
      );
  }
  if (bestCombo) parts.push(`Combo ${bestCombo}`);
  if (memory.totalAttacksFaced >= 3) {
    const guardRatio = memory.guardCount / memory.totalAttacksFaced;
    if (guardRatio >= 0.6) parts.push("Heavy guard");
    else if (memory.dodgeLeftCount >= memory.dodgeRightCount + 2)
      parts.push("Left-step evade");
    else if (memory.dodgeRightCount >= memory.dodgeLeftCount + 2)
      parts.push("Right-step evade");
  }
  if (memory.readAttempts >= 3) {
    const accuracy = Math.round(
      (memory.readCorrect / memory.readAttempts) * 100,
    );
    parts.push(`Reads ${accuracy}%`);
  }
  return parts.join(" · ");
}

export interface AttackSideRead {
  side: Side;
  confidence: number;
  reason: string;
}

export function selectAttackSide(
  beatIndex: number,
  memory: GuardianMemory,
  roundDodgeLeft: number,
  roundDodgeRight: number,
): AttackSideRead {
  const longWeight = Math.max(
      LEARNING_TUNING.priorWeightFloor,
      LEARNING_TUNING.priorWeightStart - beatIndex * 0.05,
    ),
    left =
      roundDodgeLeft * LEARNING_TUNING.liveWeight +
      memory.dodgeLeftCount * longWeight,
    right =
      roundDodgeRight * LEARNING_TUNING.liveWeight +
      memory.dodgeRightCount * longWeight,
    total = left + right,
    confidence = total ? Math.max(left, right) / total : 0;
  if (
    total >= LEARNING_TUNING.evadeReadEvidence &&
    confidence >= LEARNING_TUNING.evadeReadConfidence &&
    left !== right
  ) {
    const favoredDodge: Side = left > right ? -1 : 1;
    return {
      side: favoredDodge === -1 ? 1 : -1,
      confidence,
      reason: `countering ${favoredDodge === -1 ? "left" : "right"}-step habit`,
    };
  }
  return {
    side: beatIndex % 2 === 0 ? -1 : 1,
    confidence,
    reason: "alternating",
  };
}

export function nextAttackInterval(
  beatIndex: number,
  memory: GuardianMemory,
  roundGuards: number,
  roundCounters: number,
  roundDodges = 0,
  roundAttacksFaced = beatIndex,
): number {
  let interval = BASE_BEATS[beatIndex % BASE_BEATS.length];
  const experienceScale = Math.max(
    0.85,
    1 - Math.min(memory.battles, 6) * 0.025,
  );
  interval *= experienceScale;

  const longWeight = Math.max(
      LEARNING_TUNING.priorWeightFloor,
      LEARNING_TUNING.priorWeightStart - beatIndex * 0.05,
    ),
    liveAttacks = roundAttacksFaced * LEARNING_TUNING.liveWeight,
    priorAttacks = memory.totalAttacksFaced * longWeight,
    attacks = liveAttacks + priorAttacks;
  if (attacks >= 3) {
    const guards =
        roundGuards * LEARNING_TUNING.liveWeight +
        memory.guardCount * longWeight,
      dodges =
        roundDodges * LEARNING_TUNING.liveWeight +
        (memory.dodgeLeftCount +
          memory.dodgeRightCount +
          memory.dodgeCenterCount) *
          longWeight,
      counters =
        roundCounters * LEARNING_TUNING.liveWeight +
        memory.counterCount * longWeight;
    if (guards / attacks > LEARNING_TUNING.guardTempoThreshold)
      interval *= 0.86;
    if (dodges / attacks > LEARNING_TUNING.evadeTempoThreshold)
      interval *= beatIndex % 2 === 0 ? 1.08 : 0.92;
    if (counters / attacks > LEARNING_TUNING.counterTempoThreshold)
      interval *= beatIndex % 2 === 0 ? 1.1 : 0.88;
  }
  return Number(Math.max(1.15, interval).toFixed(2));
}
