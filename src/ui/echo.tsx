import { useEffect, useState } from "react";
import type { Duel } from "../gameplay/duel.ts";
import { motion } from "../motion/practice";

function Trace({ values }: { values: number[] }) {
  return (
    <svg viewBox="0 0 80 16" width="80" height="16" aria-hidden="true">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        points={values
          .map(
            (v, i) =>
              80 -
              2 * (values.length - 1 - i) +
              "," +
              (15 - 14 * Math.min(1, v)),
          )
          .join(" ")}
      />
    </svg>
  );
}
const actions = { L: "Left", R: "Right", E: "Evade", G: "Guard" };
export function Echo({ d }: { d: Duel }) {
  const [lines, set] = useState<number[][]>([[], [], []]);
  useEffect(() => {
    const timer = setInterval(() => {
      const next = motion.sensors.map((s) => {
        const peak = s.peak;
        s.peak = 0;
        return peak / 14;
      });
      next.push(d.forecast.confidence);
      set((old) => old.map((line, i) => [...line.slice(-39), next[i]]));
    }, 100);
    return () => clearInterval(timer);
  }, [d]);
  const now = performance.now(),
    pred = d.forecast,
    vision = motion.vision,
    [correct, attempts] = d.readScore;
  const last = d.actionHistory.at(-1);
  return (
    <div className="echo">
      {motion.sensors.map((s, i) => {
        const live = now - (s.times.at(-1) ?? -Infinity) < 450;
        return (
          s.connected && (
            <div key={i}>
              IMU {i ? "R" : "L"}
              {" · "}
              {live
                ? s.times.filter((t) => now - t < 1000).length + " Hz"
                : "Idle"}
              <Trace values={lines[i]} />
            </div>
          )
        );
      })}
      {(vision || now - motion.poseAt < 700) && (
        <div>
          {vision
            ? "OpenVINO · " +
              vision.device +
              "　" +
              Math.round(vision.inferenceMs) +
              " ms"
            : "Camera"}
          {" · "}
          {now - motion.poseAt < 700
            ? Math.round(motion.confidence * 100) + "%"
            : "–"}
        </div>
      )}
      {d.phase === "fight" && (
        <>
          <div>
            {d.evade > 0
              ? "Evade"
              : d.guard
                ? "Guard"
                : last
                  ? actions[last] + "　" + d.actionHistory.slice(-7).join(" ")
                  : "Awaiting input"}
            {d.chain > 1 && d.time - d.lastHit < 1.45 ? "　×" + d.chain : ""}
          </div>
          <div>
            AI{" · "}
            {pred.side
              ? (pred.side === 1 ? "R " : "L ") +
                Math.round(pred.confidence * 100) +
                "%"
              : "Observing"}
            <Trace values={lines[2]} />
          </div>
          {attempts > 0 && (
            <div>
              Correct reads　{correct} / {attempts}
            </div>
          )}
        </>
      )}
    </div>
  );
}
export function Review({ d }: { d: Duel }) {
  return (
    <div className="review">
      <small>Rank {d.rank}</small>
      <div>
        {[
          ["Accuracy", d.accuracy + "%"],
          ["Best chain", "×" + d.bestChain],
          ["Reaction", d.reactionMs === null ? "—" : d.reactionMs + " ms"],
          ["Evasions", d.dodges],
          ["Perfect guards", d.perfectGuards],
          ["Counters", d.counters],
        ].map(([label, value]) => (
          <div key={label}>
            {value}
            <span>{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
