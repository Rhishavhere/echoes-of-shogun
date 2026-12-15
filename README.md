# Echoes of the Shogun

**A physics-driven 3D samurai duel powered by local Intel® OpenVINO™ pose tracking, dual-phone IMU motion controls, and an adaptive N-gram Guardian AI — running 100% locally in WebGL 2.**

<p align="center">
  <img src="screenshots/01-main-menu.png" alt="Echoes of the Shogun — Main Menu" width="900" />
</p>

---

## Windows edition

Run **Echoes of the Shogun.exe** from `dist` or the Windows ZIP. The EXE contains the complete game and restores missing files under the user's local application data folder before starting the game server and OpenVINO worker. MoveNet SinglePose Lightning is included. Opening **Add camera evasion** activates the webcam. The desktop edition uses ports 4282–4284. If the game server cannot start, the launcher opens the offline game with keyboard and mouse controls. See [the player guide](scripts/PLAY.txt) for phone pairing.

Choose **Begin story** to follow the diamond to the Moon Gate, Bridge of Ash and Silent Bell. Use WASD, hold the mouse and steer, or slide either phone's walking pad. Press Enter to skip a chapter introduction. **Quick duel** jumps straight to combat. Choose **Character · Motion setup** first for phone strikes, raised-hand guards and simultaneous camera evasion.

To rebuild on Windows x64 with Python 3.11, the .NET Framework compiler and the Electron 39.2.7 x64 archive in the Electron cache, run the following in PowerShell after installing the project dependencies. The packaging script verifies CPU inference before building the ZIP.

```powershell
python -m pip install --target .runtime/py -r vision/requirements.txt
$env:PYTHONPATH = "$PWD\.runtime\py"
python vision/setup_model.py
npm run package:windows
```

## Why Echoes of the Shogun?

Motion-controlled combat games usually require \$400+ VR headsets or proprietary wearables. **Echoes of the Shogun** turns hardware people already own—a standard laptop webcam or one/two smartphones over local Wi-Fi—into a responsive physical combat and movement-training experience:

- **Zero specialized hardware:** Play with keyboard (`J`/`K`/`Space`/`A`/`D`), dual smartphone motion sensors (`npm run phones`), or webcam pose tracking (`Intel® OpenVINO™` or `Classic Camera Zones`).
- **Privacy-first edge AI:** Webcam frames and pose landmarks never leave `127.0.0.1`; phone relays bind only to private LAN IPv4 addresses with single-use tokens and local TLS; AI memory persists locally in `localStorage`.
- **Portable & offline-ready:** `npm run build` bundles the entire WebGL 2 game into a single self-contained `dist/Shrine-Duel.html`.

---

## Gameplay & Adaptive AI

| Third-Person Duel + First-Person Inset | Live AI Adaptation & Deflection |
| :---: | :---: |
| <img src="screenshots/04-combat-third-person-pov.png" alt="Third-person duel with first-person inset" width="440" /> | <img src="screenshots/05-combat-ai-adaptation-deflect.png" alt="Guardian AI anticipates right strike and deflects" width="440" /> |
| *Over-the-shoulder duel with live `#pov` eye camera and `Incoming` telegraphs.* | *Guardian reads `R→R` (100%), shifts its 3D guard shield, and deflects with sparks.* |

| 2D Side View + `F3` WebGL Telemetry | Pause & Camera Mode Controls |
| :---: | :---: |
| <img src="screenshots/06-combat-side-view-2d-f3.png" alt="Side view 2D with F3 telemetry" width="440" /> | <img src="screenshots/07-sensei-review-memory.png" alt="Pause and camera controls" width="440" /> |
| *Toggleable 2D Side View with live FPS, draw calls, and triangle telemetry (`F3`).* | *Switch Third-Person / Side View (2D) or toggle the `#pov` inset mid-duel.* |

| Character Practice Studio | How to Play |
| :---: | :---: |
| <img src="screenshots/03-character-practice.png" alt="Character practice studio" width="440" /> | <img src="screenshots/02-how-to-play.png" alt="How to play modal" width="440" /> |
| *Pair left/right phones, test IK reach & guard, and inspect poses from 3 angles.* | *Strike (`J`/`K`), guard (`Space`), evade (`A`/`D`), and counter after blocks.* |

### Adaptive Guardian AI (`src/ai-memory.ts`, `src/duel.ts`)
- **Within-fight N-gram learning:** Tracks 1-, 2-, and 3-action `L`/`R`/`G`/`E` transitions in real time, visibly shifting its 3D guard shield toward your anticipated flank and deflecting predictable combos.
- **Flank-aware evasion:** Evading *away* from the guardian's `enemySide` (or ducking) avoids damage and opens a **Counter** (`21` dmg vs. `12`), whereas dodging *into* the targeted flank catches a `10`-HP **Clipped** blow.
- **Cross-fight memory:** Commits round stats and transitions to `localStorage` (`echoes-of-shogun:guardian-memory:v1`) with `0.78` per-battle decay, falling back cleanly to session-only memory if storage is blocked.

---

## Intel® OpenVINO™ Edge Vision Integration

Echoes of the Shogun includes a local Python **Intel® OpenVINO™** pose worker ([`vision/openvino_worker.py`](vision/openvino_worker.py)) running **MoveNet SinglePose Lightning (FP16 IR)** over loopback WebSocket (`ws://127.0.0.1:4194`).

- **Strict Intel silicon selection:** Inspects `core.get_property(d, "FULL_DEVICE_NAME")` to resolve Intel integrated graphics (`GPU.0`) and Intel CPU (`CPU`), explicitly excluding non-Intel discrete GPUs (`GPU.1`), and restricts `AUTO` to `AUTO:<intel_gpu>,CPU`.
- **Live backend switching & zero contention:** Switch live in the camera panel between **OpenVINO · Intel GPU**, **OpenVINO · CPU**, and **Classic Camera Zones (JS)**. Selecting OpenVINO stops browser `getUserMedia` so OpenCV owns the webcam exclusively; if the worker is offline, the UI automatically falls back to **Classic Camera Zones (JS)**.

| OpenVINO · Intel GPU (`GPU.0`) | OpenVINO · CPU (`CPU`) |
| :---: | :---: |
| <img src="screenshots/08-intel-openvino-gpu.png" alt="OpenVINO Intel GPU pose tracking" width="440" /> | <img src="screenshots/09-intel-openvino-cpu.png" alt="OpenVINO Intel CPU pose tracking" width="440" /> |
| *`Intel(R) RaptorLake-S Mobile Graphics Controller (iGPU)` — live FP16 inference.* | *`13th Gen Intel(R) Core(TM) i5-13450HX` — live runtime switch without recalibrating.* |

| Classic Camera Zones (JS Fallback) | Measured OpenVINO Benchmark (`vision:bench`) |
| :---: | :---: |
| <img src="screenshots/10-classic-camera-zones-fallback.png" alt="Classic Camera Zones JS fallback" width="440" /> | <img src="screenshots/11-intel-openvino-benchmark.png" alt="Intel OpenVINO GPU vs CPU benchmark" width="440" /> |
| *Exposure-normalized `96×60` pixel-zone & head-patch tracker (`CameraMotion`).* | *20 warmup + 100 timed inferences on `movenet_lightning.xml` (`NHWC`, `i32`).* |

### Measured Inference Benchmark (`npm run vision:bench`)

Captured on `OpenVINO 2026.5.1` (`movenet_lightning.xml`, FP16-compressed IR):

| Mode | Device | Intel Hardware | Mean Latency | P95 Latency | Throughput |
| :--- | :--- | :--- | ---: | ---: | ---: |
| `INTEL_GPU` | `GPU.0` | `Intel(R) RaptorLake-S Mobile Graphics Controller (iGPU)` | **9.48 ms** | **9.68 ms** | **105.5 FPS** |
| `INTEL_CPU` | `CPU` | `13th Gen Intel(R) Core(TM) i5-13450HX` | **2.36 ms** | **3.44 ms** | **423.9 FPS** |

- **`INTEL_CPU`** delivers sub-2.5 ms latency (>420 FPS capacity) for single-pose MoveNet inference.
- **`INTEL_GPU`** sustains >105 FPS (`< 10 ms`) while offloading vision inference to the Intel iGPU.

---

## Quick Start

### 1. Build & Run the Game
```powershell
npm.cmd install
npm.cmd run build
npm.cmd run dev
```
Or open the standalone bundle **`dist/Shrine-Duel.html`** directly in Microsoft Edge / Chrome (WebGL 2).

### 2. Intel® OpenVINO™ Pose Tracking (Optional)
Tested with Python 3.11 and 3.12 with packages in [`vision/requirements.txt`](vision/requirements.txt) (`.venv` recommended):
```powershell
# Download MoveNet SinglePose Lightning and compile FP16 OpenVINO IR into vision/models/
npm.cmd run vision:setup

# Run INTEL_GPU vs INTEL_CPU benchmark
npm.cmd run vision:bench

# Start local OpenVINO pose worker on ws://127.0.0.1:4194
npm.cmd run vision
```
Open **Character · Motion setup** and choose **Add camera evasion** in the game and select **OpenVINO · Intel GPU** or **OpenVINO · CPU**.

### 3. Dual-Phone Motion Controllers (Optional)
1. Put PC and phones on the same Wi-Fi (or mobile hotspot).
2. Run `npm.cmd run build` then `npm.cmd run phones` (pass PC Wi-Fi IP as argument if needed, or set `MOTION_DEBUG=1` for timing telemetry).
3. Open `http://127.0.0.1:4193/` -> **Character**, scan either hand's QR code (after trusting the printed `Shogun-Phone.cer` if using local TLS), tap **Enable motion**, hold upright at chest height, then choose **Add camera evasion** for combined input or **Begin story** to skip the camera.

---

## Verification & Utility Scripts

| Command | Purpose |
| :--- | :--- |
| `npm.cmd test` | Run deterministic combat, AI memory, IK, IMU, camera-zone, and OpenVINO mapper tests (`tests.mjs`) |
| `npm.cmd run typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `npm.cmd run lint` | Check Prettier formatting across `src`, tests, and Node scripts |
| `npm.cmd run build` | Typecheck, bundle with Vite, and emit portable `dist/Shrine-Duel.html` |
| `npm.cmd run screenshots` | Capture all 11 showcase + OpenVINO benchmark PNGs into `screenshots/` |
| `npm.cmd run vision:setup` | Fetch MoveNet Lightning and export FP16 OpenVINO IR |
| `npm.cmd run vision:bench` | Benchmark `INTEL_GPU` (`GPU.0`) vs. `INTEL_CPU` (`CPU`) |
| `npm.cmd run vision` | Start the local OpenVINO pose WebSocket worker (`ws://127.0.0.1:4194`) |

---

## Architecture

- **`src/duel.ts` & `src/ai-memory.ts`** — Fixed `60 Hz` deterministic combat loop, `120 ms` strike/dodge input buffer, directional evade vs. `enemySide`, N-gram + habit adaptation, and `localStorage` persistence.
- **`src/fighter.ts`, `src/world.ts`, `src/stone.ts`, `src/main.tsx`** — Articulated Three.js fighters with shared geometry/material caches, instanced shrine forest (`MeshLambertMaterial`), dual-camera rendering (`cam` + `#pov` inset), Web Audio synthesis, and `F3` / `MOTION_DEBUG=1` telemetry.
- **`src/controls.ts`, `src/hands.ts`, `phones.mjs`, `controller.html`** — Critically damped IMU spring-damper (`velocityDamping: 7.8`), `180 ms` punch impulse detector, singularity-free two-link arm IK (`solveArm`), and monotonic `RelayCoalescer`.
- **`vision/openvino_worker.py`, `src/openvino-client.ts`, `src/camera.tsx`, `src/tracking.ts`, `src/zones.ts`** — Intel® OpenVINO™ MoveNet worker, shoulder-normalized `OpenVinoPoseMapper`, live backend switch, and exposure-normalized `96×60` `CameraMotion` fallback.
