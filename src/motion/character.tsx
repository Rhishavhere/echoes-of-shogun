import { road } from "../gameplay/road";
import { useEffect, useRef, useState } from "react";
import { clearMotion, motion } from "./practice";
import { HandControls } from "./controls";
import { validSample } from "./packet.mjs";
import type { Duel } from "../gameplay/duel";
import { motionDebug, motionDebugEnabled } from "./motion-debug";

const relay = !!document.querySelector('meta[name="hand-relay"]');
const roles = ["Left", "Right"] as const;

export function Character({
  quick = false,
  lab = false,
  story,
  game,
  setup,
  close,
  webcam,
  begin,
}: {
  quick?: boolean;
  lab?: boolean;
  story: boolean;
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
  useEffect(() => {
    game.onFeedback = (action, side) => controls.current.feedback(action, side);
    return () => {
      game.onFeedback = undefined;
    };
  }, [game]);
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
    // Only explicit, currently mounted actions can be invoked. A screen change
    // invalidates taps from either phone, including delayed taps from a replay.
    let version = 0,
      prior = "",
      stats = "",
      blockedUntil = 0;
    function sync() {
      if (
        lab ||
        ws?.readyState !== 1 ||
        !motion.sensors.some((s) => s.connected)
      )
        return [];
      const buttons = document.querySelector("dialog[open]")
        ? []
        : Array.from(
            document.querySelectorAll<HTMLButtonElement>(
              "button[data-remote]:not(:disabled)",
            ),
          ).filter(
            (b) =>
              !b.closest("[hidden]") ||
              b.parentElement?.hasAttribute("data-commands"),
          );
      const names = buttons.map((b) => b.dataset.remote).join("|");
      const duel = actor.current;
      const screen = duel.phase + "/" + names;
      if (screen !== prior) {
        prior = screen;
        ws.send("menu:" + ++version + ":" + names);
      }
      const row =
        duel.phase === "fight" ||
        duel.phase === "paused" ||
        duel.phase === "end"
          ? [duel.hp, duel.enemy, duel.run ? duel.run.wins + 1 : 0].join(",")
          : "";
      if (row !== stats) {
        stats = row;
        ws.send("hud:" + row);
      }
      return buttons;
    }
    const diagnostics = motionDebugEnabled
      ? {
          started: [performance.now(), performance.now()],
          lastReceive: [0, 0],
          lastPhoneTime: [0, 0],
          maxReceiveInterval: [0, 0],
          maxPhoneInterval: [0, 0],
          relayHandling: [0, 0],
          relayReceivedAt: [0, 0],
          relayForwardedAt: [0, 0],
          received: [0, 0],
          phaseSkips: [0, 0],
        }
      : null;
    if (ws) {
      motion.command = (command) => {
        if (ws.readyState === 1) ws.send(command);
      };
      ws.onmessage = (e) => {
        if (!active) return;
        const { i, code, connected, values, walk, relayDiag, tap } = JSON.parse(
          e.data,
        );
        if (i !== 0 && i !== 1) return;
        if (typeof tap === "string") {
          const [screen, index] = tap.split(":").map(Number);
          const button = sync()[index];
          if (
            screen === version &&
            button &&
            performance.now() > blockedUntil
          ) {
            blockedUntil = performance.now() + 250;
            button.click();
          }
          return;
        }
        if (walk) {
          road.pad(i, walk);
          return;
        }
        if (validSample(values)) {
          const receivedAt = performance.now();
          last[i] = receivedAt;
          const sensor = motion.sensors[i];
          sensor.times.push(receivedAt);
          while (
            sensor.times.length > 120 ||
            sensor.times[0] < receivedAt - 1000
          )
            sensor.times.shift();
          sensor.peak = Math.max(
            sensor.peak,
            Math.hypot(values[5], values[6], values[7]),
          );
          if (diagnostics) {
            const receiveInterval = diagnostics.lastReceive[i]
              ? receivedAt - diagnostics.lastReceive[i]
              : 0;
            const phoneInterval = diagnostics.lastPhoneTime[i]
              ? values[1] - diagnostics.lastPhoneTime[i]
              : 0;
            diagnostics.lastReceive[i] = receivedAt;
            diagnostics.lastPhoneTime[i] = values[1];
            diagnostics.maxReceiveInterval[i] = Math.max(
              diagnostics.maxReceiveInterval[i],
              receiveInterval,
            );
            diagnostics.maxPhoneInterval[i] = Math.max(
              diagnostics.maxPhoneInterval[i],
              phoneInterval,
            );
            const relayReceivedAt = relayDiag?.receivedAt;
            const relayForwardedAt = relayDiag?.forwardedAt;
            diagnostics.relayHandling[i] =
              typeof relayReceivedAt === "number" &&
              typeof relayForwardedAt === "number"
                ? relayForwardedAt - relayReceivedAt
                : 0;
            diagnostics.relayReceivedAt[i] =
              typeof relayReceivedAt === "number" ? relayReceivedAt : 0;
            diagnostics.relayForwardedAt[i] =
              typeof relayForwardedAt === "number" ? relayForwardedAt : 0;
            diagnostics.received[i]++;
            if (receivedAt - diagnostics.started[i] >= 1000) {
              motionDebug("game-input", {
                hand: i === 0 ? "left" : "right",
                windowMs: Math.round(receivedAt - diagnostics.started[i]),
                samples: diagnostics.received[i],
                phaseSkips: diagnostics.phaseSkips[i],
                phoneSampleIntervalMs: Number(
                  diagnostics.maxPhoneInterval[i].toFixed(1),
                ),
                gameReceiveIntervalMs: Number(
                  diagnostics.maxReceiveInterval[i].toFixed(1),
                ),
                relayHandlingMs: Number(
                  diagnostics.relayHandling[i].toFixed(3),
                ),
                relayReceivedAt: Number(
                  diagnostics.relayReceivedAt[i].toFixed(1),
                ),
                relayForwardedAt: Number(
                  diagnostics.relayForwardedAt[i].toFixed(1),
                ),
                phoneTimestamp: values[1],
                gameReceivedAt: Number(receivedAt.toFixed(1)),
              });
              diagnostics.started[i] = receivedAt;
              diagnostics.received[i] = 0;
              diagnostics.phaseSkips[i] = 0;
              diagnostics.maxReceiveInterval[i] = 0;
              diagnostics.maxPhoneInterval[i] = 0;
            }
          }
          if (
            actor.current.phase === "fight" ||
            actor.current.phase === "travel" ||
            actor.current.phase === "intro" ||
            actor.current.phase === "view" ||
            actor.current.phase === "paused"
          )
            input(i, values);
          else if (diagnostics) diagnostics.phaseSkips[i]++;
        } else if (connected || typeof code === "string") {
          prior = stats = "";
          Object.assign(motion.sensors[i], {
            connected: !!connected,
            times: [],
            peak: 0,
          });
          input(i, null);
          setLinks((old) =>
            old.map((v, j) => (j === i ? (connected ? "online" : code) : v)),
          );
        }
      };
      ws.onclose = () => {
        if (active)
          for (const sensor of motion.sensors) sensor.connected = false;
        if (active) {
          reset();
          setLinks(["", ""]);
          fail(true);
        }
      };
    }
    const id = setInterval(() => {
      sync();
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
      motion.command = null;
      for (const sensor of motion.sensors) sensor.connected = false;
      ws?.close();
      clearMotion();
      motion.free = false;
    };
  }, []);
  if (lab)
    return (
      <div className="lab-pair">
        {relay && !error ? (
          roles.map((name, i) => (
            <div key={name}>
              {links[i] === "online" ? (
                <output
                  ref={(el) => {
                    readouts.current[i] = el;
                  }}
                >
                  Enable motion
                </output>
              ) : links[i] ? (
                <img src={links[i]} alt={name + " phone QR"} />
              ) : (
                <span>Connecting…</span>
              )}
              <small>{name}</small>
            </div>
          ))
        ) : (
          <p>Pairing unavailable. Use J and K or open the Windows game.</p>
        )}
      </div>
    );
  if (!setup) return null;
  return (
    <div className="studio practice">
      <small>
        {quick
          ? "Quick Duel · Motion setup"
          : story
            ? "Story · Motion setup"
            : "Training ground · Camera off"}
      </small>
      <h2>{story || quick ? "Pair your phones" : "Character"}</h2>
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
          : "Phone pairing is offline. Close the game, connect to private Wi-Fi and reopen the EXE. For a source build, run npm run phones."}
      </p>
      {error && <p>Relay disconnected. Reload to reconnect.</p>}
      <p className="hint">
        {story
          ? "Reach to strike. Raise a hand to guard. Add a camera to lean or duck."
          : "No phone connected? Test with J / K and Space."}
      </p>
      <button data-remote="Add camera" onClick={webcam}>
        Add camera evasion
      </button>
      <button
        data-remote={quick ? "Choose difficulty" : "Begin story"}
        className="brush"
        onClick={() => {
          for (const i of [0, 1] as const)
            if (links[i] !== "online") input(i, null);
          begin();
        }}
      >
        {quick ? "Choose difficulty" : "Begin story"}
      </button>
      <button data-remote="Back" onClick={close}>
        Back
      </button>
    </div>
  );
}
