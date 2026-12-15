import "./control-choice.css";

const modes = [
  {
    name: "Keyboard / Mouse",
    description:
      "Walk with WASD. Click to strike, hold Space to guard and tap A or D to evade.",
    action: "Start chapter",
  },
  {
    name: "BodyCam / Phone Controllers",
    description:
      "Strike and guard with one or two phones. Add a webcam to lean and duck.",
    action: "Set up motion",
  },
];

function Landscape({ moon }: { moon: boolean }) {
  return (
    <span className="landscape" aria-hidden="true">
      <span className="disc" />
      <svg viewBox="0 0 400 320" preserveAspectRatio="none">
        <path
          opacity=".28"
          d="M0 132 66 96 91 111 140 81 237 166 310 113 350 120 400 90V320H0Z"
        />
        <path
          opacity=".5"
          d="M0 151 48 127 60 133 96 119 202 188 295 130 330 146 400 102V320H0Z"
        />
        {Array.from({ length: 24 }, (_, i) => {
          const h = 42 + Math.sin(i * 19) * 24;
          return (
            <path
              key={i}
              transform={
                "translate(" +
                i * 18 +
                " " +
                (203 - h) +
                ") scale(" +
                h / 55 +
                ")"
              }
              d="M0 0 6 20 3 19 10 34 5 33 15 55H-15L-5 33 -10 34 -3 19 -6 20Z"
            />
          );
        })}
        <path d="M0 194H400V320H0Z" />
        <g transform={moon ? "translate(340 151)" : "translate(58 151)"}>
          <path d="M-32 -9Q0 -2 32 -9L29 -3Q0 4 -29 -3ZM-26 5H26V8H-26ZM-20 -2H-16L-17 55H-23ZM16 -2H20L23 55H17Z" />
        </g>
      </svg>
      <span className="portrait" />
      <span className="motes" />
    </span>
  );
}

export function ControlChoice({
  chapter,
  keyboard,
  motion,
  back,
}: {
  chapter: number;
  keyboard: () => void;
  motion: () => void;
  back: () => void;
}) {
  return (
    <section
      className="control-choice"
      role="dialog"
      aria-modal="true"
      aria-labelledby="choose-title"
      onKeyDown={(e) => {
        if (!["ArrowLeft", "ArrowRight", "1", "2"].includes(e.key)) return;
        e.preventDefault();
        const i = e.key === "ArrowLeft" || e.key === "1" ? 0 : 1;
        const card =
          e.currentTarget.querySelectorAll<HTMLButtonElement>(".mode-card")[i];
        card.focus();
        if (e.key === "1" || e.key === "2") card.click();
      }}
    >
      <div className="choice-panel">
        <small>Story mode</small>
        <h2 id="choose-title">Choose your controls</h2>
        <div className="mode-cards">
          {modes.map((mode, i) => (
            <button
              key={mode.name}
              data-remote={i ? "Motion setup" : "Keyboard"}
              autoFocus={i === 0}
              className={"mode-card " + (i ? "moon" : "sun")}
              onClick={i ? motion : keyboard}
              aria-label={mode.name}
            >
              <Landscape moon={!!i} />
              <span className="mode-key" aria-hidden="true">
                {i + 1}
              </span>
              <span className="mode-copy">
                <svg viewBox="0 0 52 28" aria-hidden="true">
                  {i ? (
                    <>
                      <rect x="3" y="6" width="27" height="17" rx="3" />
                      <circle cx="16.5" cy="14.5" r="5" />
                      <rect x="35" y="2" width="13" height="24" rx="3" />
                      <path d="M40 22h3" />
                    </>
                  ) : (
                    <>
                      <rect x="1" y="5" width="31" height="18" rx="2" />
                      <path strokeDasharray="3 2" d="M5 10h24M5 14h24" />
                      <path d="M10 18h13M44 4v7" />
                      <rect x="38" y="4" width="12" height="20" rx="6" />
                    </>
                  )}
                </svg>
                <strong>{mode.name}</strong>
                <span>{mode.description}</span>
                <b>
                  {mode.action}
                  {i === 0 ? " " + ["I", "II", "III"][chapter] : ""}　⟶
                </b>
              </span>
            </button>
          ))}
        </div>
        <button data-remote="Back" className="choice-back" onClick={back}>
          <kbd>Esc</kbd> Back
        </button>
      </div>
    </section>
  );
}
