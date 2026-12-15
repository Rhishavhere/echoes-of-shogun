# Echoes of the Shogun

Open **dist/Shrine-Duel.html** in Edge on a WebGL 2 PC. This file contains the whole game and can be copied to a demo machine. Use F11 for full screen. The default keyboard mode requires no permissions or network.

## Character practice

Choose **Character** and select **Left**, **Right** or **Both**. A single phone works independently. J, K and Space allow keyboard practice without a phone. Front, Side and Back view let you inspect the pose. Esc leaves practice.

### Phone motion

1. Put the PC and phones on the same trusted Wi-Fi. Run `npm run phones` after building. If necessary pass the PC's Wi-Fi IP as the argument after `--`. Open [the PC game](http://127.0.0.1:4193/) and choose **Character**. The phone endpoint uses HTTPS and WSS on port 4192.
2. For a preconfigured certificate, set PHONE_CERT and PHONE_KEY to paths for a trusted certificate covering the selected IP address and its private key before starting the launcher. Otherwise the launcher generates a local 30-day certificate. If using the local certificate, transfer only the public Shogun-Phone.cer from the printed folder over a trusted channel. Confirm its SHA-256 fingerprint against the launcher output before trusting it on the phone. The demo issuer key is discarded after signing the server certificate. Keep server.key private. Remove the demo trust entry after testing. Changing the IP or rotating the certificate requires updating the phone's trust entry.
3. Scan either hand's QR code, tap **Enable motion**, allow sensor access and hold still briefly. Hold the phone securely in portrait orientation with the screen facing you at chest height. The game takes that grip as neutral. Recenter if the grip changes. Keep the page visible. Each QR code is single-use and refreshes after two minutes while unpaired.
4. Move and turn your hand. Orientation sets the direction of the arm. Acceleration adds short displacements relative to neutral. Raise the hand and angle the phone to guard, or make a small forward reach and return to neutral to rearm. The sensor controls the pose continuously, including during attack recovery. Choose **Begin duel** to keep the connected hands active.
5. After a disconnect, scan a fresh code in Character. Ctrl+C stops the launcher.

The phone sends calibrated-session IDs, timestamps, orientation, acceleration and rotation rate. The PC estimates a bounded wrist target and solves the elbow position. Pure translation gradually decays toward neutral to limit inertial drift. Orientation-only input cannot register acceleration-based reaches. The phone cannot provide sustained absolute hand positions. Full body pose tracking with an open model remains future work.

Palm jabs use a 180 ms forward-impulse window rather than requiring reach and velocity to peak on the same sample. The detector accepts a 50° forward cone, requires 0.62 scene-units/s forward speed and 0.035 units of forward travel, and rearms after 80 ms of low-motion return. These tunings are in `SENSOR_TUNING` in `src/controls.ts`. Arm target easing uses a 30/s response rate; combat strikes are buffered for up to 120 ms while an attack, evade or hit recovery finishes. The phone polls every 16 ms and skips sending when more than 256 bytes are buffered; the relay still caps forwarding at one sample per 10 ms. Two-link arm IK is unchanged.

When a phone lacks linear acceleration, the controller estimates gravity from `accelerationIncludingGravity` only while its orientation is fresh and predicted rotation since that orientation is at most 8°. Otherwise it omits that acceleration sample rather than risk turning rapid palm rotation into a false punch.

For opt-in phone/relay/game timing diagnostics, set `MOTION_DEBUG=1` in the shell before running `npm run phones` (in PowerShell: `$env:MOTION_DEBUG = "1"`). Build as usual, then start the relay in that same shell; its QR codes enable phone diagnostics, and its game page enables game diagnostics. The relay prints per-hand forwarding, interval, validation and rate-cap summaries every five seconds. The phone browser console prints sensor age, send interval, fallback and skip counts about once a second; the PC browser console prints `[motion:punch]`, `[motion:rearm]`, `[motion:guard]`, `[motion:buffer]`, `[motion:game-input]` and `[motion:render]` events/metrics. Use the phone's remote browser inspector to read its console. Phone and PC monotonic timestamps have different clock origins, so compare their intervals, not their absolute timestamp values; relay handling duration is measured on the PC.

**Enable camera** opens a separate webcam mode supporting **OpenVINO · Intel GPU**, **OpenVINO · Intel CPU**, and **Classic Camera Zones (JS)** (`CameraMotion` on 96×60 normalized pixel differences). To use local Intel® OpenVINO™ MoveNet pose tracking:

1. Download and compile MoveNet SinglePose Lightning to FP16 OpenVINO IR (`vision/models/`): `npm run vision:setup`
2. Start the local pose worker on `ws://127.0.0.1:4194`: `npm run vision` (or benchmark `INTEL_GPU` vs `INTEL_CPU` with `npm run vision:bench`)
3. Choose **OpenVINO · Intel GPU** or **OpenVINO · Intel CPU** in the camera panel. Browser `getUserMedia` is stopped automatically so OpenVINO owns the webcam cleanly; if the worker is offline, the game falls back automatically to **Classic Camera Zones (JS)**.

To test leaning and ducking, fit your face in the oval, enable tracking and calibrate. The head patch reports `ok`, `degraded`, `lost` or `uncalibrated`; recenter or use **Recalibrate now** during a live practice/duel to take a fresh neutral frame. If several cameras are connected, choose the input from **Camera input**. Camera permission, missing-device, busy-device and preview-playback errors have separate guidance.

## Camera controls

Duels open in third person over the Wanderer's shoulder. The top-right inset shows the same fight from the Wanderer's eyes. It runs without webcam access. Camera Zones adds a separate webcam preview at the lower left.

Press Esc during combat, select **Third person** or **Side view (2D)**, then Resume. The first-person inset can be switched off independently to save rendering work. Selections last until the game is reloaded.

## Demo sequence

1. Begin Duel. Tap K three times, letting the arm return between strikes. Watch for the guardian's prediction. Try K again to show a deflection when the guardian is ready.
2. Change to J. Hold Space during Incoming. Strike immediately after a block for a counter. A and D evade. The guardian reads executed strikes and successful defenses, then shifts its predictions as you vary your actions.
3. Finish the duel. Review the guardian's cross-fight summary with the Sensei. Rematches retain decayed learning rather than clearing it. Esc pauses and F3 toggles diagnostics.

## Guardian learning

The guardian keeps a bounded live sequence of left/right strikes, successful guards and successful evades. It learns 1-, 2- and 3-action transitions during a fight, blends them with browser-local memory, and uses prior read accuracy to adjust prediction confidence. A sufficiently confident read may deflect a matching strike when cover timing permits; observed guard and evade habits also influence the next attack flank and tempo. Combat outcomes (hit, guarded, deflected, countered, evaded and taken) are committed at the end of a battle, then numeric evidence decays by 0.78 at the next battle while lifetime battle/win/loss totals remain.

Learning is kept in `localStorage` under `echoes-of-shogun:guardian-memory:v1`. If browser storage is missing or restricted, the duel continues with session-only learning and the review screen says cross-fight memory is unavailable. Prediction and tempo weights/thresholds are grouped in `LEARNING_TUNING` in `src/ai-memory.ts`. During the fight, the anticipated hand includes its read type and confidence; an incoming attack may also briefly show the learned evade flank. F3 displays frame diagnostics, while `MOTION_DEBUG=1` enables the console diagnostics.
4. For an optional webcam demo, choose Camera Zones from the menu. Allow camera access, stand centered in even light, leave both boxes empty, and calibrate. Check recognition before starting. Enter one box to strike or both to guard. Clear both boxes between moves. During play, hold still with the boxes clear and choose **Recalibrate now** if tracking is lost or the camera exposure/position changes.

Camera pixels are processed locally. The camera stays on through pause, and stops on exit, round end or Camera Off. Its fixed preview and sampled image use the same center crop to preserve framing. The optional camera diagnostic readout is enabled by F3 or `MOTION_DEBUG=1`; it reports frame interval, patch confidence/status, hand-zone activity and the reason for the last detection/suppression. F3 also retains the game frame-rate overlay. Moving backgrounds, abrupt shadows and clothing similar to the backdrop can still cause errors; recalibrate in steady light with hands clear of both zones.

## Development

Use Node 22.14 and npm. On a fresh checkout run `npm install` with network access. In Windows PowerShell use `npm.cmd` if script execution is restricted.

- `npm run dev` starts the local Vite server. Open the printed localhost URL.
- `npm test` runs deterministic combat, camera exposure-normalization, head-movement and zone-input tests.
- `npm run lint` checks Prettier formatting.
- `npm run build` runs TypeScript checks, builds the browser app and creates the standalone file.
- `npm start` rebuilds and launches Electron. The launcher prefers the local .runtime/electron.exe if present. Electron launch could not be verified in the restricted development environment. Use the standalone file for the demo.

The current workspace uses cached packages because registry access was unavailable. A clean network install and the physical webcam still need testing on the demo PC.

React manages menus and HUD. Three.js owns the scene directly. Combat advances at 60 fixed steps per second in src/duel.ts. Fighters are original articulated procedural placeholders. Hits use timed close-range actions with a fixed engagement distance. The defender reacts to visible attacks after a delay. Adaptation is rule-based, with occasional openings even against predictable attacks. The review uses round counters. See docs/ for the broader design.
