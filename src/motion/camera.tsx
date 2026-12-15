import { useEffect, useRef, useState } from "react";
import type { Duel } from "../gameplay/duel";
import { width, height } from "./zones";
import { CameraMotion, type Movement, type TrackingStatus } from "./tracking";
import {
  frameEndpoint,
  calibrationHint,
  OpenVinoClient,
  OpenVinoPoseMapper,
  type OpenVinoDeviceMode,
  type OpenVinoTelemetry,
  type PoseLandmarks,
  type VisionBackend,
} from "./openvino-client";
function clearMotion() {
  motion.lean = motion.drop = 0;
}
import { motion } from "./practice";
import { motionDebug, motionDebugEnabled } from "./motion-debug";

const CAMERA_SAMPLE_INTERVAL_MS = 50;
const CAMERA_STALL_TIMEOUT_MS = 450;
const CAMERA_RECENTER_COUNTDOWN_SECONDS = 3;

type CameraDiagnostic = {
  frameIntervalMs: number;
  trackingMs: number;
  status: TrackingStatus;
  confidence: number;
  leftZone: number;
  rightZone: number;
  action: Movement;
  reason: string;
};

function cameraErrorMessage(error: unknown, stage: "open" | "playback") {
  if (stage === "playback")
    return "The camera opened, but its preview could not start. Retry or check whether another app is using the camera.";
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Camera permission was denied. Allow camera access for this site and use localhost or HTTPS.";
  if (name === "NotFoundError" || name === "DevicesNotFoundError")
    return "No camera was found. Connect a camera or choose another input device.";
  if (name === "NotReadableError" || name === "TrackStartError")
    return "The camera is in use or unavailable. Close other camera apps, then retry.";
  if (name === "OverconstrainedError")
    return "The selected camera could not meet the requested video settings. Choose another camera.";
  if (name === "AbortError")
    return "Camera startup was interrupted. Retry, or choose another camera.";
  if (name === "NotSupportedError")
    return "This browser does not support camera capture. Use a current browser on localhost or HTTPS.";
  return "Could not open the camera. Check browser permissions, camera connection, and whether another app is using it.";
}

function drawCover(
  context: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  mirror = true,
) {
  const { width, height } = context.canvas;
  const sourceWidth = video.videoWidth,
    sourceHeight = video.videoHeight,
    targetRatio = width / height,
    sourceRatio = sourceWidth / sourceHeight;
  let sx = 0,
    sy = 0,
    sw = sourceWidth,
    sh = sourceHeight;
  if (sourceRatio > targetRatio) {
    sw = sourceHeight * targetRatio;
    sx = (sourceWidth - sw) / 2;
  } else {
    sh = sourceWidth / targetRatio;
    sy = (sourceHeight - sh) / 2;
  }
  context.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? width : 0, 0);
  context.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);
}

function drawPoseOverlay(
  canvas: HTMLCanvasElement | null,
  landmarks: PoseLandmarks,
) {
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const pairs: Array<[keyof PoseLandmarks, keyof PoseLandmarks]> = [
    ["leftShoulder", "rightShoulder"],
    ["leftShoulder", "leftElbow"],
    ["leftElbow", "leftWrist"],
    ["rightShoulder", "rightElbow"],
    ["rightElbow", "rightWrist"],
  ];
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#8be8d1";
  for (const [aKey, bKey] of pairs) {
    const a = landmarks[aKey];
    const b = landmarks[bKey];
    if (!a || !b || a.score < 0.25 || b.score < 0.25) continue;
    ctx.beginPath();
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
    ctx.stroke();
  }

  for (const [key, pt] of Object.entries(landmarks)) {
    if (!pt || pt.score < 0.25) continue;
    ctx.fillStyle =
      key === "leftWrist" || key === "rightWrist"
        ? "#ffca6e"
        : key === "nose"
          ? "#ff6d4d"
          : "#e9f6ff";
    ctx.beginPath();
    ctx.arc(
      pt.x * w,
      pt.y * h,
      key.includes("Wrist") ? 6 : 4.5,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
}

function backendDeviceMode(backend: VisionBackend): OpenVinoDeviceMode {
  return backend === "openvino-gpu" ? "INTEL_GPU" : "INTEL_CPU";
}

export function Camera({
  quick = false,
  story,
  game,
  close,
  begin,
  setup,
  debug,
}: {
  quick?: boolean;
  story: boolean;
  game: Duel;
  close: () => void;
  begin: () => void;
  setup: boolean;
  debug: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const sample = useRef<HTMLCanvasElement>(null);
  const poseCanvas = useRef<HTMLCanvasElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const calibration = useRef<CameraMotion | null>(null);
  const ovMapper = useRef(new OpenVinoPoseMapper(true, true));
  const ovClient = useRef<OpenVinoClient | null>(null);
  const latest = useRef<Uint8ClampedArray | null>(null);
  const latestPose = useRef<PoseLandmarks | null>(null);
  const videoFaulted = useRef(false);
  const lastDiagnostic = useRef({ at: 0, key: "" });
  const lastOverlay = useRef(0);
  const lastTelemetryUi = useRef(0);
  const readyRef = useRef(false);
  const trackingStatusRef = useRef<TrackingStatus>("uncalibrated");
  const calibrateRef = useRef<(frame?: Uint8ClampedArray | null) => void>(
    () => {},
  );
  const gameRef = useRef(game);
  gameRef.current = game;
  const debugRef = useRef(debug);
  debugRef.current = debug;
  const showDiagRef = useRef(debug || motionDebugEnabled);
  useEffect(
    () => () => {
      clearMotion();
    },
    [],
  );
  const [backend, setBackend] = useState<VisionBackend>(
    document.querySelector('meta[name="pose-worker"]')
      ? "openvino-cpu"
      : "classic",
  );
  const isOpenVino = backend !== "classic";
  const isOpenVinoRef = useRef(isOpenVino);
  isOpenVinoRef.current = isOpenVino;
  const backendRef = useRef(backend);
  backendRef.current = backend;
  const [fallbackNotice, setFallbackNotice] = useState("");
  const [ovTelemetry, setOvTelemetry] = useState<OpenVinoTelemetry | null>(
    null,
  );
  const [ovMeta, setOvMeta] = useState<{
    activeDevice: string;
    fullDeviceName: string;
    openvinoVersion: string;
  } | null>(null);
  const [count, countDown] = useState(0);
  const body = true;
  const bodyRef = useRef(body);
  bodyRef.current = body;
  const [ready, setReady] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [label, status] = useState("Connecting");
  const [calibrated, setCalibrated] = useState(false);
  const [trackingStatus, setTrackingStatus] =
    useState<TrackingStatus>("uncalibrated");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceMessage, setDeviceMessage] = useState("");
  const [selectedDevice, setSelectedDevice] = useState("");
  const [retry, setRetry] = useState(0);
  const [diagnostic, setDiagnostic] = useState<CameraDiagnostic | null>(null);
  const showDiagnostics = debug || motionDebugEnabled;
  showDiagRef.current = showDiagnostics;

  function invalidateCalibration(message: string, videoFailure = false) {
    videoFaulted.current ||= videoFailure;
    calibration.current = null;
    ovMapper.current.reset();
    latest.current = null;
    latestPose.current = null;
    countDown(0);
    clearMotion();
    setCalibrated(false);
    trackingStatusRef.current = "uncalibrated";
    setTrackingStatus("uncalibrated");
    readyRef.current = false;
    setReady(false);
    status(message);
  }

  function calibrate(frame = latest.current) {
    if (isOpenVinoRef.current) {
      countDown(0);
      const pose = latestPose.current;
      if (!pose) return;
      ovMapper.current.setBodyTracking(bodyRef.current);
      if (!ovMapper.current.calibrate(pose)) {
        status("Step back slightly so nose and shoulders are visible");
        return;
      }
      videoFaulted.current = false;
      clearMotion();
      setCalibrated(true);
      trackingStatusRef.current = "uncalibrated";
      setTrackingStatus("uncalibrated");
      status("Calibrated · OpenVINO pose ready");
      return;
    }
    if (!frame || cameraError) return;
    calibration.current = new CameraMotion(frame, body, true);
    videoFaulted.current = false;
    countDown(0);
    clearMotion();
    setCalibrated(true);
    trackingStatusRef.current = "uncalibrated";
    setTrackingStatus("uncalibrated");
    status("Calibrated · hold still");
  }
  calibrateRef.current = calibrate;
  useEffect(() => {
    function center(e: KeyboardEvent) {
      if (!setup && ready && !e.repeat && e.code === "KeyR")
        calibrateRef.current();
    }
    window.addEventListener("keydown", center);
    return () => window.removeEventListener("keydown", center);
  }, [setup, ready]);

  useEffect(() => {
    if (!count) return;
    const timer = setTimeout(() => {
      if (count === 1) calibrateRef.current();
      else countDown(count - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [count]);

  useEffect(() => {
    // All tracking modes use the same camera and the same mirrored preview.
    let active = true;
    let stream: MediaStream | undefined;
    let videoTrack: MediaStreamTrack | undefined;
    const mediaDevices = navigator.mediaDevices;

    function stop() {
      if (stream) {
        if (videoTrack) {
          videoTrack.removeEventListener("mute", onMute);
          videoTrack.removeEventListener("unmute", onUnmute);
          videoTrack.removeEventListener("ended", onEnded);
        }
        stream.getTracks().forEach((track) => track.stop());
      }
      const element = video.current;
      if (element && element.srcObject === stream) element.srcObject = null;
    }

    function onMute() {
      if (active) {
        setStreaming(false);
        invalidateCalibration(
          "Camera paused · recalibrate when video resumes",
          true,
        );
      }
    }

    function onUnmute() {
      if (active && videoFaulted.current) {
        setStreaming(true);
        status("Video resumed · recalibrate");
      }
    }

    function onEnded() {
      if (!active) return;
      setStreaming(false);
      invalidateCalibration("Camera disconnected · reconnect and retry", true);
      setCameraError(
        "The camera disconnected. Reconnect it or select another camera, then retry.",
      );
    }

    async function refreshDevices() {
      try {
        if (!mediaDevices?.enumerateDevices) {
          if (active) setDeviceMessage("Camera selection is unavailable here.");
          return;
        }
        const found = await mediaDevices.enumerateDevices();
        if (active) {
          setDevices(found.filter((device) => device.kind === "videoinput"));
          setDeviceMessage("");
        }
      } catch {
        if (active)
          setDeviceMessage(
            "Camera list unavailable; using the system default.",
          );
      }
    }

    async function open() {
      setStreaming(false);
      setCameraError("");
      setReady(false);
      latest.current = null;
      status("Connecting");
      try {
        if (!mediaDevices?.getUserMedia)
          throw new DOMException("Camera API unavailable", "NotSupportedError");
        const constraints: MediaTrackConstraints = {
          width: { ideal: 640 },
          height: { ideal: 400 },
          ...(selectedDevice ? { deviceId: { exact: selectedDevice } } : {}),
        };
        stream = await mediaDevices.getUserMedia({
          video: constraints,
          audio: false,
        });
        if (!active) {
          stop();
          return;
        }
        videoTrack = stream.getVideoTracks()[0];
        if (!videoTrack)
          throw new DOMException("No video track", "NotFoundError");
        videoTrack.addEventListener("mute", onMute);
        videoTrack.addEventListener("unmute", onUnmute);
        videoTrack.addEventListener("ended", onEnded);
        video.current!.srcObject = stream;
        try {
          await video.current!.play();
        } catch {
          throw new Error("preview playback failed");
        }
        if (!active) return;
        setStreaming(true);
        await refreshDevices();
      } catch (error) {
        if (active) {
          stop();
          invalidateCalibration(cameraErrorMessage(error, "open"), true);
          setCameraError(
            error instanceof Error &&
              error.message === "preview playback failed"
              ? cameraErrorMessage(error, "playback")
              : cameraErrorMessage(error, "open"),
          );
        }
      }
    }

    void open();
    mediaDevices?.addEventListener("devicechange", refreshDevices);
    return () => {
      active = false;
      mediaDevices?.removeEventListener("devicechange", refreshDevices);
      stop();
    };
  }, [retry, selectedDevice]);

  useEffect(() => {
    if (!isOpenVino || !streaming) {
      ovClient.current?.close();
      ovClient.current = null;
      setOvTelemetry(null);
      setOvMeta(null);
      motion.vision = null;
      return;
    }
    let active = true;
    let lastPacketAt = 0;
    let phase = gameRef.current.phase;
    setCameraError("");
    status("Connecting OpenVINO worker");

    const input = document.createElement("canvas");
    input.width = 192;
    input.height = 120;
    const ctx = input.getContext("2d", { willReadFrequently: true });
    const preview = video.current!;
    let frameId = 0;
    function sampleFrame() {
      if (!active) return;
      const client = ovClient.current;
      if (
        ctx &&
        preview.readyState >= 2 &&
        preview.videoWidth &&
        client?.canSendFrame()
      ) {
        // The worker mirrors the output coordinates to match the visible video.
        drawCover(ctx, preview, false);
        client.sendFrame(ctx.getImageData(0, 0, input.width, input.height));
      }
      frameId = preview.requestVideoFrameCallback(sampleFrame);
    }
    frameId = preview.requestVideoFrameCallback(sampleFrame);
    const opened = performance.now();
    const watch = setInterval(() => {
      if (
        active &&
        performance.now() - (lastPacketAt || opened) >
          (lastPacketAt ? 3500 : 16000)
      ) {
        setFallbackNotice("Pose stream stalled · using Classic");
        invalidateCalibration("Recalibrate");
        setBackend("classic");
      }
    }, 500);
    const connectDelay = setTimeout(() => {
      if (!active) return;
      ovClient.current = new OpenVinoClient(
        frameEndpoint(),
        backendDeviceMode(backendRef.current),
        {
          onReady(msg) {
            if (!active) return;
            if (msg.input !== "rgba-192x120") {
              setFallbackNotice(
                "Restart the updated OpenVINO worker to enable pose tracking.",
              );
              invalidateCalibration("Using Classic camera");
              setBackend("classic");
              return;
            }
            setOvMeta({
              activeDevice: msg.activeDevice,
              fullDeviceName: msg.fullDeviceName,
              openvinoVersion: msg.openvinoVersion,
            });
            status(`OpenVINO ${msg.activeDevice} · align pose`);
          },
          onDeviceChanged(msg) {
            if (!active) return;
            setOvMeta((prev) => ({
              activeDevice: msg.activeDevice,
              fullDeviceName: msg.fullDeviceName,
              openvinoVersion: prev?.openvinoVersion ?? "",
            }));
            status(`OpenVINO switched to ${msg.activeDevice}`);
          },
          onError(message) {
            if (!active) return;
            setFallbackNotice(`${message} · fell back to Classic camera`);
            motion.vision = null;
            setBackend("classic");
            invalidateCalibration(
              "OpenVINO camera error · Classic Camera Zones",
            );
          },
          onUnavailable(reason) {
            if (!active) return;
            setFallbackNotice(`${reason} · fell back to Classic camera`);
            motion.vision = null;
            setBackend("classic");
            invalidateCalibration("OpenVINO offline · Classic Camera Zones");
          },
          onPose(packet) {
            if (!active) return;
            const now = performance.now();
            const frameIntervalMs = lastPacketAt ? now - lastPacketAt : 0;
            lastPacketAt = now;
            latestPose.current = packet.landmarks;
            drawPoseOverlay(poseCanvas.current, packet.landmarks);

            const hint = calibrationHint(packet.landmarks);
            if (readyRef.current !== !hint) {
              readyRef.current = !hint;
              setReady(!hint);
            }

            motion.vision = {
              backend: packet.telemetry.requestedMode,
              device: packet.telemetry.activeDevice,
              fullDeviceName: packet.telemetry.fullDeviceName,
              inferenceMs: packet.telemetry.meanInferenceMs,
              fps: packet.telemetry.captureFps,
              precision: packet.telemetry.precision,
            };
            if (now - lastTelemetryUi.current >= 180) {
              lastTelemetryUi.current = now;
              setOvTelemetry(packet.telemetry);
            }

            const currentGame = gameRef.current;
            if (currentGame.phase !== phase) {
              phase = currentGame.phase;
              ovMapper.current.setBodyTracking(bodyRef.current);
              clearMotion();
            }

            if (!ovMapper.current.isCalibrated()) {
              if (trackingStatusRef.current !== "uncalibrated") {
                trackingStatusRef.current = "uncalibrated";
                setTrackingStatus("uncalibrated");
              }
              status(
                hint || "Face and shoulders detected · ready to calibrate",
              );
              return;
            }

            const reading = ovMapper.current.read(
              packet.landmarks,
              packet.confidence,
            );
            motion.poseAt = performance.now();
            motion.confidence = reading.confidence;
            if (trackingStatusRef.current !== reading.status) {
              trackingStatusRef.current = reading.status;
              setTrackingStatus(reading.status);
            }

            if (showDiagRef.current) {
              const details: CameraDiagnostic = {
                frameIntervalMs: Number(frameIntervalMs.toFixed(1)),
                trackingMs: packet.telemetry.inferenceMs,
                status: reading.status,
                confidence: Number(reading.confidence.toFixed(2)),
                leftZone: Number(reading.zones[0].toFixed(3)),
                rightZone: Number(reading.zones[1].toFixed(3)),
                action: reading.action,
                reason: `${packet.telemetry.activeDevice}:${reading.reason}`,
              };
              const key = `${details.status}:${details.action}:${details.reason}`;
              if (
                key !== lastDiagnostic.current.key ||
                now - lastDiagnostic.current.at >= 1000
              ) {
                if (debugRef.current)
                  console.info("[motion:openvino]", details);
                else motionDebug("openvino", details);
                lastDiagnostic.current = { at: now, key };
              }
              if (now - lastOverlay.current >= 500) {
                setDiagnostic(details);
                lastOverlay.current = now;
              }
            }

            if (reading.status === "lost") {
              clearMotion();
              status("Pose lost · step into frame");
              return;
            }
            if (reading.status === "degraded") {
              clearMotion();
              status("Pose uncertain · hold still");
              return;
            }
            if (currentGame.phase === "paused") {
              clearMotion();
              status("Paused");
              return;
            }

            const input: Movement = ["guard", "left", "right"].includes(
              reading.action,
            )
              ? "ready"
              : reading.action;
            motion.lean = Math.max(-1, Math.min(1, reading.offset.x / 10));
            motion.drop = Math.max(0, Math.min(1, reading.offset.y / 8));

            if (
              input === "duck" ||
              input === "lean left" ||
              input === "lean right"
            )
              currentGame.dodge(
                input === "duck" ? 0 : input === "lean left" ? -1 : 1,
              );

            if (input !== "ready" && input !== "wait") {
              status(`${input} · ${packet.telemetry.activeDevice}`);
            } else {
              status(
                input === "ready"
                  ? `Ready · OpenVINO ${packet.telemetry.activeDevice}`
                  : `Return to center · ${packet.telemetry.activeDevice}`,
              );
            }
          },
        },
      );
    }, 120);

    return () => {
      active = false;
      preview.cancelVideoFrameCallback(frameId);
      clearInterval(watch);
      clearTimeout(connectDelay);
      ovClient.current?.close();
      ovClient.current = null;
      motion.vision = null;
    };
  }, [isOpenVino, streaming, selectedDevice]);

  useEffect(() => {
    if (isOpenVino && ovClient.current) {
      ovClient.current.setDevice(backendDeviceMode(backend));
    }
  }, [backend, isOpenVino]);

  useEffect(() => {
    ovMapper.current.setBodyTracking(body);
  }, [body]);

  useEffect(() => {
    if (!showDiagnostics) setDiagnostic(null);
  }, [showDiagnostics]);

  useEffect(() => {
    if (isOpenVino) return;
    let last = -1,
      changed = performance.now(),
      lastFrameAt = 0,
      stalled = false,
      phase = game.phase;
    const id = setInterval(() => {
      const currentVideo = video.current;
      const source = (
        currentVideo?.srcObject as MediaStream | null
      )?.getVideoTracks()[0];
      if (!currentVideo || !source || cameraError) return;
      const now = performance.now();
      const fresh = currentVideo.currentTime !== last;
      let frameIntervalMs = 0;
      if (fresh) {
        frameIntervalMs = lastFrameAt ? now - lastFrameAt : 0;
        lastFrameAt = now;
        changed = now;
        last = currentVideo.currentTime;
      }
      const videoUnavailable =
        currentVideo.readyState < 2 || source.muted || !source.enabled;
      if (
        videoUnavailable ||
        (!fresh && now - changed > CAMERA_STALL_TIMEOUT_MS)
      ) {
        if (!stalled) {
          stalled = true;
          invalidateCalibration(
            videoUnavailable
              ? "Camera paused · recalibrate when video resumes"
              : "Video stalled · recalibrate when it resumes",
            true,
          );
        }
        return;
      }
      if (!fresh) return;
      if (stalled) {
        stalled = false;
        status("Video resumed · recalibrate");
      }

      const canvas = sample.current;
      const context = canvas?.getContext("2d", { willReadFrequently: true });
      if (!canvas || !context || !currentVideo.videoWidth) return;
      drawCover(context, currentVideo);
      const pixels = context.getImageData(0, 0, width, height).data;
      latest.current = pixels;
      if (!readyRef.current) {
        readyRef.current = true;
        setReady(true);
      }

      if (game.phase !== phase) {
        phase = game.phase;
        calibration.current?.reset();
        clearMotion();
      }
      if (!calibration.current) {
        if (trackingStatusRef.current !== "uncalibrated") {
          trackingStatusRef.current = "uncalibrated";
          setTrackingStatus("uncalibrated");
        }
        if (!videoFaulted.current) status("Align");
        return;
      }

      const trackStarted = showDiagnostics ? performance.now() : 0;
      const reading = calibration.current.read(pixels);
      motion.poseAt = performance.now();
      motion.confidence = reading.confidence;
      const trackingMs = showDiagnostics ? performance.now() - trackStarted : 0;
      if (trackingStatusRef.current !== reading.status) {
        trackingStatusRef.current = reading.status;
        setTrackingStatus(reading.status);
      }
      const head = guide.current?.children[0] as HTMLElement | undefined;
      if (head)
        head.style.transform =
          "translate(" +
          (reading.offset.x / 12) * 100 +
          "%," +
          (reading.offset.y / 14) * 100 +
          "%)";

      if (showDiagnostics) {
        const details: CameraDiagnostic = {
          frameIntervalMs: Number(frameIntervalMs.toFixed(1)),
          trackingMs: Number(trackingMs.toFixed(2)),
          status: reading.status,
          confidence: Number(reading.confidence.toFixed(2)),
          leftZone: Number(reading.zones[0].toFixed(3)),
          rightZone: Number(reading.zones[1].toFixed(3)),
          action: reading.action,
          reason: reading.reason,
        };
        const key = `${details.status}:${details.action}:${details.reason}`;
        if (
          key !== lastDiagnostic.current.key ||
          now - lastDiagnostic.current.at >= 1000
        ) {
          const event = { ...details };
          if (debug) console.info("[motion:camera]", event);
          else motionDebug("camera", event);
          lastDiagnostic.current = { at: now, key };
        }
        if (now - lastOverlay.current >= 500) {
          setDiagnostic(details);
          lastOverlay.current = now;
        }
      }

      if (reading.status === "lost") {
        clearMotion();
        status("Tracking lost · recenter or recalibrate");
        return;
      }
      if (reading.status === "degraded") {
        clearMotion();
        status("Tracking uncertain · hold still or recalibrate");
        return;
      }
      if (game.phase === "paused") {
        clearMotion();
        status("Paused");
        return;
      }

      const input: Movement = ["guard", "left", "right"].includes(
        reading.action,
      )
        ? "ready"
        : reading.action;
      motion.lean = Math.max(-1, Math.min(1, reading.offset.x / 10));
      motion.drop = Math.max(0, Math.min(1, reading.offset.y / 8));

      if (input === "duck" || input === "lean left" || input === "lean right")
        game.dodge(input === "duck" ? 0 : input === "lean left" ? -1 : 1);

      if (input === "lost") {
        status("Tracking lost · recenter or recalibrate");
      } else if (input !== "ready" && input !== "wait") {
        status(`${input} · ${reading.reason}`);
      } else if (!videoFaulted.current) {
        status(input === "ready" ? "Ready" : "Return to center");
      }
    }, CAMERA_SAMPLE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [game, cameraError, debug, showDiagnostics, isOpenVino]);

  function switchBackend(next: VisionBackend) {
    if (next === backend) return;
    setFallbackNotice("");
    setCameraError("");
    const wasOpenVino = backend !== "classic";
    const willBeOpenVino = next !== "classic";
    if (!wasOpenVino || !willBeOpenVino) {
      invalidateCalibration(
        willBeOpenVino
          ? "Connecting OpenVINO worker"
          : "Classic Camera Zones · align",
      );
    }
    setBackend(next);
  }

  function selectCamera(deviceId: string) {
    invalidateCalibration("Camera changed · recalibrate");
    setCameraError("");
    setSelectedDevice(deviceId);
  }

  function startCalibration() {
    if (!ready) return;
    if (isOpenVino) {
      const pose = latestPose.current;
      if (!pose) return;
      invalidateCalibration("Hold still · calibrating OpenVINO pose");
      latestPose.current = pose;
      if (body) countDown(CAMERA_RECENTER_COUNTDOWN_SECONDS);
      else calibrate();
      return;
    }
    const frame = latest.current;
    if (!frame) return;
    invalidateCalibration("Hold still and face forward");
    latest.current = frame;
    if (body) countDown(CAMERA_RECENTER_COUNTDOWN_SECONDS);
    else calibrate(frame);
  }

  function retryCamera() {
    invalidateCalibration("Connecting");
    setCameraError("");
    setRetry((value) => value + 1);
  }

  return (
    <div className={setup ? "studio" : "live"}>
      <canvas ref={sample} width={width} height={height} hidden />
      {setup && (
        <small>
          {quick
            ? "Quick Duel · Camera evasion"
            : story
              ? "Story · Camera evasion"
              : "Character · local practice"}
        </small>
      )}
      <div className="backend-switch" role="group" aria-label="Vision backend">
        {(
          [
            ["openvino-gpu", "OpenVINO · Intel GPU"],
            ["openvino-cpu", "OpenVINO · CPU"],
            ["classic", "Classic camera"],
          ] as const
        ).map(([id, text]) => (
          <button
            key={id}
            aria-pressed={backend === id}
            onClick={() => switchBackend(id)}
          >
            {text}
          </button>
        ))}
      </div>
      {fallbackNotice && (
        <p className="fallback-notice" role="status">
          {fallbackNotice}
        </p>
      )}
      {isOpenVino && (ovTelemetry || ovMeta) && (
        <div className="openvino-badge" aria-live="polite">
          <span>
            {ovTelemetry?.fullDeviceName ??
              ovMeta?.fullDeviceName ??
              "Intel OpenVINO"}
          </span>
          <small>
            {ovTelemetry
              ? `${ovTelemetry.activeDevice} · ${ovTelemetry.precision} · ${ovTelemetry.meanInferenceMs} ms (p95 ${ovTelemetry.p95InferenceMs} ms) · ${ovTelemetry.captureFps} FPS`
              : `${ovMeta?.activeDevice ?? ""} · OpenVINO ${ovMeta?.openvinoVersion ?? ""}`}
          </small>
        </div>
      )}
      <div className="feed">
        <video ref={video} muted playsInline />
        {isOpenVino && streaming && (
          <canvas
            ref={poseCanvas}
            className="pose-canvas"
            width={320}
            height={200}
          />
        )}
        <i />
        <i />
        {!isOpenVino && (
          <div ref={guide} className="guide">
            <em />
          </div>
        )}
        {showDiagnostics && diagnostic && (
          <pre className="camera-debug" aria-live="polite">
            {diagnostic.frameIntervalMs} ms · track {diagnostic.trackingMs} ms ·{" "}
            {diagnostic.status} · conf {diagnostic.confidence}
            {"\n"}zones {diagnostic.leftZone} / {diagnostic.rightZone}
            {"\n"}
            {diagnostic.action} · {diagnostic.reason}
          </pre>
        )}
      </div>
      <strong aria-live="polite">
        ● {isOpenVino ? "OpenVINO" : "Camera"} ·{" "}
        {cameraError ? "Unavailable" : label}
        {calibrated && trackingStatus !== "ok" && " · " + trackingStatus}
      </strong>
      {cameraError && (
        <div className="camera-error" role="alert">
          <p>{cameraError}</p>
          <button onClick={retryCamera}>Retry camera</button>
        </div>
      )}
      {devices.length > 1 && (
        <label className="camera-device">
          Camera input
          <select
            value={selectedDevice}
            onChange={(event) => selectCamera(event.target.value)}
          >
            <option value="">System default</option>
            {devices.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || `Camera ${index + 1}`}
              </option>
            ))}
          </select>
        </label>
      )}
      {deviceMessage && <small>{deviceMessage}</small>}
      {setup && !cameraError && (
        <>
          <p>
            {isOpenVino
              ? "Stand centered with your shoulders in frame. Lean or duck to evade. Phones control strikes and guards."
              : "Center your face, then lean or duck to evade. Use phones or keyboard to attack and guard."}
          </p>

          {body && (
            <p className="hint">
              Keep your face in view. Lean or dip, then recenter.
            </p>
          )}
          <div>
            <button
              data-remote="Calibrate"
              disabled={!ready || !!count}
              onClick={startCalibration}
            >
              {count
                ? "Hold still · " + count
                : calibrated
                  ? "Recalibrate"
                  : "Calibrate"}
            </button>
            <button data-remote="Back" onClick={close}>
              Back
            </button>
          </div>
          {calibrated && ready && trackingStatus === "ok" && (
            <button
              data-remote={quick ? "Choose difficulty" : "Begin story"}
              className="brush"
              onClick={begin}
            >
              {quick ? "Choose difficulty" : "Begin story"}
            </button>
          )}
        </>
      )}
      {!setup && !cameraError && (
        <div className="camera-controls">
          <small>Hold still and face forward to recenter.</small>
          <button disabled={!ready} onClick={() => calibrate()}>
            Recalibrate now
          </button>
        </div>
      )}
      {(!setup || cameraError) && (
        <button onClick={close}>{setup ? "Back" : "Camera off"}</button>
      )}
    </div>
  );
}
