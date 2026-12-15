import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { Duel } from "../gameplay/duel.ts";
import { fighter, shadowTexture } from "../rendering/fighter";
import { tiers, result, type Difficulty } from "../gameplay/gauntlet.ts";
import "./quick.css";

// Render once from the same costumes used in combat, then release the preview context.
const portraits: string[] = [];
function renderPortraits() {
  if (portraits.length) return;
  const r = new T.WebGLRenderer({ alpha: true, antialias: true });
  r.setSize(560, 430);
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(32, 560 / 430, 0.05, 15);
  const shade = shadowTexture(),
    foe = fighter(scene, true, shade),
    state = new Duel();
  const key = new T.DirectionalLight(0xffd59b, 3),
    rim = new T.DirectionalLight(0xff593b, 4);
  key.position.set(-3, 4, 4);
  rim.position.set(2, 3, -4);
  scene.add(key, rim, new T.HemisphereLight(0xfff4d4, 0x99a0fa, 1.6));
  cam.layers.enable(1);
  for (let i = 0; i < 3; i++) {
    foe.costume(i);
    state.guard = i === 1;
    state.swing = i === 2 ? 0.09 : 0;
    foe.animate(1 + i, state, 1);
    foe.root.position.set(0, 0, 0);
    foe.root.rotation.y = [0.48, -0.35, -0.62][i];
    cam.position.set(0, 1.32, 2.44 + i * 0.13);
    cam.lookAt(0, [1.4, 1.415, 1.59][i], 0);
    r.render(scene, cam);
    portraits.push(r.domElement.toDataURL());
  }
  shade.dispose();
  r.dispose();
  r.forceContextLoss();
}
const descriptions = [
  "Space to learn. A gradual climb.",
  "Faster reads. Fierce by duel six.",
  "Relentless pressure from duel two.",
];
export function DifficultyCards({
  choose,
  pair,
  back,
  paired,
}: {
  choose: (tier: Difficulty) => void;
  pair: () => void;
  back: () => void;
  paired: boolean;
}) {
  const [art, show] = useState(portraits.length > 0);
  const group = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!art) {
      try {
        renderPortraits();
        show(true);
      } catch {
        portraits.length = 0;
      }
    }
  }, [art]);
  return (
    <section
      className="quick-pick"
      aria-label="Quick Duel"
      role="dialog"
      onKeyDown={(e) => {
        const keys = ["ArrowLeft", "ArrowRight", "1", "2", "3"];
        if (!keys.includes(e.key)) return;
        e.preventDefault();
        if (e.repeat) return;
        const cards = Array.from(group.current!.querySelectorAll("button"));
        const idx = cards.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key.startsWith("Arrow"))
          cards[
            (Math.max(idx, 0) + (e.key === "ArrowRight" ? 1 : 2)) % 3
          ].focus();
        else cards[Number(e.key) - 1].click();
      }}
    >
      <div className="q-wrap">
        <small>◆　Quick Duel　 /　 Crimson Sanctuary　◆</small>
        <h2>Choose your difficulty</h2>
        <p>
          Fight until one health bar empties. Every victory brings back a
          stronger rival who remembers how you fight.
        </p>
        <div className="q-cards" ref={group}>
          {tiers.map((tier, i) => (
            <button
              className="q-card"
              autoFocus={i === 1}
              key={tier}
              data-remote={tier}
              aria-label={tier}
              onClick={() => choose(tier)}
            >
              <div className="q-art">
                {art && <img src={portraits[i]} alt="" />}
                <span>0{i + 1}</span>
              </div>
              <div className="q-word">
                <strong>{tier}</strong>
                <em>{descriptions[i]}</em>
                <div className="q-rise">
                  {Array.from({ length: 6 }, (_, j) => (
                    <i
                      key={j}
                      style={{
                        height:
                          [15 + j * 10, 24 + j * 14, j === 0 ? 55 : 100][i] +
                          "%",
                      }}
                    />
                  ))}
                </div>
              </div>
            </button>
          ))}
        </div>
        <div className="q-options">
          <button data-remote="Back" onClick={back}>
            Esc　 Back
          </button>
          <button className="q-link" data-remote="Motion setup" onClick={pair}>
            {paired ? "Motion setup" : "Pair phones / camera"}
          </button>
        </div>
      </div>
    </section>
  );
}

export function QuickReport({
  d,
  next,
  restart,
  home,
  chime,
}: {
  d: Duel;
  next: () => void;
  restart: () => void;
  home: () => void;
  chime: (f: number, to: number, len: number, vol?: number) => void;
}) {
  const run = d.run!,
    r = result(d);
  const [count, set] = useState(0);
  useEffect(() => {
    const notes = d.won ? [293, 440, 587, 740, 880] : [220, 147];
    const timers = notes.map((f, i) =>
      setTimeout(() => chime(f, f * 0.999, 1.3, 0.1), i * 125),
    );
    const start = performance.now();
    let id = 0;
    function animate(t: number) {
      const p = Math.min(1, Math.max(0, (t - start) / 950));
      set(1 - (1 - p) ** 3);
      if (p < 1) id = requestAnimationFrame(animate);
    }
    id = requestAnimationFrame(animate);
    return () => {
      timers.forEach(clearTimeout);
      cancelAnimationFrame(id);
    };
  }, [d, chime]);
  const stats = [
    ["Accuracy", d.accuracy + "%"],
    ["Reaction", d.reactionMs === null ? "—" : d.reactionMs + " ms"],
    ["AI read rate", r.reads],
    ["Health", d.hp + " / 100"],
    ["Hits", d.hits + " / " + (d.left + d.right)],
    ["Best chain", "×" + d.bestChain],
    ["Counters", d.counters],
    ["Evasions", d.dodges],
    ["Guards", d.guards],
    ["Perfect guards", d.perfectGuards],
    ["Deflections", d.deflections],
    ["Correct AI reads", d.readScore.join(" / ")],
  ];
  return (
    <section
      className={"quick-end " + (d.won ? "win" : "lost")}
      role="dialog"
      aria-label="Duel results"
    >
      <div className="q-wrap">
        <small>
          Crimson Sanctuary　 ◆　 {run.tier}　 /　 Duel {run.wins + 1}
        </small>
        <h2>{d.won ? "Victory" : "Defeat"}</h2>
        <div className="q-tally">
          <div className="q-seal">
            <span>{d.rank}</span>
            <small>Rank</small>
          </div>
          <div className="q-score">
            <small>Your fighting style</small>
            <strong>{r.style}</strong>
            <div>
              <b>
                {Math.round(run.score + r.earned * count).toLocaleString(
                  "en-US",
                )}
              </b>{" "}
              pts　{" "}
              <span>
                +{r.earned.toLocaleString("en-US")}　·　×
                {r.multiplier.toFixed(2)}
              </span>
            </div>
            <small>
              {r.wins} {r.wins === 1 ? "victory" : "victories"}　 ◆　{" "}
              {d.memory.battles}{" "}
              {d.memory.battles === 1 ? "encounter" : "encounters"}
            </small>
          </div>
        </div>
        <div className="q-stats">
          {stats.map(([k, v]) => (
            <div key={k}>
              <b>{v}</b>
              <small>{k}</small>
            </div>
          ))}
        </div>
        <p>{d.advice}</p>
        <div className="q-options">
          <button data-remote="Main menu" onClick={home}>
            Main menu
          </button>
          <button
            autoFocus
            className="brush"
            data-remote={d.won ? "Next duel" : "Retry duel"}
            onClick={next}
          >
            {d.won ? "Next duel" : "Retry duel"}　·　{r.wins + 1}　→
          </button>
          <button data-remote="Restart run" onClick={restart}>
            Restart run
          </button>
        </div>
      </div>
    </section>
  );
}
