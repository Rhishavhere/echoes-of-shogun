import { Character } from "./character";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import * as T from "three";
import { world } from "./world";
import { fighter, shadowTexture } from "./fighter";
import { Duel } from "./duel.ts";
import "./style.css";
import { Camera } from "./camera";
import { advancePractice, practice, motion, clearMotion } from "./practice";
import { motionDebug, motionDebugEnabled } from "./motion-debug";
const d = new Duel();
const view = { side: false, inset: true, angle: 0 };
let audio: AudioContext | undefined,
  muted = false,
  blocking = false,
  fps = 0,
  debugOverlay = false,
  endTimer: ReturnType<typeof setTimeout> | undefined,
  resetFighters: (() => void) | undefined;
const renderStats = { calls: 0, triangles: 0 };
function tone(f: number, to: number, length: number, vol = 0.16) {
  if (!audio || muted) return;
  const a = audio,
    o = a.createOscillator(),
    g = a.createGain(),
    now = a.currentTime;
  o.frequency.setValueAtTime(f, now);
  o.frequency.exponentialRampToValueAtTime(to, now + length);
  g.gain.setValueAtTime(vol, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + length);
  o.connect(g).connect(a.destination);
  o.start();
  o.stop(now + length);
}
function enable() {
  audio ??= new AudioContext();
  void audio.resume();
}
function cancelEndSound() {
  if (endTimer !== undefined) {
    clearTimeout(endTimer);
    endTimer = undefined;
  }
}
function start() {
  enable();
  cancelEndSound();
  (document.activeElement as HTMLElement | null)?.blur?.();
  resetFighters?.();
  d.start();
  blocking = false;
  tone(142, 44, 1.5, 0.5);
  tone(472, 470, 2);
}
function pause() {
  if (d.phase === "fight") d.phase = "paused";
  else if (d.phase === "paused") d.phase = "fight";
  blocking = false;
}
function renderScene(canvas: HTMLCanvasElement, update: () => void) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(46, 1, 0.05, 80);
  const arena = new T.Group();
  scene.add(arena);
  cam.layers.enable(1);
  const eyes = new T.PerspectiveCamera(69, 16 / 9, 0.045, 80);
  const focus = new T.Vector3(),
    eyePos = new T.Vector3();
  const inset = document.getElementById("pov")!;
  let rect = inset.getBoundingClientRect();
  const sparks = new T.InstancedMesh(
    new T.OctahedronGeometry(),
    new T.MeshBasicMaterial({ color: 0xffde78 }),
    22,
  );
  arena.add(sparks);
  const particle = new T.Object3D();
  const drift = world(scene),
    shadow = shadowTexture(),
    player = fighter(arena, false, shadow),
    guardian = fighter(arena, true, shadow);
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(innerWidth, innerHeight);
    rect = inset.getBoundingClientRect();
    cam.aspect = innerWidth / innerHeight;
    cam.fov = Math.max(46, (2 * Math.atan(0.58 / cam.aspect) * 180) / Math.PI);
    cam.updateProjectionMatrix();
  }
  resize();
  window.addEventListener("resize", resize);
  let last = performance.now(),
    elapsed = 0,
    acc = 0,
    frames = 0,
    rectFrame = 0,
    sample = last,
    lastUI = "",
    angle = 0.34,
    bell = false,
    prevPhase = d.phase;
  resetFighters = () => {
    player.reset();
    guardian.reset();
  };
  const timing = motionDebugEnabled
    ? {
        started: performance.now(),
        frames: 0,
        ticks: 0,
        maxFrameMs: 0,
        totalFrameMs: 0,
        maxTickWorkMs: 0,
        totalTickWorkMs: 0,
        cappedFrameMs: 0,
      }
    : null;
  renderer.setAnimationLoop((now) => {
    const rawDt = (now - last) / 1000;
    const dt = Math.min(0.1, rawDt);
    last = now;
    if (timing) {
      const frameMs = rawDt * 1000;
      timing.frames++;
      timing.totalFrameMs += frameMs;
      timing.maxFrameMs = Math.max(timing.maxFrameMs, frameMs);
      timing.cappedFrameMs += Math.max(0, rawDt - dt) * 1000;
    }
    acc += dt;
    if (d.phase !== "paused") elapsed += dt;
    const preview = motion.practice && d.phase === "menu";
    const tickStarted = timing ? performance.now() : 0;
    let ticks = 0;
    while (acc >= 1 / 60) {
      if (preview) advancePractice(1 / 60, blocking || motion.guard);
      d.tick(1 / 60, blocking || motion.guard);
      acc -= 1 / 60;
      ticks++;
    }
    if (timing) {
      const tickWorkMs = performance.now() - tickStarted;
      timing.ticks += ticks;
      timing.totalTickWorkMs += tickWorkMs;
      timing.maxTickWorkMs = Math.max(timing.maxTickWorkMs, tickWorkMs);
    }
    const activeDuel = preview ? practice : d;
    for (const snd of activeDuel.consumeSounds()) {
      if (snd === "hit") {
        tone(192, 39, 0.34, 0.57);
        tone(650, 65, 0.12);
      } else if (snd === "swing") {
        tone(240, 46, 0.2);
      } else if (snd === "block") {
        tone(765, 460, 0.28);
      }
    }
    if (prevPhase !== "end" && d.phase === "end") {
      cancelEndSound();
      endTimer = setTimeout(() => {
        endTimer = undefined;
        tone(d.hp ? 638 : 120, d.hp ? 636 : 47, 2);
      }, 180);
    }
    prevPhase = d.phase;
    if (d.next < 0.67 && !bell) {
      tone(335, 300, 0.54);
      bell = true;
    }
    if (d.next > 0.7) bell = false;
    const mix =
      d.phase === "menu"
        ? 0
        : d.phase === "intro"
          ? T.MathUtils.smootherstep(d.time, 0, 1.5)
          : 1;
    drift(elapsed);
    player.animate(
      elapsed,
      preview ? practice : d,
      preview ? 1 : mix,
      preview || d.phase === "fight" || d.phase === "paused"
        ? motion
        : undefined,
      d.phase === "paused" ? 0 : dt,
    );
    if (preview) {
      angle = T.MathUtils.damp(
        angle,
        [0.34, Math.PI / 2, Math.PI][view.angle],
        10,
        dt,
      );
      const dx = player.root.position.x + 0.82;
      const dz = player.root.position.z;
      player.root.rotation.y = angle;
      player.root.position.set(
        -0.69 + dx * Math.sin(angle) + dz * Math.cos(angle),
        0,
        0.32 + dx * Math.cos(angle) - dz * Math.sin(angle),
      );
    }
    guardian.root.visible = !preview;
    guardian.animate(elapsed, d, mix);
    arena.rotation.y = view.side ? 0 : (mix * Math.PI) / 2;
    const follow = view.side ? 0 : mix;
    const slide = player.root.position.z * mix * mix;
    const push = player.root.position.x + 0.82;
    const shake = d.phase === "fight" ? Math.max(d.impact, 0) * 0.21 : 0;
    cam.position.set(
      (-1.89 + 0.045 * Math.sin(elapsed * 0.47)) * (1 - mix) +
        shake * Math.sin(now) +
        follow * (2.06 + slide * 1.12),
      1.28 +
        mix * 0.17 +
        shake * Math.cos(now) +
        follow * (0.5 + Math.sin(elapsed * 2) * 0.009),
      4.06 +
        0.08 * Math.sin(elapsed * 0.36) +
        mix * 0.24 -
        follow * (1.64 + push * 0.24),
    );
    cam.rotation.set(
      0.093 - mix * 0.189 - follow * 0.157,
      follow * (0.645 + slide * 0.152),
      0,
      "YXZ",
    );
    if (preview) {
      cam.position.set(
        -0.69 - 1.48 * cam.aspect * Math.tan((cam.fov * Math.PI) / 360),
        1.16,
        3.47,
      );
      cam.rotation.set(-0.071, 0, 0);
    }
    sparks.visible =
      d.impact > 0 && d.phase === "fight" && d.notice !== "Evaded";
    if (sparks.visible) {
      const sparkMat = sparks.material as T.MeshBasicMaterial;
      if (d.notice === "Deflected") sparkMat.color.setHex(0xffa938);
      else if (d.notice === "Guarded") sparkMat.color.setHex(0x7dd3fc);
      else if (d.notice === "Counter") sparkMat.color.setHex(0xffe566);
      else sparkMat.color.setHex(0xff5a36);
      const p =
        1 -
        d.impact /
          (d.impact > 0.06 ||
          ["Hit", "Clipped", "Strike", "Counter"].includes(d.notice)
            ? 0.16
            : 0.06);
      for (let i = 0; i < 22; i++) {
        const a = i * 2.4,
          r = 0.08 + p * (0.26 + (i % 5) * 0.096);
        particle.position.set(
          (d.notice === "Hit" || d.notice === "Clipped" || d.notice === "Guarded"
            ? -0.47
            : 0.47) +
            Math.cos(a) * r,
          1.29 + Math.sin(a) * r - p * p * 0.24,
          0.38 - follow * 0.38,
        );
        particle.rotation.z = a;
        particle.scale.set(0.094 * (1 - p), 0.012, 0.012);
        particle.updateMatrix();
        sparks.setMatrixAt(i, particle.matrix);
      }
      sparks.instanceMatrix.needsUpdate = true;
    }
    renderer.render(scene, cam);
    let totalCalls = renderer.info.render.calls;
    let totalTriangles = renderer.info.render.triangles;
    if (view.inset && d.phase === "fight") {
      if (rectFrame++ % 15 === 0) rect = inset.getBoundingClientRect();
      const left = Math.round(rect.left),
        width = Math.round(rect.width),
        height = Math.round(rect.height),
        bottom = Math.round(innerHeight - rect.bottom);
      if (width > 0 && height > 0) {
        // Follow the head position, stabilizing pitch and roll against torso motion.
        player.head.getWorldPosition(eyePos);
        guardian.head.getWorldPosition(focus);
        eyes.position.copy(eyePos);
        eyes.position.y += 0.035;
        focus.y -= 0.32;
        eyes.lookAt(focus);
        renderer.setScissor(left, bottom, width, height);
        renderer.setViewport(left, bottom, width, height);
        renderer.setScissorTest(true);
        renderer.render(scene, eyes);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, innerWidth, innerHeight);
        totalCalls += renderer.info.render.calls;
        totalTriangles += renderer.info.render.triangles;
      }
    }
    frames++;
    if (now - sample >= 600) {
      fps = Math.round((frames * 1000) / (now - sample));
      renderStats.calls = totalCalls;
      renderStats.triangles = totalTriangles;
      sample = now;
      frames = 0;
    }
    const ui = [
      debugOverlay ? fps : 0,
      debugOverlay ? renderStats.calls : 0,
      debugOverlay && motion.vision
        ? `${motion.vision.device}:${motion.vision.inferenceMs}:${motion.vision.fps}`
        : "",
      d.phase,
      d.hp,
      d.enemy,
      motion.free,
      d.anticipatedSide,
      d.readReason,
      d.enemyReadReason,
      d.memoryPersistent,
      d.fade > 0 ? d.notice : "",
      d.next < 0.67,
      d.guard,
    ].join();
    if (ui !== lastUI) {
      lastUI = ui;
      update();
    }
    if (timing && now - timing.started >= 1000) {
      const windowMs = now - timing.started;
      motionDebug("render", {
        windowMs: Math.round(windowMs),
        frameHz: Number((timing.frames * 1000 / windowMs).toFixed(1)),
        averageFrameMs: Number((timing.totalFrameMs / timing.frames).toFixed(2)),
        maxFrameMs: Number(timing.maxFrameMs.toFixed(2)),
        drawCalls: totalCalls,
        triangles: totalTriangles,
        simulationTicks: timing.ticks,
        averageTickWorkMs: Number(
          (timing.totalTickWorkMs / Math.max(1, timing.ticks)).toFixed(3),
        ),
        maxTickWorkMs: Number(timing.maxTickWorkMs.toFixed(3)),
        cappedFrameTimeMs: Number(timing.cappedFrameMs.toFixed(1)),
      });
      timing.started = now;
      timing.frames = 0;
      timing.ticks = 0;
      timing.maxFrameMs = 0;
      timing.totalFrameMs = 0;
      timing.maxTickWorkMs = 0;
      timing.totalTickWorkMs = 0;
      timing.cappedFrameMs = 0;
    }
  });
  return () => {
    window.removeEventListener("resize", resize);
    renderer.setAnimationLoop(null);
    renderer.dispose();
    resetFighters = undefined;
  };
}
function App() {
  const [camera, setCamera] = useState(false);
  const [controllers, setControllers] = useState(false);
  const [character, setCharacter] = useState(false);
  function leave() {
    setControllers(false);
    setCharacter(false);
    setCamera(false);
    blocking = false;
    clearMotion();
  }
  const [, refresh] = useState(0),
    [help, setHelp] = useState(false),
    [debug, setDebug] = useState(false),
    [error, setError] = useState(false);
  const phase = d.phase;
  useEffect(() => {
    motion.practice = (character || camera) && phase === "menu";
  }, [character, camera, phase]);
  useEffect(() => {
    debugOverlay = debug;
  }, [debug]);
  function update() {
    refresh((i) => i + 1);
  }
  useEffect(() => {
    const el = document.querySelector("canvas")!;
    let disposeScene: (() => void) | undefined;
    try {
      disposeScene = renderScene(el, update);
    } catch (e) {
      console.error(e);
      setError(true);
    }
    const onLost = () => setError(true);
    const onBlur = () => {
      blocking = false;
      if (d.phase === "fight") pause();
    };
    el.addEventListener("webglcontextlost", onLost);
    window.addEventListener("blur", onBlur);
    return () => {
      el.removeEventListener("webglcontextlost", onLost);
      window.removeEventListener("blur", onBlur);
      disposeScene?.();
    };
  }, []);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || error) return;
      if (e.code === "F3") {
        setDebug((v) => !v);
        return;
      }
      if (e.code === "Escape") {
        if ((character || camera) && d.phase === "menu") leave();
        else if (help) setHelp(false);
        else pause();
        return;
      }
      if (help || (camera && !character && d.phase === "menu")) return;
      const actor = character && d.phase === "menu" ? practice : d;
      if (e.code === "Enter" && !(e.target instanceof HTMLButtonElement)) {
        if (d.phase === "end" && camera) {
          d.phase = "menu";
          setCamera(true);
          setCharacter(false);
        } else if ((d.phase === "menu" && !character) || d.phase === "end")
          start();
        else if (d.phase === "paused") pause();
      }
      if (actor.phase !== "fight") return;
      if (e.code === "Space" && e.target instanceof HTMLInputElement) return;
      if (e.code === "Space") {
        e.preventDefault();
        blocking = true;
      }
      if (
        character &&
        !camera &&
        ((motion.selection === 0 && e.code === "KeyK") ||
          (motion.selection === 1 && e.code === "KeyJ"))
      )
        return;
      if (!motion.free && (e.code === "KeyJ" || e.code === "KeyK"))
        actor.strike(e.code === "KeyJ" ? -1 : 1);
      if (e.code === "KeyA" || e.code === "KeyD")
        actor.dodge(e.code === "KeyA" ? -1 : 1);
    }
    function up(e: KeyboardEvent) {
      if (e.code === "Space") blocking = false;
    }
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", up);
    };
  }, [help, camera, error, character]);
  const menu = d.phase === "menu",
    end = d.phase === "end",
    paused = d.phase === "paused";
  return (
    <>
      <canvas aria-label="Shrine duel" />
      <div
        id="pov"
        style={{
          visibility: view.inset && d.phase === "fight" ? "visible" : "hidden",
        }}
      >
        <span>First person</span>
      </div>
      <div className={menu ? "shade menu" : "shade"} />
      {character && menu && (
        <div className="angles views">
          {["Front", "Side", "Back view"].map((name, i) => (
            <button
              key={name}
              aria-pressed={view.angle === i}
              onClick={() => {
                view.angle = i;
                update();
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {!camera && ((character && menu) || controllers) && (
        <Character
          game={menu ? practice : d}
          setup={menu}
          close={leave}
          webcam={() => {
            setControllers(false);
            setCamera(true);
          }}
          begin={() => {
            setCharacter(false);
            setControllers(true);
            start();
          }}
        />
      )}
      {camera && !end && (
        <Camera
          game={menu ? practice : d}
          setup={menu}
          debug={debug}
          begin={() => {
            setCharacter(false);
            start();
          }}
          close={() => {
            setCamera(false);
            if (!menu) setCharacter(false);
          }}
        />
      )}
      {menu && !camera && !character && (
        <main>
          <div className="crest">
            <svg viewBox="0 0 80 80">
              <circle cx="40" cy="40" r="36" />
              <circle cx="40" cy="40" r="32" />
              {[0, 72, 144, 216, 288].map((a) => (
                <path
                  key={a}
                  transform={"rotate(" + a + " 40 40)"}
                  d="M40 36 Q20 19 40 12 Q60 19 40 36 M40 30V19"
                />
              ))}
            </svg>
          </div>
          <h1>
            Echoes<span>of the</span>Shogun
          </h1>
          <div className="choices">
            <button className="brush" onClick={start}>
              Begin duel <b>⟶</b>
            </button>
            <button onClick={() => setCharacter(true)}>Character</button>
            <br />
            <button onClick={() => setHelp(true)}>How to play</button>
            <br />
            <button
              onClick={() => {
                setCharacter(false);
                setCamera(true);
              }}
            >
              Camera zones
            </button>
          </div>
        </main>
      )}
      {!menu && !end && (
        <>
          <header className={view.inset ? "compact" : ""}>
            {["Wanderer", "Guardian"].map((name, i) => (
              <div key={name}>
                {name}
                <div className="bar">
                  <div style={{ width: (i ? d.enemy : d.hp) + "%" }} />
                </div>
              </div>
            ))}
          </header>
          <div className="warning">
            {d.phase === "intro"
              ? "Shrine duel"
              : d.next < 0.67
                ? "Incoming"
                : d.fade > 0
                  ? d.notice
                  : d.guard
                    ? "Guard"
                    : ""}
            {d.next < 0.67 && d.enemyReadReason !== "alternating" && (
              <small>Reads your {d.enemyReadReason}</small>
            )}
          </div>
          <div className="keys">
            {d.anticipatedSide !== 0 && (
              <p>
                Guardian anticipates your{" "}
                {d.anticipatedSide > 0 ? "right" : "left"} strike
                {d.readReason ? ` (${d.readReason})` : ""}
              </p>
            )}
            {motion.free ? (
              <>Reach to strike　 Raise hand to guard　 </>
            ) : (
              <>
                <kbd>J</kbd>
                <kbd>K</kbd> Strike　 <kbd>Space</kbd> Guard　{" "}
              </>
            )}
            <kbd>A</kbd>
            <kbd>D</kbd> Evade　 <kbd>Esc</kbd> Pause
          </div>
        </>
      )}
      {(paused || end || help || error) && (
        <section>
          <article>
            <small>
              {error
                ? "Renderer"
                : help
                  ? "Shrine duel"
                  : end
                    ? "Sensei review"
                    : "Shrine duel"}
            </small>
            <h2>
              {error
                ? "Scene unavailable"
                : help
                  ? "How to play"
                  : paused
                    ? "Paused"
                    : d.hp
                      ? "Victory"
                      : "Defeat"}
            </h2>
            {paused && (
              <div className="views">
                <small>Camera</small>
                <div>
                  {["Third person", "Side view (2D)"].map((label, i) => (
                    <button
                      key={label}
                      aria-pressed={view.side === !!i}
                      onClick={() => {
                        view.side = !!i;
                        update();
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  aria-pressed={view.inset}
                  onClick={() => {
                    view.inset = !view.inset;
                    update();
                  }}
                >
                  First-person inset · {view.inset ? "On" : "Off"}
                </button>
              </div>
            )}
            {error ? (
              <p>Enable WebGL 2 and restart the game.</p>
            ) : help ? (
              <>
                <p>
                  <kbd>J</kbd> Left strike　　 <kbd>K</kbd> Right strike
                </p>
                <p>
                  Hold <kbd>Space</kbd> to guard when you see Incoming. Tap{" "}
                  <kbd>A</kbd> or <kbd>D</kbd> to evade. Strike just after a
                  defense for extra damage.
                </p>
                <p>
                  Vary your attacks. The guardian learns which hand you favor.
                  Press Esc to change views or hide the first-person inset.
                </p>
              </>
            ) : end ? (
              <>
                <p>
                  {d.hits} of {d.left + d.right} strikes landed　·　
                  {d.guards} blocked　·　{d.dodges} evaded
                  {d.counters > 0 || d.deflections > 0
                    ? `　·　${d.counters} counters　·　${d.deflections} deflected`
                    : ""}
                </p>
                {d.battlesFought > 0 && (
                  <p>
                    Guardian memory · {d.battlesFought} fights:{" "}
                    {d.favoriteMove || "No repeated habit yet"}
                  </p>
                )}
                {!d.memoryPersistent && (
                  <p className="memory-warning">
                    Cross-fight learning is session-only because browser
                    storage is unavailable.
                  </p>
                )}
                <p>{d.advice}</p>
              </>
            ) : null}
            {!error && (
              <>
                <button
                  className="brush"
                  onClick={() => {
                    setHelp(false);
                    if (paused) pause();
                    else if (end && camera) {
                      d.phase = "menu";
                      setCamera(true);
                      setCharacter(false);
                    } else start();
                  }}
                >
                  {paused
                    ? "Resume"
                    : end
                      ? camera
                        ? "Set up rematch"
                        : "Rematch"
                      : "Begin duel"}
                </button>
                <button
                  onClick={() => {
                    cancelEndSound();
                    setHelp(false);
                    setControllers(false);
                    setCamera(false);
                    setCharacter(false);
                    blocking = false;
                    d.phase = "menu";
                    update();
                  }}
                >
                  Main menu
                </button>
              </>
            )}
          </article>
        </section>
      )}
      {menu && !camera && !character && !help && (
        <footer>
          <span>◆　 Shrine forest</span>
          <button
            aria-label="Toggle sound"
            onClick={() => {
              enable();
              muted = !muted;
              tone(450, 440, 0.5);
              update();
            }}
          >
            <svg viewBox="0 0 24 24">
              <path d="M3 9H7L12 5V19L7 15H3Z" />
              <path
                d={
                  muted
                    ? "M16 9L22 15M22 9L16 15"
                    : "M16 8Q20 12 16 16 M19 5Q26 12 19 19"
                }
              />
            </svg>
            Sound {muted ? "off" : "on"}
          </button>
        </footer>
      )}
      {debug && (
        <aside>
          {fps} FPS · {renderStats.calls} draws · {renderStats.triangles} tris ·{" "}
          {d.phase} · WebGL 2
          {motion.vision &&
            ` · OpenVINO ${motion.vision.device} (${motion.vision.inferenceMs} ms · ${motion.vision.fps} FPS · ${motion.vision.precision})`}
        </aside>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
