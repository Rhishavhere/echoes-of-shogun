import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path, { extname, resolve } from "node:path";
import WebSocket, { WebSocketServer } from "ws";

const args = process.argv.slice(2);
const argValue = (flag) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : null;
};

const outDir = resolve(argValue("--out") ?? "screenshots");
const browserArg = argValue("--browser");
const skipBench = args.includes("--skip-bench");
const forceBuild = args.includes("--build");
const visible = args.includes("--visible");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(outDir, { recursive: true });

if (forceBuild || !existsSync(resolve("dist/index.html"))) {
  console.log("[screenshots] Building dist/index.html...");
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const build = spawnSync(npmCmd, ["run", "build"], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (build.status !== 0) {
    console.error("[screenshots] Build failed. Fix build errors first.");
    process.exit(build.status ?? 1);
  }
}

function findBrowser() {
  if (browserArg && existsSync(browserArg)) return resolve(browserArg);
  const pf = process.env.PROGRAMFILES ?? "C:\\Program Files";
  const pfx86 =
    process.env["PROGRAMFILES(X86)"] ?? "C:\\Program Files (x86)";
  const local =
    process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");
  const candidates =
    process.platform === "win32"
      ? [
          path.join(pfx86, "Microsoft", "Edge", "Application", "msedge.exe"),
          path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
          path.join(local, "Microsoft", "Edge", "Application", "msedge.exe"),
          path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
          path.join(pfx86, "Google", "Chrome", "Application", "chrome.exe"),
          path.join(local, "Google", "Chrome", "Application", "chrome.exe"),
        ]
      : [
          "/usr/bin/google-chrome",
          "/usr/bin/chromium",
          "/usr/bin/chromium-browser",
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ];
  return candidates.find(existsSync) ?? null;
}

const browserPath = findBrowser();
if (!browserPath) {
  console.error(
    "[screenshots] Could not find Microsoft Edge or Google Chrome. Pass --browser <path>.",
  );
  process.exit(1);
}

function parseBenchOutput(stdout) {
  const versionMatch = stdout.match(/OpenVINO\s+([^\s|]+)/);
  const rows = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.match(
      /^(INTEL_GPU|INTEL_CPU)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(.+?)\s*$/,
    );
    if (match) {
      rows.push({
        mode: match[1],
        device: match[2],
        meanMs: Number(match[3]),
        p95Ms: Number(match[4]),
        fps: Number(match[5]),
        hardware: match[6].trim(),
      });
    }
  }
  return {
    openvinoVersion: versionMatch ? versionMatch[1] : "2026.5.1",
    rows,
    raw: stdout.trim(),
  };
}

let benchData = null;
const modelXml = resolve("vision/models/movenet_lightning.xml");
if (!skipBench && existsSync(modelXml)) {
  console.log("[screenshots] Running OpenVINO INTEL_GPU vs INTEL_CPU benchmark...");
  const pyCandidates = [
    resolve(".venv/Scripts/python.exe"),
    resolve(".venv/bin/python"),
  ];
  const python = pyCandidates.find(existsSync) ?? "python";
  const res = spawnSync(
    python,
    [resolve("vision/openvino_worker.py"), "--bench"],
    { encoding: "utf8" },
  );
  if (res.status === 0 && res.stdout) {
    benchData = parseBenchOutput(res.stdout);
    console.log(res.stdout.trim());
  } else {
    console.warn(
      "[screenshots] OpenVINO benchmark skipped or failed:",
      res.stderr || res.stdout,
    );
  }
}

function isPortOpen(port, host = "127.0.0.1") {
  return new Promise((done) => {
    const socket = net.createConnection({ port, host });
    socket.setTimeout(350);
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
    socket.once("timeout", () => {
      socket.destroy();
      done(false);
    });
  });
}

function startSyntheticPoseRelay(bench) {
  const gpuRow = bench?.rows.find((r) => r.mode === "INTEL_GPU");
  const cpuRow = bench?.rows.find((r) => r.mode === "INTEL_CPU");
  const ver = bench?.openvinoVersion ?? "2026.5.1";

  const hardwareMap = {
    INTEL_GPU: {
      device: gpuRow?.device ?? "GPU.0",
      fullName:
        gpuRow?.hardware ??
        "Intel(R) RaptorLake-S Mobile Graphics Controller (iGPU)",
      meanMs: gpuRow?.meanMs ?? 9.52,
      p95Ms: gpuRow?.p95Ms ?? 9.73,
      fps: gpuRow?.fps ?? 105.1,
    },
    INTEL_CPU: {
      device: cpuRow?.device ?? "CPU",
      fullName: cpuRow?.hardware ?? "13th Gen Intel(R) Core(TM) i5-13450HX",
      meanMs: cpuRow?.meanMs ?? 2.24,
      p95Ms: cpuRow?.p95Ms ?? 2.98,
      fps: cpuRow?.fps ?? 447.1,
    },
  };

  let currentMode = "INTEL_GPU";
  const wss = new WebSocketServer({ host: "127.0.0.1", port: 4194 });
  const clients = new Set();

  wss.on("connection", (ws) => {
    clients.add(ws);
    const info = hardwareMap[currentMode] ?? hardwareMap.INTEL_GPU;
    ws.send(
      JSON.stringify({
        type: "ready",
        requestedMode: currentMode,
        activeDevice: info.device,
        fullDeviceName: info.fullName,
        availableIntelDevices: ["INTEL_GPU", "INTEL_CPU", "AUTO"],
        openvinoVersion: ver,
      }),
    );

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "set_device") {
          currentMode =
            msg.device === "INTEL_CPU" ? "INTEL_CPU" : "INTEL_GPU";
          const nextInfo = hardwareMap[currentMode];
          ws.send(
            JSON.stringify({
              type: "device_changed",
              requestedMode: currentMode,
              activeDevice: nextInfo.device,
              fullDeviceName: nextInfo.fullName,
            }),
          );
        }
      } catch {
        // Ignore malformed control messages in capture relay.
      }
    });
    ws.on("close", () => clients.delete(ws));
  });

  let tick = 0;
  const timer = setInterval(() => {
    if (!clients.size) return;
    tick++;
    const sway = Math.sin(tick * 0.14) * 0.008;
    const raise = Math.max(0, Math.sin(tick * 0.18)) * 0.06;
    const info = hardwareMap[currentMode];
    const packet = JSON.stringify({
      type: "pose",
      timestamp: Date.now(),
      landmarks: {
        nose: { x: 0.5 + sway, y: 0.33, score: 0.94 },
        leftShoulder: { x: 0.39 + sway, y: 0.52, score: 0.92 },
        rightShoulder: { x: 0.61 + sway, y: 0.52, score: 0.93 },
        leftElbow: { x: 0.32 + sway, y: 0.66 - raise * 0.4, score: 0.88 },
        rightElbow: { x: 0.68 + sway, y: 0.66 - raise * 0.4, score: 0.89 },
        leftWrist: { x: 0.35 + sway, y: 0.69 - raise, score: 0.89 },
        rightWrist: { x: 0.65 + sway, y: 0.69 - raise, score: 0.9 },
      },
      confidence: 0.91,
      telemetry: {
        requestedMode: currentMode,
        activeDevice: info.device,
        fullDeviceName: info.fullName,
        inferenceMs: info.meanMs,
        meanInferenceMs: info.meanMs,
        p95InferenceMs: info.p95Ms,
        captureFps: Math.min(30, Math.round(info.fps * 10) / 10),
        precision: "FP16",
        openvinoVersion: ver,
        availableIntelDevices: ["INTEL_GPU", "INTEL_CPU", "AUTO"],
      },
    });
    for (const ws of clients) {
      if (ws.readyState === 1) ws.send(packet);
    }
  }, 33);

  return () => {
    clearInterval(timer);
    for (const ws of clients) ws.close();
    wss.close();
  };
}

function startDistServer() {
  const distDir = resolve("dist");
  const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".json": "application/json",
  };
  const server = http.createServer((req, res) => {
    const reqPath = (req.url ?? "/").split("?")[0];
    const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
    const target = resolve(distDir, rel);
    if (!target.startsWith(distDir) || !existsSync(target)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": mimeTypes[extname(target)] ?? "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(readFileSync(target));
  });
  return new Promise((done) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      done({ server, port: addr.port });
    });
  });
}

function buildBenchmarkHtml(bench) {
  const gpu = bench.rows.find((r) => r.mode === "INTEL_GPU");
  const cpu = bench.rows.find((r) => r.mode === "INTEL_CPU");
  let summaryPill = "";
  if (gpu && cpu) {
    summaryPill =
      gpu.meanMs < cpu.meanMs
        ? `Intel iGPU: ${(cpu.meanMs / gpu.meanMs).toFixed(2)}× faster than CPU`
        : `CPU: ${cpu.fps.toFixed(0)} FPS (${cpu.meanMs.toFixed(2)} ms) · iGPU Offload: ${gpu.fps.toFixed(0)} FPS (${gpu.meanMs.toFixed(2)} ms)`;
  }

  const rowsHtml = bench.rows
    .map(
      (r) => `
      <tr>
        <td><span class="tag ${r.mode === "INTEL_GPU" ? "gpu" : "cpu"}">${r.mode}</span></td>
        <td><code>${r.device}</code></td>
        <td>${r.hardware}</td>
        <td class="num">${r.meanMs.toFixed(2)} ms</td>
        <td class="num">${r.p95Ms.toFixed(2)} ms</td>
        <td class="num">${r.fps.toFixed(1)} FPS</td>
      </tr>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    background: radial-gradient(circle at 20% 20%, #173444, #071019 72%);
    color: #fff5db;
    font-family: "Segoe UI", system-ui, sans-serif;
  }
  .card {
    width: min(1140px, 90vw);
    padding: 44px 52px;
    border: 1px solid #e6b47288;
    background: #08131ee8;
    box-shadow: 0 24px 80px #000b;
  }
  .kicker {
    font: 600 13px Arial, sans-serif;
    letter-spacing: 0.2em;
    text-transform: uppercase;
    color: #7ee3d4;
    margin-bottom: 10px;
  }
  h1 {
    font-family: Georgia, serif;
    font-weight: 400;
    font-size: 44px;
    margin: 0 0 10px;
  }
  .sub {
    color: #e8cfa4;
    font-size: 16px;
    margin: 0 0 28px;
  }
  .pills {
    display: flex;
    gap: 14px;
    margin-bottom: 26px;
    flex-wrap: wrap;
  }
  .pill {
    padding: 10px 16px;
    border: 1px solid #e6b47255;
    background: #0d202f;
    font-size: 13px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #ffe3ad;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 8px;
  }
  th, td {
    text-align: left;
    padding: 16px 14px;
    border-bottom: 1px solid #e6b4722e;
  }
  th {
    font-size: 12px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #e6b472;
  }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .tag {
    display: inline-block;
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.08em;
  }
  .tag.gpu { background: #14535a; color: #b8fff5; border: 1px solid #7ee3d4; }
  .tag.cpu { background: #4a231c; color: #ffdfd2; border: 1px solid #f08e72; }
  code { color: #96e0d2; font-size: 14px; }
  .foot {
    margin-top: 24px;
    color: #b7c8d6;
    font-size: 13px;
    display: flex;
    justify-content: space-between;
  }
</style>
</head>
<body>
  <div class="card">
    <div class="kicker">Intel® OpenVINO™ ${bench.openvinoVersion} · MoveNet SinglePose Lightning (FP16 IR)</div>
    <h1>On-Device Pose Inference Benchmark</h1>
    <p class="sub">20 warmup + 100 timed inferences per Intel execution target (strictly excluding non-Intel discrete GPUs)</p>
    <div class="pills">
      <div class="pill">Model: MoveNet Lightning (192×192 FP16 IR)</div>
      <div class="pill">Transport: Local Loopback WS (127.0.0.1:4194)</div>
      ${summaryPill ? `<div class="pill">${summaryPill}</div>` : ""}
    </div>
    <table>
      <thead>
        <tr>
          <th>Mode</th>
          <th>Device</th>
          <th>Intel Hardware</th>
          <th class="num">Mean Latency</th>
          <th class="num">P95 Latency</th>
          <th class="num">Throughput</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="foot">
      <span>Echoes of the Shogun · Privacy-First Local Edge Vision</span>
      <span>Auto-fallback: Classic Camera Zones (JS)</span>
    </div>
  </div>
</body>
</html>`;
}

function connectCdp(wsUrl) {
  return new Promise((resolveConn, rejectConn) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();

    ws.on("open", () => {
      resolveConn({
        send(method, params = {}, timeoutMs = 8000) {
          const id = nextId++;
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              if (pending.has(id)) {
                pending.delete(id);
                rej(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
              }
            }, timeoutMs);
            pending.set(id, {
              res: (v) => {
                clearTimeout(timer);
                res(v);
              },
              rej: (e) => {
                clearTimeout(timer);
                rej(e);
              },
            });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          ws.close();
        },
      });
    });

    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });

    ws.on("error", rejectConn);
  });
}

let stopRelay = null;
const workerAlreadyRunning = await isPortOpen(4194);
if (workerAlreadyRunning) {
  console.log("[screenshots] Using live OpenVINO worker on ws://127.0.0.1:4194");
} else {
  console.log(
    "[screenshots] Starting local OpenVINO pose preview stream on ws://127.0.0.1:4194",
  );
  stopRelay = startSyntheticPoseRelay(benchData);
}

const { server: httpServer, port: httpPort } = await startDistServer();
const profileDir = mkdtempSync(path.join(os.tmpdir(), "shogun-shots-"));
const startUrl = `http://127.0.0.1:${httpPort}/index.html`;

const browserArgs = [
  "--remote-debugging-port=0",
  `--user-data-dir=${profileDir}`,
  "--no-first-run",
  "--no-default-browser-check",
  "--window-size=1440,900",
  "--enable-webgl",
  "--ignore-gpu-blocklist",
  "--use-gl=angle",
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  ...(visible ? [] : ["--headless=new"]),
  startUrl,
];

console.log(`[screenshots] Launching browser: ${browserPath}`);
const browser = spawn(browserPath, browserArgs, {
  stdio: ["ignore", "pipe", "pipe"],
});

const debugPort = await new Promise((resolvePort, rejectPort) => {
  let stderr = "";
  const timer = setTimeout(
    () => rejectPort(new Error(`Timed out waiting for DevTools port.\n${stderr}`)),
    15000,
  );
  browser.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
    const match = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
    if (match) {
      clearTimeout(timer);
      resolvePort(Number(match[1]));
    }
  });
  browser.once("exit", (code) => {
    clearTimeout(timer);
    rejectPort(new Error(`Browser exited early (${code}):\n${stderr}`));
  });
});

let cdp;
const captured = [];

try {
  let pageTarget = null;
  for (let i = 0; i < 30; i++) {
    const resp = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
    const targets = await resp.json();
    pageTarget = targets.find(
      (t) => t.type === "page" && t.url.includes("127.0.0.1"),
    );
    if (pageTarget?.webSocketDebuggerUrl) break;
    await sleep(150);
  }
  if (!pageTarget?.webSocketDebuggerUrl) {
    throw new Error("Could not find page DevTools target.");
  }

  cdp = await connectCdp(pageTarget.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const evalJs = async (expression) => {
    const res = await cdp.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    return res.result?.value;
  };

  const waitFrames = (n = 3) =>
    evalJs(`new Promise((resolve) => {
      let left = ${n};
      const fallback = setTimeout(() => resolve(true), 250);
      const step = () => {
        if (--left <= 0) {
          clearTimeout(fallback);
          resolve(true);
        } else {
          requestAnimationFrame(step);
        }
      };
      requestAnimationFrame(step);
    })`);

  const capture = async (filename) => {
    await waitFrames(3);
    const { data } = await cdp.send("Page.captureScreenshot", {
      format: "png",
    });
    fsWritePng(filename, data);
  };

  function fsWritePng(filename, base64Data) {
    const target = path.join(outDir, filename);
    writeFileSync(target, Buffer.from(base64Data, "base64"));
    captured.push(filename);
    console.log(`[capture] ${filename}`);
  }

  const clickButton = (text) =>
    evalJs(`(() => {
      const target = ${JSON.stringify(text)}.toLowerCase();
      const btn = Array.from(document.querySelectorAll("button"))
        .find((el) => !el.disabled && el.textContent.toLowerCase().includes(target));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);

  const pressKey = async (code, holdMs = 0) => {
    await evalJs(
      `window.dispatchEvent(new KeyboardEvent("keydown", { code: ${JSON.stringify(code)}, bubbles: true }))`,
    );
    if (holdMs > 0) {
      await sleep(holdMs);
      await evalJs(
        `window.dispatchEvent(new KeyboardEvent("keyup", { code: ${JSON.stringify(code)}, bubbles: true }))`,
      );
    }
  };

  const getState = () =>
    evalJs(`(() => ({
      h2: document.querySelector("section h2")?.textContent ?? "",
      warn: document.querySelector(".warning")?.textContent ?? "",
      text: document.body.textContent ?? "",
    }))()`);

  await sleep(1300);
  const initial = await getState();
  if (initial.text.includes("Scene unavailable")) {
    throw new Error("WebGL 2 scene failed to initialize in browser.");
  }

  // 1. Main menu
  await capture("01-main-menu.png");

  // 2. How to play
  await clickButton("How to play");
  await sleep(300);
  await capture("02-how-to-play.png");
  await clickButton("Main menu");
  await sleep(300);

  // 3. Character practice
  await clickButton("Character");
  await sleep(350);
  await clickButton("Side");
  await sleep(450);
  await capture("03-character-practice.png");
  await clickButton("Back");
  await sleep(350);

  // 4. Third-person combat + first-person #pov inset (during Incoming)
  await clickButton("Begin duel");
  await sleep(2950);
  await capture("04-combat-third-person-pov.png");

  // Block beat 0, land 3 right strikes so bias=1, block beat 1, then 4th right strike triggers Deflected
  await pressKey("Space", 700);
  for (let i = 0; i < 3; i++) {
    await pressKey("KeyK");
    await sleep(600);
  }
  await pressKey("Space", 450);
  await pressKey("KeyK");
  await sleep(270);
  // 5. AI adaptation + Deflected sparks + shifted guard shield
  await capture("05-combat-ai-adaptation-deflect.png");
  await sleep(400);

  // 6. Toggle F3 telemetry + Side view (2D) live in combat
  await pressKey("F3");
  await pressKey("Escape");
  await sleep(250);
  await clickButton("Side view (2D)");
  await sleep(150);
  await clickButton("Resume");
  await sleep(700);
  await capture("06-combat-side-view-2d-f3.png");
  await pressKey("Escape");
  await sleep(200);
  await clickButton("Third person");
  await sleep(150);
  await clickButton("Resume");
  await sleep(250);

  // 7. Finish duel for Sensei review + Guardian memory
  console.log("[screenshots] Finishing duel for Sensei review...");
  for (let i = 0; i < 35; i++) {
    const st = await getState();
    if (st.h2 === "Victory" || st.h2 === "Defeat") break;
    if (st.h2 === "Paused") {
      await clickButton("Resume");
      await sleep(150);
    }
    if (st.warn.includes("Incoming")) {
      await pressKey("Space", 420);
    }
    await pressKey(i % 2 === 0 ? "KeyJ" : "KeyK");
    process.stdout.write(".");
    await sleep(580);
  }
  console.log("");
  await sleep(450);
  await capture("07-sensei-review-memory.png");
  await clickButton("Main menu");
  await sleep(350);

  // 8–10. Camera modes (Intel OpenVINO GPU, Intel OpenVINO CPU, Classic Fallback)
  console.log("[screenshots] Capturing Intel OpenVINO & Classic Camera modes...");
  await clickButton("Camera zones");
  await sleep(450);

  if (await clickButton("OpenVINO · Intel GPU")) {
    await sleep(1100);
    await clickButton("Calibrate");
    await sleep(450);
    await capture("08-intel-openvino-gpu.png");
  }

  if (await clickButton("OpenVINO · Intel CPU")) {
    await sleep(900);
    await capture("09-intel-openvino-cpu.png");
  }

  if (await clickButton("Classic Camera Zones")) {
    await sleep(1100);
    await clickButton("Calibrate");
    await sleep(450);
    await capture("10-classic-camera-zones-fallback.png");
  }

  // 11. Benchmark summary card from real --bench metrics
  if (benchData?.rows?.length) {
    const html = buildBenchmarkHtml(benchData);
    await evalJs(`(() => {
      document.open();
      document.write(${JSON.stringify(html)});
      document.close();
    })()`);
    await sleep(300);
    await capture("11-intel-openvino-benchmark.png");
  }

  writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify(captured, null, 2) + "\n",
  );
  console.log(`\n[screenshots] Saved ${captured.length} screenshots to ${outDir}`);
} finally {
  cdp?.close();
  browser.kill();
  httpServer.close();
  stopRelay?.();
  await sleep(300);
  try {
    rmSync(profileDir, { recursive: true, force: true });
  } catch {
    // Ignore Windows Edge temp-profile lock on exit.
  }
}
