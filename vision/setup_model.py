"""Download and compile MoveNet SinglePose Lightning to OpenVINO FP16 IR."""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np
import openvino as ov

MODELS_DIR = Path(__file__).resolve().parent / "models"
IR_XML = MODELS_DIR / "movenet_lightning.xml"
META_JSON = MODELS_DIR / "model_meta.json"

MODEL_SOURCES: list[tuple[str, str, str]] = [
    (
        "onnx-xenova",
        "movenet_lightning.onnx",
        "https://huggingface.co/Xenova/movenet-singlepose-lightning/resolve/main/onnx/model.onnx",
    ),
    (
        "onnx-community",
        "movenet_lightning_web.onnx",
        "https://huggingface.co/onnx-community/movenet-lightning-web/resolve/main/onnx/model.onnx",
    ),
    (
        "tflite-standard",
        "movenet_lightning.tflite",
        "https://raw.githubusercontent.com/NSTiwari/Video-Game-Control-using-Pose-Classification-and-TensorFlow-Lite/main/movenet_lightning.tflite",
    ),
    (
        "tflite-fp16",
        "movenet_lightning_fp16.tflite",
        "https://github.com/arunponnusamy/movenet-tensorflow/raw/main/movenet_lightning_fp16.tflite",
    ),
]


def download_file(url: str, dest: Path) -> None:
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "echoes-of-shogun-openvino-setup/1.0"},
    )
    with urllib.request.urlopen(req, timeout=60) as resp, tmp.open("wb") as out:
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            out.write(chunk)
    if tmp.stat().st_size < 100_000:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"Downloaded file too small from {url}")
    tmp.replace(dest)


def acquire_source_model(force: bool) -> tuple[Path, str]:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    if not force:
        for name, filename, _ in MODEL_SOURCES:
            candidate = MODELS_DIR / filename
            if candidate.exists() and candidate.stat().st_size >= 100_000:
                print(f"[setup] Reusing existing source model: {candidate}")
                return candidate, name

    errors: list[str] = []
    for name, filename, url in MODEL_SOURCES:
        dest = MODELS_DIR / filename
        print(f"[setup] Downloading {name} from {url} ...")
        try:
            download_file(url, dest)
            print(f"[setup] Saved {dest} ({dest.stat().st_size // 1024} KB)")
            return dest, name
        except (urllib.error.URLError, TimeoutError, RuntimeError, OSError) as exc:
            errors.append(f"{name}: {exc}")
            print(f"[setup] Source {name} failed: {exc}")
    raise RuntimeError("All model downloads failed:\n  " + "\n  ".join(errors))


def inspect_layout_and_dtype(ov_model: ov.Model) -> dict[str, object]:
    inp = ov_model.inputs[0]
    pshape = inp.get_partial_shape()
    dims = [d.get_length() if d.is_static else 1 for d in pshape]
    if len(dims) != 4:
        raise RuntimeError(f"Unexpected input rank {len(dims)}: {dims}")
    if dims[1] == 3:
        layout = "NCHW"
        height = dims[2] if dims[2] > 1 else 192
        width = dims[3] if dims[3] > 1 else 192
    else:
        layout = "NHWC"
        height = dims[1] if dims[1] > 1 else 192
        width = dims[2] if dims[2] > 1 else 192
    elem_type = inp.get_element_type().get_type_name()
    return {
        "layout": layout,
        "height": int(height),
        "width": int(width),
        "dtype": elem_type,
        "inputShape": [1, 3, int(height), int(width)]
        if layout == "NCHW"
        else [1, int(height), int(width), 3],
    }


def make_dummy_tensor(meta: dict[str, object]) -> np.ndarray:
    shape = tuple(int(x) for x in meta["inputShape"])  # type: ignore[arg-type]
    dtype_name = str(meta["dtype"])
    np_dtype = {
        "u8": np.uint8,
        "i32": np.int32,
        "i64": np.int64,
        "f16": np.float16,
        "f32": np.float32,
    }.get(dtype_name, np.float32)
    return np.zeros(shape, dtype=np_dtype)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-download source model and re-export OpenVINO IR",
    )
    args = parser.parse_args()

    if IR_XML.exists() and META_JSON.exists() and not args.force:
        print(f"[setup] OpenVINO IR already present: {IR_XML}")
        print(f"[setup] Metadata: {META_JSON.read_text(encoding='utf-8').strip()}")
        return 0

    src_path, source_name = acquire_source_model(force=args.force)
    print(f"[setup] Converting {src_path.name} to OpenVINO IR (FP16)...")
    ov_model = ov.convert_model(str(src_path))
    meta = inspect_layout_and_dtype(ov_model)
    meta["source"] = source_name
    meta["openvinoVersion"] = ov.__version__

    # Fix static batch=1, 192x192 shape when dynamic so GPU/CPU compile cleanly.
    inp = ov_model.inputs[0]
    if inp.get_partial_shape().is_dynamic:
        ov_model.reshape({inp.any_name: meta["inputShape"]})

    ov.save_model(ov_model, str(IR_XML), compress_to_fp16=True)
    META_JSON.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(f"[setup] Saved OpenVINO FP16 IR: {IR_XML}")

    core = ov.Core()
    dummy = make_dummy_tensor(meta)
    for device in core.available_devices:
        full_name = ""
        try:
            full_name = str(core.get_property(device, "FULL_DEVICE_NAME"))
        except Exception:
            full_name = device
        if device.startswith("GPU") and "intel" not in full_name.lower():
            print(f"[setup] Skipping non-Intel device {device} ({full_name})")
            continue
        if device == "CPU" or (device.startswith("GPU") and "intel" in full_name.lower()):
            print(f"[setup] Verifying inference on {device} ({full_name})...")
            compiled = core.compile_model(str(IR_XML), device)
            res = compiled([dummy])
            out = next(iter(res.values()))
            print(f"[setup] Verified {device}: output shape {tuple(out.shape)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
