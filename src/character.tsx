import { useEffect, useRef, useState } from "react";
import { clearMotion, motion } from "./practice";
import { HandControls } from "./controls";
import { validSample } from "./packet.mjs";
import type { Duel } from "./duel";

const relay = !!document.querySelector('meta[name="hand-relay"]');
const roles = ["Left", "Right"] as const;

export function Character({
  game,
  setup,
  close,
  webcam,
  begin,
}: {
  game: Duel;
  setup: boolean;
  close: () => void;
  webcam: () => void;
  begin: () => void;
}) {
  const controls = useRef(new HandControls());
  const readouts = useRef<(HTMLOutputElement | null)[]>([]);
  const [selection, select] = useState(2);

  const [links, setLinks] = useState(["", ""]);
  const [error, fail] = useState(false);
  const selectionRef = useRef(2);
  const actor = useRef(game);
  actor.current = game;
  function input(i: 0 | 1, v: number[] | null) {
    if (selectionRef.current !== 2 && selectionRef.current !== i) v = null;
    controls.current.update(i, v, actor.current);
    const node = readouts.current[i];
    const hand = motion.hands[i];
    if (node)
      node.textContent = hand
        ? "Live · " +
          Math.round((hand.roll * 180) / Math.PI) +
          "°\n" +
          (controls.current.arms[i].guarding
            ? "Guard"
            : hand.z > 0.53
              ? "Reaching"
              : "Tracking")
        : "Awaiting motion";
  }
  function reset() {
    input(0, null);
    input(1, null);
  }
  useEffect(() => {
    const ws = relay ? new WebSocket("ws://" + location.host + "/hands") : null;
    let active = true;
    const last = [0, 0];
    if (ws) {
      ws.onmessage = (e) => {
        if (!active) return;
        const { i, code, connected, values } = JSON.parse(e.data);
        if (i !== 0 && i !== 1) return;
        if (validSample(values)) {
          last[i] = performance.now();
          if (actor.current.phase === "fight") input(i, values);
        } else if (connected || typeof code === "string") {
          input(i, null);
          setLinks((old) =>
            old.map((v, j) => (j === i ? (connected ? "online" : code) : v)),
          );
        }
      };
      ws.onclose = () => {
        if (active) {
          reset();
          setLinks(["", ""]);
          fail(true);
        }
      };
    }
    const id = setInterval(() => {
      for (const i of [0, 1] as const)
        if (last[i] && performance.now() - last[i] > 450) {
          last[i] = 0;
          input(i, null);
        }
    }, 100);
    return () => {
      motion.selection = 2;
      active = false;
      clearInterval(id);
      ws?.close();
      clearMotion();
      motion.free = false;
    };
  }, []);
  if (!setup) return null;
  return (
    <div className="studio practice">
      <small>Training ground · Camera off</small>
      <h2>Character</h2>
      <div className="views">
        {[...roles, "Both"].map((name, i) => (
          <button
            key={name}
            aria-pressed={selection === i}
            onClick={() => {
              motion.selection = i;
              selectionRef.current = i;
              select(i);
              reset();
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {relay && !error && (
        <div className="receivers">
          {([0, 1] as const).map((i) => (
            <div key={i} hidden={selection !== 2 && selection !== i}>
              <small>{roles[i]} hand</small>
              {links[i] === "online" ? (
                <output
                  ref={(el) => {
                    readouts.current[i] = el;
                  }}
                >
                  Enable motion
                </output>
              ) : links[i] ? (
                <img src={links[i]} alt={roles[i] + " phone QR"} />
              ) : (
                <p>Connecting…</p>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="hint">
        {relay
          ? "Scan either code. Enable motion and hold the phone upright, screen facing you."
          : "Run npm run phones and open the PC link to pair one or both hands."}
      </p>
      {error && <p>Relay disconnected. Reload to reconnect.</p>}
      <p className="hint">No phone connected? Test with J / K and Space.</p>
      <button onClick={webcam}>Enable camera</button>
      <button
        className="brush"
        onClick={() => {
          for (const i of [0, 1] as const)
            if (links[i] !== "online") input(i, null);
          begin();
        }}
      >
        Begin duel
      </button>
      <button onClick={close}>Back</button>
    </div>
  );
}
