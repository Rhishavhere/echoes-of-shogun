const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

app.commandLine.appendSwitch("use-fake-device-for-media-stream");
app.commandLine.appendSwitch("use-fake-ui-for-media-stream");

const outDir = process.env.SCREENSHOT_OUT_DIR || path.resolve("screenshots");
const benchPath = process.env.SCREENSHOT_BENCH_JSON || "";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildBenchmarkHtml(bench) {
  const gpu = bench.rows.find((r) => r.mode === "INTEL_GPU");
  const cpu = bench.rows.find((r) => r.mode === "INTEL_CPU");
  const speedup =
    gpu && cpu && gpu.meanMs > 0 ? (cpu.meanMs / gpu.meanMs).toFixed(2) : null;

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
    width: min(1120px, 90vw);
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
      ${speedup ? `<div class="pill">Intel iGPU vs CPU: ${speedup}× faster mean latency</div>` : ""}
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

app.whenReady().then(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  let win;
  session.defaultSession.setPermissionRequestHandler(
    (contents, permission, reply, details) =>
      reply(
        contents === win?.webContents &&
          permission === "media" &&
          details.mediaTypes?.length === 1 &&
          details.mediaTypes[0] === "video",
      ),
  );

  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    show: true,
    autoHideMenuBar: true,
    backgroundColor: "#091422",
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const captured = [];

  async function waitFrames(n = 2) {
    await win.webContents.executeJavaScript(
      `new Promise((resolve) => {
        let left = ${n};
        const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      })`,
    );
  }

  async function capture(filename) {
    await waitFrames(3);
    const image = await win.webContents.capturePage();
    const target = path.join(outDir, filename);
    fs.writeFileSync(target, image.toPNG());
    captured.push(filename);
    console.log(`[capture] ${filename}`);
  }

  async function clickButton(text) {
    return win.webContents.executeJavaScript(`(() => {
      const target = ${JSON.stringify(text)}.toLowerCase();
      const btn = Array.from(document.querySelectorAll("button"))
        .find((el) => !el.disabled && el.textContent.toLowerCase().includes(target));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
  }

  async function pressKey(code, holdMs = 0) {
    await win.webContents.executeJavaScript(
      `window.dispatchEvent(new KeyboardEvent("keydown", { code: ${JSON.stringify(code)}, bubbles: true }))`,
    );
    if (holdMs > 0) {
      await sleep(holdMs);
      await win.webContents.executeJavaScript(
        `window.dispatchEvent(new KeyboardEvent("keyup", { code: ${JSON.stringify(code)}, bubbles: true }))`,
      );
    }
  }

  async function getState() {
    return win.webContents.executeJavaScript(`(() => {
      const h2 = document.querySelector("section h2")?.textContent ?? "";
      const warn = document.querySelector(".warning")?.textContent ?? "";
      const status = document.querySelector("strong")?.textContent ?? "";
      return { h2, warn, status };
    })()`);
  }

  await win.loadFile(path.resolve("dist/index.html"));
  await sleep(1200);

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

  // 4. Third-person combat + first-person #pov inset (during Incoming telegraph)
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
  // 5. AI adaptation + deflection / anticipation badge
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
  for (let i = 0; i < 18; i++) {
    const st = await getState();
    if (st.h2 === "Victory" || st.h2 === "Defeat") break;
    if (st.warn.includes("Incoming")) {
      await pressKey("Space", 520);
    }
    await pressKey(i % 2 === 0 ? "KeyJ" : "KeyK");
    await sleep(620);
  }
  await sleep(450);
  await capture("07-sensei-review-memory.png");
  await clickButton("Main menu");
  await sleep(350);

  // 8–10. Camera modes (Intel OpenVINO GPU, Intel OpenVINO CPU, Classic Fallback)
  await clickButton("Camera zones");
  await sleep(450);

  if (await clickButton("OpenVINO · Intel GPU")) {
    await sleep(800);
    await clickButton("Calibrate");
    await sleep(450);
    await capture("08-intel-openvino-gpu.png");
  }

  if (await clickButton("OpenVINO · Intel CPU")) {
    await sleep(700);
    await capture("09-intel-openvino-cpu.png");
  }

  if (await clickButton("Classic Camera Zones")) {
    await sleep(1000);
    await clickButton("Calibrate");
    await sleep(450);
    await capture("10-classic-camera-zones-fallback.png");
  }

  // 11. Benchmark summary card from real --bench metrics
  if (benchPath && fs.existsSync(benchPath)) {
    const bench = JSON.parse(fs.readFileSync(benchPath, "utf8"));
    if (bench.rows?.length) {
      await win.loadURL(
        "data:text/html;charset=utf-8," +
          encodeURIComponent(buildBenchmarkHtml(bench)),
      );
      await sleep(350);
      await capture("11-intel-openvino-benchmark.png");
    }
  }

  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify(captured, null, 2) + "\n",
  );
  win.close();
});

app.on("window-all-closed", () => app.quit());
