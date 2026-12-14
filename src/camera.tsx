import { useRef, useEffect, useState } from "react";
import type { Duel } from "./duel";
import { width, height } from "./zones";
import { CameraMotion, type Movement } from "./tracking";
import { clearMotion, motion } from "./practice";

export function Camera({
  game,
  close,
  begin,
  setup,
}: {
  game: Duel;
  close: () => void;
  begin: () => void;
  setup: boolean;
}) {
  const [count, countDown] = useState(0);
  useEffect(() => {
    if (!count) return;
    const timer = setTimeout(() => {
      if (count === 1) calibrate();
      countDown(count - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [count]);
  const video = useRef<HTMLVideoElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const calibration = useRef<CameraMotion | null>(null);
  const latest = useRef<Uint8ClampedArray | null>(null);
  const [body, track] = useState(false);
  const [ready, setReady] = useState(false),
    [failed, fail] = useState(false);
  const [label, status] = useState("Connecting");
  const [calibrated, set] = useState(false);
  function reset() {
    countDown(0);
    calibration.current = null;

    clearMotion();
    set(false);
    status("Align");
  }
  function calibrate() {
    if (!latest.current || failed) return;
    clearMotion();
    calibration.current = new CameraMotion(latest.current, body);
    set(true);
  }
  useEffect(() => {
    let active = true,
      stream: MediaStream | undefined;
    function stop() {
      clearMotion();
      stream?.getTracks().forEach((t) => t.stop());
    }
    async function open() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 400 },
          audio: false,
        });
        if (!active) {
          stop();
          return;
        }
        stream.getVideoTracks()[0].onended = () => {
          if (active) {
            stop();
            fail(true);
          }
        };
        video.current!.srcObject = stream;
        await video.current!.play();
      } catch {
        if (active) {
          stop();
          fail(true);
        }
      }
    }
    void open();
    return () => {
      active = false;
      stop();
    };
  }, []);
  useEffect(() => {
    let last = -1,
      changed = performance.now(),
      sticky = 0,
      phase = game.phase;
    const id = setInterval(() => {
      const v = video.current;
      const source = (v?.srcObject as MediaStream | null)?.getVideoTracks()[0];
      if (!v || !source || failed) return;
      const fresh = v.currentTime !== last;
      if (fresh) {
        changed = performance.now();
        last = v.currentTime;
      }
      if (
        v.readyState < 2 ||
        source.muted ||
        !source.enabled ||
        performance.now() - changed > 450
      ) {
        clearMotion();
        calibration.current?.reset();

        latest.current = null;
        setReady(false);
        status("Waiting for video");
        return;
      }
      if (game.phase !== phase) {
        phase = game.phase;
        calibration.current?.reset();

        clearMotion();
      }
      if (game.phase === "paused" || !fresh) return;
      const canvas = sample.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.setTransform(-1, 0, 0, 1, width, 0);
      ctx.drawImage(v, 0, 0, width, height);
      const pixels = ctx.getImageData(0, 0, width, height).data;
      latest.current = pixels;
      setReady(true);
      if (!calibration.current) {
        status("Align");
        return;
      }
      const { action, offset } = calibration.current.read(pixels);
      const head = guide.current?.children[0] as HTMLElement;
      if (head)
        head.style.transform =
          "translate(" +
          (offset.x / 12) * 100 +
          "%," +
          (offset.y / 14) * 100 +
          "%)";
      const input: Movement = action;
      motion.lean = Math.max(-1, Math.min(1, offset.x / 10));
      motion.drop = Math.max(0, Math.min(1, offset.y / 8));
      motion.guard = input === "guard";
      if (input === "left" || input === "right")
        game.strike(input === "left" ? -1 : 1);
      if (input === "duck" || input === "lean left" || input === "lean right")
        game.dodge(input === "duck" ? 0 : input === "lean left" ? -1 : 1);
      if (input === "lost") {
        status("Recenter head");
        sticky = 0;
      } else if (input !== "ready" && input !== "wait") {
        status(input);
        sticky = performance.now() + 400;
      } else if (performance.now() > sticky)
        status(input === "ready" ? "Ready" : "Return to center");
    }, 50);
    return () => clearInterval(id);
  }, [game, failed]);
  const sample = useRef<HTMLCanvasElement>(null);
  return (
    <div className={setup ? "studio" : "live"}>
      <canvas ref={sample} width={width} height={height} hidden />
      {setup && (
        <>
          <small>Character · local practice</small>
        </>
      )}
      <div className="feed">
        <video ref={video} muted playsInline />
        <i />
        <i />
        <div ref={guide} className="guide">
          <em hidden={!body} />
        </div>
      </div>
      {failed ? (
        <p>Camera unavailable. Return to Character to test without a camera.</p>
      ) : (
        <strong>● Camera · {label}</strong>
      )}
      {setup && !failed && (
        <>
          <p>
            Keep hands clear of the boxes to calibrate. Reach into either box to
            strike or both to guard.
          </p>
          <label>
            <input
              type="checkbox"
              checked={body}
              onChange={() => {
                reset();
                track(!body);
              }}
            />{" "}
            Track lean and duck
          </label>
          {body && (
            <p className="hint">
              Fit your face in the oval before calibration. Lean or dip, then
              recenter.
            </p>
          )}
          <div>
            <button
              disabled={!ready || !!count}
              onClick={() => {
                if (body) {
                  reset();
                  countDown(4);
                } else calibrate();
              }}
            >
              {count
                ? "Hold still · " + count
                : calibrated
                  ? "Recalibrate"
                  : "Calibrate"}
            </button>
            <button onClick={close}>Back</button>
          </div>
          {calibrated && ready && (
            <button className="brush" onClick={begin}>
              Begin duel
            </button>
          )}
        </>
      )}
      {(!setup || failed) && (
        <button onClick={close}>{setup ? "Back" : "Camera off"}</button>
      )}
    </div>
  );
}
