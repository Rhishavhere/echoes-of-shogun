import { useEffect, useRef, useState } from "react";
import { settings } from "../settings";
import { chapters } from "../gameplay/road";
import "./title.css";
const paths = {
  journey: "M2 4Q12 7 22 4M4 9H20M8 5L6 21M16 5L18 21M12 6V9",
  duel: "M4 3L5 8L18 21M20 3L19 8L6 21M3 14L10 21M21 14L14 21",
  motion:
    "M12 2A3 3 0 1 0 12.1 2M3 7L9 11L8 16L5 22M21 7L15 11L16 16L19 22M8 16H16",
  memory:
    "M12 1L22 7V17L12 23L2 17V7ZM2 7L12 13L22 7M12 13V23M7 10L17 4M7 4L17 10",
  resume:
    "M3 6Q8 4 12 7Q16 4 21 6V20Q16 18 12 21Q8 18 3 20ZM12 7V21M17 5V12L15 10L13 12V6",
};
export function Title({
  begin,
  duel,
  motion,
  show,
  help,
  options,
}: {
  begin: (index: number) => void;
  duel: () => void;
  motion: () => void;
  show: () => void;
  help: () => void;
  options: () => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const exit = useRef<HTMLDialogElement>(null);
  const [manualClose, setManualClose] = useState(false);
  const index = settings.checkpoint;
  const entries = [
    ...(index
      ? [
          {
            icon: "resume" as const,
            name: "Continue · Chapter " + (index + 1),
            run: () => begin(index),
          },
        ]
      : []),
    { icon: "journey", name: "Begin Story", run: () => begin(0) },
    { icon: "memory", name: "AI Lab · The Shogun’s Mind", run: show },
    { icon: "duel", name: "Quick duel", run: duel },
    { icon: "motion", name: "Character · Motion setup", run: motion },
  ] as const;
  useEffect(() => {
    function move(e: KeyboardEvent) {
      const prompt = exit.current!;
      if (e.code === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        if (prompt.open) prompt.close();
        else prompt.showModal();
        return;
      }
      if (prompt.open) {
        e.stopImmediatePropagation();
        if (
          ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.code)
        ) {
          e.preventDefault();
          const [cancel, confirm] = prompt.querySelectorAll("button");
          (document.activeElement === cancel ? confirm : cancel).focus();
        }
        return;
      }
      if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
      const buttons = Array.from(nav.current!.querySelectorAll("button"));
      const active = buttons.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      const next =
        (Math.max(active, 0) +
          (e.key === "ArrowUp" ? -1 : 1) +
          buttons.length) %
        buttons.length;
      e.preventDefault();
      buttons[next].focus();
    }
    window.addEventListener("keydown", move, true);
    return () => window.removeEventListener("keydown", move, true);
  }, []);
  return (
    <>
      {" "}
      <main className="title-screen">
        <div className="mon">
          <svg viewBox="0 0 80 80" aria-hidden="true">
            <circle cx="40" cy="40" r="37" />
            <circle cx="40" cy="40" r="32" />
            {[0, 72, 144, 216, 288].map((a) => (
              <path
                key={a}
                transform={"rotate(" + a + " 40 40)"}
                d="M40 36Q20 19 40 12Q60 19 40 36M40 30V19"
              />
            ))}
          </svg>
        </div>
        <h1>
          Echoes<span>of the</span>Shogun
        </h1>
        <nav ref={nav} aria-label="Main menu">
          {entries.map(({ icon, name, run }) => (
            <button
              key={icon}
              data-remote={
                icon === "duel"
                  ? "Quick duel"
                  : icon === "resume"
                    ? "Continue"
                    : icon === "journey"
                      ? "Begin story"
                      : icon === "motion"
                        ? "Motion setup"
                        : undefined
              }
              title={icon === "resume" ? chapters[index].title : undefined}
              onClick={run}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={paths[icon]} />
              </svg>
              {name}
            </button>
          ))}
        </nav>
        <div className="utilities">
          <button onClick={options}>Settings</button>
          <i />
          <button onClick={help}>How to play</button>
        </div>
      </main>
      <dialog
        ref={exit}
        className="exit-prompt"
        aria-labelledby="exit-title"
        onClose={() => setManualClose(false)}
      >
        <small>Echoes of the Shogun</small>
        <h2 id="exit-title">Exit game?</h2>
        {manualClose && (
          <p role="status">Close this browser tab to leave the game.</p>
        )}
        <div>
          <button onClick={() => exit.current?.close()}>Cancel</button>
          <button
            className="brush"
            onClick={() => {
              window.close();
              setManualClose(true);
            }}
          >
            Exit game
          </button>
        </div>
      </dialog>
    </>
  );
}
