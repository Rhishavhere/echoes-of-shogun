"""Local Intel OpenVINO MoveNet pose worker and GPU vs CPU benchmark."""

from __future__ import annotations

import argparse
import asyncio
import json
import signal
import os
import re
import sys
import threading
import time
from collections import deque
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import openvino as ov
from websockets.asyncio.server import ServerConnection, serve
from websockets.exceptions import ConnectionClosedOK

from setup_model import IR_XML, META_JSON, inspect_layout_and_dtype

MODELS_DIR = Path(__file__).resolve().parent / "models"
CACHE_DIR = Path(os.getenv("SHOGUN_DATA", MODELS_DIR)) / "cache"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 4194

COCO_KEYPOINTS = {
    "nose": 0,
    "leftShoulder": 5,
    "rightShoulder": 6,
    "leftElbow": 7,
    "rightElbow": 8,
    "leftWrist": 9,
    "rightWrist": 10,
}


@dataclass(frozen=True)
class IntelDevices:
    intel_gpu: str | None
    intel_cpu: str
    full_names: dict[str, str]
    available_modes: list[str]

    def resolve(self, mode: str) -> tuple[str, str]:
        normalized = mode.upper()
        if normalized == "INTEL_GPU" and self.intel_gpu:
            return "INTEL_GPU", self.intel_gpu
        if normalized == "AUTO" and self.intel_gpu:
            return "AUTO", f"AUTO:{self.intel_gpu},{self.intel_cpu}"
        return "INTEL_CPU", self.intel_cpu


def detect_intel_devices(core: ov.Core) -> IntelDevices:
    devices = list(core.available_devices)
    full_names: dict[str, str] = {}
    intel_gpu: str | None = None

    for dev in devices:
        try:
            full_name = str(core.get_property(dev, "FULL_DEVICE_NAME"))
        except Exception:
            full_name = dev
        full_names[dev] = full_name

    for dev in devices:
        if dev.startswith("GPU") and "intel" in full_names.get(dev, "").lower():
            intel_gpu = dev
            break

    intel_cpu = "CPU" if "CPU" in devices else devices[0]
    modes = []
    if intel_gpu:
        modes.append("INTEL_GPU")
    modes.append("INTEL_CPU")
    if intel_gpu:
        modes.append("AUTO")

    return IntelDevices(
        intel_gpu=intel_gpu,
        intel_cpu=intel_cpu,
        full_names=full_names,
        available_modes=modes,
    )


class PoseEngine:
    """Thread-safe OpenVINO MoveNet runner restricted to Intel silicon."""

    def __init__(self, initial_mode: str = "INTEL_GPU") -> None:
        if not IR_XML.exists():
            raise FileNotFoundError(
                f"Missing OpenVINO IR at {IR_XML}. Run: python vision/setup_model.py"
            )
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        self.core = ov.Core()
        self.core.set_property({"CACHE_DIR": str(CACHE_DIR)})
        self.devices = detect_intel_devices(self.core)
        self.model = self.core.read_model(str(IR_XML))

        if META_JSON.exists():
            self.meta = json.loads(META_JSON.read_text(encoding="utf-8"))
        else:
            self.meta = inspect_layout_and_dtype(self.model)

        self.height = int(self.meta["height"])
        self.width = int(self.meta["width"])
        self.layout = str(self.meta["layout"])
        self.dtype_name = str(self.meta["dtype"])
        self.np_dtype = {
            "u8": np.uint8,
            "i32": np.int32,
            "i64": np.int64,
            "f16": np.float16,
            "f32": np.float32,
        }.get(self.dtype_name, np.float32)

        self._lock = threading.Lock()
        self._compiled_cache: dict[str, ov.CompiledModel] = {}
        self._requests: dict[str, ov.InferRequest] = {}
        self.requested_mode = "INTEL_CPU"
        self.active_device = self.devices.intel_cpu
        self.set_mode(initial_mode)

    def _get_request(self, target_device: str) -> tuple[ov.CompiledModel, ov.InferRequest]:
        if target_device not in self._compiled_cache:
            config = {}
            if target_device.startswith("GPU") or target_device == "CPU":
                config["PERFORMANCE_HINT"] = "LATENCY"
            compiled = self.core.compile_model(self.model, target_device, config)
            self._compiled_cache[target_device] = compiled
            self._requests[target_device] = compiled.create_infer_request()
        return self._compiled_cache[target_device], self._requests[target_device]

    def set_mode(self, mode: str) -> tuple[str, str]:
        resolved_mode, target_device = self.devices.resolve(mode)
        with self._lock:
            self._get_request(target_device)
            self.requested_mode = resolved_mode
            self.active_device = target_device
        return resolved_mode, target_device

    def active_full_name(self) -> str:
        if self.active_device.startswith("AUTO:") and self.devices.intel_gpu:
            return self.devices.full_names.get(
                self.devices.intel_gpu, self.active_device
            )
        return self.devices.full_names.get(self.active_device, self.active_device)

    def prepare_input(self, bgr_frame: np.ndarray) -> np.ndarray:
        resized = cv2.resize(
            bgr_frame, (self.width, self.height), interpolation=cv2.INTER_LINEAR
        )
        rgb = cv2.cvtColor(resized, cv2.COLOR_BGR2RGB)
        if self.layout == "NCHW":
            tensor = np.transpose(rgb, (2, 0, 1))[None, ...]
        else:
            tensor = rgb[None, ...]
        return tensor.astype(self.np_dtype, copy=False)

    def infer_tensor(self, tensor: np.ndarray) -> tuple[np.ndarray, float, str, str, str]:
        with self._lock:
            mode = self.requested_mode
            target = self.active_device
            compiled, req = self._get_request(target)
            t0 = time.perf_counter()
            req.infer({0: tensor})
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            output = np.array(req.get_output_tensor(0).data, copy=True)
            precision = "FP16"
            try:
                hint = str(compiled.get_property("INFERENCE_PRECISION_HINT"))
                if "f32" in hint.lower():
                    precision = "FP32"
            except Exception:
                pass
            return output, elapsed_ms, mode, target, precision

    def extract_landmarks(self, output: np.ndarray) -> tuple[dict[str, dict[str, float]], float]:
        pts = output.reshape(-1, 3)
        if pts.shape[0] > 17:
            pts = pts[-17:]
        landmarks: dict[str, dict[str, float]] = {}
        core_scores: list[float] = []
        for name, idx in COCO_KEYPOINTS.items():
            y, x, score = float(pts[idx, 0]), float(pts[idx, 1]), float(pts[idx, 2])
            # Mirror X so coordinates match the mirrored browser preview while
            # keeping anatomical left/right accurate for the facing player.
            landmarks[name] = {
                "x": round(max(0.0, min(1.0, 1.0 - x)), 4),
                "y": round(max(0.0, min(1.0, y)), 4),
                "score": round(max(0.0, min(1.0, score)), 4),
            }
            if name in ("nose", "leftShoulder", "rightShoulder"):
                core_scores.append(score)
        confidence = round(sum(core_scores) / max(1, len(core_scores)), 4)
        return landmarks, confidence


def open_camera(camera_index: int) -> cv2.VideoCapture:
    if sys.platform.startswith("win"):
        cap = cv2.VideoCapture(camera_index, cv2.CAP_DSHOW)
        if cap.isOpened():
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            cap.set(cv2.CAP_PROP_FPS, 30)
            return cap
        cap.release()
    cap = cv2.VideoCapture(camera_index)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
    cap.set(cv2.CAP_PROP_FPS, 30)
    return cap


def run_benchmark(initial_mode: str) -> int:
    engine = PoseEngine(initial_mode=initial_mode)
    dummy = np.random.randint(
        0, 256, size=(480, 640, 3), dtype=np.uint8
    )
    tensor = engine.prepare_input(dummy)

    bench_modes = [m for m in ("INTEL_GPU", "INTEL_CPU") if m in engine.devices.available_modes]
    print(f"OpenVINO {ov.__version__} | IR: {IR_XML.name} ({engine.layout}, {engine.dtype_name})")
    print(
        f"Available devices: {', '.join(f'{k} ({v})' for k, v in engine.devices.full_names.items())}"
    )
    print("\nRunning 20 warmup + 100 timed inferences per Intel device...\n")
    print(f"{'Mode':<11} {'Device':<8} {'Mean (ms)':>10} {'P95 (ms)':>10} {'FPS':>8}  Hardware")
    print("-" * 88)

    for mode in bench_modes:
        resolved_mode, target_device = engine.set_mode(mode)
        for _ in range(20):
            engine.infer_tensor(tensor)
        times_ms: list[float] = []
        for _ in range(100):
            _, elapsed_ms, _, _, _ = engine.infer_tensor(tensor)
            times_ms.append(elapsed_ms)
        arr = np.array(times_ms, dtype=np.float64)
        mean_ms = float(np.mean(arr))
        p95_ms = float(np.percentile(arr, 95))
        fps = 1000.0 / mean_ms if mean_ms > 0 else 0.0
        full_name = engine.devices.full_names.get(target_device, target_device)
        print(
            f"{resolved_mode:<11} {target_device:<8} {mean_ms:>10.2f} {p95_ms:>10.2f} {fps:>8.1f}  {full_name}"
        )
    return 0


FRAME_WIDTH = 192
FRAME_HEIGHT = 120
FRAME_BYTES = FRAME_WIDTH * FRAME_HEIGHT * 4


class PoseStream:
    """Keep timing and results separate for each video source."""

    def __init__(self, engine: PoseEngine) -> None:
        self.engine = engine
        self._infer_history: deque[float] = deque(maxlen=60)
        self._frame_times: deque[float] = deque(maxlen=30)

    def process(self, frame: np.ndarray) -> str:
        now = time.perf_counter()
        self._frame_times.append(now)
        tensor = self.engine.prepare_input(frame)
        output, elapsed_ms, mode, active_dev, precision = (
            self.engine.infer_tensor(tensor)
        )
        self._infer_history.append(elapsed_ms)
        landmarks, confidence = self.engine.extract_landmarks(output)

        capture_fps = 0.0
        if len(self._frame_times) >= 2:
            span = self._frame_times[-1] - self._frame_times[0]
            if span > 0:
                capture_fps = (len(self._frame_times) - 1) / span

        arr = np.array(self._infer_history, dtype=np.float64)
        return json.dumps(
            {
                "type": "pose",
                "timestamp": int(time.time() * 1000),
                "landmarks": landmarks,
                "confidence": confidence,
                "telemetry": {
                    "requestedMode": mode,
                    "activeDevice": active_dev,
                    "fullDeviceName": self.engine.active_full_name(),
                    "inferenceMs": round(elapsed_ms, 2),
                    "meanInferenceMs": round(float(np.mean(arr)), 2),
                    "p95InferenceMs": round(float(np.percentile(arr, 95)), 2),
                    "captureFps": round(capture_fps, 1),
                    "precision": precision,
                    "openvinoVersion": ov.__version__,
                    "availableIntelDevices": self.engine.devices.available_modes,
                },
            }
        )


    def process_rgba(self, pixels: bytes) -> str:
        rgba = np.frombuffer(pixels, dtype=np.uint8).reshape(FRAME_HEIGHT, FRAME_WIDTH, 4)
        return self.process(cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGR))


class WorkerServer:
    def __init__(self, camera_index: int, initial_mode: str) -> None:
        self.engine = PoseEngine(initial_mode=initial_mode)
        self.camera_index = camera_index
        self.clients: set[ServerConnection] = set()
        self._stop = threading.Event()
        self._latest_packet: str | None = None
        self._packet_event: asyncio.Event | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self.capture_stream = PoseStream(self.engine)

    def _capture_loop(self) -> None:
        while not self._stop.wait(0.05):
            if not self.clients:
                continue
            try:
                self._capture_session()
            except Exception as exc:
                self._publish(json.dumps({"type":"error","message":str(exc)}))
                self._stop.wait(0.5)

    def _capture_session(self) -> None:
        self.capture_stream = PoseStream(self.engine)
        cap = open_camera(self.camera_index)
        if not cap.isOpened():
            err = json.dumps(
                {
                    "type": "error",
                    "message": f"Unable to open camera index {self.camera_index}",
                }
            )
            cap.release()
            self._stop.wait(.1)
            self._publish(err)
            return

        try:
            while not self._stop.is_set():
                if not self.clients:
                    break
                ok, frame = cap.read()
                if not ok or frame is None:
                    raise RuntimeError("Camera stream interrupted")
                self._publish(self.capture_stream.process(frame))
        finally:
            cap.release()

    def _publish(self, payload: str) -> None:
        self._latest_packet = payload
        if self._loop and self._packet_event:
            self._loop.call_soon_threadsafe(self._packet_event.set)

    async def handler(self, ws: ServerConnection) -> None:
        # The desktop game owns its preview. Keep the original camera endpoint
        # for clients that request landmarks without supplying video.
        supplied = ws.request is not None and ws.request.path == "/frames"
        stream = PoseStream(self.engine) if supplied else None
        await ws.send(
            json.dumps(
                {
                    "type": "ready",
                    "input": "rgba-192x120" if supplied else "camera",
                    "requestedMode": self.engine.requested_mode,
                    "activeDevice": self.engine.active_device,
                    "fullDeviceName": self.engine.active_full_name(),
                    "availableIntelDevices": self.engine.devices.available_modes,
                    "openvinoVersion": ov.__version__,
                }
            )
        )
        if not supplied:
            self.clients.add(ws)
        try:
            async for raw in ws:
                if isinstance(raw, bytes):
                    if stream is None or len(raw) != FRAME_BYTES:
                        await ws.close(1003, "Unexpected video frame")
                        return
                    try:
                        result = await asyncio.to_thread(stream.process_rgba, raw)
                    except Exception as exc:
                        await ws.send(json.dumps({"type": "error", "message": str(exc)}))
                        return
                    await ws.send(result)
                    continue
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                if not isinstance(msg, dict):
                    continue
                if msg.get("type") == "set_device":
                    req = str(msg.get("device", "INTEL_GPU"))
                    mode, dev = self.engine.set_mode(req)
                    (stream or self.capture_stream)._infer_history.clear()
                    await ws.send(
                        json.dumps(
                            {
                                "type": "device_changed",
                                "requestedMode": mode,
                                "activeDevice": dev,
                                "fullDeviceName": self.engine.active_full_name(),
                            }
                        )
                    )
                elif msg.get("type") == "ping":
                    await ws.send(json.dumps({"type": "pong"}))
        except ConnectionClosedOK:
            # A view can close normally while the last frame is in inference.
            pass
        finally:
            self.clients.discard(ws)

    async def broadcast_loop(self) -> None:
        assert self._packet_event is not None
        while not self._stop.is_set():
            await self._packet_event.wait()
            self._packet_event.clear()
            payload = self._latest_packet
            if not payload or not self.clients:
                continue
            stale: list[ServerConnection] = []
            for client in tuple(self.clients):
                try:
                    await client.send(payload)
                except Exception:
                    stale.append(client)
            for client in stale:
                self.clients.discard(client)

    async def run(self, host: str, port: int) -> None:
        self._loop = asyncio.get_running_loop()
        self._packet_event = asyncio.Event()
        thread = threading.Thread(target=self._capture_loop, daemon=True)
        thread.start()

        print(
            f"[vision] OpenVINO {ov.__version__} worker listening on ws://{host}:{port}"
        )
        print(
            f"[vision] Active Intel target: {self.engine.requested_mode} -> "
            f"{self.engine.active_device} ({self.engine.active_full_name()})"
        )
        print(
            f"[vision] Available Intel modes: {', '.join(self.engine.devices.available_modes)}"
        )

        stop_future: asyncio.Future[None] = self._loop.create_future()

        def stop_handler(*_args: object) -> None:
            self._stop.set()
            if not stop_future.done():
                stop_future.set_result(None)

        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                self._loop.add_signal_handler(sig, stop_handler)
            except NotImplementedError:
                signal.signal(sig, lambda *_: self._loop and self._loop.call_soon_threadsafe(stop_handler))

        pc_port = int(os.environ.get("SHOGUN_PC_PORT", "4283"))
        origins = [f"http://127.0.0.1:{pc_port}"] if port == 4284 or os.environ.get("SHOGUN_LAUNCH") else [re.compile(r"http://(?:127\.0\.0\.1|localhost):[0-9]+"), None]
        async with serve(self.handler, host, port, origins=origins, max_size=FRAME_BYTES, max_queue=2, compression=None):
            broadcaster = asyncio.create_task(self.broadcast_loop())
            try:
                await stop_future
            finally:
                self._stop.set()
                self._packet_event.set()
                broadcaster.cancel()
                thread.join(timeout=2.0)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--device",
        default="INTEL_GPU",
        choices=["INTEL_GPU", "INTEL_CPU", "AUTO"],
        help="Initial Intel OpenVINO execution mode",
    )
    parser.add_argument("--camera", type=int, default=0, help="OpenCV camera index")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="WebSocket port")
    parser.add_argument(
        "--bench",
        action="store_true",
        help="Run 100-iteration INTEL_GPU vs INTEL_CPU inference benchmark and exit",
    )
    args = parser.parse_args()

    if args.bench:
        return run_benchmark(args.device)

    worker = WorkerServer(camera_index=args.camera, initial_mode=args.device)
    try:
        asyncio.run(worker.run(DEFAULT_HOST, args.port))
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
