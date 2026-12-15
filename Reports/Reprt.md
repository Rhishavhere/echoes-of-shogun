# Echoes of the Shogun — technical report

**Snapshot:** 15 December 2026
**Repository:** `Rhishavhere/echoes-of-shogun`
**Branch / HEAD:** `feat/motion-tracing-and-latency-issues` / `bd40564` (`3D envo done`)

## Executive overview

Echoes of the Shogun is a WebGL 2, Japanese-shrine-themed duel game with optional phone-motion and webcam controls. Its main experience is a keyboard-playable, single-player fight against a rule-based guardian. React renders the menu and HUD; Three.js renders the arena and procedural fighters. Users can practice a character without starting a duel, pair one or two phones as motion controllers, or opt into local webcam-based guard/strike/lean/duck input.

The current worktree extends the committed 3D game with motion diagnostics and input/relay tuning, improved camera-zone and head-patch handling, buffered combat input, and guardian learning across encounters. Those changes are **not committed** in this snapshot. This is a deterministic prototype, not a full-body motion-capture or networked multiplayer system: phone orientation and inertial acceleration estimate a bounded wrist pose, and combat is a timed state machine rather than collision-based simulation.

## Architecture and data flow

### Browser game and render loop

- `index.html` is the Vite entry; `src/main.tsx` creates the React app and owns the shared `Duel`, menu/mode state, keyboard handling, audio, HUD and camera selections.
- The Three.js scene is built directly in `main.tsx`: `src/world.ts` creates the shrine, lighting and instanced scenery; `src/fighter.ts` creates and animates the procedural Wanderer and guardian. These are geometric placeholder characters, not imported models. `src/hands.ts` solves the arm pose with analytic two-link IK.
- Rendering uses a Three.js animation loop. Elapsed time is accumulated and combat advances in fixed **1/60-second simulation steps**; a rendered frame’s simulation delta is capped at 0.1 seconds. Device pixel ratio is capped at 1.5. The third-person camera is primary; an optional scissored first-person view follows the player’s head.
- `src/duel.ts` holds combat state, while `src/practice.ts` provides a separate practice state and shared input/pose state. `src/character.tsx` implements left/right/both-hand practice and phone pairing UI. `src/style.css` styles the interface.

### Phone motion path

1. `npm run phones` runs `phones.mjs`: it serves the game to loopback at `http://127.0.0.1:4193/` and the phone controller over HTTPS/WSS at the selected private IPv4 address on port 4192. The PC page connects to `/hands`; phones connect to single-use left/right invitation URLs. Each QR token expires after 120 seconds if unused. The PC side accepts only the expected loopback host, path and origin; phone pairing similarly checks expected host, origin and token.
2. `controller.html` asks the browser for motion permission, waits for a still interval of at least 700 ms to calibrate, then sends epoch, monotonic timestamp, orientation, linear acceleration and rotation rate. It polls every 16 ms, sends only when sensor data has advanced, skips transmission when the WebSocket buffer exceeds 256 bytes, and sends an empty-array heartbeat while idle (at most once per 500 ms). Hiding the phone page closes the socket.
3. `src/packet.mjs` validates the 11-value sample shape and numeric bounds. `phones.mjs` rejects malformed/binary/invalid samples and stale timestamps. `src/relay-coalescer.mjs` forwards immediately when allowed and otherwise preserves the latest monotonic sample for the next available slot; the configured minimum forwarding interval is **10 ms**. Relay clients are terminated after 3 seconds without a phone message; on the game side, `src/character.tsx` releases a hand after 450 ms without samples.
4. `src/controls.ts` calibrates orientation per epoch, transforms acceleration into that frame, estimates a damped displacement, derives a bounded wrist target, and detects guard/reach gestures. `src/fighter.ts` eases the hand target and `src/hands.ts` computes elbow/arm rotations. Phone and game timestamps have different monotonic clock origins; their absolute values are not interchangeable.

For generated local phone certificates, `tls.mjs` creates an IP-specific 30-day server certificate and a public trust certificate in `.runtime/tls-<IP>`. The server private key remains `server.key`; the QR links use HTTPS/WSS. Alternatively, `PHONE_CERT` and `PHONE_KEY` select a preconfigured certificate pair.

### Camera path

`src/camera.tsx` obtains a video-only browser stream (640×400 ideal), mirrors a center-cropped preview and samples the same crop into a **96×60** image. Pixels remain in the browser; this path does not send webcam frames to the relay. At 50 ms intervals it passes frames to `src/tracking.ts` and `src/zones.ts`, then maps recognized movements into the shared combat/pose state. Camera selection, permission/start/playback errors, device changes, stalls, calibration and live recalibration are handled in the component.

`src/tracking.ts` uses normalized patch correlation for the optional head/lean/duck mode, not a learned face detector. `src/zones.ts` compares neutral and current frame luminance in two hand zones. `src/motion-debug.ts`, phone diagnostics, relay statistics and the in-game F3 overlay are opt-in instrumentation; they provide measurements when enabled, not previously collected benchmark results.

### Combat learning and build

`src/ai-memory.ts` contains the rule-based guardian model. It learns one-, two- and three-action transitions from left/right strikes and successful guard/evade actions, blends live evidence with versioned browser `localStorage`, and adjusts read confidence, attack flank and tempo. `src/duel.ts` records actions/outcomes, commits encounter evidence, and decays numeric evidence for a new encounter. If storage is unavailable or throws, play continues with session-only memory.

Vite builds the browser app from `src/main.tsx`. `portable.mjs` inlines the built JavaScript and CSS into `dist/Shrine-Duel.html`. `desktop.cjs` wraps `dist/index.html` in a sandboxed Electron window; `launch.cjs` starts Electron (or `.runtime/electron.exe` if present). The phone relay serves the standalone HTML and embeds relay/debug metadata into its local game page.

## Verified mechanisms and current thresholds

Values below are source-code configuration, not measured physical performance.

### Motion controller and combat input

- Phone polling: **16 ms**; gravity fallback may use `accelerationIncludingGravity` only if orientation age is at most **100 ms** and predicted rotation error is at most **8°**. If rotation-rate data is absent, the stricter age limit is **50 ms**. Otherwise that acceleration is omitted; orientation-only input cannot trigger an acceleration-based reach.
- `SensorArm` clamps acceleration magnitude to **22**, ignores magnitudes below **0.34**, applies gain **2.6**, spring **14**, exponential velocity damping **4.8**, velocity cap **4.2**, and displacement cap **0.5**. Integration delta is capped at **50 ms**; a sample gap over **250 ms** resets motion state. Angular prediction is clamped to **9 rad/s** and projects **15 ms** ahead.
- A jab requires forward speed of at least **0.62 scene-units/s** and forward travel of at least **0.035 units** within a **180 ms** rolling window. It accepts a forward cone of **50°**, plus lateral allowance **0.18**. The detector keeps peak speed and travel across the window, so they need not peak in the same sample. After a strike, rearm requires **80 ms** in a neutral/low-motion pose (acceleration below **2.8**, rotation below **3.2 rad/s**, forward speed below **0.4**, and hand depth under **0.65**).
- Guard enters after **60 ms** in a raised-palm pose (hand height at least **0.06** or aim Y at least **0.24**) and holds above the lower exit thresholds (height **0.01** or aim Y **0.12**). It releases after **90 ms** below the hold pose. A sufficiently fast forward jab can exit guard; upward guard-raising motion is suppressed from punch detection.
- Tracked arm targets ease at **30/s**. IK segment lengths are **0.337** and **0.348**; reachable target distance is clamped to **0.12–0.682** units.
- Combat strike requests made during attack, evade or hit recovery can wait up to **120 ms**; expired requests are dropped. A player strike’s action duration is **0.58 s** and its hit/deflection resolution occurs when the timer crosses **0.33 s**. Successful defense followed by a strike within **0.72 s** qualifies for the stronger counter hit.

### Webcam tracking and zones

- Zone pixels are considered changed above luminance delta **26**. Each zone must be below **0.045** changed-pixel ratio to count as ready and above **0.09** for an action. Three ready frames arm strikes; a strike needs four action frames; guard needs two. Both active zones indicate guard.
- Whole-frame luminance uses median offset normalization; when both frame variances are at least **64**, it also normalizes contrast with scale clamped to **0.65–1.55**.
- The optional head patch is **12×14 px**, searched within **±16 px horizontal / ±10 px vertical**. It is considered lost below correlation **0.2** or when the reference patch variance is under **18**. “OK” requires confidence at least **0.5** and uniqueness at least **0.15**; ambiguous matches are degraded and suppress input.
- Head movement uses a **3 px** deadzone, lean threshold **7 px**, duck threshold **6 px**, two action frames, and three centered frames before rearming zone actions. A camera frame stall is detected after **450 ms** without a fresh frame.

### Learning thresholds

`LEARNING_TUNING` in `src/ai-memory.ts` sets battle evidence decay to **0.78**, live weight to **1.6**, prior weight from **0.85** down to **0.25**, combo/follow-up minimum evidence to **2.2 / 3.2**, side-habit evidence to **3.5**, and prediction confidence to **0.66**. Read-feedback strength is **0.5**. Evade-flank reads need evidence **2.5** and confidence **0.65**. Guard/evade/counter tempo ratios use thresholds **0.55 / 0.5 / 0.25**. Base attack intervals cycle through **2.2, 1.75, 2.45 and 1.9 seconds**, with a **1.15-second** minimum. Live action history is capped at 32 entries. Persisted numeric counts are normalized on load and capped at 1,000,000.

## Known limitations, corrections and remaining work

- **Motion is relative, not positional capture.** Phones do not provide sustained absolute wrist positions. Spring/damping limit drift but cannot remove device-specific sensor noise; orientation-only phones can pose/guard but cannot register acceleration-based jabs. The guarded gravity fallback avoids treating stale orientation during quick rotation as reliable gravity compensation, at the cost of omitting acceleration when freshness checks fail.
- **Jab timing and request loss:** the current rolling impulse/travel window handles angled short jabs without requiring speed and reach peaks in one sample; neutral rearm and guard-raise suppression reduce duplicate/false jabs. A 120 ms combat buffer tolerates short recovery timing, but longer queues expire by design. Synthetic tests cover these cases, not every phone or grip.
- **Relay timing is a cap, not an end-to-end latency guarantee.** The coalescer preserves the latest sample across bursts and limits relay forwarding to one per 10 ms; phone backpressure skips and diagnostic counters expose conditions. No physical phone/PC timing session was performed for this report, so there is no verified end-to-end latency or observed relay timing to claim. Diagnostic windows/intervals can be compared, but phone and PC monotonic timestamp origins cannot.
- **Camera tracking remains scene-sensitive.** Exposure normalization addresses global brightness/contrast shifts; patch confidence states, suppression, camera errors, stall detection and recalibration improve recovery. Moving backgrounds, abrupt shadows, low-texture/ambiguous patches, similar clothing and camera-specific exposure can still defeat the heuristic. Synthetic image tests are not a physical webcam validation.
- **Guardian learning is heuristic, local and browser-specific.** It is not a trained model or cloud-synced profile. Blocked storage disables cross-session retention without disabling combat. Deflections require a confident matching read and timing opportunity; there is no guarantee of a read or a deflection.
- **Build-size warning:** the verified production build emits a **752.68 kB** minified JavaScript chunk, above Vite’s 500 kB advisory threshold (210.81 kB gzip). Build succeeds, but code splitting or bundle review is future work.
- **Formatting check currently fails:** `npm run lint` reported formatting issues in 18 files. No formatting rewrite was applied because this task is limited to creating this report.
- **Hardware/platform validation remains open.** No physical webcam, phone sensor, mobile-browser permission flow, Wi-Fi pairing, or Electron launch was verified here. README likewise calls out the need for demo-PC webcam and clean network-install checks and says Electron launch was not verified in the restricted environment. Test on the target machine and devices before treating sensor feel, camera reliability, or performance as validated.

## Current repository and verification status

The initial and final pre-report status checks showed branch `feat/motion-tracing-and-latency-issues` at `bd40564` with modified tracked files:

`README.md`, `controller.html`, `phones.mjs`, `src/camera.tsx`, `src/character.tsx`, `src/controls.ts`, `src/duel.ts`, `src/fighter.ts`, `src/hands.ts`, `src/main.tsx`, `src/style.css`, `src/tracking.ts`, `src/zones.ts`, and `tests.mjs`.

The worktree also contained untracked `src/ai-memory.ts`, `src/motion-debug.ts`, and `src/relay-coalescer.mjs`. These pre-existing changes were left untouched. This report is the only file created for the request and is expected to appear as a new untracked root file. The latest commit shown by `git --no-pager log -n 10 --oneline` is `bd40564 3D envo done`.

Checks run against the current source:

| Check | Result |
|---|---|
| `npm.cmd test` | **Pass:** 23 tests, 0 failures. Covers combat, memory/storage, normalized camera zones, patch-tracked lean/duck, IK, sensor packets, jab/guard/rearm, disconnect cleanup and relay coalescing. |
| `npm.cmd run typecheck` | **Pass:** TypeScript compiler exited successfully. |
| `npm.cmd run lint` | **Fail:** Prettier check reported 18 files needing formatting. No files were formatted. |
| `npm.cmd run build` | **Pass in an isolated temporary copy** (to avoid rewriting repository artifacts): typecheck passed, Vite built 44 modules, and `portable.mjs` generated `dist/Shrine-Duel.html` (760,373 bytes). Vite emitted the bundle-size advisory above. Temporary build output was removed afterward. |

These are local software checks, not hardware measurements. The build used the repository’s installed dependencies; it does not verify a clean registry install, Electron runtime, mobile TLS trust setup, phone sensors, or webcam behavior.

## Commands and exploration pointers

Use Node 22.14 and npm as described in `README.md`; on PowerShell, `npm.cmd` avoids script-policy issues.

```powershell
npm.cmd install
npm.cmd run dev       # Vite browser development server
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build     # Typecheck, Vite output, standalone dist/Shrine-Duel.html
npm.cmd start         # Build then launch Electron
npm.cmd run phones    # Local PC/phone relay; pair phones on the same trusted Wi-Fi
$env:MOTION_DEBUG = "1"
npm.cmd run phones    # Opt-in phone, relay and game diagnostics (in that shell)
```

For implementation details, start with `README.md` and `package.json`, then follow `src/main.tsx` → `src/duel.ts` / `src/fighter.ts`; phone transport is `phones.mjs` → `controller.html` → `src/packet.mjs` / `src/relay-coalescer.mjs` → `src/character.tsx` → `src/controls.ts`; webcam input is `src/camera.tsx` → `src/tracking.ts` / `src/zones.ts`; learning is in `src/ai-memory.ts`. `tests.mjs` documents deterministic behavior with focused examples. The README mentions `docs/`, but no `docs` directory is present in the inspected repository root; the source modules and tests are the available detailed references.
