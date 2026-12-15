# Echoes of Shogun — Engineering & Architecture Report (`rport1.md`)

This report walks through **what we built**, **why we built it**, **the problems we hit**, and **how we solved them** across the `echoes-of-shogun` repository on branch `feat/motion-tracing-and-latency-issues`.

---

## 1. What We Built & Why

**Echoes of Shogun** is a 3D martial-arts fighting game (`src/main.tsx`, `src/duel.ts`, `src/fighter.ts`, `src/world.ts`, `src/practice.ts`, `src/stone.ts`) with two signature ideas:

1. **Two-Phone Palm Motion Tracking (Plus Webcam Zones):** Instead of limiting play to keyboard/mouse buttons, you can hold **two smartphones in your palms**—one for your **left hand** and one for your **right hand**—to throw jabs, raise a defensive guard, and fight in real time. There is also an optional **webcam tracking mode** (`src/camera.tsx`, `src/tracking.ts`, `src/zones.ts`) using zone pixel changes and head-patch tracking.
2. **An Adaptive AI Rival (Within-Fight + Cross-Fight Learning):** Rather than relying only on fixed attack timers or a tiny 5-hit bias counter, the Guardian learns from your **ongoing moves during a fight** and remembers your tendencies **across past fights** (`src/ai-memory.ts`, `src/duel.ts`).

### Why This Architecture Exists
* **Accessible motion hardware:** Everyday phones already carry accelerometers, gyroscopes, and orientation sensors. Routing them over local Wi-Fi (`HTTPS`/`WSS` from phone to PC relay, `WS` from relay to the game) lets players throw physical punches without buying specialized motion suits.
* **Fast iteration & real-time combat safety:** Keeping the relay and game loop in TypeScript/JavaScript/Node (`phones.mjs`, `src/controls.ts`, `src/duel.ts`, `src/main.tsx`) allows rapid tuning at a fixed `60 Hz` (`1/60s`) combat tick rate while keeping heavy learning/persistence lightweight and safe.

---

## 2. Repository Map & How the Pieces Fit Together

| Area | Key Files | Role in the Project |
| :--- | :--- | :--- |
| **Phone Controller & Transport** | `controller.html`, `phones.mjs`, `packet.mjs`, `packet.d.mts`, `tls.mjs`, `src/relay-coalescer.mjs` | Pairs left/right phones via expiring single-use QR codes over HTTPS/WSS, captures `deviceorientation` & `devicemotion`, validates 11-number sensor samples, rate-limits forwarding (`10 ms`), and coalesces burst packets so the newest sample wins. |
| **Palm Motion, Guard & Arm IK** | `src/controls.ts`, `src/hands.ts`, `src/character.tsx`, `src/motion-debug.ts` | Converts raw phone samples into relative orientation + short-range damped displacement, detects palm jabs and guard states, solves two-link arm inverse kinematics (IK), and exposes opt-in latency/gesture diagnostics. |
| **Combat Loop & Visual Rig** | `src/duel.ts`, `src/fighter.ts`, `src/main.tsx`, `src/style.css` | Runs the `1/60s` fight simulation, buffers strikes across brief recovery/transition windows, renders 3-phase punch snaps, guard shields, and event-colored impact sparks, and displays AI reads. |
| **Webcam Alternative Mode** | `src/camera.tsx`, `src/tracking.ts`, `src/zones.ts` | Samples camera frames into left/right zones and a head patch with brightness/contrast normalization, symmetric body-movement suppression, stall detection, and live recalibration. |
| **Adaptive AI Brain** | `src/ai-memory.ts`, `src/duel.ts`, `src/fighter.ts`, `src/main.tsx` | Tracks player actions (`L`, `R`, `G`, `E`) and outcomes, blends live `1–3` action sequence reads with decayed cross-battle `localStorage` memory, and adjusts AI defense, tempo, and attack flank. |
| **Environment, Packaging & Tests** | `src/world.ts`, `src/practice.ts`, `src/stone.ts`, `launch.cjs`, `desktop.cjs`, `portable.mjs`, `tests.mjs`, `README.md` | Builds the 3D arena, practice mode, and stone props; packages desktop/portable/relay builds; and runs unit/integration tests. |

---

## 3. Problems Encountered, Root Causes & How We Fixed Them

### Problem A: Palm Punches Felt Overly Strict & Inaccurate
* **What happened:** Holding a phone in your palm and throwing natural jabs with wrist twist and partial arm extension often failed to register unless the motion was stiff and exact.
* **Why it happened:** Earlier punch detection in `src/controls.ts` relied on same-sample coincidence between reach (`z > 0.53`) and forward velocity while requiring a relatively slow re-arm window (`~140 ms`) and strict stillness. Meanwhile, phones lacking clean linear acceleration relied on gravity subtraction from `accelerationIncludingGravity`, which can introduce error during fast palm rotation.
* **How we fixed it:**
  * Replaced single-sample coincidence with a **180 ms forward-impulse window** (`50°` cone, `0.62` minimum forward speed, `0.035` forward travel) in `src/controls.ts` (configurable via `SENSOR_TUNING`), separating peak impulse from full reach.
  * Shortened re-arming to **80 ms** under motion/velocity/reach gates so back-to-back palm jabs register without long dead stops.
  * Tightened gravity-fallback safety in `controller.html` (using orientation-based gravity estimation only when orientation is fresh and rotation error is `<= 8°`, and sending every **16 ms** while skipping sends above **256** buffered bytes).

### Problem B: Perceived & Actual Move Delay (and Why We Didn't Rewrite the Relay in Another Language)
* **What happened:** Moves felt delayed in live play, prompting the idea of rewriting data transfer in a faster systems language (like Rust, Go, or C++).
* **Why it happened (and what diagnostics proved):**
  * When we ran `npm.cmd run phones` with `MOTION_DEBUG=1`, relay CPU handling itself was tiny (`meanRelayHandlingMs` around `0.012–0.026 ms`, with occasional spikes up to `~10–24 ms`), while phones streamed roughly every `15–18 ms` (`~60 Hz`). Rewriting `phones.mjs` in another language would save fractions of a millisecond while adding build/tooling friction during MVP iteration.
  * Real delay came from **visual target easing** (~`45 ms` time constant, ~`136 ms` to 95%), **Wi-Fi burst clumping** (`maxPcReceiveIntervalMs` spikes causing the `10 ms` relay rate-cap to drop newer samples in a burst), **`60 Hz` (`~16.7 ms`) simulation ticks**, and **dropped inputs during busy/recovery frames** in `Duel.strike()`.
* **How we fixed it:**
  * **Decoupled combat triggers from visual easing:** Faster arm easing (`30/s` in `src/fighter.ts`, ~`33 ms` time constant) is used for visual smoothness while strike/guard detection fires directly from responsive motion signals, keeping two-link IK in `src/hands.ts` intact.
  * **Latest-sample burst coalescing (`src/relay-coalescer.mjs` + `phones.mjs`):** During Wi-Fi bursts inside the `10 ms` window, newer valid monotonic samples overwrite `pending` and flush as soon as the window opens instead of discarding fresh poses.
  * **Pending strike buffer (`src/duel.ts`):** Added a **120 ms** pending strike buffer so a strike input arriving during recovery/evade/hit-recovery executes on the earliest valid simulation tick (with a newer busy-state strike replacing the pending one).
  * **Opt-in diagnostics (`src/motion-debug.ts` + `F3`):** Added gated relay, gesture, buffer, and frame/tick logs (`MOTION_DEBUG=1` and `F3` overlay) without adding overhead when disabled.

### Problem C: Guarding Was Hard to Trigger/Release & Visual States Were Hard to Tell Apart
* **What happened:** Raising palms into guard felt unreliable, sometimes stayed stuck after lowering hands, and punches/blocks/deflects/rigging lacked clear visual separation.
* **Why it happened:** Neutral palm grip has a baseline `hand.y` around `-0.09`, making `guardHeight: 0.15` require steep upward tilt with zero hysteresis; meanwhile, post-punch `+y` spring residuals could keep `hand.y` elevated after lowering a palm, and animations/effects were too subtle.
* **How we fixed it:**
  * Added **dual-signal guard detection with hysteresis** in `src/controls.ts` (`guardHeight: 0.06` / exit `0.01`, `guardEnterPitchY: 0.24` / exit `0.12`, `60 ms` raise accumulation, `90 ms` release window), upward-raise false-jab suppression, punch-out-of-guard, and `activelyLowering` handling so post-punch spring residuals don't trap the player in guard.
  * Added an elbow pole fallback in `src/hands.ts`, a 3-phase punch curve (wind-up chamber -> snap extension -> recoil) and guard shield arcs in `src/fighter.ts`, and event-tinted sparks (`Deflected`, `Guarded`, `Counter`, `Hit`/`Strike`) in `src/main.tsx`.

### Problem D: Webcam Tracking & Phone Re-Pairing Friction
* **What happened:** Webcam zone/head tracking was sensitive to lighting/head movement and didn't clearly reset after video stalls, while phones needed re-pairing across QR expiration, tab hiding, or `Character` view changes.
* **Why it happened:** Raw pixel comparisons lacked brightness/contrast normalization, head-patch search was narrow with asymmetric vertical handling, stream stalls reset detector state without clearing calibrated UI state, and QR tokens are single-use (`2 min` expiry) with socket teardown on view/visibility changes.
* **How we fixed it:**
  * Added brightness/contrast normalization (with a median-offset fallback for low-texture scenes) in `src/zones.ts`.
  * Upgraded `src/tracking.ts` with normalized grayscale correlation, symmetric vertical search, explicit status/confidence/reason reporting, and suppression of hand-zone false triggers during upward/body motion.
  * Updated `src/camera.tsx`, `src/main.tsx`, and `src/style.css` to invalidate calibration on mute/end/stall (`450 ms`), show specific camera errors, offer device selection, add **Recalibrate now**, use a matching center-cropped preview, and wire the `F3` camera diagnostic overlay. *(Phone QR security/pairing behavior was preserved intact.)*

### Problem E: Designing an AI Opponent That Learns From Past & Ongoing Fights
* **What happened:** Previously, `src/duel.ts` used a simple 5-strike left/right bias sum for deflection, a 4-beat attack cadence, and no cross-battle memory.
* **Why it happened:** Training a deep RL model live during a single fight—or feeding raw noisy sensor numbers directly to a learner—is unstable and slow at `60 Hz`.
* **How we fixed it:**
  * Built a hybrid learner in `src/ai-memory.ts` integrated with `src/duel.ts`, `src/fighter.ts`, and `src/main.tsx` that tracks discrete player actions (`L`, `R`, `G`, `E`) and combat outcomes.
  * Combines live `1–3` action sequence reads with persistent cross-battle memory (safely wrapped for restricted/missing `localStorage`), applying a **0.78** evidence decay per new battle while keeping lifetime win/loss/battle totals.
  * Adapts deflection reads, attack tempo (`nextAttackInterval`), and attack flank based on learned habits, and surfaces the read and cross-fight summary in the UI.

---

## 4. Current Status & What Still Needs Live Testing

* **Branch & Worktree:** Active on `feat/motion-tracing-and-latency-issues` (uncommitted work across the motion, relay, camera, and AI files, plus untracked `src/ai-memory.ts`, `src/motion-debug.ts`, and `src/relay-coalescer.mjs`).
* **Automated Checks:** `npm.cmd test` (**23 passed**), `npm.cmd run typecheck` (**passed**), and `npm.cmd run build` (**passed**, with Vite's existing large-chunk warning).
* **Still Needs Physical Hardware Validation:** Real-world two-phone palm feel, end-to-end latency on your local Wi-Fi/devices, and physical webcam lighting/device behavior still need live hands-on testing.

---

## 5. How to Run, Test & Explore the Repo

```powershell
# 1. Run unit tests
npm.cmd test

# 2. Run TypeScript typecheck, Vite build, and portable bundle
npm.cmd run build

# 3. Start phone relay & local server with motion diagnostics enabled
$env:MOTION_DEBUG = "1"
npm.cmd run phones
```

* **In-game debug overlay:** Press **F3** during gameplay to toggle the diagnostic readout (and filter browser console logs by `motion:` to ignore unrelated browser extensions).
* **Where to start reading code:**
  1. `src/main.tsx` + `src/duel.ts` + `src/fighter.ts` for the combat loop, buffering, visuals, and AI integration.
  2. `src/ai-memory.ts` for sequence predictions, cross-battle decay, and `LEARNING_TUNING`.
  3. `src/controls.ts` + `src/hands.ts` + `controller.html` + `phones.mjs` + `src/relay-coalescer.mjs` for palm punches, guard hysteresis, IK, and relay coalescing.
  4. `src/camera.tsx` + `src/tracking.ts` + `src/zones.ts` for webcam zones, head tracking, and recalibration.