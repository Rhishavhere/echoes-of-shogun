<h1 align="center">Echoes of the Shogun</h1>
<p align="center"><strong>You physically play this game with your arms and torso </strong></p>

![The Wanderer looks across a shrine at sunset on the main menu](screenshots/main-menu.jpg)

<p align="center">
  <img src="screenshots/technology.svg" width="588" alt="Windows x64 · Three.js · Intel OpenVINO · MoveNet · Electron">
</p>

**Echoes of the Shogun** is a single-player martial arts game for Windows. Hold a phone in each hand to strike and guard while a webcam reads your evasions. The opponent learns which hand you favor and what you tend to do next.

[Play on Windows](#play-on-windows) · [Quick Duel](#quick-duel--crimson-sanctuary) · [Story](#story) · [AI Lab](#ai-lab) · [Motion setup](#motion-setup) · [Controls](#controls) · [Intel OpenVINO](#intel-openvino) · [Architecture](#architecture) · [Build](#build-from-source)

## Play on Windows

1. Extract **Echoes-Windows-x64.zip** and run **Echoes of the Shogun.exe**. Allow about 700 MB of free space for the first launch. The executable includes Python, the pose model, OpenVINO and the phone relay.
2. Choose **Begin Story** → **Keyboard / Mouse**. Follow the gold diamond with **WASD**. Hold **Shift** to sprint. For physical play, choose **BodyCam / Phone Controllers** and follow [Motion setup](#motion-setup).
3. When the Gatekeeper arrives, choose **1** for shoulder view or **2** for side view. Press **V** to switch during combat. Your choice carries through retries and later chapters.

## Quick Duel · Crimson Sanctuary

Choose **Easy**, **Medium** or **Hard** to start an endless run under the red moon. Each duel ends when one health bar reaches zero. There’s no clock. Easy gives you time to learn, Medium gets fierce around duel six, and Hard jumps sharply at duel two.

- Strike with **J** and **K**. Guard with **Space** and release to counter. Stronger rivals can damage you through a regular guard. A perfect guard or a successful evade prevents damage.
- Choose **Pair phones / camera** before picking a difficulty. Either linked phone can choose a difficulty, pause, switch views, skip the replay and start the next duel.
- Every win earns points for health, accuracy, defense, counters and chains. Difficulty and consecutive victories increase the multiplier. Your report shows a fighting title, rank, reaction time and how often the rival read your moves.

**Next duel** restores health and carries your score and the rival’s learned patterns forward. **Retry duel** keeps the same level and score after a loss. **Restart run** or returning to the main menu clears the run, including the rival’s memory. Story memory stays separate.

![Crimson Sanctuary in shoulder view](screenshots/crimson-sanctuary.jpg)

> GitHub’s **Download ZIP** contains source code. If you have a clone instead of the Windows package, see [Build from source](#build-from-source).

## Story

At dawn, the Shogun will burn your village. Your sister rode out with proof of its innocence. Only her horse returned.

<p align="center">
  <img src="screenshots/duel.gif" width="640" alt="The Wanderer runs to the Moon Gate, guards the Gatekeeper’s attack and counters, followed by the slow-motion final exchange.">
  <br><em>Captured in the game · The Moon Gate</em>
</p>

| Chapter | Rival | What to watch for |
| --- | --- | --- |
| I · The Moon Gate | The Gatekeeper | A token your sister left behind. Learn to guard just before contact. |
| II · Bridge of Ash | The Ferryman | A red cord tied to a missing letter. Alternate hands to build a chain. |
| III · The Silent Bell | The Marshal | One last climb before dawn. The Marshal quickens his attacks at half health. |

Rivals comment on the habits they spot. Each takes more hits to defeat, and after two losses at the same encounter the game eases the next attempts. **Continue** resumes a saved chapter. Starting a new story replaces the checkpoint.

| Choose your view | Read your opponent |
| --- | --- |
| ![Shoulder and side previews after the first rival enters](screenshots/choose-view.jpg) | ![Shoulder view with first-person inset and live telemetry](screenshots/gatekeeper.jpg) |
| **Cross the bridge** | **Relive the final exchange** |
| ![The Ferryman faces the Wanderer on the bridge](screenshots/ferryman.jpg) | ![The replay camera moves around the two fighters](screenshots/final-exchange.jpg) |

Every win gets a slow-motion replay with a moving camera and a procedural score. The **Sensei Review** grades accuracy, defense and health, then shows your best chain, reaction time, evasions, perfect guards and counters.

## AI Lab

**Try this first.** Open **AI Lab · The Shogun’s Mind** → **Pattern Engine**. Press **J K J K J K** at a steady pace. When one hand lights up crimson, strike with the other. Watch the prediction, confidence trace and correct-read count change independently.

![Pattern Engine showing the predicted hand, recent inputs, and confidence history](screenshots/ai-lab.jpg)

| Exhibit | Experiment |
| --- | --- |
| **Pattern Engine** | Add guards and evasions. Follow the links between actions to find the sequence behind a prediction. |
| **Human vs AI** | Try to fool the guardian in 20 seconds using keys or paired phones. It locks a guess before every strike. The results count early baseline guesses separately. |
| **Ghost Duel** | Match an Aggressive fighter against an Adaptive one. Change a style, restart and compare their blocks. |
| **Pose Mirror** | Raise a wrist in front of the webcam. Compare the detected landmarks with the fighter’s animated skeleton. |
| **Intel Benchmark** | Measure inference on this PC using a bundled image. No camera access is required. |

Drag to rotate the fighter, double-click to center it, or switch between **Solid**, **Wireframe** and **Skeleton**. Lab experiments leave saved fight history untouched.

<details>
<summary><strong>How does the guardian predict a strike?</strong></summary>

The [combat predictor](src/gameplay/ai-memory.ts) learns from counts of action sequences. A player who usually follows a guard with a right strike gives the guardian a reason to cover that side. It checks the last three actions first, then two, then one. If there is too little evidence, it checks the player's overall hand preference.

- Current fight observations carry more weight than past ones. Stored counts decay by 22% at each new battle.
- A sequence needs enough observations and a confidence score of at least 66% to trigger a prediction. When no read qualifies, the live feed shows **Observing**.
- **Human vs AI** always needs a guess. Without a confident read, it guesses the more frequent hand and breaks ties randomly. The challenge [records the guess before the next input](src/lab/lab-model.ts).
- The combat predictor works with the webcam off. The pretrained neural network handles [body tracking](#intel-openvino).

![Ghost Duel comparing two autonomous fighters and their defensive decisions](screenshots/ghost-duel.jpg)

</details>

## Motion setup

Open **Character · Motion setup** to practice, or select **BodyCam / Phone Controllers** from **Begin Story**. One phone can drive a single hand. Two phones control the hands independently. A webcam adds evasion while the phones remain active. Keyboard attacks also work with camera evasion.

![The keyboard and motion choices at story launch](screenshots/story-controls.jpg)

1. **Pair.** Connect the PC and phones to the same private Wi-Fi. Choose **Left**, **Right** or **Both**. Scan each hand’s QR code with the corresponding phone.
2. **Center.** Tap **Enable motion**, grant sensor access and hold the phone upright at chest height with the screen facing you. Keep a firm grip and use small movements. Tap **Recenter** if the resting pose drifts.
3. **Add a camera if desired.** Select **Add camera evasion**. Center your face and shoulders, choose the correct camera, then press **Calibrate** and hold still through the countdown.
4. **Test.** Reach forward and return to neutral, raise a hand to guard, then lean or dip and return to center. Use the optional training sequence or choose **Skip training**.

<details>
<summary>Phone reports an untrusted connection or blocks motion sensors</summary>

Phone motion needs trusted HTTPS. The Windows game creates a local certificate for the PC’s network address. If your device requires it, transfer only `Shogun-Phone.cer` directly from your own PC’s `%APPDATA%\Echoes of the Shogun\tls-<address>\` folder. Verify its source before trusting it and remove it after the demo. Keep `server.key` private.

If your network isolates devices or your phone restricts certificate installation, use keyboard controls. The [player guide](scripts/PLAY.txt) is also included in the Windows ZIP.

</details>

## Controls

| Action | Keyboard and mouse | Motion controls |
| --- | --- | --- |
| Walk | WASD or hold the mouse button and steer | Slide the **WALK** pad on either phone |
| Sprint | Hold Shift while moving | Slide the pad to its edge |
| Strike left or right | J or K, or left or right click | Move the corresponding phone forward, then return to neutral |
| Guard | Hold Space | Raise a hand |
| Evade | Tap A or D in the indicated direction | Lean left or right, or duck |
| Recenter | R during play | Tap **Recenter** on the phone |

A perfect guard extends the counter window. Alternate hands to build a chain. On supported phones, **Haptics** gives the striking hand a light pulse on the swing and a stronger pulse on contact. A counter gives a double pulse. A perfect guard gives three taps on the guarding hand. Both active phones signal a successful evade or incoming damage. Turn haptics off on either controller to keep only the on-screen cues. Vibration depends on your phone, browser and device settings.

| Shortcut | Action |
| --- | --- |
| Enter | Skip a chapter opening |
| Enter, Space or Esc | Skip the victory replay |
| Esc during play | Pause or resume, change camera or toggle the first-person inset |
| Esc on the main menu | Open the exit confirmation or cancel it |
| V | Switch duel camera |
| F2 | Toggle the live feed below the first-person inset |
| F3 | Inspect rendering and tracking performance |
| F11 | Toggle fullscreen |

The **F2** feed shows recent inputs, sensor sample rates, camera confidence and the guardian’s predictions. A correct read counts only if the prediction came before the strike.

In **Settings**, adjust sound, hand sensitivity and impact shake. **Performance** lowers rendering resolution. **High** adds dynamic fighter shadows.

## Intel OpenVINO

The Windows build runs the pretrained **MoveNet SinglePose Lightning** locally through OpenVINO. Classic and OpenVINO share one webcam stream. The game sends a reduced 192 × 120 frame to the [pose worker](vision/openvino_worker.py) over a loopback connection and draws the returned landmarks over the live preview. The [motion mapper](src/motion/openvino-client.ts) measures head movement relative to your calibrated shoulder span, so the same gesture can work at different distances from the camera.

The game starts with CPU inference. You can select a supported Intel GPU in the camera panel. If the worker is unavailable or stops sending poses, the game switches to **Classic camera**. Camera frames stay on the PC.

### Pose inference benchmarks

**In the game**, open **AI Lab → Intel Benchmark**. The lab uses a bundled image, six warm-up passes and 40 timed inferences per available target. It reports the mean and the 95th percentile (P95).

**For the measurements below**, the command-line benchmark used OpenVINO 2026.5.1 and the FP16-compressed MoveNet model. It reused a prepared input tensor for 20 warm-up passes and 100 timed inferences on each device.

| Hardware | Mean inference time | 95th percentile |
| --- | ---: | ---: |
| Intel Core i7-14700K · Windows package test | 1.93 ms | 3.01 ms |
| Intel Core i5-13450HX · CPU | 2.24 ms | 2.98 ms |
| Intel Raptor Lake-S mobile integrated graphics · GPU | 9.52 ms | 9.73 ms |

The [benchmark timer](vision/openvino_worker.py) covers the inference call alone. The CPU was faster on the tested laptop. Camera capture, input processing and rendering contribute additional latency. Press **F3** during play to see the live metrics. The [laptop benchmark output](screenshots/.bench-tmp.json) includes both device runs.

## Architecture

The Windows launcher starts the game, the phone relay and the local pose worker. The relay serves the controller page on the private network. The pose worker listens on the PC’s loopback interface.

```mermaid
flowchart TD
    Phones["One or two phones"] -->|Orientation and acceleration| Relay["Local HTTPS and WebSocket relay"]
    Relay --> Hands["Hand targets and gesture detection"]
    Camera["Webcam"] -->|192 × 120 frames| Worker["OpenVINO and MoveNet"]
    Worker -->|Landmarks| Evasion["Calibrated lean and duck"]
    Hands --> Duel["Duel simulation at 60 Hz"]
    Evasion --> Duel
    Keys["Keyboard and mouse"] --> Duel
    Duel -->|Action history| AI["Opponent memory and prediction"]
    AI -->|Predicted hand| Duel
    Hands -->|Arm targets| Rig["Three.js fighter rigs"]
    Duel --> Rig
    Rig --> Replay["Pose buffer and replay camera"]
    Duel --> HUD["Live feed and Sensei Review"]
```

<details>
<summary><strong>From phone motion to a moving arm</strong></summary>

The [controller](controller.html) sends orientation and acceleration to the [relay](phones.mjs). The [input processor](src/motion/controls.ts) filters small acceleration changes, limits displacement and damps velocity. This produces a bounded estimate of hand movement. It cannot recover an exact absolute hand position from phone sensors alone.

The [two-link inverse kinematics solver](src/rendering/hands.ts) aims the upper arm and forearm at a wrist target. It bends the elbow down and outward, limits the target to the arm’s reach and applies wrist roll. The [fighter rig](src/rendering/fighter.ts) blends the tracked pose with guard and contact animations. The phone’s walking pad only moves the character along the road.

</details>

<details>
<summary><strong>Combat timing, scoring and replay</strong></summary>

The [game loop](src/main.tsx) advances the [duel](src/gameplay/duel.ts) in fixed 1/60-second steps. A successful guard started within 160 ms of impact counts as perfect and extends the counter window from 0.72 to 1.05 seconds. Story hits deal 14, 10 and 8 base damage across the chapters. Counters add six and alternating chains add up to two.

The Sensei rank weights accuracy at 45%, defense at 35% and health at 20%. Reaction time averages successful defenses started during a warning. Holding guard before the warning earns no timing sample.

The [replay system](src/rendering/replay.ts) keeps a rolling buffer of 200 samples. Each joint contributes three position values and a four-component rotation. Playback slows to quarter speed around contact, moves a separate camera through the scene and cues the [score](src/score.ts). It reuses the recorded poses without running combat twice or saving webcam frames or phone packets.

</details>

## Build from source

<details>
<summary><strong>Package the Windows x64 game</strong></summary>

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

</details>

<details>
<summary><strong>Development commands and local services</strong></summary>

| Command | Purpose |
| --- | --- |
| `npm.cmd start` | Build and launch the Electron game from source |
| `npm.cmd run dev` | Start the Vite development server |
| `npm.cmd run build` | Type-check and build the game, including the portable HTML version |
| `npm.cmd run phones` | Serve the built game with the development phone relay |
| `npm.cmd run vision` | Start the development pose worker |
| `npm.cmd run vision:bench` | Benchmark available OpenVINO devices |
| `npm.cmd test` | Run the combat, AI, motion and tracking tests |
| `npm.cmd run lint -- --end-of-line auto` | Check formatting on Windows |

For combined motion testing from source, run `npm.cmd run build`, start the phone relay and pose worker in separate terminals, then open `http://127.0.0.1:4193/`. Set `PYTHONPATH` as shown above in the worker terminal if you installed the packages under `.runtime/py`.

The Windows launcher checks each default port and tries alternatives in steps of ten when a port is busy. The QR codes include the selected phone port. The launcher records all three ports in `%APPDATA%\Echoes of the Shogun\relay.log`. If the PC port changes, browser storage for that session uses a different origin. Restart with the default PC port free to access saves from that origin.

| Service | Windows EXE | Development |
| --- | ---: | ---: |
| Phone controller over local HTTPS | 4282 | 4192 |
| Game on the PC | 4283 | 4193 |
| Pose worker on the PC | 4284 | 4194 |

</details>

<details>
<summary><strong>Source map</strong></summary>

| Area | Source |
| --- | --- |
| Entry point | [Game loop and screen transitions](src/main.tsx) · [Menus and HUD](src/ui/) |
| Adaptive opponent | [Pattern learning](src/gameplay/ai-memory.ts) · [Rival reactions](src/gameplay/rival.ts) |
| Quick Duel | [Progression and scoring](src/gameplay/gauntlet.ts) · [Crimson Sanctuary](src/rendering/sanctuary.ts) · [Results](src/ui/quick.tsx) |
| AI Lab | [Interactive exhibits](src/lab/lab.tsx) · [Prediction challenge and ghost duel](src/lab/lab-model.ts) · [Pose and benchmark](src/lab/lab-vision.tsx) |
| Story, movement and environments | [Chapters and navigation](src/gameplay/road.ts) · [Three.js world](src/rendering/world.ts) |
| Characters and combat | [Fighter animation](src/rendering/fighter.ts) · [Arm poses](src/rendering/hands.ts) · [Duel rules](src/gameplay/duel.ts) |
| Phone input | [Controller](controller.html) · [Relay](phones.mjs) · [Sensor processing](src/motion/controls.ts) |
| Camera input | [Camera setup](src/motion/camera.tsx) · [OpenVINO worker](vision/openvino_worker.py) · [Model conversion](vision/setup_model.py) |
| Desktop and distribution | [Electron window](desktop.cjs) · [Launcher](scripts/Launcher.cs) · [Engine bundle](scripts/bundle-engine.py) |

</details>

Built with Three.js, React, TypeScript, Electron, OpenCV and Intel® OpenVINO™. The pose model is [MoveNet SinglePose Lightning](https://huggingface.co/Xenova/movenet-singlepose-lightning).
