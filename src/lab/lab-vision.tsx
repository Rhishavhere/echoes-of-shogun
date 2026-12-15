/// <reference types="vite/client" />
import { useEffect, useRef, useState } from "react";
import still from "../ui/sun-pose.webp?inline";
import {
  OpenVinoClient,
  frameEndpoint,
  type OpenVinoPosePacket,
  type PoseLandmark,
  type OpenVinoDeviceMode,
} from "../motion/openvino-client";
import type { LabSession } from "./lab-stage";

function rig(s: LabSession, p: OpenVinoPosePacket) {
  const {
    leftShoulder: l,
    rightShoulder: r,
    nose,
    leftWrist: lw,
    rightWrist: rw,
  } = p.landmarks;
  const span = Math.abs(l.x - r.x);
  if (Math.min(l.score, r.score, nose.score) < 0.28 || span < 0.07) {
    s.poseAt = -Infinity;
    return;
  }
  const hand = (a: PoseLandmark, b: PoseLandmark) =>
    b.score < 0.26
      ? null
      : {
          x: ((b.x - a.x) * 0.5) / span,
          y: (((a.y - b.y) * 0.5) / span) * 0.625,
          z: 0.19,
          roll: 0,
        };
  const pose = s.handPose;
  pose.hands = [hand(r, rw), hand(l, lw)];
  pose.lean = Math.max(-1, Math.min(1, ((l.x + r.x) * 0.5 - 0.5) * 3));
  pose.drop = Math.min(1, Math.max(0, (nose.y - 0.38) * 3));
  s.poseAt = performance.now();
}
export function Trace({
  samples,
  scale = 1,
}: {
  samples: number[];
  scale?: number;
}) {
  const values = samples.slice(-40);
  return (
    <svg
      viewBox="0 0 228 40"
      preserveAspectRatio="none"
      className="lab-trace"
      aria-hidden="true"
    >
      <path
        d="M0 10H228 M0 20H228 M0 30H228"
        strokeDasharray="2 4"
        opacity=".18"
      />
      <polyline
        points={values
          .map(
            (v, i) =>
              (i * 228) / Math.max(1, values.length - 1) +
              "," +
              (37 - 34 * Math.min(1, v / scale)),
          )
          .join(" ")}
      />
    </svg>
  );
}
type Result = { name: string; mean: number; p95: number; series: number[] };
export function Vision({ s, live }: { s: LabSession; live: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, set] = useState(
    live ? "Camera off · local processing" : "Ready · no camera required",
  );
  const [busy, run] = useState(false);
  const [packet, read] = useState<OpenVinoPosePacket | null>(null);
  const [series, plot] = useState<number[]>([]);
  const [results, save] = useState<Result[]>([]);
  const [modes, list] = useState<string[]>([]);
  const [mode, select] = useState<OpenVinoDeviceMode>("INTEL_CPU");
  useEffect(() => {
    if (!busy) return;
    let active = true,
      stream: MediaStream | undefined,
      client: OpenVinoClient | undefined,
      frame = 0,
      presented = 0,
      sent = 0,
      callback = 0,
      ready = false,
      count = 0,
      samples: number[] = [],
      target = mode;
    const canvas = document.createElement("canvas");
    canvas.width = 192;
    canvas.height = 120;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const image = new Image();
    let last = performance.now();
    const fail = (reason: string) => {
      if (active) {
        set(reason);
        run(false);
      }
    };
    const timer = setInterval(() => {
      if (performance.now() - last > 12000)
        fail("No frames received. Check the local OpenVINO worker.");
    }, 1000);
    const send = () => {
      if (!active) return;
      if (
        client?.canSendFrame() &&
        ready &&
        (!live ||
          (video.current &&
            video.current.readyState >= 2 &&
            presented !== sent))
      ) {
        if (live) {
          sent = presented;
          ctx.drawImage(video.current!, 0, 0, 192, 120);
        }
        client.sendFrame(ctx.getImageData(0, 0, 192, 120));
      }
      frame = requestAnimationFrame(send);
    };
    async function start() {
      read(null);
      plot([]);
      save([]);
      set("Connecting to OpenVINO…");
      if (!live) {
        image.src = still;
        await image.decode();
        ctx.drawImage(image, 0, 0, 192, 120);
      }
      if (!active) return;
      let hardware: string[] = [];
      client = new OpenVinoClient(
        frameEndpoint(),
        target,
        {
          onReady(m) {
            if (m.input !== "rgba-192x120") {
              fail("Update the OpenVINO worker to enable pose input.");
              return;
            }
            hardware = m.availableIntelDevices;
            list(hardware);
            if (live) {
              set("Waiting for camera access…");
              if (!navigator.mediaDevices?.getUserMedia) {
                fail("Camera unavailable. Check your permissions.");
                return;
              }
              navigator.mediaDevices
                .getUserMedia({
                  video: { width: 640, height: 400 },
                  audio: false,
                })
                .then(async (source) => {
                  if (!active || !video.current) {
                    source.getTracks().forEach((t) => t.stop());
                    return;
                  }
                  stream = source;
                  video.current.srcObject = source;
                  const preview = video.current;
                  await preview.play();
                  const next = () => {
                    if (!active) return;
                    presented++;
                    callback = preview.requestVideoFrameCallback(next);
                  };
                  if (active)
                    callback = preview.requestVideoFrameCallback(next);
                })
                .catch(() =>
                  fail("Camera unavailable. Check your permissions."),
                );
            }
          },
          onDeviceChanged(m) {
            if (m.requestedMode !== target) {
              fail("Requested device unavailable.");
              return;
            }
            ready = true;
            last = performance.now();
          },
          onPose(p) {
            if (!active || !ready || p.telemetry.requestedMode !== target)
              return;
            last = performance.now();
            const telemetry = p.telemetry;
            if (live) {
              read(p);
              rig(s, p);
              set(
                s.poseAt === -Infinity
                  ? "Center your face and shoulders"
                  : "Tracking · mirrored",
              );
              plot((old) => [...old.slice(-39), telemetry.inferenceMs]);
              return;
            }
            count++;
            if (count > 6) samples.push(telemetry.inferenceMs);
            plot([...samples]);
            set(
              telemetry.activeDevice +
                " · " +
                (count <= 6 ? "warming up" : samples.length + " / 40"),
            );
            if (samples.length < 40) return;
            const measured = [...samples];
            const p95 = [...measured].sort((a, b) => a - b)[37];
            save((old) => [
              ...old,
              {
                name: telemetry.fullDeviceName,
                mean: measured.reduce((a, b) => a + b, 0) / 40,
                p95,
                series: measured,
              },
            ]);
            if (target === "INTEL_CPU" && hardware.includes("INTEL_GPU")) {
              target = "INTEL_GPU";
              ready = false;
              count = 0;
              samples = [];
              client?.setDevice(target);
            } else {
              set("Benchmark complete");
              run(false);
            }
          },
          onError: fail,
          onUnavailable: () =>
            fail("Worker offline · launch the Windows game with OpenVINO."),
        },
        6000,
      );
      send();
    }
    void start().catch(() => fail("Unable to load the reference image."));
    return () => {
      active = false;
      s.poseAt = -Infinity;
      cancelAnimationFrame(frame);
      if (callback) video.current?.cancelVideoFrameCallback(callback);
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      client?.close();
    };
  }, [busy, mode, s, live]);
  const telemetry = packet?.telemetry;
  const joints = packet?.landmarks;
  const pts = joints
    ? [
        joints.nose,
        joints.leftShoulder,
        joints.rightShoulder,
        joints.leftElbow,
        joints.rightElbow,
        joints.leftWrist,
        joints.rightWrist,
      ]
    : [];
  return (
    <>
      <small>Intel® OpenVINO™　/　MoveNet</small>
      <h2>{live ? "Pose mirror" : "Inference lab"}</h2>
      {live ? (
        <>
          <div className="lab-video" hidden={!busy}>
            <video ref={video} playsInline muted />
            <svg viewBox="0 0 192 120">
              {[
                [0, 1],
                [0, 2],
                [1, 2],
                [1, 3],
                [2, 4],
                [3, 5],
                [4, 6],
              ].map(([a, b]) => {
                const p = pts[a],
                  q = pts[b];
                return p && q && Math.min(p.score, q.score) > 0.26 ? (
                  <line
                    key={a + "-" + b}
                    x1={p.x * 192}
                    y1={p.y * 120}
                    x2={q.x * 192}
                    y2={q.y * 120}
                  />
                ) : null;
              })}
              {pts.map(
                (p, i) =>
                  p &&
                  p.score > 0.26 && (
                    <circle key={i} cx={p.x * 192} cy={p.y * 120} r="1.8" />
                  ),
              )}
            </svg>
          </div>
          {!busy && (
            <p>
              Stand back so your shoulders and wrists are visible. Raise either
              hand or lean to move the rig. Camera frames stay on this PC.
            </p>
          )}
          {busy && telemetry && (
            <>
              <div className="lab-numbers">
                <b>{telemetry.inferenceMs.toFixed(1)} ms</b>
                <b>{Math.round(telemetry.captureFps)} fps</b>
                <b>{telemetry.activeDevice}</b>
              </div>
              <div className="joint-scores">
                {["Nose", "L shoulder", "R shoulder", "L wrist", "R wrist"].map(
                  (k, i) => (
                    <span key={k}>
                      {k}{" "}
                      <b>
                        {Math.round(
                          100 * (pts[[0, 1, 2, 5, 6][i]]?.score ?? 0),
                        )}
                        %
                      </b>
                    </span>
                  ),
                )}
              </div>
            </>
          )}
          {!busy && modes.includes("INTEL_GPU") && (
            <select
              value={mode}
              onChange={(e) => select(e.target.value as OpenVinoDeviceMode)}
            >
              <option value="INTEL_CPU">CPU</option>
              <option value="INTEL_GPU">Intel GPU</option>
            </select>
          )}
        </>
      ) : (
        <>
          <p>
            Six warm-up frames, then 40 measured inferences per supported
            device. The same local image is used for each run.
          </p>
          {results.map((r, i) => (
            <div key={r.name} className="lab-result">
              <small>
                {i ? "Intel GPU" : "CPU"} · {r.name}
              </small>
              <Trace
                samples={r.series}
                scale={Math.max(...results.flatMap((r) => r.series)) || 1}
              />
              <div className="lab-numbers">
                <b>{r.mean.toFixed(2)} ms avg</b>
                <b>{r.p95.toFixed(2)} ms P95</b>
              </div>
            </div>
          ))}
          {!!results.length && !modes.includes("INTEL_GPU") && (
            <p>Intel GPU unavailable on this PC.</p>
          )}
        </>
      )}
      {busy && <Trace samples={series} scale={Math.max(1, ...series)} />}
      <div className="lab-status" role="status">
        {status}
      </div>
      <button
        className="lab-primary"
        onClick={() => {
          if (busy) set(live ? "Camera off" : "Benchmark stopped");
          run(!busy);
        }}
      >
        {busy ? "Stop" : live ? "Enable camera" : "Run benchmark"}
      </button>
    </>
  );
}
