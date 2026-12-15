const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  { spawn } = require("node:child_process");
let worker;
if (process.platform === "win32")
  app.setAppUserModelId("EchoesOfTheShogun.Game");
app.on("before-quit", () => worker?.kill());
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(async () => {
    const data = app.getPath("userData");
    const log = (message) =>
      fs.appendFileSync(path.join(data, "launch.log"), String(message) + "\n");
    process.env.SHOGUN_DATA = data;
    process.env.SHOGUN_DESKTOP = "1";
    const python = path.join(__dirname, "python", "python.exe");
    if (!process.env.SHOGUN_LAUNCH && fs.existsSync(python)) {
      worker = spawn(
        python,
        [
          "-B",
          "-u",
          path.join(__dirname, "vision", "openvino_worker.py"),
          "--device",
          "INTEL_CPU",
          "--port",
          "4284",
        ],
        { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
      );
      worker.on("error", log);
      worker.stderr.on("data", log);
      worker.stdout.on("data", log);
    }

    session.defaultSession.setPermissionRequestHandler(
      (contents, permission, reply, details) =>
        reply(
          contents === win.webContents &&
            permission === "media" &&
            details.mediaTypes?.length === 1 &&
            details.mediaTypes[0] === "video",
        ),
    );
    const win = new BrowserWindow({
      title: "Echoes of the Shogun",
      icon: path.join(__dirname, "scripts", "crest.ico"),
      fullscreen: true,
      width: 1440,
      height: 900,
      minWidth: 900,
      minHeight: 560,
      autoHideMenuBar: true,
      backgroundColor: "#091422",
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.webContents.on("before-input-event", (event, input) => {
      if (input.key !== "F11") return;
      event.preventDefault();
      if (input.type === "keyDown" && !input.isAutoRepeat)
        win.setFullScreen(!win.isFullScreen());
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.webContents.on("render-process-gone", (_, d) => {
      log(JSON.stringify(d));
      app.exit(2);
    });
    win.webContents.on("did-finish-load", () => log("Loaded game"));
    if (process.env.SHOGUN_LAUNCH) {
      try {
        if (process.env.SHOGUN_OFFLINE === "1")
          await win.loadFile(path.join(__dirname, "dist", "Shrine-Duel.html"));
        else
          await win.loadURL(
            "http://127.0.0.1:" +
              (Number(process.env.SHOGUN_PC_PORT) || 4283) +
              "/",
          );
      } catch {
        app.exit(2);
      }
      return;
    }
    try {
      const { local } = await import("./phones.mjs");
      await win.loadURL(local);
    } catch (error) {
      log(error);
      if (!win.isDestroyed())
        await win.loadFile(path.join(__dirname, "dist", "Shrine-Duel.html"));
    }
  });
app.on("window-all-closed", () => app.quit());
