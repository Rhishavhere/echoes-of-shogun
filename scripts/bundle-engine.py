"""Bundle only the staged engine files for the Windows launcher."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

engine = Path(".runtime/Release/Echoes/Engine")
with ZipFile(".runtime/engine.zip", "w", ZIP_DEFLATED, compresslevel=3) as archive:
    for file in sorted(engine.rglob("*")):
        relative = file.relative_to(engine)
        if not file.is_file() or "cache" in relative.parts or "__pycache__" in relative.parts:
            continue
        if file.suffix.lower() in (".lib", ".h", ".key", ".pem", ".cer", ".pyc", ".blob"):
            continue
        if file.name.startswith(("openvino_intel_npu", "opencv_videoio_ffmpeg")):
            continue
        archive.write(file, relative.as_posix())
    for name in ("src/motion/packet.mjs", "src/motion/relay-coalescer.mjs", "scripts/crest.ico",
                 "vision/openvino_worker.py", "vision/models/movenet_lightning.xml",
                 "vision/models/movenet_lightning.bin", "python/python.exe", "dist/Shrine-Duel.html"):
        archive.getinfo("resources/app/" + name)
    print(len(archive.namelist()), "engine files")
