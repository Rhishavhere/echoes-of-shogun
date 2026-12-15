import { useEffect, useState } from "react";
import { practice, motion } from "../motion/practice";
import { settings, save } from "../settings";
import { Echo } from "./echo";
export function Options({ change }: { change: () => void }) {
  function adjust(p: Partial<typeof settings>) {
    save(p);
    change();
  }
  return (
    <div className="options">
      <label>
        Rendering
        <select
          value={settings.quality}
          onChange={(e) => {
            adjust({ quality: e.target.value });
            window.dispatchEvent(new Event("resize"));
          }}
        >
          {["Performance", "Balanced", "High"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <label>
        Volume　{Math.round(settings.volume * 100)}%
        <input
          type="range"
          min="0"
          max="1"
          step=".05"
          value={settings.volume}
          onChange={(e) => adjust({ volume: +e.target.value })}
        />
      </label>
      <label>
        Hand sensitivity　{settings.sensitivity.toFixed(1)}×
        <input
          type="range"
          min=".5"
          max="2"
          step=".1"
          value={settings.sensitivity}
          onChange={(e) => adjust({ sensitivity: +e.target.value })}
        />
      </label>
      <label>
        Impact shake
        <input
          type="checkbox"
          checked={settings.shake}
          onChange={() => adjust({ shake: !settings.shake })}
        />
      </label>
      <label>
        Live AI feed　F2
        <input
          type="checkbox"
          checked={settings.feed}
          onChange={() => adjust({ feed: !settings.feed })}
        />
      </label>
      <small>R　Recenter motion</small>
    </div>
  );
}
export function Lesson({
  begin,
  camera,
}: {
  begin: () => void;
  camera: boolean;
}) {
  const [done, set] = useState([false, false, false]);
  useEffect(() => {
    const timer = setInterval(() => {
      const next = [practice.attack > 0, practice.guard, practice.evade > 0];
      set((old) =>
        next.some((v, i) => v && !old[i])
          ? old.map((v, i) => v || next[i])
          : old,
      );
    }, 50);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="lesson">
      <small>Training　·　Move at your own pace</small>
      {[
        "Reach forward · J or K",
        "Raise a hand · Space",
        camera ? "Lean to evade · A or D" : "Evade · A or D",
      ].map((line, i) => (
        <p key={line}>
          {done[i] ? "✓" : "◇"}　{line}
        </p>
      ))}
      <button data-remote="Begin journey" className="brush" onClick={begin}>
        {done.every(Boolean) ? "Begin journey" : "Skip training"}
      </button>
      {motion.sensors.some((s) => s.connected) && settings.feed && (
        <Echo d={practice} />
      )}
    </div>
  );
}
