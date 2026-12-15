import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { Character } from "./character";
import {
  actions,
  labels,
  names,
  styles,
  tour,
  tourLength,
  Mind,
  type Style,
} from "./lab-model.ts";
import { LabSession, makeStage } from "./lab-stage";
import { Trace, Vision } from "./lab-vision";
import { Duel } from "./duel.ts";
import type { PlayerAction } from "./ai-memory.ts";
import "./lab.css";

export class LabBoundary extends Component<{
  fallback: () => void;
  children: ReactNode;
}> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.fallback();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
const pos = [
  [14, 28],
  [86, 28],
  [14, 72],
  [86, 72],
];
const keys = ["J", "K", "Space", "A"];
const ink = [
  "M4 12H20M12 4V20M4 12L12 4L20 12L12 20Z",
  "M4 5L20 19M4 19L20 5M4 13L11 20M13 20L20 13",
  "M3 8L9 2L15 8L9 14ZM9 16L15 10L21 16L15 22Z",
  "M12 2A3 3 0 1 1 11.9 2M3 8L12 12L21 8M7 22L12 12L17 22",
  "M5 5H19V19H5ZM9 9H15V15H9ZM9 2V5M15 2V5M9 19V22M15 19V22M2 9H5M19 9H22M2 15H5M19 15H22",
  "M7 4L21 12L7 20Z",
];
function Graph({ m, run }: { m: Mind; run?: (a: PlayerAction) => void }) {
  const p = m.forecast;
  return (
    <div className="mind-net">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        {actions.flatMap((a, i) =>
          actions.map((b, j) => {
            const count =
              m.transitions[a]?.[
                (["left", "right", "guard", "evade"] as const)[j]
              ] || 0;
            if (!count) return null;
            const [x, y] = pos[i],
              [u, v] = pos[j];
            const bend = x < 50 ? -1 : 1;
            const path =
              i === j
                ? "M" +
                  x +
                  " " +
                  y +
                  "c" +
                  bend * 17 +
                  " -19 " +
                  bend * 17 +
                  " 19 0 0"
                : "M" +
                  x +
                  " " +
                  y +
                  "Q" +
                  ((x + u) / 2 + (v - y) * 0.27) +
                  " " +
                  ((y + v) / 2 + (x - u) * 0.25) +
                  " " +
                  u +
                  " " +
                  v;
            const active = m.history.at(-2) === a && m.history.at(-1) === b;
            return (
              <g key={a + b} className={active ? "lit" : ""}>
                <path
                  d={path}
                  strokeWidth={Math.min(0.85, 0.15 + count * 0.1)}
                />
                <circle r=".65">
                  <animateMotion
                    dur={active ? "1.2s" : "2.6s"}
                    repeatCount="indefinite"
                    path={path}
                  />
                </circle>
              </g>
            );
          }),
        )}
      </svg>
      {actions.map((a, i) => (
        <button
          key={a}
          disabled={!run}
          className={
            p.side === (i === 0 ? -1 : i === 1 ? 1 : 2) ? "predicted" : ""
          }
          style={{ left: pos[i][0] + "%", top: pos[i][1] + "%" }}
          onClick={() => run?.(a)}
        >
          <b>{m.totals[a]}</b>
          <span>{names[a]}</span>
        </button>
      ))}
    </div>
  );
}
function Readout({ m }: { m: Mind }) {
  const p = m.forecast;
  return (
    <>
      <div className="lab-status">
        {m.feedback || "Waiting for your first action"}
      </div>
      <div className="lab-metric">
        <small>Next hand</small>
        <b>{p.side === 1 ? "Right" : p.side === -1 ? "Left" : "Learning"}</b>
        <span>{p.side ? Math.round(100 * p.confidence) + "%" : "—"}</span>
      </div>
      <Trace samples={m.trace} />
      <div className="lab-numbers">
        <span>
          Reads{" "}
          <b>
            {m.correct} / {m.attempts}
          </b>
        </span>
        <span>
          Fights in memory <b>{m.memory.battles}</b>
        </span>
      </div>
      <div className="lab-tape">
        {m.history.slice(-10).join("  ") || "·  ·  ·  ·  ·"}
      </div>
      <p>{p.patternLabel ? "Pattern · " + p.patternLabel : m.pattern}</p>
    </>
  );
}
function Versus({ s }: { s: LabSession }) {
  const sim = s.arena;
  return (
    <div className="lab-versus">
      {["Wanderer", "Marshal"].map((name, i) => (
        <div key={name}>
          <small>
            {name}　{sim.hp[i]}
          </small>
          <i>
            <b style={{ width: sim.hp[i] + "%" }} />
          </i>
        </div>
      ))}
    </div>
  );
}
function Ghost({ s }: { s: LabSession }) {
  const sim = s.sim;
  return (
    <>
      <small>Autonomous simulation</small>
      <h2>Ghost duel</h2>
      <p>
        Choose two fighting styles. Adaptive fighters predict the next hand from
        observed sequences.
      </p>
      {sim.players.map((style, i) => (
        <label className="lab-policy" key={i}>
          {i ? "Marshal" : "Wanderer"}
          <select
            value={style}
            onChange={(e) => {
              sim.players[i] = e.target.value as Style;
              sim.reset();
            }}
          >
            {styles.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      ))}
      <div className="lab-status">{sim.status}</div>
      {sim.minds.map((m, i) => (
        <div className="lab-numbers" key={i}>
          <span>{i ? "Marshal" : "Wanderer"}</span>
          <b>
            {m.correct} blocks / {m.attempts} calls
          </b>
        </div>
      ))}
      <Trace samples={sim.minds[1].trace} />
      <small>Marshal · prediction confidence</small>
      <div className="lab-actions">
        <button onClick={() => (sim.paused = !sim.paused)} disabled={sim.done}>
          {sim.paused ? "Resume" : "Pause"}
        </button>
        <button onClick={() => sim.reset()}>Restart</button>
      </div>
    </>
  );
}
function Trial({ s }: { s: LabSession }) {
  const [receiver] = useState(() => {
    const d = new Duel();
    d.phase = "fight";
    d.practiceMode = true;
    d.strike = (side) => s.input(side === 1 ? "R" : "L");
    return d;
  });
  const trial = s.trial,
    m = trial.mind,
    live = trial.state === "live",
    done = trial.state === "done";
  return (
    <>
      <small>Prediction challenge</small>
      <h2>Human vs AI</h2>
      <p>
        Break the pattern. The guardian locks a guess before each strike. Use J
        and K or paired phones.
      </p>
      {live && (
        <div className="lab-clock">
          {Math.max(0, (trial.end - performance.now()) / 1000).toFixed(1)} s
        </div>
      )}
      {done && (
        <div className="lab-metric">
          <small>Predictability</small>
          <b>{m.attempts ? m.accuracy + "%" : "No strikes"}</b>
        </div>
      )}
      <div className="lab-status">
        {m.feedback ||
          (live ? "First prediction locked" : "20 seconds · left or right")}
      </div>
      <div className="lab-numbers">
        <span>
          You　<b>{m.attempts - m.correct}</b>
        </span>
        <span>
          Shogun　<b>{m.correct}</b>
        </span>
      </div>
      {done && (
        <p>
          {m.pattern}
          <br />
          {m.attempts} strikes · {trial.guesses} baseline guesses before a
          confident read.
        </p>
      )}
      {live ? (
        <div className="lab-actions">
          {(["L", "R"] as const).map((a) => (
            <button key={a} onClick={() => s.input(a)}>
              {names[a]}
            </button>
          ))}
        </div>
      ) : (
        <button
          className="lab-primary"
          onClick={() => trial.start(performance.now())}
        >
          {done ? "Try again" : "Start challenge"}
        </button>
      )}
      {!live && (
        <button className="lab-link" onClick={() => (s.phone = !s.phone)}>
          {s.phone ? "Disconnect phones" : "Pair phones"}
        </button>
      )}
      {s.phone && (
        <div hidden={live}>
          <Character
            lab
            story={false}
            setup={false}
            game={receiver}
            begin={() => {}}
            webcam={() => {}}
            close={() => {}}
          />
        </div>
      )}
    </>
  );
}

export function Lab({
  sound,
  exit,
  classic,
}: {
  sound: LabSession["sound"];
  exit: () => void;
  classic: () => void;
}) {
  const [s] = useState(() => new LabSession());
  const canvas = useRef<HTMLCanvasElement>(null);
  const [, render] = useState(0);
  const refresh = () => render((v) => v + 1);
  s.sound = sound;
  useEffect(() => {
    const dispose = makeStage(canvas.current!, s);
    const timer = setInterval(refresh, 80);
    function key(e: KeyboardEvent) {
      if (e.repeat || e.target instanceof HTMLSelectElement) return;
      const i = ["KeyJ", "KeyK", "Space", "KeyA"].indexOf(e.code);
      if (i >= 0 && (s.tab === 0 || s.tab === 1)) {
        if (
          e.code === "Space" &&
          e.target instanceof HTMLButtonElement &&
          e.target.matches(":focus-visible")
        )
          return;
        e.preventDefault();
        s.input(actions[i]);
        refresh();
      }
    }
    window.addEventListener("keydown", key);
    return () => {
      clearInterval(timer);
      window.removeEventListener("keydown", key);
      dispose();
    };
  }, [s]);
  const guided = s.tab === 5;
  const brain = s.brain;
  const step = s.page;
  const go = (i: number) => {
    s.select(i);
    refresh();
  };
  return (
    <div className="lab" role="dialog" aria-label="The Shogun’s Mind">
      <div className="lab-top">
        <div>
          <svg viewBox="0 0 46 46">
            <circle cx="23" cy="23" r="21" />
            {[0, 72, 144, 216, 288].map((a) => (
              <path
                key={a}
                transform={"rotate(" + a + " 23 23)"}
                d="M23 22Q10 11 23 6Q36 11 23 22Z"
              />
            ))}
          </svg>
          THE SHOGUN’S MIND
        </div>
        <small>AI LAB　 /　 LOCAL</small>
        <button onClick={classic}>Classic showcase</button>
        <button onClick={exit}>Exit　Esc</button>
      </div>
      <div className="lab-grid">
        <nav aria-label="Exhibits">
          <small>Explore</small>
          {labels.map((l, i) => (
            <button key={l} aria-pressed={s.tab === i} onClick={() => go(i)}>
              <svg viewBox="0 0 24 24">
                <path d={ink[i]} />
              </svg>
              {l}
            </button>
          ))}
        </nav>
        <div className="lab-stage">
          <div className="lab-halo" />
          <canvas
            ref={canvas}
            aria-label="Interactive 3D fighter"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              s.drag = true;
            }}
            onPointerMove={(e) => {
              if (s.drag) s.yaw += e.movementX * 0.015;
            }}
            onLostPointerCapture={() => (s.drag = false)}
            onDoubleClick={() => (s.yaw = 0)}
          />
          {(step === 0 || (guided && step === 1)) && (
            <Graph m={brain} run={guided ? undefined : (a) => s.input(a)} />
          )}
          {step === 2 && <Versus s={s} />}
          {!guided && (
            <div className="lab-tools">
              {["Solid", "Wireframe", "Skeleton"].map((v, i) => (
                <button
                  key={i}
                  aria-pressed={s.mode === i}
                  onClick={() => {
                    s.mode = i;
                    refresh();
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
          {guided && (
            <div className="lab-strip">
              {step === 2
                ? s.arena.status
                : step === 3
                  ? "Simulated pose · no camera"
                  : step === 4
                    ? "Camera → MoveNet → Landmarks → Rig"
                    : brain.feedback}
            </div>
          )}
        </div>
        <div className="lab-panel" key={s.tab}>
          {guided ? (
            <>
              <small>Guided demo　/　Simulated inputs</small>
              <h2>{tour[step][0]}</h2>
              <p>{tour[step][1]}</p>
              {step < 2 && <Readout m={brain} />}
              <div className="lab-status">
                {Math.floor(s.tourTime)} / {tourLength} s　·　{labels[step]}
              </div>
              <progress value={s.tourTime} max={tourLength} />
              <button className="lab-primary" onClick={() => go(step)}>
                {s.tourTime >= tourLength
                  ? "Try the benchmark"
                  : "Try this exhibit"}
              </button>
              <button className="lab-link" onClick={() => go(5)}>
                Restart demo
              </button>
            </>
          ) : s.tab === 0 ? (
            <>
              <small>01　/　Adaptive opponent</small>
              <h2>Pattern engine</h2>
              <p>
                Repeat a hand, then switch. Links grow with repeated
                transitions. Crimson marks the predicted hand.
              </p>
              <Readout m={s.mind} />
              <div className="lab-actions">
                {actions.map((a, i) => (
                  <button key={a} onClick={() => s.input(a)}>
                    {names[a]}
                    <span>{keys[i]}</span>
                  </button>
                ))}
              </div>
              <button
                className="lab-link"
                onClick={() => {
                  s.mind = new Mind(true);
                  s.model.guard = false;
                }}
              >
                Reset observations
              </button>
            </>
          ) : s.tab === 1 ? (
            <Trial s={s} />
          ) : s.tab === 2 ? (
            <Ghost s={s} />
          ) : (
            <Vision s={s} live={s.tab === 3} />
          )}
        </div>
      </div>
      <div className="lab-bottom">
        <span>
          ◆　
          {guided
            ? "Guided demonstration"
            : "Drag to rotate　·　Double-click to center"}
        </span>
        <span>Practice only　/　Story memory untouched</span>
      </div>
    </div>
  );
}
