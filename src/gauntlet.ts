import type { Duel } from "./duel.ts";

export const tiers = ["Easy", "Medium", "Hard"] as const;
export type Difficulty = (typeof tiers)[number];

export function opening(tier: Difficulty) {
  return { tier, wins: 0, score: 0 };
}
export type Run = ReturnType<typeof opening>;

// Increasing pressure approaches a ceiling so a clean counter always fits.
export function balance({ tier, wins }: Run) {
  const [initial, rate] = {
    Easy: [0, 0.18],
    Medium: [0.2, 0.39],
    Hard: [0.56, 2.45],
  }[tier];
  const pressure =
    1 -
    (1 - initial) * (0.8 * Math.exp(-rate * wins) + 0.2 / (1 + rate * wins));
  return {
    damage: Math.round(15 - 11 * pressure),
    taken: Math.round(9 + 25 * pressure),
    chip: Math.round(14 * pressure ** 4),
    tempo: 1.16 - 0.66 * pressure,
    readRate: 0.27 + 0.73 * pressure,
    opening: 2.45 - 1.22 * pressure,
  };
}
export function result(d: Duel) {
  const [correct, attempts] = d.readScore;
  const style =
    d.perfectGuards >= 3
      ? "Iron Sentinel"
      : d.dodges >= 3 && d.dodges > d.guards
        ? "Ghost Step"
        : d.counters >= 3
          ? "Counter Master"
          : attempts >= 4 && correct / attempts < 0.45
            ? "Unpredictable Ronin"
            : d.bestChain >= 4
              ? "Dancing Storm"
              : d.accuracy >= 85 && d.hits >= 4
                ? "Precision Striker"
                : "Wandering Ronin";
  const run = d.run!;
  const multiplier = 1 + tiers.indexOf(run.tier) * 0.5 + run.wins * 0.15;
  const earned = d.won
    ? Math.round(
        (500 +
          d.hp * 4 +
          d.accuracy * 3 +
          d.perfectGuards * 80 +
          d.counters * 55 +
          d.dodges * 45 +
          d.bestChain * 25) *
          multiplier,
      )
    : 0;
  return {
    style,
    earned,
    total: run.score + earned,
    wins: run.wins + Number(d.won),
    multiplier,
    reads: attempts ? Math.round((100 * correct) / attempts) + "%" : "—",
  };
}
export function nextRound(d: Duel) {
  const { wins, total } = result(d);
  return { tier: d.run!.tier, wins, score: total };
}
