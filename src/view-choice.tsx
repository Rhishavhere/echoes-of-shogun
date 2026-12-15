import { useEffect, useRef } from "react";
import type * as T from "three";
import "./view-choice.css";

// Snapshot the current fighters at the gate once per dialog. Use the live
// renderer so these views match costumes, weather and graphics settings.
export function captureViews(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  arena: T.Group,
  cam: T.PerspectiveCamera,
  stage: number,
) {
  const cards = document.querySelectorAll<HTMLCanvasElement>(
    ".view-choice canvas",
  );
  if (cards.length !== 2 || cards[0].dataset.ready) return;
  const pose = cam.clone(),
    yaw = arena.rotation.y;
  try {
    pose.aspect = 16 / 9;
    pose.zoom = 1;
    pose.fov = 46;
    pose.updateProjectionMatrix();
    renderer.setViewport(0, 0, 640, 360);
    cards.forEach((card, i) => {
      arena.rotation.y = i ? 0 : Math.PI / 2;
      pose.position.set(
        i ? 0 : 2.06,
        i ? 1.45 : 1.95,
        stage + (i ? 4.3 : 2.66),
      );
      pose.rotation.set(i ? -0.096 : -0.253, i ? 0 : 0.645, 0, "YXZ");
      renderer.render(scene, pose);
      const surface = renderer.domElement,
        scale = renderer.getPixelRatio();
      card
        .getContext("2d")
        ?.drawImage(
          surface,
          0,
          surface.height - 360 * scale,
          640 * scale,
          360 * scale,
          0,
          0,
          card.width,
          card.height,
        );
    });
    cards[0].dataset.ready = "yes";
  } finally {
    arena.rotation.y = yaw;
    renderer.setViewport(0, 0, innerWidth, innerHeight);
  }
}

export function ViewChoice({ choose }: { choose: (side: boolean) => void }) {
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const cards = dialog.current!.querySelectorAll("button");
    cards[0].focus();
    function onKey(e: KeyboardEvent) {
      if (e.repeat) return;
      if (e.key === "1" || e.key === "2") {
        e.preventDefault();
        cards[Number(e.key) - 1].click();
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Tab") {
        e.preventDefault();
        cards[
          e.key === "ArrowLeft"
            ? 0
            : e.key === "ArrowRight"
              ? 1
              : Number(document.activeElement === cards[0])
        ].focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <section
      ref={dialog}
      className="view-choice"
      role="dialog"
      aria-modal="true"
      aria-labelledby="view-title"
    >
      <div>
        <small>◆　The Moon Gate　◆</small>
        <h2 id="view-title">Choose your view</h2>
        <div className="view-pair">
          {["Shoulder view", "Side view"].map((name, i) => (
            <button
              key={name}
              data-remote={name}
              onClick={() => choose(i === 1)}
              aria-label={name}
            >
              <canvas width="640" height="360" aria-hidden="true" />
              <span>
                <b>{i + 1}</b>
                {name}
              </span>
              <em>
                {i
                  ? "See both fighters and judge the distance."
                  : "A natural fit for physical play with motion controls."}
              </em>
            </button>
          ))}
        </div>
        <p>
          Change your view anytime during a duel with <kbd>V</kbd> or from the
          pause menu.
        </p>
      </div>
    </section>
  );
}
