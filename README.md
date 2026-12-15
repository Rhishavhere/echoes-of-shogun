# Echoes of the Shogun

**A third-person fighting game for Windows where your opponent learns your habits.** Raise a phone to guard, duck under a strike, then counter with your other hand. You can also play the entire story with a keyboard and mouse.

![The Wanderer faces a lantern-lit shrine beneath red maple trees on the Echoes of the Shogun title screen](screenshots/shrine-forest.jpg)

[Play on Windows](#play-on-windows) · [Controls](#controls) · [Motion setup](#motion-setup) · [Intel OpenVINO](#intel-openvino) · [Build from source](#build-from-source)

## Play on Windows

The Windows x64 edition is a single executable. It includes the game, Python, Intel® OpenVINO™ and the MoveNet pose model. You can play offline without an account, a webcam or a phone.

1. Open **Echoes of the Shogun.exe**. If you received `Echoes-Windows-x64.zip`, extract it first. GitHub’s **Download ZIP** contains the source code. To create the executable from a clone, follow [Build from source](#build-from-source).
2. Allow about 700 MB of free space for the first launch. The game unpacks its files under `%LOCALAPPDATA%\Echoes of the Shogun` and restores missing files on subsequent launches.
3. Choose **Begin story**, then pick **Keyboard / Mouse** to enter the first chapter or **BodyCam / Phone Controllers** to set up motion. You can click a card, press 1 or 2, or use the arrow keys and Enter. **Quick duel** starts a fight immediately.

![Two control cards showing the Wanderer in a sunset stance and a moonlit strike](screenshots/story-controls.jpg)

## The road to the shrine

At dawn, the Shogun will burn your village. Your sister rode out with proof of its innocence. Only her horse returned.

Follow the gold diamond through **The Moon Gate**, cross the **Bridge of Ash** and reach **The Silent Bell**. The Gatekeeper, the Ferryman and the Marshal each stand between you and the truth. If you lose a duel, you can retry it without replaying earlier chapters.

| Follow the shrine road | Face the Ferryman |
| --- | --- |
| ![The Wanderer crosses a red bridge toward a gold waypoint at the shrine](screenshots/shrine-road.jpg) | ![An over-the-shoulder duel with a first-person view in the upper right](screenshots/ferryman.jpg) |

Use the arrow keys and Enter to navigate the main menu. Each rival has lines for habits they observe during combat, including repeated strikes and changes of rhythm. Winning a duel plays a slow-motion replay of the final exchange. Press Enter, Space or Escape to skip it. The replay keeps a rolling buffer of character poses in memory and never stores webcam frames.

## See the guardian learn

Open **AI Lab · The Shogun’s Mind** below **Begin story**. Choose **Guided demo** for a 40-second walkthrough with simulated inputs. The lab leaves your saved fights untouched.

- **Pattern engine** draws transitions between your actions. Alternate J and K, then break the rhythm to see how the game's predictor responds.
- **Human vs AI** gives you 20 seconds to fool the predictor with keys or paired phones. Early guesses count toward the score.
- **Ghost duel** pits two automated fighters against each other. Change their styles and compare their blocks.
- **Pose mirror** maps your webcam movements to the fighter with MoveNet and OpenVINO. Switch to Skeleton to inspect the joints.
- **Intel benchmark** runs the bundled image through MoveNet on the CPU and a supported Intel GPU when available. It reports mean and 95th percentile inference times after warm-up. No camera is required.

The original **AI Showcase** remains available through **Classic showcase** in the lab. Hold Shift while clicking **AI Lab** on the main menu to open the original screen directly.

During play, **F2** toggles a transparent feed. IMU traces show peak linear acceleration between refreshes. Hz counts samples received by the game in the last second. The camera reports pose confidence. The AI trace shows next-hand prediction confidence, and correct reads count guesses made before a strike. A flat baseline means the guardian has no confident prediction.

Each story opponent takes less damage than the last. A regular hit deals 14, 10 and 8 damage respectively. A counter adds 6 and an alternating chain adds up to 2. After two defeats in the same encounter, retries grant stronger hits, more recovery time and less incoming damage. The bonus resets at the next chapter.

After a duel, the Sensei grades accuracy, defense and health. Reaction time averages successful defenses started during a warning. A guard held before the warning earns no timing sample. Alternate hands to build a chain. A perfect guard extends your counter window.

**Continue** resumes your saved chapter. Starting a new story replaces that checkpoint. Use **Settings** to adjust volume, hand sensitivity and impact shake. Performance reduces rendering resolution. High adds dynamic fighter shadows.

## Controls

| Action | Keyboard and mouse | Motion controls |
| --- | --- | --- |
| Walk | WASD or hold the mouse button and steer | Slide the **WALK** pad on either phone |
| Sprint | Hold Shift while moving | Slide the pad to its edge |
| Recenter motion | R | Recenter on the phone |
| Strike left or right | J or K, or left or right click | Move the corresponding phone forward, then return to neutral |
| Guard | Hold Space | Raise a hand |
| Evade | Tap A or D in the indicated direction | Lean left or right, or duck |
| Skip a chapter introduction | Enter | |
| Pause and change the duel camera | Esc | |
| Toggle fullscreen | F11 | |
| Show frame rate and tracking performance | F3 | |

**Try a counter.** When the incoming attack warning appears, hold Space. As soon as you see **Guarded**, release Space and strike. A well-timed counter deals extra damage. If the guardian starts anticipating your right hand, change the sequence that leads into your next punch.

After the Gatekeeper enters, choose **Shoulder view** (1) or **Side view** (2). The fight waits for your choice. Shoulder view is recommended for physical play. Press **V** during a duel to switch views, or use the pause menu to change the view and toggle the first-person inset. Your choice carries through retries and later chapters. Quick Duel skips this prompt.

## Motion setup

Choose **Begin story → BodyCam / Phone Controllers** or open **Character · Motion setup** for practice. You can use one phone, use two for independent hands, or add a webcam for evasions. The phones and camera work together during the same fight.

### Pair one or two phones

1. Connect the PC and phones to the same private Wi-Fi network. If Windows prompts you, allow the game on private networks.
2. Choose **Left**, **Right** or **Both**. Scan the QR code for the hand holding each phone.
3. Tap **Enable motion** and grant motion access. Hold the phone upright at chest height with the screen facing you. Stay still until calibration finishes.
4. Check the character’s hands in the preview. Use small movements and keep a firm grip. Tap **Recenter** on the phone if the resting pose drifts.

The walking pad only controls movement along the road. The game uses the phone’s orientation and acceleration to estimate hand movement and animate the shoulders and elbows.

<details>
<summary>Phone reports an untrusted connection or blocks motion sensors</summary>

Phone motion needs trusted HTTPS. The Windows game creates a local certificate for the PC’s network address. If your device requires it, transfer only `Shogun-Phone.cer` directly from your own PC’s `%APPDATA%\Echoes of the Shogun\tls-<address>\` folder. Verify its source before trusting it and remove it after the demo. Keep `server.key` private.

If your network isolates devices or your phone restricts certificate installation, use keyboard controls. The [player guide](scripts/PLAY.txt) is also included in the Windows ZIP.

</details>

### Add camera evasion

Select **Add camera evasion**. Use the live preview to center your face and both shoulders. If you see the wrong camera, change **Camera input**. When OpenVINO detects all three points, press **Calibrate** and hold still during the countdown. Lean or dip, then return to center before choosing **Begin story**.

Camera tracking handles evasion. Your phones remain available for striking and guarding. If you prefer, combine the camera with keyboard attacks.

## Intel OpenVINO

The Windows build runs **MoveNet SinglePose Lightning** locally through OpenVINO. Classic and OpenVINO share one webcam stream. The game sends a reduced 192 × 120 frame to the [pose worker](vision/openvino_worker.py) over a loopback connection and draws the returned landmarks over the live preview. The [motion mapper](src/openvino-client.ts) measures head movement relative to your calibrated shoulder span, so the same gesture can work at different distances from the camera.

The game starts with CPU inference. You can select a supported Intel GPU in the camera panel. If the worker is unavailable or stops sending poses, the game switches to **Classic camera**. Camera frames stay on the PC.

### Pose inference benchmarks

Each run used OpenVINO 2026.5.1, the FP16-compressed MoveNet model, 20 warm-up passes and 100 timed inferences.

| Hardware | Mean inference time | 95th percentile |
| --- | ---: | ---: |
| Intel Core i7-14700K · Windows package test | 1.63 ms | 2.50 ms |
| Intel Core i5-13450HX · CPU | 2.24 ms | 2.98 ms |
| Intel Raptor Lake-S mobile integrated graphics · GPU | 9.52 ms | 9.73 ms |

These measurements cover model inference alone. Camera capture, input processing and rendering contribute additional latency. Press **F3** during play to see the live metrics. The [laptop benchmark output](screenshots/.bench-tmp.json) includes both device runs.

## How the guardian learns

The guardian remembers short sequences of strikes, guards and evasions. For example, if you frequently follow a left strike with a right, the guardian can start covering that side. A successful read can deflect your next strike. The post-fight review shows the habits it picked up.

The [combat system](src/duel.ts) runs at 60 simulation steps per second. [Opponent memory](src/ai-memory.ts) persists locally between fights and gives older observations less weight over time. This learning runs independently of the camera, so keyboard players face the same adaptive opponent.

## Build from source

The following steps are for contributors building the Windows edition. Players only need the packaged EXE.

Use Windows x64, Node.js 22.14, Python 3.11 x64 and the .NET Framework 4 C# compiler. Run these commands in PowerShell from the repository root.

```powershell
npm.cmd install
python -m pip install --target .runtime/py -r vision/requirements.txt
$env:PYTHONPATH = "$PWD\.runtime\py"
python vision/setup_model.py
npm.cmd run package:windows
```

The first build needs internet access for dependencies and model weights. The [packaging script](scripts/package.ps1) looks for `electron-v39.2.7-win32-x64.zip` under `%LOCALAPPDATA%\electron\Cache` and verifies CPU inference before compiling the [Windows launcher](scripts/Launcher.cs).

The outputs are `dist/Echoes of the Shogun.exe` and `dist/Echoes-Windows-x64.zip`. Copy release artifacts out of `dist` before running another build, which clears that directory.

<details>
<summary>Development commands and local services</summary>

| Command | Purpose |
| --- | --- |
| `npm.cmd start` | Build and launch the Electron game from source |
| `npm.cmd run dev` | Start the Vite development server |
| `npm.cmd run build` | Type-check and build the game, including the portable HTML version |
| `npm.cmd run phones` | Serve the built game with the development phone relay |
| `npm.cmd run vision` | Start the development pose worker |
| `npm.cmd run vision:bench` | Benchmark available OpenVINO devices |
| `npm.cmd test` | Run the combat, AI, motion and tracking tests |
| `npm.cmd run lint` | Check formatting |

For combined motion testing from source, run `npm.cmd run build`, start the phone relay and pose worker in separate terminals, then open `http://127.0.0.1:4193/`. Set `PYTHONPATH` as shown above in the worker terminal if you installed the packages under `.runtime/py`.

The Windows launcher checks each default port and tries alternatives in steps of ten when a port is busy. The QR codes include the selected phone port. The launcher records all three ports in `%APPDATA%\Echoes of the Shogun\relay.log`. If the PC port changes, browser storage for that session uses a different origin. Restart with the default PC port free to access saves from that origin.

| Service | Windows EXE | Development |
| --- | ---: | ---: |
| Phone controller over local HTTPS | 4282 | 4192 |
| Game on the PC | 4283 | 4193 |
| Pose worker on the PC | 4284 | 4194 |

</details>

## Project map

| Area | Source |
| --- | --- |
| Story, movement and environments | [Chapters and navigation](src/road.ts) · [Three.js world](src/world.ts) |
| Characters and combat | [Fighter animation](src/fighter.ts) · [Arm poses](src/hands.ts) · [Duel rules](src/duel.ts) |
| Phone input | [Controller](controller.html) · [Relay](phones.mjs) · [Sensor processing](src/controls.ts) |
| Camera input | [Camera setup](src/camera.tsx) · [OpenVINO worker](vision/openvino_worker.py) · [Model conversion](vision/setup_model.py) |
| Desktop and distribution | [Electron window](desktop.cjs) · [Launcher](scripts/Launcher.cs) · [Engine bundle](scripts/bundle-engine.py) |

Built with Three.js, React, TypeScript, Electron, OpenCV and Intel® OpenVINO™. The pose model is [MoveNet SinglePose Lightning](https://huggingface.co/Xenova/movenet-singlepose-lightning).
